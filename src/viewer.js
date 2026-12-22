/* Read-only viewer for published maps. It may be embedded, and answers a small message API. */
import OLVector from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import {Style, Fill, Stroke, Circle, Text} from 'ol/style.js';
import {map, state, on, emit, bindView, scaleToRes, getScale, transform, RD, LL, fmtCoord, measure, fmtLen, fmtArea} from './core.js';
import {$, h, icon, toast} from './ui.js';
import {loadProject} from './project.js';
import {load, validId, dataAsMap} from './published.js';
import {searchPlace} from './services.js';
import {setTool, highlight, clearMeasure} from './tools.js';
import {restyle, setFilter, zoomTo, shown} from './vector.js';
import {swatch} from './swatch.js';
import {compile} from './expr.js';

const q = new URLSearchParams(location.search), framed = window.parent !== window;
const NL = {layers: 'Kaartlagen', search: 'Zoek adres of plaats', none: 'Niets gevonden', noSearch: 'Zoeken lukt nu niet', close: 'Sluiten', zin: 'Inzoomen', zout: 'Uitzoomen', home: 'Beginweergave', measure: 'Meet afstand', measuring: 'Klik om punten te zetten, dubbelklik om te stoppen', big: 'Open grote kaart', area: 'Oppervlakte', length: 'Lengte', missing: 'Deze kaart is niet gevonden. Een kaart die net is gepubliceerd, is na enkele minuten zichtbaar.', noMap: 'Er is geen kaart gekozen.', empty: 'leeg'};
const EN = {layers: 'Layers', search: 'Search address or town', none: 'Nothing found', noSearch: 'Search is not available right now', close: 'Close', zin: 'Zoom in', zout: 'Zoom out', home: 'Start view', measure: 'Measure distance', measuring: 'Click to add points, double-click to finish', big: 'Open large map', area: 'Area', length: 'Length', missing: 'This map was not found. A map that was just published appears after a few minutes.', noMap: 'No map was chosen.', empty: 'empty'};
let T = q.get('lang') === 'en' ? EN : NL, doc, home;
const say = (event, data) => { if (framed) window.parent.postMessage({webgis: 1, event, data}, '*'); };
const fail = m => { $('#fatal').textContent = m; $('#fatal').hidden = false; say('error', m); };
const off = k => q.get(k) === '0';

/* markers */
const marks = new VectorSource(); map.addLayer(new OLVector({zIndex: 9500, source: marks, style: f => new Style({image: new Circle({radius: 8, fill: new Fill({color: '#b3301f'}), stroke: new Stroke({color: '#fff', width: 3})}), text: f.get('label') ? new Text({text: f.get('label'), font: '650 13px Archivo, sans-serif', offsetY: -20, fill: new Fill({color: '#14213d'}), backgroundFill: new Fill({color: '#fff'}), padding: [4, 7, 3, 7]}) : undefined})}));
const num = v => { const n = Number(v); if (!Number.isFinite(n)) throw new Error('A coordinate is not a number.'); return n; };
async function place(o) {
  if (o.address) { const r = (await searchPlace(String(o.address)))[0]; if (!r) throw new Error('Address not found.'); return {c: transform(r.c, r.crs || LL, state.crs), scale: r.scale}; }
  if (o.x !== undefined && o.x !== null) return {c: transform([num(o.x), num(o.y)], RD, state.crs)};
  if (o.lon !== undefined && o.lon !== null) return {c: transform([num(o.lon), num(o.lat)], LL, state.crs)};
  throw new Error('Give lon and lat, x and y (RD), or an address.');
}
const layer = n => { const l = state.layers.find(l => l.name === n); if (!l) throw new Error(`There is no layer called “${n}”.`); return l; };
const vlayer = n => { const l = layer(n); if (l.kind !== 'vector') throw new Error(`“${n}” has no features.`); return l; };
const show = (l, v) => { l.visible = !!v; l.ol.setVisible(l.visible); legend(); };
const API = {
  async goTo(o = {}) { const p = await place(o); map.getView().cancelAnimations(); map.getView().animate({center: p.c, resolution: scaleToRes(o.scale ? Math.max(100, num(o.scale)) : p.scale || 1000), duration: 300}); },
  async addMarker(o = {}) { const p = await place(o), f = new Feature(new Point(p.c)); f.set('label', o.label ? String(o.label).slice(0, 80) : ''); marks.addFeature(f); },
  clearMarkers() { marks.clear(); }, showLayer(n, v = true) { show(layer(n), v); }, filter(n, e = '') { const l = vlayer(n); setFilter(l, String(e)); return shown(l).length; },
  zoomTo(n, e = '') { const l = vlayer(n), fn = e ? compile(String(e), l.fields.map(f => f.name)) : null, fs = shown(l).filter(f => !fn || fn(f)); if (fs.length) { zoomTo(fs); if (fs.length === 1) highlight(fs[0].getGeometry()); } return fs.length; },
  getLayers: () => state.layers.map(l => ({name: l.name, visible: l.visible, background: !!l.basemap, fields: l.fields?.map(f => f.name) || []})),
  getView() { const c = map.getView().getCenter(), a = transform(c, state.crs, LL), b = transform(c, state.crs, RD); return {lon: a[0], lat: a[1], x: b[0], y: b[1], scale: Math.round(getScale())}; }, reset: () => goHome(),
};
addEventListener('message', async e => {
  const m = e.data; if (!framed || e.source !== window.parent || m?.webgis !== 1 || typeof m.cmd !== 'string') return; const r = {webgis: 1, id: m.id};
  try { if (!Object.hasOwn(API, m.cmd)) throw new Error(`There is no command “${m.cmd}”.`); r.result = await API[m.cmd](...(Array.isArray(m.args) ? m.args : [])); r.ok = true; } catch (x) { r.ok = false; r.error = x.message; } e.source.postMessage(r, '*');
});

