import OLMap from 'ol/Map.js';
import View from 'ol/View.js';
import proj4 from 'proj4';
import {register, fromEPSGCode} from 'ol/proj/proj4.js';
import {get as getProj, transform, transformExtent} from 'ol/proj.js';
import {defaults as defaultInteractions} from 'ol/interaction/defaults.js';
import {defaults as defaultControls} from 'ol/control/defaults.js';
import {getArea as sphArea, getLength as sphLength} from 'ol/sphere.js';
import Polygon from 'ol/geom/Polygon.js';

export const RD = 'EPSG:28992', WM = 'EPSG:3857', LL = 'EPSG:4326';
proj4.defs(RD, '+proj=sterea +lat_0=52.1561605555556 +lon_0=5.38763888888889 +k=0.9999079 +x_0=155000 +y_0=463000 +ellps=bessel +towgs84=565.4171,50.3319,465.5524,-0.398957388243134,0.343987817378283,-1.87740163998045,4.0725 +units=m +no_defs');
proj4.defs('EPSG:4258', '+proj=longlat +ellps=GRS80 +no_defs');
proj4.defs('EPSG:31370', '+proj=lcc +lat_0=90 +lon_0=4.36748666666667 +lat_1=51.1666672333333 +lat_2=49.8333339 +x_0=150000.013 +y_0=5400088.438 +ellps=intl +towgs84=-106.8686,52.2978,-103.7239,0.3366,-0.457,1.8422,-1.2747 +units=m +no_defs');
for (const z of [31, 32, 33]) {
  proj4.defs('EPSG:258' + z, `+proj=utm +zone=${z} +ellps=GRS80 +units=m +no_defs`);
  proj4.defs('EPSG:326' + z, `+proj=utm +zone=${z} +datum=WGS84 +units=m +no_defs`);
}
register(proj4);
export const RD_EXTENT = [-285401.92, 22598.08, 595401.92, 903401.92];
getProj(RD).setExtent(RD_EXTENT);
export const CRS_NAMES = {[RD]: 'RD New', [WM]: 'Web Mercator', [LL]: 'WGS 84', 'EPSG:4258': 'ETRS89', 'EPSG:25831': 'ETRS89 / UTM 31N', 'EPSG:25832': 'ETRS89 / UTM 32N', 'EPSG:31370': 'Belgian Lambert 72'};
export const crsLabel = c => CRS_NAMES[c] ? `${CRS_NAMES[c]} (${c})` : c;
export {proj4, getProj, transform, transformExtent};

