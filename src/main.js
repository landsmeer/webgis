import './noframe.js';
import {isPrivate, setPrivate} from './private.js';
import {map, state, on, emit, active, byId, bindView, getScale, scaleToRes, setProjectCRS, zoomExtent, transform, fmtCoord, RD, WM, LL, CRS_NAMES, crsLabel, ensureCRS, getProj, HOME} from './core.js';
import {$, h, btn, icon, menu, toast, guard, dialog, field, prompt1, closeMenu} from './ui.js';
import {openFiles} from './io.js';
import {BASEMAPS, OVERLAYS, FEATURES, addService, setBasemap, loadWFS, searchPlace} from './services.js';
import {renderLayers, closeSide, openStyle, serviceDialog, newLayerDialog, toolPanel, selectDialog, layerMenu} from './panels.js';
import {openTable, closeTable, tableOpen} from './table.js';
import {setTool, toggleEdit, undo, redo, canUndo, canRedo, clearMeasure, cancelDrawing, dropLastVertex, finishDrawing, deleteFeatures, highlight} from './tools.js';
import {clearSelections, zoomTo} from './vector.js';
import {publishMap, publishData, pickPublished, openPublished} from './publish.js';
import {validId} from './published.js';
import {TOOLS} from './geoproc.meta.js';
import {saveProject, newProject, printDialog, readAutosave, loadProject, startAutosave, forget, confirmBox} from './project.js';

const picker = $('#picker'); picker.onchange = guard(async () => { const f = [...picker.files]; picker.value = ''; if (f.length) await openFiles(f); });
const pick = () => picker.click();
const vec = () => { const l = active(); if (l?.kind === 'vector') return l; toast('Choose a vector layer in the Layers panel first.'); };

/* top bar */
const top = (id, items) => { const b = $(id); b.setAttribute('aria-haspopup', 'menu'); b.onclick = () => menu(b, items()); };
top('#m-project', () => [{label: 'New project', icon: 'file-plus', run: newProject}, {label: 'Open project or files', icon: 'folder-open', key: 'Ctrl O', run: pick}, {label: 'Save project to file', icon: 'save', key: 'Ctrl S', run: saveProject}, {label: 'Rename project', icon: 'pencil', run: async () => { const n = await prompt1('Rename project', 'Name', state.name, 'Rename'); if (n) { state.name = n; emit('name'); emit('dirty'); } }}, '-', {label: 'Print or export map', icon: 'printer', key: 'Ctrl P', run: printDialog}, {label: 'Coordinate system', icon: 'globe', hint: crsLabel(state.crs), run: crsDialog}, '-', {label: isPrivate ? 'Turn off private mode' : 'Private mode', icon: 'shield', hint: isPrivate ? 'Allows web maps and search again' : 'No contact with other servers, nothing kept', run: privateDialog}, {label: 'Privacy and security', icon: 'info', run: privacyDialog}, {label: 'Keyboard shortcuts', icon: 'keyboard', run: helpDialog}]);
const addItems = () => [{label: 'Open files', icon: 'folder-open', hint: 'Shapefile, GeoPackage, GeoJSON, KML, GPX, GML, CSV, GeoTIFF', run: pick}, {label: 'New empty layer', icon: 'plus', hint: 'Draw your own points, lines or polygons', run: newLayerDialog}, {label: 'Web service', icon: 'globe', hint: 'WMS, WMTS, WFS or XYZ address', run: () => serviceDialog()}, '-', {head: 'Dutch map layers (PDOK)'}, ...OVERLAYS.map(o => ({label: o.name, icon: 'layers', hint: o.hint, run: () => addService(o)})), '-', {head: 'Load features from the current view'}, ...FEATURES.map(o => ({label: o.name, icon: 'download', run: () => loadWFS(o)}))];
top('#m-add', addItems); top('#addbtn', addItems); $('#hintopen').onclick = pick;
top('#m-process', () => TOOLS.map(t => ({label: t.name, icon: 'wrench', hint: t.about, run: () => toolPanel(t.id)})));
top('#m-publish', () => [{label: 'Publish this map', icon: 'map', hint: 'Its own viewer page, for everyone', run: publishMap}, {label: 'Publish layer as data', icon: 'share-2', hint: 'A fixed address for QGIS and other maps', run: () => publishData(active())}, '-', {label: 'Open a published map', icon: 'folder-open', run: () => pickPublished('map')}, {label: 'Add published data', icon: 'plus', run: () => pickPublished('data')}, '-', {label: 'Maps, data and embed code', icon: 'code', hint: 'Lists, website widget and API', run: () => { open('share.html', '_blank', 'noopener'); }}]);
top('#m-base', () => { const cur = state.layers.find(l => l.basemap)?.def?.name; return [...BASEMAPS.map(b => ({label: b.name, icon: '', checked: cur === b.name, run: () => setBasemap(b)})), '-', {label: 'No background', icon: '', checked: !cur, run: () => setBasemap(null)}]; });