function legend() {
  $('#vlist').replaceChildren(...state.layers.map(l => h('li', {}, h('label', {class: 'chk'}, h('input', {type: 'checkbox', checked: l.visible, onchange: e => show(l, e.target.checked)}), l.kind === 'vector' && l.style.mode === 'single' ? h('span', {class: 'swb'}, swatch(l)) : null, h('span', {}, l.name)), l.kind === 'vector' && l.style.mode !== 'single' && l.visible ? h('ul', {}, l.style.classes.filter(c => !c.off).map(c => h('li', {}, h('span', {class: 'swb'}, swatch(l, c.color)), c.label))) : null)));
}
const goHome = () => { doc.extent?.every?.(Number.isFinite) ? map.getView().fit(doc.extent, {size: map.getSize()}) : map.getView().setCenter(doc.center); };
const val = v => v === null || v === undefined || v === '' ? h('em', {}, T.empty) : /^https:\/\/\S+$/.test(v) ? h('a', {href: v, target: '_blank', rel: 'noopener noreferrer'}, v) : String(v);
const table = rows => h('table', {}, h('tbody', {}, rows.map(([k, v]) => h('tr', {}, h('th', {scope: 'row'}, k), h('td', {}, val(v))))));
let seq = 0; const closePop = () => { $('#pop').hidden = true; highlight(null); };
on('identify', async ({hits, coord}) => {
  const ll = transform(coord, state.crs, LL), rd = transform(coord, state.crs, RD), my = ++seq; say('click', {lon: ll[0], lat: ll[1], x: rd[0], y: rd[1]});
  if (hits.length) say('feature', {layer: hits[0].rec.name, properties: Object.fromEntries(hits[0].rec.fields.map(f => [f.name, hits[0].f.get(f.name) ?? null]))});
  if (doc.tools?.popup === false) return; const body = $('#popbody'); body.replaceChildren(); closePop();
  for (const {rec, f} of hits.slice(0, 10)) { const m = measure(f.getGeometry()); body.append(h('section', {}, h('h2', {}, rec.name), table([...rec.fields.map(x => [x.name, f.get(x.name)]).filter(([, v]) => v !== null && v !== undefined && v !== ''), ...(m.area ? [[T.area, fmtArea(m.area)]] : m.length ? [[T.length, fmtLen(m.length)]] : [])]))); }
  if (hits.length) { $('#pop').hidden = false; highlight(hits[0].f.getGeometry()); }
  for (const l of state.layers.filter(l => l.kind === 'wms' && l.visible)) { const u = l.ol.getSource().getFeatureInfoUrl(coord, map.getView().getResolution(), state.crs, {INFO_FORMAT: 'application/json', FEATURE_COUNT: 5}); if (u) fetch(u).then(r => r.json()).then(j => { if (my !== seq || !j.features?.length) return; j.features.forEach(f => body.append(h('section', {}, h('h2', {}, l.name), table(Object.entries(f.properties || {}))))); $('#pop').hidden = false; }).catch(() => {}); }
});

