import TileLayer from 'ol/layer/Tile.js';
import ImageLayer from 'ol/layer/Image.js';
import XYZ from 'ol/source/XYZ.js';
import TileImage from 'ol/source/TileImage.js';
import ImageWMS from 'ol/source/ImageWMS.js';
import WMTS, {optionsFromCapabilities} from 'ol/source/WMTS.js';
import WMSCapabilities from 'ol/format/WMSCapabilities.js';
import WMTSCapabilities from 'ol/format/WMTSCapabilities.js';
import TileGrid from 'ol/tilegrid/TileGrid.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import {state, map, RD, WM, LL, RD_EXTENT, addLayer, transformExtent, emit} from './core.js';
import {addVector} from './vector.js';
import {toast, progress} from './ui.js';
import {needOnline} from './private.js';

const P = 'https://service.pdok.nl/';
const KAD = '© <a href="https://www.pdok.nl" target="_blank" rel="noopener">PDOK / Kadaster</a>';
const tile = (paths, layer, ext, max) => ({type: 'pdok', paths, layer, ext, max, attr: KAD});
export const BASEMAPS = [
  {name: 'Topographic (BRT)', ...tile(['kadaster/brt-achtergrondkaart/wmts/v2_0', 'brt/achtergrondkaart/wmts/v2_0'], 'standaard', 'png', 14)},
  {name: 'Topographic, grey', ...tile(['kadaster/brt-achtergrondkaart/wmts/v2_0', 'brt/achtergrondkaart/wmts/v2_0'], 'grijs', 'png', 14)},
  {name: 'Topographic, pastel', ...tile(['kadaster/brt-achtergrondkaart/wmts/v2_0', 'brt/achtergrondkaart/wmts/v2_0'], 'pastel', 'png', 14)},
  {name: 'Aerial photo, 8 cm', ...tile(['hwh/luchtfotorgb/wmts/v1_0'], 'Actueel_orthoHR', 'jpeg', 19)},
  {name: 'Aerial photo, 25 cm', ...tile(['hwh/luchtfotorgb/wmts/v1_0'], 'Actueel_ortho25', 'jpeg', 19)},
  {name: 'Large-scale map (BGT)', ...tile(['kadaster/bgt/wmts/v1_0', 'lv/bgt/wmts/v1_0'], 'standaardvisualisatie', 'png', 16)},
  {name: 'OpenStreetMap', type: 'xyz', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, attr: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'},
];
export const OVERLAYS = [
  {name: 'BAG buildings', type: 'wms', url: P + 'lv/bag/wms/v2_0', layers: 'pand', attr: KAD, hint: 'Visible when you zoom in'},
  {name: 'BAG addresses', type: 'wms', url: P + 'lv/bag/wms/v2_0', layers: 'verblijfsobject', attr: KAD, hint: 'Visible when you zoom in'},
  {name: 'Cadastral map', type: 'wms', url: P + 'kadaster/kadastralekaart/wms/v5_0', layers: 'Kadastralekaart', attr: KAD, hint: 'Visible from scale 1:6000'},
  {name: 'BGT outlines', ...tile(['kadaster/bgt/wmts/v1_0', 'lv/bgt/wmts/v1_0'], 'omtrekgerichtevisualisatie', 'png', 16), hint: 'Large-scale base map'},
  {name: 'Height, terrain (AHN)', type: 'wms', url: P + 'rws/ahn/wms/v1_0', layers: 'dtm_05m', attr: '© PDOK / AHN', hint: '0.5 m terrain model'},
  {name: 'Height, surface (AHN)', type: 'wms', url: P + 'rws/ahn/wms/v1_0', layers: 'dsm_05m', attr: '© PDOK / AHN', hint: '0.5 m with buildings and trees'},
];
export const FEATURES = [
  {name: 'BAG buildings', url: P + 'lv/bag/wfs/v2_0', typeName: 'bag:pand'},
  {name: 'BAG addresses', url: P + 'lv/bag/wfs/v2_0', typeName: 'bag:verblijfsobject'},
  {name: 'Municipal borders', url: P + 'kadaster/bestuurlijkegebieden/wfs/v1_0', typeName: 'bestuurlijkegebieden:Gemeentegebied'},
];
const RDRES = Array.from({length: 20}, (_, i) => 3440.64 / 2 ** i);
const z2 = z => String(z).padStart(2, '0');

function pdokSource(d) {
  const crs = state.crs === RD ? RD : WM, urls = d.paths.flatMap(p => [(z, x, y) => `${P}${p}/${d.layer}/${crs}/${z2(z)}/${x}/${y}.${d.ext}`, (z, x, y) => `${P}${p}/${d.layer}/${crs}/${z}/${x}/${y}.${d.ext}`]);
  const opt = {crossOrigin: 'anonymous', attributions: d.attr, transition: 150};
  let good = 0, settled = urls.length === 1; // which address pattern works; learned from the first tiles
  const load = async (tile) => {
    const [z, x, y] = tile.getTileCoord(), img = tile.getImage();
    if (!settled) for (let i = 0; i < urls.length && !settled; i++) {
      const ok = await new Promise(r => { const t = new Image(); t.crossOrigin = 'anonymous'; t.onload = () => r(true); t.onerror = () => r(false); t.src = urls[i](z, x, y); });
      if (ok && !settled) { good = i; settled = true; }
    }
    img.src = urls[good](z, x, y);
  };
  const url = c => urls[good](...c);
  return crs === RD
    ? new TileImage({...opt, projection: RD, tileGrid: new TileGrid({extent: RD_EXTENT, origin: [RD_EXTENT[0], RD_EXTENT[3]], resolutions: RDRES.slice(0, Math.min(d.max, 19) + 1), tileSize: 256}), tileUrlFunction: url, tileLoadFunction: load})
    : new XYZ({...opt, maxZoom: 19, tileUrlFunction: url, tileLoadFunction: load});
}
/** Build a layer record from a plain, serialisable definition. */
export async function addService(given, {basemap = false, opts, visible, opacity, id} = {}) {
  needOnline();
  // Definitions can come from a project file made by someone else. Attribution is shown as HTML, so it is only
  // ever taken from the built-in list, and addresses must be https.
  const known = [...BASEMAPS, ...OVERLAYS].find(d => d.type === given.type && (d.type === 'pdok' ? d.layer === given.layer : d.url === given.url && d.layers === given.layers));
  const def = given.type === 'pdok' ? known : {...given, attr: known?.attr};
  if (!def || (def.type !== 'pdok' && !/^https:\/\//i.test(def.url))) throw new Error('This layer has no valid address.');
  let ol, rec = {kind: def.type === 'wms' ? 'wms' : 'tile', name: def.name, def, basemap, visible, opacity, id};
  if (def.type === 'pdok') { ol = new TileLayer({source: pdokSource(def)}); rec.rebuild = () => ol.setSource(pdokSource(def)); } else if (def.type === 'xyz') ol = new TileLayer({source: new XYZ({url: def.url, maxZoom: def.max || 19, attributions: def.attr, crossOrigin: 'anonymous'})});
  else if (def.type === 'wms') {
    const mk = () => { const s = new ImageWMS({url: def.url, params: {LAYERS: def.layers, FORMAT: 'image/png', TRANSPARENT: true, ...(def.params || {})}, ratio: 1.2, crossOrigin: 'anonymous', attributions: def.attr, projection: state.crs}); let told; s.on('imageloaderror', () => { if (!told) { told = 1; toast(`${def.name} did not return a map image. The server may be busy, or it may not support this area or coordinate system.`, 'error'); } }); return s; };
    ol = new ImageLayer({source: mk()}); rec.rebuild = () => ol.setSource(mk());
  } else if (def.type === 'wmts') {
    const caps = new WMTSCapabilities().read(await getText(def.url));
    const mk = () => { const o = optionsFromCapabilities(caps, {layer: def.layers, projection: state.crs}) || optionsFromCapabilities(caps, {layer: def.layers}); if (!o) throw new Error('This WMTS layer has no usable tile grid.'); return new WMTS({...o, crossOrigin: 'anonymous', attributions: def.attr}); };
    ol = new TileLayer({source: mk()}); rec.rebuild = () => ol.setSource(mk());
  }
  rec.ol = ol;
  return addLayer(rec, opts);
}
export async function setBasemap(def) {
  if (def) needOnline();
  const old = state.layers.find(l => l.basemap), vis = {visible: true, opacity: old?.opacity ?? 1};
  if (old) { const {removeLayer} = await import('./core.js'); removeLayer(old); }
  if (def) await addService(def, {basemap: true, opts: {activate: false}, ...vis});
}
async function getText(u) {
  needOnline();
  let r; try { r = await fetch(u); } catch (e) { throw new Error('The server could not be reached from the browser. Check the address; some servers do not allow use from other websites.'); }
  if (!r.ok) throw new Error(`The server answered with error ${r.status}.`); return r.text();
}
const withQ = (u, o) => { const x = new URL(u); for (const k of [...x.searchParams.keys()]) if (/^(service|request|version|layers?|typenames?)$/i.test(k)) x.searchParams.delete(k); for (const [k, v] of Object.entries(o)) x.searchParams.set(k, v); return x.href; };
const bare = u => { const x = new URL(u); for (const k of [...x.searchParams.keys()]) if (/^(service|request|version)$/i.test(k)) x.searchParams.delete(k); return x.href.replace(/\?$/, ''); };
/** Read a service address and list what it offers. */
export async function discover(kind, url) {
  url = url.trim(); if (!/^https:\/\//i.test(url)) throw new Error('Enter a full address that starts with https://');
  if (kind === 'wms') {
    const c = new WMSCapabilities().read(await getText(withQ(url, {service: 'WMS', request: 'GetCapabilities'}))), out = []; const walk = (l, d) => { if (l.Name) out.push({id: l.Name, title: '\u2003'.repeat(d) + (l.Title || l.Name)}); (l.Layer || []).forEach(x => walk(x, d + 1)); };
    if (!c?.Capability) throw new Error('This address did not return a WMS description.'); walk(c.Capability.Layer, 0); return out.map(o => ({...o, make: () => addService({type: 'wms', name: o.title.trim(), url: bare(url), layers: o.id})}));
  }
  if (kind === 'wmts') { const u = withQ(url, {service: 'WMTS', request: 'GetCapabilities'}), c = new WMTSCapabilities().read(await getText(u)); if (!c?.Contents) throw new Error('This address did not return a WMTS description.'); return c.Contents.Layer.map(l => ({id: l.Identifier, title: l.Title || l.Identifier, make: () => addService({type: 'wmts', name: l.Title || l.Identifier, url: u, layers: l.Identifier})})); }
  if (kind === 'wfs') { const x = new DOMParser().parseFromString(await getText(withQ(url, {service: 'WFS', request: 'GetCapabilities'})), 'text/xml'), t = [...x.getElementsByTagNameNS('*', 'FeatureType')]; if (!t.length) throw new Error('This address did not return a list of WFS layers.'); const g = (e, n) => e.getElementsByTagNameNS('*', n)[0]?.textContent.trim(); return t.map(e => ({id: g(e, 'Name'), title: g(e, 'Title') || g(e, 'Name'), make: () => loadWFS({name: g(e, 'Title') || g(e, 'Name'), url: bare(url), typeName: g(e, 'Name')})})); }
}
const MAX = 20000;
/** Copy the features in the current map view into a normal, editable layer. */
export async function loadWFS(d) {
  const crs = state.crs, ext = map.getView().calculateExtent(map.getSize()), all = new Map(), done = progress(`Loading ${d.name}…`); let truncated = false;
  try {
    for (let start = 0; ; start += 1000) {
      const u = withQ(d.url, {service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: d.typeName, outputFormat: 'application/json', srsName: crs, bbox: ext.map(v => v.toFixed(crs === LL ? 6 : 2)).join(',') + ',' + crs, count: 1000, startIndex: start});
      const txt = await getText(u); let o; try { o = JSON.parse(txt); } catch (e) { throw new Error('This WFS does not offer GeoJSON, which this website needs.'); }
      const fs = new GeoJSON().readFeatures(o), before = all.size; fs.forEach((f, i) => all.set(f.getId() ?? start + i, f));
      if (fs.length < 1000 || all.size === before) break; if (all.size >= MAX) { truncated = true; break; }
      done.text(`Loading ${d.name}… ${all.size}`);
    }
  } finally { done(); }
  if (!all.size) return toast(`${d.name} has nothing in this view. Move the map and try again.`);
  const fs = [...all.values()]; fs.forEach(f => { f.setId(undefined); f.unset('bbox'); });
  const rec = await addVector(d.name, fs, {crs, zoom: false}); toast(truncated ? `Loaded the first ${all.size} features. Zoom in for a complete set.` : `${all.size} features loaded from the current view.`); return rec;
}
export async function searchPlace(q) {
  const m = q.trim().match(/^(-?\d+(?:\.\d+)?)[\s,;]+(-?\d+(?:\.\d+)?)$/);
  if (m) { const a = +m[1], b = +m[2]; if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return [{name: `${a}, ${b}`, type: 'Latitude, longitude', c: [b, a]}]; if (a > -7000 && a < 300000 && b > 280000 && b < 640000) return [{name: `${a}, ${b}`, type: 'RD New', c: [a, b], crs: RD}]; }
  needOnline();
  const r = await fetch('https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?rows=8&fl=weergavenaam,type,centroide_ll&q=' + encodeURIComponent(q)); if (!r.ok) throw new Error('Search is not available right now.');
  const T = {adres: 'Address', weg: 'Street', postcode: 'Postcode', woonplaats: 'Town', gemeente: 'Municipality', perceel: 'Parcel', provincie: 'Province', buurt: 'Neighbourhood', wijk: 'District', hectometerpaal: 'Road marker', waterschap: 'Water board', appartementsrecht: 'Apartment right'};
  const S = {adres: 500, perceel: 500, weg: 2000, postcode: 1500, woonplaats: 15000, gemeente: 40000, provincie: 400000, buurt: 8000, wijk: 15000};
  return (await r.json()).response.docs.filter(d => d.centroide_ll).map(d => ({name: d.weergavenaam, type: T[d.type] || d.type, scale: S[d.type] || 2000, c: d.centroide_ll.match(/-?\d+\.?\d*/g).map(Number)}));
}