/* toolbar */
const TB = $('#tools'), tools = {}; const sep = () => h('span', {class: 'sep'}), T = (id, ic, label, key, f) => tools[id] = btn(ic, label, f || (() => setTool(id)), {title: key ? `${label} (${key})` : label});
const eb = {}; const E = (id, ic, l, key, f) => eb[id] = btn(ic, l, f, {title: key ? `${l} (${key})` : l});
TB.append(T('pan', 'hand', 'Pan the map', 'H'), T('zoom', 'zoom-in', 'Zoom to a rectangle', 'Z'), btn('scan', 'Zoom to all layers', zoomAll, {title: 'Zoom to all layers (F)'}), sep(), T('identify', 'info', 'Identify features', 'I'), T('select', 'square-dashed-mouse-pointer', 'Select features', 'S'), E('expr', 'square-function', 'Select by expression', '', () => { const l = vec(); l && selectDialog(l); }), E('clear', 'square-x', 'Clear selection', 'Esc', clearSelections), sep(),
  T('measure-line', 'ruler', 'Measure distance', 'M'), T('measure-area', 'ruler-dimension-line', 'Measure area', 'Shift M'), E('mclear', 'eraser', 'Clear measurements', '', () => { clearMeasure(); if (state.tool.startsWith('measure')) setTool('pan'); }), sep(), E('table', 'table-2', 'Attribute table', 'F6', () => tableOpen() ? closeTable() : (l => l && openTable(l))(vec())), E('style', 'palette', 'Style and labels', '', () => { const l = active(); l && l.geom !== 'none' ? openStyle(l) : toast('Choose a layer first.'); }), sep(),
  E('edit', 'pencil', 'Edit layer', 'E', () => toggleEdit(active())), h('span', {id: 'editgrp'}, T('draw-point', 'map-pin-plus', 'Draw point'), T('draw-line', 'spline', 'Draw line'), T('draw-polygon', 'pentagon', 'Draw polygon'), T('modify', 'move', 'Move vertices', 'V'), E('del', 'trash-2', 'Delete selected features', 'Del', delSel)), E('undo', 'undo-2', 'Undo', 'Ctrl Z', undo), E('redo', 'redo-2', 'Redo', 'Ctrl Y', redo));
function delSel() { const l = byId(state.editing); if (!l) return; l.sel.size ? deleteFeatures(l, l.sel) : toast('Select the features to delete first.'); }
function zoomAll() { const e = [Infinity, Infinity, -Infinity, -Infinity]; state.layers.forEach(l => { if (l.kind === 'vector' && l.visible && l.src.getFeatures().some(f => f.getGeometry())) { const x = l.src.getExtent(); e[0] = Math.min(e[0], x[0]); e[1] = Math.min(e[1], x[1]); e[2] = Math.max(e[2], x[2]); e[3] = Math.max(e[3], x[3]); } }); isFinite(e[0]) ? zoomExtent(e) : zoomExtent(HOME, RD); }
const HINT = {pan: '', zoom: 'Drag a rectangle to zoom in', identify: 'Click on the map to see attributes', select: 'Click or drag a rectangle. Hold Shift to add', 'measure-line': 'Click to add points, double-click to finish', 'measure-area': 'Click to add corners, double-click to finish', 'draw-point': 'Click to place a point', 'draw-line': 'Click to add points, double-click to finish. Backspace removes the last point', 'draw-polygon': 'Click to add corners, double-click to finish. Backspace removes the last corner', modify: 'Drag a vertex or edge to move it. Alt-click removes a vertex'};
function syncTools() {
  for (const [k, b] of Object.entries(tools)) b.setAttribute('aria-pressed', String(state.tool === k)); const l = byId(state.editing); $('#editgrp').hidden = !l; eb.edit.setAttribute('aria-pressed', String(!!l)); $('#hint').textContent = HINT[state.tool] || '';
  if (l) for (const k of ['point', 'line', 'polygon']) tools['draw-' + k].hidden = l.geom !== 'mixed' && l.geom !== k; eb.undo.disabled = !canUndo(); eb.redo.disabled = !canRedo(); eb.table.setAttribute('aria-pressed', String(tableOpen())); eb.clear.disabled = !state.layers.some(x => x.sel?.size);
  $('#editbar').hidden = !l; if (l) $('#editbar span').textContent = `Editing ${l.name}`;
}
$('#editbar button').onclick = () => toggleEdit(); on('tool editing history layers selection resize active', syncTools);
on('layers data', renderLayers); on('name', () => { $('#pname').textContent = state.name; document.title = `${state.name} – WebGIS`; });
on('selection', () => { const n = state.layers.reduce((s, l) => s + (l.sel?.size || 0), 0); $('#seln').textContent = n ? `${n} selected` : ''; }); on('saved', m => { $('#saved').textContent = m; });
$('#sideclose').onclick = closeSide; $('#layertoggle').onclick = () => { document.body.classList.toggle('nolayers'); emit('resize'); };

