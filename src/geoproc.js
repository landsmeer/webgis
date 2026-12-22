import Reader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import Writer from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js';
import ConvexHull from 'jsts/org/locationtech/jts/algorithm/ConvexHull.js';
import Centroid from 'jsts/org/locationtech/jts/algorithm/Centroid.js';
import InteriorPoint from 'jsts/org/locationtech/jts/algorithm/InteriorPoint.js';
import TopologyPreservingSimplifier from 'jsts/org/locationtech/jts/simplify/TopologyPreservingSimplifier.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js';
import STRtree from 'jsts/org/locationtech/jts/index/strtree/STRtree.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import ArrayList from 'jsts/java/util/ArrayList.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import {state, transformExtent, RD, LL, getProj} from './core.js';

const gj = new GeoJSON(), R = new Reader(new GeometryFactory()), W = new Writer();
/** A metric plane for the work: RD in the Netherlands, else the local UTM zone. */
export function workCRS(ext) {
  const e = transformExtent(ext, state.crs, LL);
  if (e[0] > 3 && e[2] < 7.4 && e[1] > 50.6 && e[3] < 53.8) return RD;
  const c = 'EPSG:326' + (Math.floor((e[0] + e[2]) / 2 / 6 + 30) + 1); return getProj(c) ? c : state.crs === LL ? 'EPSG:3857' : state.crs;
}
const attrs = f => { const p = {...f.getProperties()}; delete p.geometry; delete p.__fid; return p; };
export async function runTool(id, feats, {params = {}, overlay, onProgress} = {}) {
  const src = feats.filter(f => f.getGeometry()); if (!src.length) throw new Error('There are no features to work on.');
  let ext = src[0].getGeometry().getExtent().slice(); src.forEach(f => { const e = f.getGeometry().getExtent(); ext = [Math.min(ext[0], e[0]), Math.min(ext[1], e[1]), Math.max(ext[2], e[2]), Math.max(ext[3], e[3])]; });
  const crs = workCRS(ext);
  const inG = f => { const g = f.getGeometry().clone(); if (g.getType() === 'Circle') return null; g.transform(state.crs, crs); return R.read(gj.writeGeometryObject(g)); };
  // buffer(0) repairs most self-crossing polygons before an overlay
  const clean = g => { if (/Polygon/.test(g.getGeometryType()) && !IsValidOp.isValid(g)) return BufferOp.bufferOp(g, 0); return g; };
  const out = [], push = (g, p) => { if (!g || g.isEmpty()) return; const o = gj.readGeometry(W.write(g)); o.transform(crs, state.crs); const f = new Feature(p || {}); f.setGeometry(o); out.push(f); };
  let t0 = performance.now(); const tick = async i => { if (performance.now() - t0 > 60) { onProgress?.(i, src.length); await new Promise(r => setTimeout(r)); t0 = performance.now(); } };
  const union = gs => { const l = new ArrayList(); gs.forEach(g => l.add(g)); return UnaryUnionOp.union(l); };
  let tree, ovs; if (overlay) { tree = new STRtree(); ovs = overlay.filter(f => f.getGeometry()).map(f => ({g: clean(inG(f)), p: attrs(f)})).filter(o => o.g); if (!ovs.length) throw new Error('The second layer has no features.'); ovs.forEach(o => tree.insert(o.g.getEnvelopeInternal(), o)); tree.build?.(); }
  const near = g => { const r = tree.query(g.getEnvelopeInternal()).toArray(); return r.filter(o => o.g.getEnvelopeInternal().intersects(g.getEnvelopeInternal())); };
  const same = (g, dim) => g.getDimension() === dim ? [g] : g.getNumGeometries() > 1 ? [pick(g, dim)].filter(Boolean) : [];
  const pick = (g, dim) => { const a = []; for (let i = 0; i < g.getNumGeometries(); i++) { const x = g.getGeometryN(i); if (x.getDimension() === dim) a.push(x); } return a.length ? union(a) : null; };
  let extra = {};
  if (id === 'buffer') {
    const d = +params.dist; if (!isFinite(d) || d === 0) throw new Error('Enter a distance other than 0.'); const all = [];
    for (let i = 0; i < src.length; i++) { const b = BufferOp.bufferOp(inG(src[i]), d, 16); params.dissolve ? all.push(b) : push(b, attrs(src[i])); await tick(i); }
    if (params.dissolve) { const u = union(all); for (let i = 0; i < u.getNumGeometries(); i++) push(u.getGeometryN(i), {}); }
  } else if (id === 'centroid') for (let i = 0; i < src.length; i++) {
    const g = inG(src[i]), c = params.inside && g.getDimension() === 2 ? InteriorPoint.getInteriorPoint(g) : Centroid.getCentroid(g); const f = new Feature(attrs(src[i])); f.setGeometry(new Point([c.x, c.y]).transform(crs, state.crs)); out.push(f); await tick(i);
  } else if (id === 'hull') push(new ConvexHull(R.read({type: 'MultiPoint', coordinates: src.flatMap(f => { const g = f.getGeometry().clone().transform(state.crs, crs), s = g.getStride(), c = g.getFlatCoordinates(), o = []; for (let i = 0; i < c.length; i += s) o.push([c[i], c[i + 1]]); return o; })})).getConvexHull(), {});
  else if (id === 'simplify') { if (!(+params.tol > 0)) throw new Error('Enter a tolerance above 0.'); for (let i = 0; i < src.length; i++) { push(TopologyPreservingSimplifier.simplify(inG(src[i]), +params.tol), attrs(src[i])); await tick(i); } } else if (id === 'dissolve') {
    const by = new Map(); src.forEach(f => { const k = params.field ? f.get(params.field) ?? null : ''; by.has(k) || by.set(k, []); by.get(k).push(clean(inG(f))); });
    for (const [k, gs] of by) { push(union(gs), {...(params.field ? {[params.field]: k} : {}), count: gs.length}); await tick(0); }
  } else if (id === 'clip' || id === 'difference') for (let i = 0; i < src.length; i++) {
    const g = clean(inG(src[i])), n = near(g).filter(o => o.g.getDimension() === 2), dim = g.getDimension();
    if (!n.length) { if (id === 'difference') push(g, attrs(src[i])); } else { const u = n.length > 1 ? union(n.map(o => o.g)) : n[0].g, r = id === 'clip' ? OverlayOp.intersection(g, u) : OverlayOp.difference(g, u); same(r, dim).forEach(x => push(x, attrs(src[i]))); } await tick(i);
  } else if (id === 'intersection') for (let i = 0; i < src.length; i++) {
    const g = clean(inG(src[i])), a = attrs(src[i]); for (const o of near(g)) { const r = OverlayOp.intersection(g, o.g), p = {...a}; for (const k in o.p) p[k in a ? k + '_2' : k] = o.p[k]; same(r, Math.min(g.getDimension(), o.g.getDimension())).forEach(x => push(x, p)); } await tick(i);
  } else if (id === 'join') { let miss = 0; for (let i = 0; i < src.length; i++) {
    const g = inG(src[i]), a = attrs(src[i]), pt = g.getDimension() === 0 ? g : R.read({type: 'Point', coordinates: (c => [c.x, c.y])(g.getDimension() === 2 ? InteriorPoint.getInteriorPoint(g) : Centroid.getCentroid(g))}), o = near(pt).find(o => RelateOp.intersects(o.g, pt)); const p = {...a}; for (const k in ovs[0].p) p[k in a ? k + '_2' : k] = o ? o.p[k] : null; if (!o) miss++; push(g, p); await tick(i);
  } extra.note = miss ? `${miss} features do not lie in any polygon.` : ''; } else if (id === 'count') for (let i = 0; i < src.length; i++) { const g = clean(inG(src[i])); let n = 0; for (const o of near(g)) if (RelateOp.intersects(g, o.g)) n++; push(g, {...attrs(src[i]), point_count: n}); await tick(i); } else if (id === 'validate') {
    for (let i = 0; i < src.length; i++) { const op = new IsValidOp(inG(src[i])); if (!op.isValid()) { const e = op.getValidationError(), c = e.getCoordinate(); const f = new Feature({fid: src[i].get('__fid'), problem: e.getMessage()}); if (c) f.setGeometry(new Point([c.x, c.y]).transform(crs, state.crs)); out.push(f); } await tick(i); }
    if (!out.length) return {feats: [], note: `All ${src.length} features have a valid shape.`};
  }
  if (!out.length) throw new Error('The result is empty: the layers do not overlap.');
  return {feats: out, ...extra};
}