/** Make sure a CRS code is usable; looks unknown EPSG codes up at epsg.io. */
export async function ensureCRS(code) {
  if (!code) return null;
  const m = String(code).match(/(\d{4,6})$/);
  if (/CRS:?84/i.test(code)) return LL;
  const c = m ? 'EPSG:' + m[1] : code;
  if (c === 'EPSG:7415') return RD;
  if (getProj(c)) return c;
  try { await fromEPSGCode(c); if (getProj(c)) return c; } catch (e) { /* reported below */ }
  throw new Error(`Coordinate system ${c} is not known here and could not be looked up.`);
}
/** Work out the CRS from the text of a .prj file. */
export function crsFromWkt(wkt) {
  if (!wkt) return null;
  if (/RD[_ ]New|Amersfoort/i.test(wkt)) return RD;
  const auth = [...wkt.matchAll(/AUTHORITY\["EPSG",\s*"?(\d+)"?\]/gi)].pop();
  if (auth && getProj('EPSG:' + auth[1])) return 'EPSG:' + auth[1];
  if (/Web_Mercator|Pseudo-Mercator/i.test(wkt)) return WM;
  const utm = wkt.match(/(ETRS|WGS)[_ ]*(?:19)?(?:89|84)[^"]*UTM[_ ]zone[_ ](3[123])N/i);
  if (utm) return (utm[1].toUpperCase() === 'ETRS' ? 'EPSG:258' : 'EPSG:326') + utm[2];
  if (/^\s*GEOG/i.test(wkt) && /WGS|ETRS/i.test(wkt)) return LL;
  const code = 'PRJ:' + [...wkt].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
  try { proj4.defs(code, wkt); register(proj4); return getProj(code) ? code : null; } catch (e) { return null; }
}
export function guessCRS([x1, y1, x2, y2]) {
  if (x1 >= -180 && x2 <= 180 && y1 >= -90 && y2 <= 90) return LL;
  if (x1 > -7000 && x2 < 300000 && y1 > 280000 && y2 < 640000) return RD;
  return null;
}

const listeners = {};
export const on = (ev, f) => ev.split(' ').forEach(e => (listeners[e] ||= []).push(f));
export const emit = (ev, d) => (listeners[ev] || []).forEach(f => f(d));

export const state = {name: 'Untitled project', layers: [], active: null, crs: RD, tool: 'pan', editing: null};
export const HOME = [118500, 490500, 129500, 501000]; // municipality of Landsmeer and surroundings, RD

const RES = Array.from({length: 24}, (_, i) => 3440.64 / 2 ** i);
function makeView(crs, center, resolution) {
  return new View({projection: crs, center, resolution, maxResolution: crs === RD ? RES[0] : undefined, minResolution: crs === LL ? undefined : 0.002, enableRotation: false, showFullExtent: true, ...(crs === RD ? {extent: RD_EXTENT, constrainOnlyCenter: true} : {})});
}
export const map = new OLMap({
  view: makeView(RD, [(HOME[0] + HOME[2]) / 2, (HOME[1] + HOME[3]) / 2], 14), layers: [],
  controls: defaultControls({zoom: false, rotate: false, attributionOptions: {collapsible: false}}),
  interactions: defaultInteractions({doubleClickZoom: false, altShiftDragRotate: false, pinchRotate: false}),
});

export const byId = id => state.layers.find(l => l.id === id);
export const active = () => byId(state.active);
let seq = 0;
export const uid = () => 'l' + Date.now().toString(36) + (seq++);
export function syncZ() { state.layers.forEach((l, i) => l.ol.setZIndex(state.layers.length - i)); }
export function addLayer(rec, {top = true, activate = true} = {}) {
  rec.id ||= uid();
  rec.visible ??= true; rec.opacity ??= 1;
  rec.ol.setVisible(rec.visible); rec.ol.setOpacity(rec.opacity);
  if (top) {
    // basemaps go to the bottom, everything else on top
    rec.basemap ? state.layers.push(rec) : state.layers.unshift(rec);
  } else state.layers.push(rec);
  map.addLayer(rec.ol); syncZ();
  if (activate) state.active = rec.id;
  emit('layers'); emit('active'); emit('dirty');
  return rec;
}
export function removeLayer(rec) {
  map.removeLayer(rec.ol);
  state.layers = state.layers.filter(l => l !== rec);
  if (state.editing === rec.id) { state.editing = null; emit('editing'); }
  if (state.active === rec.id) state.active = state.layers[0]?.id || null;
  emit('removed', rec); emit('layers'); emit('active'); emit('dirty');
}
export function setActive(id) { if (state.active !== id) { state.active = id; emit('layers'); emit('active'); } }

/** Switch the project CRS and carry every feature and the view along. */
export function setProjectCRS(code) {
  const old = state.crs; if (old === code) return;
  const v = map.getView(), sz = map.getSize() || [800, 600];
  let ext = transformExtent(v.calculateExtent(sz), old, code);
  if (!ext.every(isFinite)) ext = transformExtent(HOME, RD, code);
  state.crs = code;
  for (const l of state.layers) if (l.kind === 'vector') {
    const fs = l.src.getFeatures(); l.src.clear(true);
    fs.forEach(f => f.getGeometry()?.transform(old, code)); l.src.addFeatures(fs);
  } else l.rebuild?.();
  map.setView(makeView(code, [(ext[0] + ext[2]) / 2, (ext[1] + ext[3]) / 2], v.getResolution()));
  map.getView().fit(ext, {size: sz});
  bindView(); emit('crs'); emit('dirty');
}
export function bindView() { map.getView().on('change:resolution', () => emit('scale')); emit('scale'); }

export function zoomExtent(ext, code = state.crs, maxScale = 500) {
  if (!ext || !ext.every(isFinite)) return;
  const e = code === state.crs ? ext : transformExtent(ext, code, state.crs);
  map.getView().fit(e, {padding: [50, 50, 50, 50], duration: 250, minResolution: scaleToRes(maxScale)});
}
const PX = 0.0254 / 96;
const cosLat = () => state.crs === WM ? Math.cos(transform(map.getView().getCenter(), WM, LL)[1] * Math.PI / 180) : 1;
const mpu = () => getProj(state.crs).getMetersPerUnit() || 1;
export const getScale = (res = map.getView().getResolution()) => res * mpu() * cosLat() / PX;
export const scaleToRes = s => s * PX / mpu() / cosLat();

/** In the Netherlands measure on the RD plane, elsewhere on the sphere. */
export function measure(geom) {
  const t = geom.getType();
  let g = geom.clone(); const e = transformExtent(g.getExtent(), state.crs, LL);
  const nl = e[0] > 3 && e[2] < 7.4 && e[1] > 50.6 && e[3] < 53.8;
  if (nl && state.crs !== RD) g.transform(state.crs, RD);
  const polys = t === 'Polygon' ? [g] : t === 'MultiPolygon' ? g.getPolygons() : [];
  const lines = t === 'LineString' ? [g] : t === 'MultiLineString' ? g.getLineStrings() : [];
  const o = nl ? null : {projection: state.crs};
  const len = l => nl ? l.getLength() : sphLength(l, o);
  return {
    area: polys.reduce((s, p) => s + Math.abs(nl ? p.getArea() : sphArea(p, o)), 0),
    length: lines.reduce((s, l) => s + len(l), 0),
    perimeter: polys.reduce((s, p) => s + p.getLinearRings().reduce((q, r) => q + (nl ? ringLen(r) : sphLength(new Polygon([r.getCoordinates()]).getLinearRing(0), o)), 0), 0),
  };
}
const ringLen = r => { const c = r.getCoordinates(); let s = 0; for (let i = 1; i < c.length; i++) s += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]); return s; };
const nf = (n, d) => n.toLocaleString('en-US', {maximumFractionDigits: d, minimumFractionDigits: d}).replace(/,/g, '\u2009');
export const fmtLen = m => m >= 10000 ? nf(m / 1000, 2) + ' km' : nf(m, m < 100 ? 2 : 1) + ' m';
export const fmtArea = a => a >= 1e6 ? nf(a / 1e6, 3) + ' km²' : a >= 1e5 ? nf(a / 1e4, 2) + ' ha' : nf(a, 1) + ' m²';
export function fmtCoord(c, code = state.crs) {
  if (!c) return '';
  return getProj(code).getUnits() === 'degrees' ? `${c[1].toFixed(6)}° N, ${c[0].toFixed(6)}° E` : `${c[0].toFixed(2)}, ${c[1].toFixed(2)}`;
}