/* map frame with coordinate ticks */
const fr = $('#frame');
function drawFrame() {
  const box = $('#mapwrap'), w = box.clientWidth, hh = box.clientHeight, r = devicePixelRatio || 1, B = 20; if (fr.width !== w * r || fr.height !== hh * r) { fr.width = w * r; fr.height = hh * r; }
  const c = fr.getContext('2d'), v = map.getView(), res = v.getResolution(), ct = v.getCenter(); c.setTransform(r, 0, 0, r, 0, 0); c.clearRect(0, 0, w, hh); if (!res || !ct) return;
  const mw = w - B, mh = hh - B, deg = state.crs !== RD && getProj(state.crs).getUnits() === 'degrees' || state.crs === WM, x0 = ct[0] - mw / 2 * res, y1 = ct[1] + mh / 2 * res;
  const inv = state.crs === WM ? p => transform(p, WM, LL) : p => p, fwd = state.crs === WM ? p => transform(p, LL, WM) : p => p, a = inv([x0, y1 - mh * res]), b = inv([x0 + mw * res, y1]), per = (b[0] - a[0]) / mw;
  const raw = per * 110, p10 = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(k => k * p10).find(s => s >= raw), sub = step / 5, dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)), lab = v => deg ? v.toFixed(dec) + '°' : v.toFixed(dec).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, B); c.fillRect(0, 0, B, hh); c.strokeStyle = '#14213d'; c.fillStyle = '#14213d'; c.lineWidth = 1; c.font = '500 10.5px Archivo, sans-serif'; c.beginPath(); c.moveTo(B - .5, hh); c.lineTo(B - .5, B - .5); c.lineTo(w, B - .5);
  for (let i = Math.ceil(a[0] / sub), n = 0; i * sub <= b[0] && n < 400; i++, n++) { const x = Math.round(B + (fwd([i * sub, a[1]])[0] - x0) / res) + .5, M = i % 5 === 0; if (x < B) continue; c.moveTo(x, B); c.lineTo(x, B - (M ? 8 : 4)); if (M && x > B + 26) { c.textAlign = 'right'; c.fillText(lab(i * sub), x - 3, 11); } }
  for (let i = Math.ceil(a[1] / sub), n = 0; i * sub <= b[1] && n < 400; i++, n++) { const y = Math.round(B + (y1 - fwd([a[0], i * sub])[1]) / res) + .5, M = i % 5 === 0; if (y < B) continue; c.moveTo(B, y); c.lineTo(B - (M ? 8 : 4), y); if (M && y > B + 26) { c.save(); c.translate(11, y - 3); c.rotate(-Math.PI / 2); c.textAlign = 'left'; c.fillText(lab(i * sub), 0, 0); c.restore(); } }
  c.stroke();
}
map.on('postrender', () => { if (!document.body.classList.contains('printing')) drawFrame(); });

