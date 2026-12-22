import GeoJSON from 'ol/format/GeoJSON.js';
import {state, map, emit, removeLayer, addLayer, setProjectCRS, getScale, scaleToRes, RD, WM, LL, crsLabel, on, getProj} from './core.js';
import {addVector, ordered} from './vector.js';
import {addService, BASEMAPS} from './services.js';
import {download, safe} from './io.js';
import {load} from './published.js';
import {h, dialog, field, select, toast, confirmBox, progress} from './ui.js';
import {isPrivate} from './private.js';
import {newStyle} from './style.js';
const gj = new GeoJSON();
export function serialize() {
  const v = map.getView();
  return {webgis: 1, name: state.name, crs: state.crs, center: v.getCenter(), resolution: v.getResolution(), layers: state.layers.filter(l => l.kind !== 'raster').map(l => ({kind: l.kind, name: l.name, visible: l.visible, opacity: l.opacity, basemap: !!l.basemap, def: l.def, ...(l.kind === 'vector' ? {geom: l.geom, fields: l.fields, style: l.style, filter: l.filter, srcCRS: l.srcCRS, dataId: l.dataId, dataDirty: l.dataDirty, data: gj.writeFeaturesObject(ordered(l), {decimals: getProj(state.crs).getUnits() === 'degrees' ? 9 : 4})} : {})}))};
}
/** Styles from a project file end up in CSS, so only plain colours and numbers pass. */
export function safeStyle(x) {
  const s = JSON.parse(JSON.stringify(x || {})), d = newStyle(), col = (v, f) => /^#[0-9a-f]{6}$/i.test(v) ? v : f, num = (v, f) => Number.isFinite(v) ? v : f;
  const o = {...d, ...s, color: col(s.color, d.color), stroke: col(s.stroke, d.stroke)};
  for (const k of ['width', 'lineWidth', 'fill', 'size', 'n']) o[k] = num(s[k], d[k]);
  o.classes = (Array.isArray(s.classes) ? s.classes : []).map(c => ({...c, color: col(c.color, d.color), label: String(c.label ?? '')}));
  o.label = {...d.label, ...s.label, color: col(s.label?.color, d.label.color), size: num(s.label?.size, d.label.size)}; return o;
}
export async function loadProject(o) {
  [...state.layers].forEach(removeLayer); if (getProj(o.crs)) setProjectCRS(o.crs); state.name = String(o.name || 'Untitled project'); const bad = [];
  for (const l of o.layers || []) {
    try {
      if (l.kind === 'vector') { const live = l.dataId && !l.data, r = await addVector(l.name, gj.readFeatures(live ? await load('data', l.dataId) : l.data), {crs: live ? LL : o.crs, geom: l.geom, fields: l.fields, style: safeStyle(l.style), zoom: false, extra: {filter: l.filter || '', dataId: l.dataId, dataDirty: l.dataDirty, visible: l.visible, opacity: l.opacity}, opts: {top: false, activate: false}}); r.srcCRS = l.srcCRS || o.crs; } else await addService(l.def, {basemap: l.basemap, visible: l.visible, opacity: l.opacity, opts: {top: false, activate: false}}).then(r => { r.name = l.name; });
    } catch (e) { console.error(e); bad.push(l.name); }
  }
  if (o.center && isFinite(o.resolution)) { map.getView().setCenter(o.center); map.getView().setResolution(o.resolution); }
  state.active = state.layers[0]?.id || null; emit('layers'); emit('active'); emit('name'); if (bad.length) toast(`Could not restore: ${bad.join(', ')}.`, 'error');
}
export function saveProject() { download(JSON.stringify(serialize()), safe(state.name) + '.webgis.json', 'application/json'); if (state.layers.some(l => l.kind === 'raster')) toast('GeoTIFF layers are not stored in the project file. Open them again after loading.'); }
/* autosave, only in this browser */
const db = () => new Promise((ok, no) => { const r = indexedDB.open('webgis', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const kv = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => { d.close(); ok(r.result); }; t.onerror = () => { d.close(); no(t.error); }; }); };
let timer, ready = false; export const startAutosave = () => { ready = true; };
const save = async () => { clearTimeout(timer); timer = null; const n = state.layers.reduce((s, l) => s + (l.kind === 'vector' ? l.src.getFeatures().length : 0), 0); try { if (n > 60000) { emit('saved', 'Too large to keep automatically'); return; } await kv('readwrite', s => s.put({...serialize(), saved: Date.now()}, 'auto')); emit('saved', 'Kept in this browser'); } catch (e) { emit('saved', 'Not kept: browser storage is full or blocked'); } };
on('dirty', () => { if (!ready) return; clearTimeout(timer); timer = setTimeout(save, 1200); }); addEventListener('visibilitychange', () => { if (document.hidden && timer) save(); });
const KEEP = 7 * 864e5; // days
export const forget = () => { ready = false; clearTimeout(timer); timer = null; return kv('readwrite', s => s.delete('auto')).catch(() => null); };
export async function readAutosave() { const o = await kv('readonly', s => s.get('auto')).catch(() => null); if (o && !(Date.now() - o.saved < KEEP)) { await kv('readwrite', s => s.delete('auto')).catch(() => null); return null; } return o; }
export {confirmBox};
export async function newProject() {
  if (state.layers.some(l => !l.basemap) && !await confirmBox('New project', 'Start an empty project? Everything in the current project is removed from this browser. Save the project first if you want to keep it.', 'Start new project')) return;
  const was = ready; await forget(); ready = was;
  await loadProject({name: 'Untitled project', crs: RD, center: [124000, 495750], resolution: 14, layers: []}); if (!isPrivate) await addService(BASEMAPS[0], {basemap: true, opts: {activate: false}}); emit('active');
}

