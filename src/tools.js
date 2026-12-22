import {Draw, Modify, Snap, DragBox} from 'ol/interaction.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Collection from 'ol/Collection.js';
import Feature from 'ol/Feature.js';
import {fromExtent} from 'ol/geom/Polygon.js';
import MultiPoint from 'ol/geom/MultiPoint.js';
import {Style, Stroke, Fill, Circle, Text} from 'ol/style.js';
import {always, primaryAction} from 'ol/events/condition.js';
import {map, state, on, emit, active, byId, measure, fmtLen, fmtArea} from './core.js';
import {setSelection, clearSelections, restyle, shown} from './vector.js';
import {toast} from './ui.js';

const overlay = new VectorLayer({zIndex: 9000, source: new VectorSource({wrapX: false}), style: (f) => {
  const g = f.getGeometry(), m = measure(g), line = /Line/.test(g.getType()), txt = f.get('flash') ? '' : line ? fmtLen(m.length) : `${fmtArea(m.area)}\n${fmtLen(m.perimeter)}`;
  return [new Style({stroke: new Stroke({color: '#fff', width: 5}), fill: new Fill({color: 'rgba(200,57,43,.12)'})}), new Style({stroke: new Stroke({color: '#c8392b', width: 2.5}), geometry: g}), ...(txt ? [new Style({geometry: line ? endPoint(g) : g, text: new Text({text: txt, font: '600 13px Archivo, sans-serif', fill: new Fill({color: '#14213d'}), backgroundFill: new Fill({color: '#fff'}), padding: [4, 6, 3, 6], offsetY: line ? -18 : 0, overflow: true})})] : [])];
}});
import Point from 'ol/geom/Point.js';
const endPoint = g => new Point(g.getLastCoordinate());
map.addLayer(overlay);
const flashLayer = new VectorLayer({zIndex: 8999, source: new VectorSource({wrapX: false}), style: new Style({stroke: new Stroke({color: '#c8392b', width: 3}), fill: new Fill({color: 'rgba(200,57,43,.18)'}), image: new Circle({radius: 10, stroke: new Stroke({color: '#c8392b', width: 3}), fill: new Fill({color: 'rgba(200,57,43,.15)'})})})});
map.addLayer(flashLayer);
export const highlight = g => { flashLayer.getSource().clear(); if (g) flashLayer.getSource().addFeature(new Feature(g.clone())); };
export const clearMeasure = () => overlay.getSource().clear();
on('crs', () => { clearMeasure(); highlight(null); });

/* ---- undo ---- */
const past = [], future = [];
export const canUndo = () => past.length, canRedo = () => future.length;
export function commit(op) { op.rec.dataDirty = true; past.push(op); if (past.length > 200) past.shift(); future.length = 0; after(op); }
function after(op) { emit('data', op.rec); emit('history'); emit('dirty'); }
export function undo() { const o = past.pop(); if (o) { o.undo(); future.push(o); after(o); } }
export function redo() { const o = future.pop(); if (o) { o.redo(); past.push(o); after(o); } }
on('crs', () => { past.length = future.length = 0; emit('history'); });
on('removed', r => { for (const a of [past, future]) for (let i = a.length; i--;) if (a[i].rec === r) a.splice(i, 1); emit('history'); });
export function addFeatures(rec, fs) { fs.forEach(f => f.set('__fid', rec.nextFid++, true)); const op = {rec, redo: () => rec.src.addFeatures(fs), undo: () => { fs.forEach(f => { rec.src.removeFeature(f); rec.sel.delete(f); }); }}; op.redo(); commit(op); }
export function deleteFeatures(rec, fs) { fs = [...fs]; if (!fs.length) return; const op = {rec, redo: () => { fs.forEach(f => { rec.src.removeFeature(f); rec.sel.delete(f); }); emit('selection', rec); }, undo: () => rec.src.addFeatures(fs)}; op.redo(); commit(op); toast(`${fs.length} ${fs.length === 1 ? 'feature' : 'features'} deleted. Press Ctrl+Z to undo.`); }
export function setValues(rec, changes) { // [feature, field, value]
  const old = changes.map(([f, k]) => [f, k, f.get(k)]), put = l => { l.forEach(([f, k, v]) => f.set(k, v, true)); rec.src.changed(); };
  const op = {rec, redo: () => put(changes), undo: () => put(old)}; op.redo(); commit(op);
}