/* status bar */
let show = 0, last = null; const cset = () => [...new Set([state.crs, RD, LL])], paint = () => { const c = cset()[show % cset().length]; $('#coord').textContent = last ? fmtCoord(c === state.crs ? last : transform(last, state.crs, c), c) : ''; $('#coordcrs').textContent = CRS_NAMES[c] || c; };
map.on('pointermove', e => { last = e.coordinate; paint(); if (!e.dragging && /pan|identify|select/.test(state.tool)) $('#map').classList.toggle('hot', map.hasFeatureAtPixel(e.pixel, {hitTolerance: 3, layerFilter: l => !!l.get('rec')})); });
$('#coordbtn').onclick = () => { show++; paint(); }; const sc = $('#scale'), syncScale = () => { if (document.activeElement !== sc) sc.value = '1:' + Math.round(getScale()).toLocaleString('en-US').replace(/,/g, ' '); };
on('scale', syncScale); map.on('moveend', () => { syncScale(); emit('view'); }); sc.onfocus = () => sc.select(); sc.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') sc.blur(); }; sc.onchange = () => { const n = +sc.value.replace(/^\s*1\s*:/, '').replace(/[^\d]/g, ''); if (n >= 10) map.getView().setResolution(scaleToRes(n)); setTimeout(syncScale); };
$('#zin').onclick = () => map.getView().animate({zoom: map.getView().getZoom() + 1, duration: 180}); $('#zout').onclick = () => map.getView().animate({zoom: map.getView().getZoom() - 1, duration: 180});
on('crs', () => { $('#crsbtn').textContent = crsLabel(state.crs); show = 0; paint(); }); $('#crsbtn').onclick = guard(crsDialog);
async function crsDialog() {
  const o = [[RD, 'RD New', 'Best for the Netherlands'], [WM, 'Web Mercator', 'Best for the rest of the world'], ['EPSG:25831', 'ETRS89 / UTM 31N', 'Western Europe'], ['EPSG:25832', 'ETRS89 / UTM 32N', 'Central Europe']], c = h('input', {type: 'text', inputmode: 'numeric', placeholder: 'for example 32636'}); let d = o.some(x => x[0] === state.crs) ? state.crs : ''; if (!d) c.value = state.crs.split(':')[1] || '';
  await dialog('Coordinate system of the map', [h('div', {class: 'radios'}, o.map(([v, n, t]) => h('label', {}, h('input', {type: 'radio', name: 'crs', value: v, checked: d === v, onchange: () => { d = v; c.value = ''; }}), h('span', {}, h('b', {}, n), h('small', {}, `${v}. ${t}`))))), field('Another EPSG code', c, 'Unknown codes are looked up at epsg.io.')], {ok: 'Use this system', run: async () => { const code = c.value.trim() ? 'EPSG:' + c.value.trim().replace(/\D/g, '') : d; if (!code) throw new Error('Choose a coordinate system.'); setProjectCRS(await ensureCRS(code)); }});
}
async function privateDialog() {
  const busy = state.layers.some(l => !l.basemap);
  if (isPrivate) { if (!await confirmBox('Turn off private mode', `Web maps and place search will work again, and the project will be kept in this browser.${busy ? ' The page reloads and the current layers are closed. Export or save them first.' : ''}`, 'Turn off private mode')) return; } else if (!await confirmBox('Turn on private mode', `The browser then blocks all contact with other servers, so there is no background map, web layer or place search. The project is not kept: closing the page clears it.${busy ? ' The page reloads and the current layers are closed. Export or save them first.' : ''}`, 'Turn on private mode')) return;
  await forget(); setPrivate(!isPrivate); location.reload();
}
const privacyDialog = () => dialog('Privacy and security', [h('p', {}, 'Files you open are read in this browser and are not uploaded.'), h('p', {}, isPrivate ? 'Private mode is on. The browser blocks contact with other servers and the project is not kept.' : 'The project is kept in this browser, without encryption, for 7 days after your last change. On a shared computer, choose Project > New project when you finish, or use private mode.'), h('p', {}, 'Outside private mode, background maps, web layers and place search send the map area or search text, and your IP address, to the service concerned, such as PDOK. Unknown EPSG codes are looked up at epsg.io.'), h('p', {}, 'The site itself is hosted by GitHub, which logs the IP address of visitors.'), h('p', {}, 'This site has no login or access log. Do not use it for confidential or personal data without approval from your organisation.')]);
const helpDialog = () => dialog('Keyboard shortcuts', [h('table', {class: 'keys'}, h('tbody', {}, [['H', 'Pan'], ['Z', 'Zoom to rectangle'], ['F', 'Zoom to all layers'], ['I', 'Identify'], ['S', 'Select'], ['M', 'Measure distance'], ['Shift M', 'Measure area'], ['E', 'Start or stop editing'], ['V', 'Move vertices'], ['Backspace', 'Remove the last point while drawing'], ['Enter', 'Finish drawing'], ['Delete', 'Delete selected features while editing'], ['Ctrl Z, Ctrl Y', 'Undo, redo'], ['F6', 'Attribute table'], ['Ctrl K', 'Search for a place'], ['Esc', 'Cancel, then clear selection']].map(([k, t]) => h('tr', {}, h('th', {}, h('kbd', {}, k)), h('td', {}, t)))))]);
addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return; const typing = e.target.closest?.('input:not([type=checkbox]):not([type=range]),textarea,select'), k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 'k') { e.preventDefault(); $('#q').focus(); } else if (mod && k === 's') { e.preventDefault(); saveProject(); } else if (mod && k === 'o') { e.preventDefault(); pick(); } else if (mod && k === 'p') { e.preventDefault(); printDialog(); } else if (e.key === 'F6') { e.preventDefault(); eb.table.click(); } else if (typing) return;
  else if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (mod && k === 'y') { e.preventDefault(); redo(); } else if (mod || e.altKey) return; else if (e.key === 'Escape') { if (!cancelDrawing()) state.tool !== 'pan' && !state.editing ? setTool('pan') : clearSelections(); highlight(null); } else if (e.key === 'Backspace') { if (dropLastVertex()) e.preventDefault(); } else if (e.key === 'Enter' && /draw|measure/.test(state.tool) && !e.target.closest('button')) finishDrawing(); else if (e.key === 'Delete') delSel(); else if (k === 'm') setTool(e.shiftKey ? 'measure-area' : 'measure-line'); else if (k === 'f') zoomAll(); else if (k === 'e') toggleEdit(active()); else if (k === 'v' && state.editing) setTool('modify'); else { const t = {h: 'pan', z: 'zoom', i: 'identify', s: 'select'}[k]; if (t) setTool(t); }
});