/* ---------- print layout ---------- */
const PAPER = {A4: [210, 297], A3: [297, 420]};
export function printDialog() {
  const t = h('input', {type: 'text', value: state.name === 'Untitled project' ? '' : state.name, placeholder: 'Map title'}), p = select(['A4', 'A3'], 'A4'), o = select([['l', 'Landscape'], ['p', 'Portrait']], 'l'), cur = Math.round(getScale()), std = [250, 500, 1000, 2000, 2500, 5000, 10000, 25000, 50000, 100000, 250000], s = select([['', `As on screen, about 1:${cur}`], ...std.map(x => [x, '1:' + x])], std.find(x => x >= cur * .85) || ''), lg = h('input', {type: 'checkbox', checked: true}), f = select([['pdf', 'PDF, true to scale'], ['png', 'PNG image']], 'pdf'), q = select([[150, 'Normal, 150 dpi'], [250, 'High, 250 dpi']], 150);
  return dialog('Print or export map', [field('Title', t), h('div', {class: 'two'}, field('Paper', p), field('Orientation', o)), h('div', {class: 'two'}, field('Scale', s), field('Quality', q)), field('File type', f), h('label', {class: 'chk'}, lg, 'Add a legend')], {ok: 'Create map', run: async () => { const done = progress('Creating the map…'); try { await layout({title: t.value.trim(), paper: p.value, land: o.value === 'l', scale: +s.value || getScale(), legend: lg.checked, fmt: f.value, dpi: +q.value}); } finally { done(); } }});
}
async function layout({title, paper, land, scale, legend, fmt, dpi}) {
  let [w, H] = PAPER[paper]; if (land) [w, H] = [H, w]; const mm = dpi / 25.4, M = 10, head = title ? 14 : 0, foot = 16, items = legend ? legendItems() : [], lw = items.length ? 58 : 0;
  const mw = w - 2 * M - lw, mh = H - 2 * M - head - foot, el = map.getTargetElement(), css = [Math.round(mw * 96 / 25.4), Math.round(mh * 96 / 25.4)], v = map.getView(), keep = {size: map.getSize(), res: v.getResolution(), c: v.getCenter(), pr: map.pixelRatio_};
  const cv = document.createElement('canvas'); cv.width = Math.round(w * mm); cv.height = Math.round(H * mm); const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
  document.body.classList.add('printing');
  try {
    map.pixelRatio_ = dpi / 96; map.setSize(css); v.setResolution(scaleToRes(scale)); v.setCenter(keep.c);
    await new Promise((ok, no) => { const k = setTimeout(() => { map.un('rendercomplete', f); ok(); toast('Some map images were slow, so parts of the background may be missing.'); }, 25000), f = () => { clearTimeout(k); ok(); }; map.once('rendercomplete', f); map.render(); });
    const X = M * mm, Y = (M + head) * mm; c.save(); c.beginPath(); c.rect(X, Y, mw * mm, mh * mm); c.clip();
    el.querySelectorAll('.ol-layer canvas, canvas.ol-layer').forEach(k => { if (!k.width) return; const op = k.parentNode.style.opacity || k.style.opacity; c.globalAlpha = op === '' ? 1 : +op; const m = k.style.transform.match(/^matrix\(([^)]*)\)$/), a = m ? m[1].split(',').map(Number) : [parseFloat(k.style.width) / k.width || 1, 0, 0, parseFloat(k.style.height) / k.height || 1, 0, 0], r = mw * mm / css[0]; c.setTransform(a[0] * r, a[1] * r, a[2] * r, a[3] * r, X + a[4] * r, Y + a[5] * r); c.drawImage(k, 0, 0); });
    c.restore();
  } finally { map.pixelRatio_ = keep.pr; map.setSize(keep.size); v.setResolution(keep.res); v.setCenter(keep.c); document.body.classList.remove('printing'); map.updateSize(); map.render(); }
  c.globalAlpha = 1; c.setTransform(mm, 0, 0, mm, 0, 0); c.strokeStyle = c.fillStyle = '#14213d'; c.lineWidth = .3; c.strokeRect(M, M + head, mw, mh);
  const font = (z, wt = 500) => { c.font = `${wt} ${z}px Archivo, sans-serif`; }, fit = (s, mx) => { if (c.measureText(s).width <= mx) return s; while (s && c.measureText(s + '…').width > mx) s = s.slice(0, -1); return s + '…'; };
  if (title) { font(7, 750); c.fillText(fit(title, w - 2 * M), M, M + 7.5); }
  const fy = M + head + mh; // scale bar
  const nice = [1, 2, 5].flatMap(a => [1, 10, 100, 1e3, 1e4, 1e5].map(b => a * b)).sort((a, b) => a - b).filter(x => x / scale * 1000 <= 60).pop() || 1, bl = nice / scale * 1000;
  for (let i = 0; i < 4; i++) { c.fillStyle = i % 2 ? '#fff' : '#14213d'; c.fillRect(M + bl / 4 * i, fy + 4, bl / 4, 1.8); } c.strokeRect(M, fy + 4, bl, 1.8); c.fillStyle = '#14213d'; font(3); c.fillText('0', M, fy + 9.5); c.textAlign = 'right'; c.fillText(nice >= 1000 ? nice / 1000 + ' km' : nice + ' m', M + bl, fy + 9.5); c.textAlign = 'left';
  font(3.4, 650); c.fillText(`Scale 1:${Math.round(scale).toLocaleString('en-US').replace(/,/g, ' ')}`, M + bl + 8, fy + 6); font(2.8); c.fillText(`${crsLabel(state.crs)}, ${new Date().toLocaleDateString('nl-NL')}`, M + bl + 8, fy + 10);
  const at = [...new Set([...document.querySelectorAll('.ol-attribution li')].map(x => x.textContent.trim()))].join(', '); c.fillStyle = '#46506a'; font(2.5); c.textAlign = 'right'; c.fillText(fit(at, w * .45), w - M - 12, fy + 10); c.textAlign = 'left';
  c.fillStyle = '#14213d'; const nx = w - M - 4; c.beginPath(); c.moveTo(nx, fy + 2); c.lineTo(nx + 3, fy + 10); c.lineTo(nx, fy + 8); c.lineTo(nx - 3, fy + 10); c.fill(); font(3.2, 750); c.textAlign = 'center'; c.fillText('N', nx, fy + 13.4); c.textAlign = 'left';
  if (lw) { let y = M + head + 4; const x = w - M - lw + 5; font(4.2, 750); c.fillText('Legend', x, y); y += 6; for (const i of items) { if (y > fy - 3) { font(2.8); c.fillText('…', x, y); break; } if (i.head) { font(3.2, 650); c.fillStyle = '#14213d'; c.fillText(fit(i.head, lw - 5), x, y); y += 5; continue; } sym(c, i, x, y); c.fillStyle = '#14213d'; font(3); c.fillText(fit(i.label, lw - 14), x + 9, y); y += 4.8; if (i.last) y += 1.5; } }
  const name = safe(title || 'map'); let blob;
  try { blob = await new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('empty')), fmt === 'pdf' ? 'image/jpeg' : 'image/png', .93)); } catch (e) { throw new Error('One of the web layers does not allow export. Hide that layer and try again.'); }
  if (fmt === 'png') return download(blob, name + '.png'); download(pdf(new Uint8Array(await blob.arrayBuffer()), cv.width, cv.height, w, H), name + '.pdf', 'application/pdf');
}
function legendItems() { const o = []; for (const l of state.layers) { if (!l.visible || l.kind !== 'vector' || l.geom === 'none') continue; if (l.style.mode === 'single') o.push({rec: l, color: l.style.color, label: l.name, last: true}); else { o.push({head: l.name}); const cs = l.style.classes.filter(c => !c.off); cs.forEach((c, i) => o.push({rec: l, color: c.color, label: c.label, last: i === cs.length - 1})); } } return o; }
function sym(c, {rec, color}, x, y) { const s = rec.style; c.save(); c.fillStyle = c.strokeStyle = color; if (rec.geom === 'line') { c.lineWidth = Math.min(s.lineWidth, 6) * .2645; c.beginPath(); c.moveTo(x, y - 1); c.lineTo(x + 7, y - 1); c.stroke(); } else { c.beginPath(); rec.geom === 'point' ? c.arc(x + 3.5, y - 1, 1.5, 0, 7) : c.rect(x, y - 2.8, 7, 3.6); c.globalAlpha = rec.geom === 'point' ? 1 : s.fill; c.fill(); c.globalAlpha = 1; if (s.width) { c.strokeStyle = s.stroke; c.lineWidth = .2; c.stroke(); } } c.restore(); }
/** One-page PDF around a JPEG, at the exact paper size. */
function pdf(jpg, pw, ph, wmm, hmm) {
  const k = 72 / 25.4, W = (wmm * k).toFixed(3), Hh = (hmm * k).toFixed(3), en = new TextEncoder(), parts = [], off = []; let n = 0; const put = x => { const b = typeof x === 'string' ? en.encode(x) : x; parts.push(b); n += b.length; }, obj = (i, s) => { off[i] = n; put(`${i} 0 obj\n${s}`); };
  put('%PDF-1.4\n'); obj(1, '<</Type/Catalog/Pages 2 0 R>>\nendobj\n'); obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n'); obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${Hh}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>\nendobj\n`);
  obj(4, `<</Type/XObject/Subtype/Image/Width ${pw}/Height ${ph}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>\nstream\n`); put(jpg); put('\nendstream\nendobj\n'); const s = `q ${W} 0 0 ${Hh} 0 0 cm /I Do Q`; obj(5, `<</Length ${s.length}>>\nstream\n${s}\nendstream\nendobj\n`);
  const x = n; put(`xref\n0 6\n0000000000 65535 f \n${off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`); return new Blob(parts);
}
