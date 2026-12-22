import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import {map, state, addLayer, emit, getScale, setProjectCRS, transformExtent, ensureCRS, RD, WM, LL, zoomExtent} from './core.js';
import {newStyle, makeStyleFn, classify} from './style.js';
import {compile} from './expr.js';
import {toast} from './ui.js';

const fam = t => /Point/.test(t) ? 'point' : /Line/.test(t) ? 'line' : /Polygon/.test(t) ? 'polygon' : 'mixed';
export function geomFamily(feats) { const s = new Set(); for (const f of feats) { const g = f.getGeometry(); if (g) s.add(fam(g.getType())); } return s.size === 1 ? [...s][0] : s.size ? 'mixed' : 'mixed'; }
export function inferFields(feats) {
  const m = new Map();
  for (const f of feats) for (const [k, v] of Object.entries(f.getProperties())) {
    if (k === 'geometry' || k === '__fid') continue;
    const t = v === null || v === undefined || v === '' ? null : typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'real') : typeof v === 'boolean' ? 'bool' : 'text', o = m.get(k);
    m.set(k, !o ? t : !t || t === o ? o : (t === 'int' || t === 'real') && (o === 'int' || o === 'real') ? 'real' : 'text');
  }
  return [...m].map(([name, t]) => ({name, type: t || 'text'}));
}
/** Create a vector layer. Features must be in `crs`; they are moved to the project CRS. */
export async function addVector(name, feats, {crs = LL, geom, fields, style, zoom = true, extra = {}, quiet, opts} = {}) {
  crs = await ensureCRS(crs) || LL;
  let skipped = 0;
  feats = feats.filter(f => { const g = f.getGeometry(); const ok = !g || g.getExtent().every(isFinite) || g.getType() === 'GeometryCollection'; if (!ok) skipped++; return ok; });
  // data far outside the Netherlands cannot be shown in RD
  if (state.crs === RD && feats.length) {
    const tmp = new VectorSource({features: feats.filter(f => f.getGeometry())}), e = tmp.getExtent();
    if (e && e.every(isFinite)) { const ll = transformExtent(e, crs, LL); if (ll[0] < -2 || ll[2] > 13 || ll[1] < 47 || ll[3] > 57) { setProjectCRS(WM); toast('This data lies outside the Netherlands, so the map switched to Web Mercator.'); } }
  }
  if (crs !== state.crs) feats.forEach(f => f.getGeometry()?.transform(crs, state.crs));
  feats.forEach((f, i) => { const p = f.getProperties(); for (const [k, v] of Object.entries(p)) if (k !== 'geometry' && v !== null && typeof v === 'object') f.set(k, v instanceof Date ? v.toISOString().slice(0, 10) : JSON.stringify(v), true); f.set('__fid', i + 1, true); });
  const src = new VectorSource({features: feats, wrapX: false});
  const rec = {kind: 'vector', name, src, srcCRS: crs, geom: geom || geomFamily(feats), fields: fields || inferFields(feats), style: style || newStyle(), sel: new Set(), nextFid: feats.length + 1, filter: '', ...extra};
  if (rec.geom === 'polygon' && !style) rec.style.width = feats.length > 5000 ? .5 : 1;
  rec.ol = new VectorLayer({source: src, declutter: true, updateWhileInteracting: feats.length < 3000, updateWhileAnimating: feats.length < 3000});
  rec.ol.set('rec', rec);
  setFilter(rec, rec.filter, true);
  restyle(rec, true);
  addLayer(rec, opts);
  if (zoom && feats.length) zoomExtent(src.getExtent());
  if (skipped) toast(`${skipped} features with invalid coordinates were left out.`);
  return rec;
}
export function restyle(rec, quiet) { rec.ol.setStyle(makeStyleFn(rec, getScale)); if (!quiet) { emit('layers'); emit('dirty'); } }
export function reclass(rec) { classify(rec); restyle(rec); }
export const refresh = rec => { rec.src.changed(); };
export function setFilter(rec, text, quiet) { rec.filterFn = text ? compile(text, rec.fields.map(f => f.name)) : null; rec.filter = text; rec.ol.changed(); if (!quiet) { emit('layers'); emit('data', rec); emit('dirty'); } }
/** All features in their original order (the spatial index returns them shuffled). */
export const ordered = rec => rec.src.getFeatures().sort((a, b) => a.get('__fid') - b.get('__fid'));
export const shown = rec => { const f = ordered(rec); return rec.filterFn ? f.filter(rec.filterFn) : f; };
export function setSelection(rec, feats, mode = 'set') {
  if (mode === 'set') rec.sel = new Set(feats); else for (const f of feats) mode === 'toggle' && rec.sel.has(f) ? rec.sel.delete(f) : rec.sel.add(f);
  rec.ol.changed(); emit('selection', rec);
}
export function clearSelections() { state.layers.forEach(l => { if (l.kind === 'vector' && l.sel.size) setSelection(l, []); }); }
export function zoomTo(feats) { const s = new VectorSource({features: feats.filter(f => f.getGeometry())}); const e = s.getExtent(); s.clear(true); zoomExtent(e); }