function search() {
  const i = $('#vq'), box = $('#vres'); let t, n = 0; const hide = () => { box.hidden = true; }, go = r => { hide(); i.value = r.name; marks.clear(); const c = transform(r.c, r.crs || LL, state.crs); marks.addFeature(new Feature(new Point(c))); map.getView().animate({center: c, resolution: scaleToRes(r.scale || 1000), duration: 300}); };
  i.placeholder = T.search; i.setAttribute('aria-label', T.search);
  i.oninput = () => { clearTimeout(t); const s = i.value.trim(); if (s.length < 3) return hide(); t = setTimeout(async () => { const my = ++n; let r, err; try { r = await searchPlace(s); } catch (e) { err = 1; } if (my !== n) return; box.replaceChildren(...(r?.length ? r.map(x => h('button', {type: 'button', onclick: () => go(x)}, x.name)) : [h('p', {}, err ? T.noSearch : T.none)])); box.hidden = false; }, 260); };
  i.onkeydown = e => { if (e.key === 'Enter') box.querySelector('button')?.click(); if (e.key === 'Escape') hide(); };
}
(async () => {
  map.setTarget('map'); bindView(); new ResizeObserver(() => map.updateSize()).observe($('#map')); setTool('pan');
  const id = q.get('map'); if (!validId(id)) return fail(T.noMap);
  try { doc = await load('map', id).catch(() => dataAsMap(id)); if (!doc.webgis) throw new Error(); } catch (e) { return fail(T.missing); }
  if (!q.get('lang') && doc.lang === 'en') T = EN; document.documentElement.lang = T === EN ? 'en' : 'nl';
  await loadProject(doc); map.updateSize(); if (doc.fitLayers) { const l = state.layers.find(l => l.kind === 'vector'), e = l?.src.getExtent(); if (e?.every(Number.isFinite)) { const p = Math.max(e[2] - e[0], e[3] - e[1], 100) * .06; doc.extent = [e[0] - p, e[1] - p, e[2] + p, e[3] + p]; } } goHome(); const tl = doc.tools || {};
  document.title = doc.name; $('#vtitle').textContent = doc.name; $('#vdesc').textContent = doc.description || ''; $('#vhead').hidden = off('title');
  $('#vsearch').hidden = tl.search === false || off('search'); search();
  $('#vlayers').hidden = tl.legend === false || off('legend'); $('#vlayers summary').textContent = T.layers; if (innerWidth > 700) $('#vlayers').open = true; legend(); on('layers', legend);
  const b = (ic, t, f) => h('button', {type: 'button', title: t, 'aria-label': t, onclick: f}, icon(ic)), zoom = d => () => map.getView().animate({zoom: map.getView().getZoom() + d, duration: 180});
  const mb = tl.measure ? b('ruler', T.measure, () => { const a = state.tool === 'measure-line'; clearMeasure(); setTool(a ? 'pan' : 'measure-line'); mb.setAttribute('aria-pressed', String(!a)); $('#vhint').textContent = a ? '' : T.measuring; }) : null;
  $('#vtools').append(b('plus', T.zin, zoom(1)), b('minus', T.zout, zoom(-1)), b('house', T.home, goHome), ...(mb ? [mb] : [])); if (framed) $('#vtools').append(h('a', {href: location.pathname + '?map=' + id, target: '_blank', rel: 'noopener', title: T.big, 'aria-label': T.big}, icon('external-link')));
  $('#popx').setAttribute('aria-label', T.close); $('#popx').onclick = closePop; addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });
  map.on('pointermove', e => $('#map').classList.toggle('hot', !e.dragging && state.tool === 'pan' && map.hasFeatureAtPixel(e.pixel, {hitTolerance: 3, layerFilter: l => !!l.get('rec')})));
  try { const o = {address: q.get('address'), x: q.get('x'), y: q.get('y'), lon: q.get('lon'), lat: q.get('lat'), scale: q.get('scale')}; if (o.address || o.x || o.lon) { const p = await place(o); map.getView().setCenter(p.c); map.getView().setResolution(scaleToRes(o.scale ? Math.max(100, num(o.scale)) : p.scale || 1000)); if (q.get('marker') !== null) await API.addMarker({x: o.x, y: o.y, lon: o.lon, lat: o.lat, address: o.address, label: q.get('marker')}); } else if (o.scale) map.getView().setResolution(scaleToRes(Math.max(100, num(o.scale)))); } catch (e) { toast(e.message, 'error'); }
  say('ready', API.getLayers()); window.webgis = {map, state, api: API};
})();