/* place search */
const q = $('#q'), res = $('#qres'); let qt, qn = 0; const hideQ = () => { res.hidden = true; q.setAttribute('aria-expanded', 'false'); };
const go = r => { hideQ(); q.value = r.name; const c = transform(r.c, r.crs || LL, state.crs); map.getView().animate({center: c, resolution: scaleToRes(r.scale || 1000), duration: 300}); import('ol/geom/Point.js').then(({default: P}) => { highlight(new P(c)); }); };
q.oninput = () => { clearTimeout(qt); const s = q.value.trim(); if (s.length < 3) { if (!s) highlight(null); return hideQ(); } qt = setTimeout(async () => { const n = ++qn; let L; try { L = await searchPlace(s); } catch (e) { if (n === qn) { res.replaceChildren(h('p', {class: 'mut'}, isPrivate ? e.message : 'Search is not available right now.')); res.hidden = false; } return; } if (n !== qn) return; res.replaceChildren(...(L.length ? L.map(r => h('button', {type: 'button', role: 'option', onclick: () => go(r)}, h('span', {}, r.name), h('small', {}, r.type))) : [h('p', {class: 'mut'}, 'Nothing found. Try a Dutch address, town or “x, y” in RD.')])); res.hidden = false; q.setAttribute('aria-expanded', 'true'); }, 260); };
q.onkeydown = e => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); const b = res.querySelector('button'); b && (e.key === 'Enter' ? b.click() : b.focus()); } if (e.key === 'Escape') { hideQ(); q.blur(); } }; res.onkeydown = e => { const s = e.key === 'ArrowDown' ? 'nextElementSibling' : e.key === 'ArrowUp' ? 'previousElementSibling' : null; if (s) { e.preventDefault(); (document.activeElement[s] || q).focus(); } if (e.key === 'Escape') { hideQ(); q.focus(); } }; addEventListener('pointerdown', e => { if (!e.target.closest('#search')) hideQ(); });

/* drop files anywhere */
let depth = 0; const isF = e => e.dataTransfer?.types?.includes('Files'); addEventListener('dragenter', e => { if (isF(e)) { depth++; document.body.classList.add('dropping'); } }); addEventListener('dragleave', e => { if (isF(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dropping'); } }); addEventListener('dragover', e => { if (isF(e)) e.preventDefault(); }); addEventListener('drop', guard(async e => { if (!isF(e)) return; e.preventDefault(); depth = 0; document.body.classList.remove('dropping'); await openFiles([...e.dataTransfer.files]); }));

/* start */
map.setTarget('map'); bindView(); new ResizeObserver(() => { map.updateSize(); drawFrame(); }).observe($('#mapwrap')); setTool('pan'); emit('crs'); document.fonts?.ready.then(() => map.render());
if (innerWidth < 760) document.body.classList.add('nolayers');
(async () => {
  $('#privchip').hidden = !isPrivate; $('#privchip').onclick = guard(privateDialog);
  const old = isPrivate ? null : await readAutosave();
  if (old?.layers?.length) await loadProject(old).catch(e => console.error(e)); if (!state.layers.length && !isPrivate) await addService(BASEMAPS[0], {basemap: true, opts: {activate: false}});
  emit('layers'); emit('active'); emit('name'); if (!isPrivate) startAutosave(); const op = new URLSearchParams(location.search).get('open'); if (validId(op)) { history.replaceState(null, '', location.pathname); await openPublished(op).catch(e => toast(e.message, 'error')); } on('view', () => state.layers.some(l => !l.basemap) && emit('dirty')); window.webgis = {map, state};
})();