/* ---- tools ---- */
let live = [], keys = [];
const add = i => { map.addInteraction(i); live.push(i); return i; };
export const isEditable = r => r?.kind === 'vector' && r.geom !== 'none';
const SK = new Style({stroke: new Stroke({color: '#c8392b', width: 2}), fill: new Fill({color: 'rgba(200,57,43,.12)'}), image: new Circle({radius: 5, fill: new Fill({color: '#c8392b'}), stroke: new Stroke({color: '#fff', width: 2})})});
const vertexStyle = f => { const g = f.getGeometry(); return new Style({image: new Circle({radius: 3.5, fill: new Fill({color: '#fff'}), stroke: new Stroke({color: '#c8392b', width: 1.5})}), geometry: g}); };
export function setTool(t) {
  live.forEach(i => map.removeInteraction(i)); live = []; state.tool = t;
  if (!/^(measure|draw|modify)/.test(t)) { /* keep measurements until cleared */ }
  const rec = byId(state.editing);
  if (t === 'measure-line' || t === 'measure-area') {
    const d = add(new Draw({source: overlay.getSource(), type: t === 'measure-line' ? 'LineString' : 'Polygon', style: f => { const g = f.getGeometry(), ty = g.getType(); if (ty === 'Point') return SK; if (ty === 'LineString' && t === 'measure-area' && g.getCoordinates().length < 3) return SK; return overlay.getStyleFunction()(f); }}));
    snapAll(); d.on('drawstart', () => emit('measuring'));
  } else if (t.startsWith('draw-') && rec) {
    const kind = t.slice(5), d = add(new Draw({type: {point: 'Point', line: 'LineString', polygon: 'Polygon'}[kind], style: SK, source: new VectorSource()})); d.kind = 'draw';
    d.on('drawend', e => { let g = e.feature.getGeometry(); if (kind !== 'point') { const m = measure(g); if (kind === 'polygon' ? !m.area : !m.length) return toast('That shape has no size, so it was not added.'); } const f = new Feature(Object.fromEntries(rec.fields.map(x => [x.name, null]))); f.setGeometry(g); addFeatures(rec, [f]); setSelection(rec, [f]); emit('drawn', {rec, f}); });
    snapAll();
  } else if (t === 'modify' && rec) {
    let before = new Map();
    const m = add(new Modify({source: rec.src, pixelTolerance: 10, style: SK, filter: undefined}));
    m.on('modifystart', e => { before = new Map(e.features.getArray().map(f => [f, f.getGeometry().clone()])); });
    m.on('modifyend', e => { const ch = [...before].filter(([f, g]) => g.getRevision !== undefined && JSON.stringify(g.getCoordinates?.()) !== JSON.stringify(f.getGeometry().getCoordinates?.())).map(([f, g]) => [f, g, f.getGeometry().clone()]); if (ch.length) commit({rec, undo: () => ch.forEach(([f, a]) => f.setGeometry(a.clone())), redo: () => ch.forEach(([f, , b]) => f.setGeometry(b.clone()))}); });
    snapAll();
  } else if (t === 'select' || t === 'zoom') {
    const b = add(new DragBox({condition: primaryAction, className: 'dragbox', minArea: 30}));
    b.on('boxend', e => { const g = b.getGeometry(), x = g.getExtent(); if (t === 'zoom') { map.getView().fit(x, {duration: 200}); return; } const r = active(); if (r?.kind !== 'vector') return toast('Choose a vector layer in the Layers panel first.'); const fs = shown(r).filter(f => f.getGeometry()?.intersectsExtent(x)); setSelection(r, fs, e.mapBrowserEvent.originalEvent.shiftKey ? 'add' : 'set'); });
  }
  map.getTargetElement()?.setAttribute('data-tool', t.split('-')[0]); emit('tool');
}
function snapAll() { for (const l of state.layers) if (l.kind === 'vector' && l.visible && l.src.getFeatures().length < 20000) add(new Snap({source: l.src, pixelTolerance: 10})); }
export function finishDrawing() { live.find(i => i instanceof Draw)?.finishDrawing(); }
export function dropLastVertex() { const d = live.find(i => i instanceof Draw); if (d?.sketchFeature_) { d.removeLastPoint(); return true; } }
export function cancelDrawing() { const d = live.find(i => i instanceof Draw); if (d?.sketchFeature_) { d.abortDrawing(); return true; } }
export function toggleEdit(rec) {
  if (state.editing) { state.editing = null; setTool('pan'); emit('editing'); emit('layers'); return; }
  if (!isEditable(rec)) return toast('Choose a vector layer in the Layers panel first.');
  state.editing = rec.id; emit('editing'); emit('layers'); setTool(rec.src.getFeatures().length ? 'modify' : 'draw-' + (rec.geom === 'mixed' ? 'polygon' : rec.geom));
}
export function hitFeatures(px, tol = 5, only) { const out = []; map.forEachFeatureAtPixel(px, (f, l) => { const rec = l?.get('rec'); if (rec && (!only || only === rec) && !out.some(o => o.f === f)) out.push({rec, f}); }, {hitTolerance: tol}); return out; }

map.on('singleclick', async e => {
  if (state.tool === 'select') {
    const r = active(); if (r?.kind !== 'vector') return toast('Choose a vector layer in the Layers panel first.');
    const hit = hitFeatures(e.pixel, 5, r)[0], shift = e.originalEvent.shiftKey; setSelection(r, hit ? [hit.f] : [], shift ? 'toggle' : 'set');
  } else if (state.tool === 'pan' || state.tool === 'identify') emit('identify', {hits: hitFeatures(e.pixel), coord: e.coordinate, quiet: state.tool === 'pan'});
});
on('active', () => { if (state.tool === 'identify') highlight(null); });
