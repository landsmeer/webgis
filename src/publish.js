import {h, dialog, field, select, toast, confirmBox} from './ui.js';
import {state, map, LL, getProj, removeLayer} from './core.js';
import {addVector, ordered, shown} from './vector.js';
import {toGeoJSON, download} from './io.js';
import {loadProject, safeStyle} from './project.js';
import {slug, validId, uploadUrl, viewerUrl, fileUrl, list, load, pretty} from './published.js';
import {publishFile} from './github.js';
import {scan} from './scan.js';
import {isPrivate} from './private.js';
import GeoJSON from 'ol/format/GeoJSON.js';

const MAXB = 25e6;
const chk = (label, checked, attrs = {}) => { const c = h('input', {type: 'checkbox', checked, ...attrs}); const l = h('label', {class: 'chk'}, c, label); l.box = c; return l; };
/** Pick the fields that go public. Nothing is ticked by default, except what the style needs. */
const MEM = 'webgis-fields-', remembered = id => { try { return new Set(JSON.parse(localStorage.getItem(MEM + id)) || []); } catch (e) { return new Set(); } };
function fieldPicker(l, all, before = new Set()) {
  const fs = shown(l), risk = new Map(l.fields.map(f => [f.name, scan(fs, f)]));
  const need = new Set([l.style.mode !== 'single' && l.style.field, l.style.label.on && l.style.label.field].filter(Boolean)), items = l.fields.map(f => { const w = risk.get(f.name), c = chk(h('span', {}, f.name + (need.has(f.name) ? ' (used by the style)' : ''), w.length ? h('b', {class: 'risk'}, w.join(', ')) : null), all || need.has(f.name) || (before.has(f.name) && !w.length), {disabled: need.has(f.name)}); c.f = f; return c; });
  const el = h('details', {class: 'pick'}, h('summary', {}, 'Fields that become public'), h('button', {type: 'button', onclick: () => { const on = items.some(i => !i.box.checked && !risk.get(i.f.name).length); items.forEach(i => { if (!i.box.disabled) i.box.checked = on && !risk.get(i.f.name).length; }); }}, 'All or none'), items);
  return {el, risky: () => items.filter(i => i.box.checked && risk.get(i.f.name).length).map(i => `${i.f.name} ${risk.get(i.f.name).join(', ')}`), get: () => l.fields.filter((f, i) => items[i].box.checked)};
}
const consent = () => chk('I checked that everyone may see this information', false);
const needConsent = c => { if (!c.box.checked) throw new Error('Confirm that the information may be public.'); };
const strip = (fc, keep) => { fc.features.forEach(f => { const p = f.properties || {}; f.properties = Object.fromEntries(keep.map(k => [k.name, p[k.name] ?? null])); }); return fc; };
/** The style without traces of fields or values that are not published. */
function publicStyle(l, fs) {
  const s = JSON.parse(JSON.stringify(l.style)); if (!s.label.on) s.label.field = '';
  if (s.mode === 'single') { s.field = ''; s.classes = []; } else if (s.mode === 'cat') { const have = new Set(fs.map(f => String(f.get(s.field)))); s.classes = s.classes.filter(c => c.other || have.has(c.value)).map(({n, ...c}) => c); }
  return s;
}
const checkId = i => { if (!validId(i.value)) throw new Error('Use small letters, digits and hyphens for the web name.'); return i.value; };
function save(kind, id, obj) { const s = JSON.stringify(obj), b = new Blob([s]); if (b.size > MAXB) throw new Error(`This is ${Math.round(b.size / 1e6)} MB. GitHub accepts files up to 25 MB, so publish fewer features or simplify them first.`); return {id, text: s}; }
/** Fields that look personal need a second, separate yes. */
const riskOk = list => !list.length || confirmBox('Possible personal data', `The check found: ${list.join('; ')}. Everyone will be able to download this. Publish it anyway?`, 'Publish anyway');
async function deliver(kind, {id, text}) {
  const file = id + (kind === 'map' ? '.json' : '.geojson'), url = viewerUrl(id), raw = fileUrl('data', id), r = isPrivate ? 'manual' : await publishFile(kind, id, text);
  if (!r) return toast('Nothing was published.'); if (r === 'manual') { download(new Blob([text]), file); return step2(kind, id); }
  const cp = h('button', {type: 'button', onclick: () => navigator.clipboard.writeText(url).then(() => { cp.textContent = 'Copied'; })}, 'Copy address'), cr = h('button', {type: 'button', onclick: () => navigator.clipboard.writeText(raw).then(() => { cr.textContent = 'Copied'; })}, 'Copy data address for QGIS');
  return dialog(r.online ? 'Published' : 'Uploaded', [h('p', {}, r.online ? 'It is online at this address:' : 'The upload worked, but GitHub is slow today. It should appear at this address soon:'), h('input', {type: 'text', readonly: true, value: url, 'aria-label': 'Web address', onfocus: e => e.target.select()}), h('div', {class: 'acts'}, h('a', {class: 'btnlink', href: url, target: '_blank', rel: 'noopener'}, 'Open the map'), cp, kind === 'data' ? cr : null), h('p', {class: 'mut'}, kind === 'map' ? 'For website code, choose Publish > Maps, data and embed code.' : 'The data address is for QGIS (Add vector layer, protocol HTTP) and other programs. In a browser it only shows code.')], {wide: true});
}
function step2(kind, id) {
  const url = viewerUrl(id), file = id + (kind === 'map' ? '.json' : '.geojson');
  return dialog('Put the file online', [h('ol', {class: 'steps'}, h('li', {}, `The file ${file} is now in your downloads. If your browser changed the name, for example to “${id} (1)”, change it back.`), h('li', {}, 'Open the upload page, drag the file onto it and choose Commit changes.'), h('li', {}, 'After a minute or two it is online at this address:')), h('a', {class: 'btnlink', href: uploadUrl(kind), target: '_blank', rel: 'noopener'}, 'Open the upload page'), h('input', {type: 'text', readonly: true, value: url, 'aria-label': 'Web address', onfocus: e => e.target.select()}), h('p', {class: 'mut'}, kind === 'map' ? 'To put the map on a website, choose Publish > Maps, data and embed code.' : `For QGIS (Add vector layer, protocol HTTP), use ${fileUrl('data', id)}`)], {wide: true});
}
export async function publishMap() {
  const ls = state.layers; if (!ls.length) return toast('Add a layer first.');
  const t = h('input', {type: 'text', value: state.name === 'Untitled project' ? '' : state.name, oninput: () => { if (!touched) n.value = slug(t.value); }}), n = h('input', {type: 'text', value: slug(t.value), oninput: () => { touched = true; }}), d = h('textarea', {rows: 2}), lang = select([['nl', 'Nederlands'], ['en', 'English']], 'nl'); let touched = false, risks = [];
  const opt = {search: chk('Place search', true), legend: chk('Layer list and legend', true), popup: chk('Show information when a feature is clicked', true), measure: chk('Measure distance', false)}, ok = consent();
  const rows = ls.map(l => {
    if (l.kind === 'raster') return {l, skip: true, el: h('li', {}, h('span', {class: 'mut'}, `${l.name}: a GeoTIFF cannot be published`))};
    const c = chk(l.name, l.visible), linkable = l.dataId && !l.dataDirty, link = linkable ? chk('Stay linked to the published data, so the map follows updates', true) : null, p = l.kind === 'vector' ? fieldPicker(l, linkable) : null;
    return {l, c, link, p, el: h('li', {}, c, link, p?.el)};
  });
  const res = await dialog('Publish this map', [h('p', {class: 'warn'}, 'A published map and the data in it can be seen and downloaded by everyone.'), h('div', {class: 'two'}, field('Title', t), field('Web name', n, 'Part of the web address')), field('Description (optional)', d), h('div', {}, h('h3', {}, 'Layers'), h('ul', {class: 'publist'}, rows.map(r => r.el))), h('div', {}, h('h3', {}, 'Viewer'), Object.values(opt)), field('Language of the viewer', lang), ok], {ok: 'Publish map', wide: true, run: () => {
    if (!t.value.trim()) throw new Error('Enter a title.'); const id = checkId(n), use = rows.filter(r => !r.skip && r.c.box.checked); if (!use.length) throw new Error('Choose at least one layer.'); needConsent(ok);
    const v = map.getView(), gj = new GeoJSON(), dec = getProj(state.crs).getUnits() === 'degrees' ? 8 : 3;
    risks = use.flatMap(r => r.p?.risky() || []); return save('map', id, {webgis: 1, name: t.value.trim(), description: d.value.trim(), lang: lang.value, tools: Object.fromEntries(Object.entries(opt).map(([k, c]) => [k, c.box.checked])), crs: state.crs, center: v.getCenter(), resolution: v.getResolution(), extent: v.calculateExtent(map.getSize()), layers: use.map(({l, link, p}) => {
      const o = {kind: l.kind, name: l.name, visible: true, opacity: l.opacity, basemap: !!l.basemap, def: l.def}; if (l.kind !== 'vector') return o;
      const fields = p.get(), linked = link?.box.checked;
      // filtered-out features are left out of the file altogether, they are not just hidden
      return {...o, geom: l.geom, fields, style: publicStyle(l, shown(l)), srcCRS: l.srcCRS, ...(linked ? {dataId: l.dataId, filter: l.filter} : {filter: '', data: strip(gj.writeFeaturesObject(shown(l), {decimals: dec}), fields)})};
    })});
  }});
  if (res && await riskOk(risks)) await deliver('map', res);
}
export async function publishData(l) {
  if (l?.kind !== 'vector' || l.geom === 'none') return toast('Choose a vector layer in the Layers panel first.');
  const n = h('input', {type: 'text', value: l.dataId || slug(l.name)}), p = fieldPicker(l, false, remembered(n.value)), ok = consent(); p.el.open = true; const fs = shown(l);
  const res = await dialog(`Publish data, ${l.name}`, [h('p', {class: 'warn'}, 'Published data can be seen and downloaded by everyone.'), field('Web name', n, 'Use the same name again to update data that is already online.'), h('p', {}, `${fs.length} features${l.filter ? ', only those that match the filter' : ''}, as GeoJSON in WGS 84.`), p.el, ok], {ok: 'Publish data', wide: true, run: () => { const id = checkId(n); needConsent(ok); if (!fs.length) throw new Error('This layer has no features.'); return save('data', id, {...strip(toGeoJSON(l, fs, LL), p.get()), webgis: {name: l.name, style: publicStyle(l, fs)}}); }});
  if (res && await riskOk(p.risky())) { try { localStorage.setItem(MEM + res.id, JSON.stringify(p.get().map(f => f.name))); } catch (e) { /* only a convenience */ } await deliver('data', res); }
}
export async function pickPublished(kind) {
  const box = h('div', {class: 'found'}, h('p', {class: 'mut'}, 'Reading the list…')), body = [box], title = kind === 'map' ? 'Open a published map' : 'Add published data', p = dialog(title, body, {wide: true, cancel: 'Close'});
  try { const ls = await list(kind); box.replaceChildren(ls.length ? h('ul', {}, ls.map(f => h('li', {}, h('span', {}, pretty(f.id), h('small', {}, `${f.id}, ${Math.max(1, Math.round(f.size / 1000))} kB`)), h('button', {type: 'button', onclick: async e => { const b = e.currentTarget; b.disabled = true; try { if (kind === 'data') { await addPublished(f.id); b.textContent = 'Added'; } else { box.dlg.close(); await openPublished(f.id); } } catch (x) { toast(x.message, 'error'); } b.disabled = false; }}, kind === 'map' ? 'Open' : 'Add')))) : h('p', {}, kind === 'map' ? 'No maps have been published yet. Choose Publish > Publish this map.' : 'No data has been published yet. Choose Publish > Publish layer as data.')); } catch (e) { box.replaceChildren(h('p', {class: 'err'}, e.message)); }
  return p;
}
export async function addPublished(id) { const fc = await load('data', id); return addVector(fc.webgis?.name ? String(fc.webgis.name) : pretty(id), new GeoJSON().readFeatures(fc), {crs: LL, extra: {dataId: id}, style: fc.webgis?.style ? safeStyle(fc.webgis.style) : undefined}); }
export async function openPublished(id) {
  const o = await load('map', id);
  if (state.layers.some(l => !l.basemap) && !await confirmBox('Open published map', 'This replaces the current project. Save it to a file first if you want to keep it.', 'Open map')) return;
  await loadProject(o); toast('This is a copy. Publish it again under the same web name to update the online map.');
}
