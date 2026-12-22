import {h, $, icon, btn, menu, toast, guard, dialog, field, select, confirmBox, prompt1, progress} from './ui.js';
import {state, on, emit, active, byId, setActive, removeLayer, syncZ, zoomExtent, transformExtent, measure, fmtLen, fmtArea, fmtCoord, crsLabel, transform, RD, LL, map, addLayer} from './core.js';
import {restyle, reclass, setSelection, setFilter, zoomTo, addVector, shown, ordered} from './vector.js';
import {RAMPS, rampColor} from './style.js';
import {highlight, toggleEdit, setValues, deleteFeatures} from './tools.js';
import {FUNCTIONS, compile} from './expr.js';
import {TOOLS} from './geoproc.meta.js';
import {openTable} from './table.js';
import {discover, addService, setBasemap, BASEMAPS, OVERLAYS, FEATURES, loadWFS} from './services.js';

/* ---------- layer list ---------- */
const collapsed = new Set(); let dragId = null;
const GEOMIC = {point: 'circle-dot', line: 'spline', polygon: 'pentagon', mixed: 'layers', none: 'table-2'};
export function swatch(rec, color) {
  const s = rec.style, c = color || s.color, g = rec.geom;
  if (g === 'line') return h('i', {class: 'sw line', style: `background:${c};height:${Math.min(s.lineWidth, 6)}px`});
  if (g === 'point') return h('i', {class: 'sw pt', style: `background:${c};box-shadow:0 0 0 1px ${s.stroke}`});
  return h('i', {class: 'sw', style: `border-color:${s.width ? s.stroke : 'transparent'}`}, h('b', {style: `background:${c};opacity:${Math.max(s.fill, .1)}`}));
}
export function renderLayers() {
  const box = $('#layerlist'), focus = document.activeElement?.closest?.('[data-id]')?.dataset.id; box.replaceChildren();
  $('#layerhint').hidden = state.layers.some(l => !l.basemap);
  for (const l of state.layers) {
    const cls = l.kind === 'vector' && l.style.mode !== 'single' && l.style.classes.length;
    const row = h('li', {class: 'lay' + (state.active === l.id ? ' act' : '') + (l.visible ? '' : ' off'), 'data-id': l.id, draggable: true,
      ondragstart: e => { dragId = l.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.name); row.classList.add('drag'); }, ondragend: () => { dragId = null; row.classList.remove('drag'); box.querySelectorAll('.over,.under').forEach(x => x.classList.remove('over', 'under')); },
      ondragover: e => { if (!dragId) return; e.preventDefault(); const u = e.offsetY > row.offsetHeight / 2; row.classList.toggle('under', u); row.classList.toggle('over', !u); }, ondragleave: () => row.classList.remove('over', 'under'),
      ondrop: e => { if (!dragId) return; e.preventDefault(); e.stopPropagation(); moveLayer(dragId, l.id, row.classList.contains('under')); }, oncontextmenu: e => { e.preventDefault(); setActive(l.id); menu(row, layerMenu(l), {left: e.clientX, bottom: e.clientY}); }},
    h('div', {class: 'lrow'},
      h('input', {type: 'checkbox', checked: l.visible, 'aria-label': `Show ${l.name}`, onchange: e => { l.visible = e.target.checked; l.ol.setVisible(l.visible); emit('layers'); emit('dirty'); }}),
      cls ? h('button', {type: 'button', class: 'chev' + (collapsed.has(l.id) ? ' shut' : ''), 'aria-label': 'Show or hide the legend', 'aria-expanded': String(!collapsed.has(l.id)), onclick: () => { collapsed.has(l.id) ? collapsed.delete(l.id) : collapsed.add(l.id); renderLayers(); }}, icon('chevron-down')) : l.kind === 'vector' && l.geom !== 'none' ? h('span', {class: 'swb'}, swatch(l)) : icon(l.kind === 'vector' ? 'table-2' : l.basemap ? 'map' : l.kind === 'raster' ? 'grid-3x3' : 'globe'),
      h('button', {type: 'button', class: 'lname', title: l.name, onclick: () => setActive(l.id), ondblclick: () => l.kind === 'vector' ? openStyle(l) : zoomLayer(l)}, l.name),
      state.editing === l.id ? h('span', {class: 'flag', title: 'Being edited'}, icon('pencil')) : null, l.filter ? h('span', {class: 'flag', title: 'Filter: ' + l.filter}, icon('filter')) : null,
      l.kind === 'vector' ? h('span', {class: 'cnt'}, String(l.src.getFeatures().length)) : null,
      h('button', {type: 'button', class: 'more', 'aria-label': `Options for ${l.name}`, 'aria-haspopup': 'menu', onclick: e => { setActive(l.id); menu(box.querySelector(`[data-id="${l.id}"] .more`) || e.currentTarget, layerMenu(l)); }}, icon('ellipsis'))),
    cls && !collapsed.has(l.id) ? h('ul', {class: 'leg'}, l.style.classes.map(c => h('li', {class: c.off ? 'off' : ''}, h('label', {}, h('input', {type: 'checkbox', checked: !c.off, 'aria-label': `Show ${c.label}`, onchange: e => { c.off = !e.target.checked; restyle(l); }}), h('span', {class: 'swb'}, swatch(l, c.color)), c.label)))) : null);
    box.append(row);
  }
  if (focus) box.querySelector(`[data-id="${focus}"] .lname`)?.focus();
}
function moveLayer(id, target, below) { if (id === target) return; const l = byId(id); state.layers = state.layers.filter(x => x !== l); state.layers.splice(state.layers.findIndex(x => x.id === target) + (below ? 1 : 0), 0, l); syncZ(); emit('layers'); emit('dirty'); }
const shift = (l, d) => { const i = state.layers.indexOf(l), j = i + d; if (j < 0 || j >= state.layers.length) return; state.layers.splice(i, 1); state.layers.splice(j, 0, l); syncZ(); emit('layers'); emit('dirty'); };
export function zoomLayer(l) { if (l.kind === 'vector') { if (!l.src.getFeatures().some(f => f.getGeometry())) return toast('This layer has nothing to zoom to.'); zoomExtent(l.src.getExtent()); } else if (l.extent) zoomExtent(l.extent, l.crs); else zoomExtent([10000, 305000, 280000, 620000], RD); }
export function layerMenu(l) {
  const v = l.kind === 'vector', i = state.layers.indexOf(l);
  return [!(l.kind === 'tile' || l.kind === 'wms') && l.geom !== 'none' && {label: 'Zoom to layer', icon: 'scan', run: () => zoomLayer(l)}, v && {label: 'Open attribute table', icon: 'table-2', key: 'F6', run: () => openTable(l)}, v && l.geom !== 'none' && {label: 'Style and labels', icon: 'palette', run: () => openStyle(l)}, !v && {label: 'Transparency', icon: 'sliders-horizontal', run: () => openStyle(l)},
    v && l.geom !== 'none' && {label: state.editing === l.id ? 'Stop editing' : 'Edit this layer', icon: 'pencil', run: () => { if (state.editing && state.editing !== l.id) toggleEdit(); toggleEdit(l); }}, v && {label: l.filter ? 'Change filter' : 'Filter', icon: 'filter', run: () => filterDialog(l)}, v && {label: 'Export', icon: 'download', run: () => exportDialog(l)},
    '-', {label: 'Rename', icon: 'pencil', run: async () => { const n = await prompt1('Rename layer', 'Name', l.name, 'Rename'); if (n) { l.name = n; emit('layers'); emit('dirty'); emit('active'); } }}, v && {label: 'Duplicate', icon: 'copy', run: () => duplicate(l, ordered(l), l.name + ' copy')}, {label: 'Move up', icon: 'arrow-up', disabled: i === 0, run: () => shift(l, -1)}, {label: 'Move down', icon: 'arrow-down', disabled: i === state.layers.length - 1, run: () => shift(l, 1)},
    '-', {label: 'Remove layer', icon: 'trash-2', danger: true, run: async () => { if (!v || await confirmBox('Remove layer', `Remove “${l.name}” from this project? The original file on your computer stays as it is, but changes you made here and did not export are lost.`, 'Remove layer')) removeLayer(l); }}];
}
export const duplicate = (l, fs, name) => addVector(name, fs.map(f => f.clone()), {crs: state.crs, geom: l.geom, fields: l.fields.map(f => ({...f})), style: JSON.parse(JSON.stringify(l.style)), zoom: false}).then(r => { r.srcCRS = l.srcCRS; return r; });

/* ---------- right-hand panel ---------- */
let side = null;
export function openSide(title, body, kind, sub) { side = kind; $('#side').hidden = false; $('#side h2').textContent = title; $('#sidesub').textContent = sub || ''; $('#sidebody').replaceChildren(...[body].flat(9).filter(Boolean)); document.body.classList.add('hasside'); emit('resize'); }
export function closeSide() { side = null; $('#side').hidden = true; document.body.classList.remove('hasside'); highlight(null); emit('resize'); }
on('active', () => { const l = active(); if (side === 'style') l && l.geom !== 'none' ? openStyle(l) : closeSide(); });
on('removed', () => { if (side === 'info') closeSide(); });

const range = (v, min, max, step, f, fmt = x => x) => { const o = h('output', {}, fmt(v)); return h('div', {class: 'rng'}, h('input', {type: 'range', min, max, step, value: v, oninput: e => { o.textContent = fmt(+e.target.value); f(+e.target.value); }}), o); };
const color = (v, f, label) => h('input', {type: 'color', value: v, 'aria-label': label, oninput: e => f(e.target.value)});
const pct = v => Math.round(v * 100) + '%';
export function openStyle(l) {
  setActive(l.id); const again = () => openStyle(l), B = [];
  B.push(h('section', {}, field('Layer opacity', range(l.opacity, 0, 1, .05, v => { l.opacity = v; l.ol.setOpacity(v); emit('dirty'); }, pct))));
  if (l.kind !== 'vector') return openSide('Layer settings', B, 'style', l.name);
  const s = l.style, up = () => restyle(l), names = l.fields.map(f => f.name), numeric = l.fields.filter(f => f.type === 'int' || f.type === 'real').map(f => f.name);
  const seg = h('div', {class: 'seg', role: 'radiogroup', 'aria-label': 'Colour by'}, [['single', 'One colour'], ['cat', 'Categories'], ['grad', 'Number ranges']].map(([m, t]) => h('button', {type: 'button', role: 'radio', 'aria-checked': String(s.mode === m), onclick: () => { if (m === 'grad' && !numeric.length) return toast('This layer has no number fields.'); if (m === 'cat' && !names.length) return toast('This layer has no fields.'); s.mode = m; if (m !== 'single') { const ok = m === 'grad' ? numeric : names; if (!ok.includes(s.field)) s.field = ok[0]; reclass(l); } else restyle(l); again(); }}, t)));
  const cls = [];
  if (s.mode === 'single') cls.push(field(l.geom === 'line' ? 'Line colour' : 'Colour', color(s.color, v => { s.color = v; up(); }, 'Colour')));
  else {
    cls.push(field('Field', select(s.mode === 'grad' ? numeric : names, s.field, v => { s.field = v; reclass(l); again(); })));
    if (s.mode === 'grad') cls.push(h('div', {class: 'two'}, field('Ranges', select([3, 4, 5, 6, 7, 8, 9].map(n => [n, n]), s.n, v => { s.n = +v; reclass(l); again(); })), field('Divide by', select([['quantile', 'Equal count'], ['equal', 'Equal steps']], s.method, v => { s.method = v; reclass(l); again(); }))),
      h('div', {class: 'ramps', role: 'radiogroup', 'aria-label': 'Colour ramp'}, Object.keys(RAMPS).map(r => h('button', {type: 'button', role: 'radio', 'aria-checked': String(s.ramp === r), 'aria-label': r, title: r, style: `background:linear-gradient(90deg,${RAMPS[r].join(',')})`, onclick: () => { s.ramp = r; reclass(l); again(); }}))));
    cls.push(h('ul', {class: 'classes'}, s.classes.map(c => h('li', {}, color(c.color, v => { c.color = v; up(); }, 'Colour of ' + c.label), h('input', {type: 'text', value: c.label, 'aria-label': 'Legend text', onchange: e => { c.label = e.target.value; emit('layers'); emit('dirty'); }}), h('span', {class: 'cnt'}, c.n ?? '')))), h('button', {type: 'button', onclick: () => { reclass(l); again(); }}, 'Recalculate classes'));
  }
  B.push(h('section', {}, h('h3', {}, 'Colour'), seg, cls));
  const sym = [];
  if (l.geom !== 'line') sym.push(field('Fill opacity', range(s.fill, 0, 1, .05, v => { s.fill = v; up(); }, pct)), h('div', {class: 'two'}, field('Outline', color(s.stroke, v => { s.stroke = v; up(); }, 'Outline colour')), field('Outline width', range(s.width, 0, 6, .25, v => { s.width = v; up(); }, v => v + ' px'))));
  if (l.geom === 'line' || l.geom === 'mixed') sym.push(field('Line width', range(s.lineWidth, .5, 12, .5, v => { s.lineWidth = v; up(); }, v => v + ' px')));
  if (l.geom === 'point' || l.geom === 'mixed') sym.push(field('Point size', range(s.size, 2, 24, 1, v => { s.size = v; up(); }, v => v + ' px')));
  if (l.geom !== 'point') sym.push(field('Line pattern', select([['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']], s.dash, v => { s.dash = v; up(); })));
  B.push(h('section', {}, h('h3', {}, 'Symbol'), sym));
  const L = s.label;
  B.push(h('section', {}, h('h3', {}, 'Labels'), field('Label with', select([['', 'No labels'], ...names.map(n => [n, n])], L.on ? L.field : '', v => { L.on = !!v; L.field = v; up(); again(); })), L.on ? [h('div', {class: 'two'}, field('Text colour', color(L.color, v => { L.color = v; up(); }, 'Text colour')), field('Text size', range(L.size, 8, 28, 1, v => { L.size = v; up(); }, v => v + ' px'))), field('Show from scale', select([[1000, '1:1 000'], [2500, '1:2 500'], [5000, '1:5 000'], [10000, '1:10 000'], [25000, '1:25 000'], [100000, '1:100 000'], [1e12, 'Always']], L.maxScale, v => { L.maxScale = +v; up(); }))] : null));
  openSide('Style and labels', B, 'style', l.name);
}

/* ---------- identify ---------- */
const val = v => v === null || v === undefined || v === '' ? h('em', {}, 'empty') : /^https:\/\/\S+$/.test(v) ? h('a', {href: v, target: '_blank', rel: 'noopener noreferrer'}, v) : typeof v === 'number' ? String(v) : String(v);
const dl = rows => h('table', {class: 'kv'}, h('tbody', {}, rows.map(([k, v]) => h('tr', {}, h('th', {scope: 'row'}, k), h('td', {}, val(v))))));
function derived(g) { const t = g.getType(), m = measure(g); return /Polygon/.test(t) ? [['Area', fmtArea(m.area)], ['Perimeter', fmtLen(m.perimeter)]] : /Line/.test(t) ? [['Length', fmtLen(m.length)]] : t === 'Point' ? [['Position', fmtCoord(g.getCoordinates())]] : []; }
export function featureCard(rec, f, open = true) {
  const g = f.getGeometry(), editing = state.editing === rec.id;
  const body = editing ? h('div', {class: 'form'}, rec.fields.map(x => field(x.name, h('input', {type: 'text', inputmode: x.type === 'text' ? 'text' : 'decimal', value: f.get(x.name) ?? '', onchange: guard(e => { setValues(rec, [[f, x.name, parseVal(e.target.value, x.type)]]); })}))), rec.fields.length ? null : h('p', {class: 'mut'}, 'This layer has no fields yet. Add one in the attribute table.')) : dl(rec.fields.map(x => [x.name, f.get(x.name)]));
  const d = h('details', {class: 'card', open}, h('summary', {}, h('b', {}, rec.name), h('span', {}, rec.style.label.field && f.get(rec.style.label.field) ? String(f.get(rec.style.label.field)) : `Feature ${f.get('__fid')}`)), body, g ? dl(derived(g)) : null, h('div', {class: 'acts'}, g ? h('button', {type: 'button', onclick: () => zoomTo([f])}, 'Zoom to') : null, h('button', {type: 'button', onclick: () => { setActive(rec.id); setSelection(rec, [f]); }}, 'Select'), editing ? h('button', {type: 'button', class: 'danger', onclick: () => { deleteFeatures(rec, [f]); closeSide(); }}, 'Delete') : null));
  d.addEventListener('pointerenter', () => highlight(g)); return d;
}
export function parseVal(v, type) { if (v === '' || v === null || v === undefined) return null; if (type === 'int' || type === 'real') { const n = +String(v).replace(',', '.'); if (!isFinite(n)) throw new Error(`“${v}” is not a number.`); return type === 'int' ? Math.round(n) : n; } return String(v); }
let idSeq = 0;
on('identify', async ({hits, coord, quiet}) => {
  const wms = state.layers.filter(l => l.kind === 'wms' && l.visible);
  if (quiet && !hits.length && side !== 'info') return; // panning: only react to a click on a feature
  const my = ++idSeq, ll = transform(coord, state.crs, LL), rd = transform(coord, state.crs, RD), nl = ll[0] > 3 && ll[0] < 7.4 && ll[1] > 50.6 && ll[1] < 53.8, holder = h('div');
  openSide('Identify', [hits.slice(0, 30).map((x, i) => featureCard(x.rec, x.f, i < 2)), holder, !hits.length && !wms.length ? h('p', {class: 'mut'}, 'No features here. Click on a feature in a visible layer.') : null, h('details', {class: 'card'}, h('summary', {}, h('b', {}, 'Coordinates')), dl([nl && ['RD New', fmtCoord(rd, RD)], ['WGS 84', fmtCoord(ll, LL)]].filter(Boolean)))], 'info');
  highlight(hits[0]?.f.getGeometry());
  for (const l of wms) {
    const url = l.ol.getSource().getFeatureInfoUrl(coord, map.getView().getResolution(), state.crs, {INFO_FORMAT: 'application/json', FEATURE_COUNT: 10}); if (!url) continue;
    const w = h('p', {class: 'mut'}, `Asking ${l.name}…`); holder.append(w);
    fetch(url).then(r => r.json()).then(j => { if (my !== idSeq) return; const fs = j.features || []; w.replaceWith(...(fs.length ? fs.map(f => h('details', {class: 'card', open: fs.length < 3}, h('summary', {}, h('b', {}, l.name)), dl(Object.entries(f.properties || {})))) : [h('p', {class: 'mut'}, `${l.name}: nothing here.`)])); }).catch(() => w.replaceWith(h('p', {class: 'mut'}, `${l.name} gives no information about this spot.`)));
  }
});
on('drawn', ({rec, f}) => openSide('New feature', featureCard(rec, f), 'info', rec.name));

/* ---------- dialogs ---------- */
export function exprInput(l, value = '', ph = '') {
  const t = h('textarea', {rows: 3, spellcheck: 'false', placeholder: ph}, value); t.value = value; const st = h('p', {class: 'live', 'aria-live': 'polite'});
  const ins = s => { t.setRangeText(s, t.selectionStart, t.selectionEnd, 'end'); t.focus(); check(); };
  const check = () => { t.fn = null; if (!t.value.trim()) return st.textContent = ''; try { t.fn = compile(t.value, l.fields.map(f => f.name)); st.className = 'live'; st.textContent = t.preview ? t.preview(t.fn) : ''; } catch (e) { st.className = 'live bad'; st.textContent = e.message; } };
  t.addEventListener('input', check); setTimeout(check);
  const vals = h('div', {class: 'chips'});
  const el = [t, st, h('div', {class: 'two'}, field('Insert field', select([['', 'Choose…'], ...l.fields.map(f => [f.name, f.name])], '', v => { if (!v) return; ins(`"${v.replace(/"/g, '""')}"`); vals.replaceChildren(...[...new Set(l.src.getFeatures().slice(0, 5000).map(f => f.get(v)))].filter(x => x !== null && x !== undefined).slice(0, 14).map(x => h('button', {type: 'button', onclick: () => ins(typeof x === 'number' ? String(x) : `'${String(x).replace(/'/g, "''")}'`)}, String(x).slice(0, 30)))); })), field('Insert function', select([['', 'Choose…'], ...FUNCTIONS.map(f => [f, f])], '', v => v && ins(v.replace('()', '('))))), vals];
  return {t, el, get: () => { check(); if (!t.fn) throw new Error(t.value.trim() ? st.textContent : 'Enter an expression.'); return t.fn; }};
}
export function filterDialog(l) {
  const x = exprInput(l, l.filter, `"field" = 'value' AND $area > 100`); x.t.preview = fn => `${l.src.getFeatures().filter(fn).length} of ${l.src.getFeatures().length} features match`;
  return dialog(`Filter ${l.name}`, [h('p', {}, 'Only features that match are shown. Leave this empty to show everything.'), ...x.el], {ok: 'Apply filter', wide: true, run: () => { if (x.t.value.trim()) x.get(); setFilter(l, x.t.value.trim()); }});
}
export function selectDialog(l) {
  const x = exprInput(l, '', `"field" ILIKE '%text%'`); x.t.preview = fn => `${shown(l).filter(fn).length} features match`;
  return dialog(`Select in ${l.name}`, x.el, {ok: 'Select', wide: true, run: () => { const fn = x.get(), fs = shown(l).filter(fn); setSelection(l, fs); toast(`${fs.length} features selected.`); }});
}
export function calcDialog(l) {
  const nm = h('input', {type: 'text', maxlength: 60}), ty = select([['real', 'Decimal number'], ['int', 'Whole number'], ['text', 'Text']], 'real'), tgt = select([['', 'A new field'], ...l.fields.map(f => [f.name, f.name])], '', v => { nw.hidden = !!v; }), nw = h('div', {class: 'two'}, field('New field name', nm), field('Type', ty)), only = h('input', {type: 'checkbox', checked: l.sel.size > 0, disabled: !l.sel.size}), x = exprInput(l, '', 'round($area, 1)');
  x.t.preview = fn => { const f = l.src.getFeatures()[0]; return f ? `First feature: ${fn(f) ?? 'empty'}` : ''; };
  return dialog(`Field calculator, ${l.name}`, [field('Write the result to', tgt), nw, ...x.el, h('label', {class: 'chk'}, only, `Only the ${l.sel.size} selected features`)], {ok: 'Calculate', wide: true, run: () => {
    const fn = x.get(), n = tgt.value || nm.value.trim(); if (!n) throw new Error('Enter a name for the new field.'); let t = l.fields.find(f => f.name === n); if (!tgt.value) { if (t || /^(geometry|__fid)$/.test(n)) throw new Error(`The name “${n}” is already in use.`); }
    const type = t?.type || ty.value, fs = only.checked ? [...l.sel] : l.src.getFeatures(), conv = v => v === null || v === undefined || (typeof v === 'number' && !isFinite(v)) ? null : type === 'text' ? String(v) : (v = +v, isFinite(v) ? (type === 'int' ? Math.round(v) : v) : null), ch = fs.map(f => [f, n, conv(fn(f))]);
    if (!t) l.fields.push({name: n, type}); setValues(l, ch); emit('fields', l); toast(`${ch.length} values calculated.`);
  }});
}
export function exportDialog(l) {
  const fs = select([['gpkg', 'GeoPackage (.gpkg), best for QGIS'], ['shp', 'Shapefile (.zip)'], ['geojson', 'GeoJSON'], ['csv', 'CSV with WKT geometry'], ['kml', 'KML for Google Earth']], 'gpkg', v => { cw.hidden = v === 'kml'; }), c = select([...new Set([RD, LL, 'EPSG:3857'])].map(x => [x, crsLabel(x)]), [RD, LL, 'EPSG:3857'].includes(l.srcCRS) ? l.srcCRS : state.crs), cw = field('Coordinate system', c), only = select([['all', `All ${l.src.getFeatures().length} features`], ...(l.filter ? [['shown', `The ${shown(l).length} filtered features`]] : []), ...(l.sel.size ? [['sel', `The ${l.sel.size} selected features`]] : [])], l.sel.size ? 'sel' : l.filter ? 'shown' : 'all');
  return dialog(`Export ${l.name}`, [field('File type', fs), cw, field('Features', only)], {ok: 'Export', run: async () => { const {exportLayer} = await import('./io.js'); await exportLayer(l, only.value === 'sel' ? [...l.sel] : only.value === 'shown' ? shown(l) : ordered(l), fs.value, c.value); }});
}
export function newLayerDialog() {
  const n = h('input', {type: 'text', value: 'New layer'}), g = select([['point', 'Points'], ['line', 'Lines'], ['polygon', 'Polygons']], 'polygon'), f = h('input', {type: 'text', value: 'name, remark'});
  return dialog('New layer', [field('Name', n), field('Type', g), field('Fields', f, 'Separate names with commas. You can add number fields later in the attribute table.')], {ok: 'Create layer', run: async () => { if (!n.value.trim()) throw new Error('Enter a name.'); const names = [...new Set(f.value.split(',').map(x => x.trim()).filter(Boolean))]; const r = await addVector(n.value.trim(), [], {crs: state.crs, geom: g.value, fields: names.map(x => ({name: x, type: 'text'})), zoom: false}); if (state.editing) toggleEdit(); toggleEdit(r); }});
}
export function serviceDialog(kind = 'wms') {
  const k = select([['wms', 'WMS, map images'], ['wmts', 'WMTS, map tiles'], ['wfs', 'WFS, features'], ['xyz', 'XYZ, tile address']], kind, () => { list.replaceChildren(); xn.hidden = k.value !== 'xyz'; u.placeholder = k.value === 'xyz' ? 'https://example.com/{z}/{x}/{y}.png' : 'https://service.pdok.nl/…'; go.textContent = k.value === 'xyz' ? 'Add layer' : 'Show layers'; }), u = h('input', {type: 'url', placeholder: 'https://service.pdok.nl/…', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } }}), n = h('input', {type: 'text', value: 'Tile layer'}), xn = field('Name', n), list = h('div', {class: 'found'}); xn.hidden = kind !== 'xyz';
  const go = h('button', {type: 'button', class: 'pri', onclick: async () => {
    go.disabled = true; list.replaceChildren(h('p', {class: 'mut'}, 'Reading the service…'));
    try { if (k.value === 'xyz') { if (!/^https:\/\/.+\{z\}.*\{[xy]\}/.test(u.value)) throw new Error('The address must start with https:// and contain {z}, {x} and {y}.'); await addService({type: 'xyz', name: n.value || 'Tile layer', url: u.value.trim()}); list.replaceChildren(h('p', {}, 'Layer added.')); } else { const ls = await discover(k.value, u.value), q = h('input', {type: 'search', placeholder: `Search ${ls.length} layers`, 'aria-label': 'Search layers', oninput: () => draw()}), ul = h('ul'); const draw = () => ul.replaceChildren(...ls.filter(l => (l.title + l.id).toLowerCase().includes(q.value.toLowerCase())).slice(0, 300).map(l => h('li', {}, h('span', {}, l.title, h('small', {}, l.id)), h('button', {type: 'button', onclick: guard(async e => { const b = e.currentTarget; b.disabled = true; try { await l.make(); b.textContent = 'Added'; } finally { b.disabled = false; } })}, 'Add')))); draw(); list.replaceChildren(q, ul); } } catch (e) { list.replaceChildren(h('p', {class: 'err'}, e.message)); } go.disabled = false;
  }}, kind === 'xyz' ? 'Add layer' : 'Show layers');
  return dialog('Add a web service', [field('Type', k), xn, field('Address', u), go, list], {wide: true, cancel: 'Close'});
}
export function toolPanel(id) {
  const t = TOOLS.find(x => x.id === id), vec = f => state.layers.filter(l => l.kind === 'vector' && l.geom !== 'none' && (!f || l.geom === f || l.geom === 'mixed'));
  const src = vec(t.need); if (!src.length) return toast(t.need ? `Add a ${t.need} layer first.` : 'Add a vector layer first, for example a shapefile.');
  const a = active(), first = src.includes(a) ? a : src[0], P = {};
  const inp = select(src.map(l => [l.id, l.name]), first.id, () => sync()), only = h('input', {type: 'checkbox'}), ol = h('span'), ov = t.overlay ? select([], null) : null, out = h('input', {type: 'text'}), fld = {};
  const pr = (t.params || []).map(p => { if (p.type === 'check') { const c = h('input', {type: 'checkbox'}); P[p.k] = () => c.checked; return h('label', {class: 'chk'}, c, p.label); } if (p.type === 'field') { const s = fld.s = select([], ''); P[p.k] = () => s.value; return field(p.label, s); } const i = h('input', {type: 'text', inputmode: 'decimal', value: p.value}); P[p.k] = () => +i.value.replace(',', '.'); return field(p.label, i); });
  function sync() { const l = byId(inp.value); only.disabled = !l.sel.size; only.checked = l.sel.size > 0; ol.textContent = l.sel.size ? `Only the ${l.sel.size} selected features` : 'Only selected features (none selected)'; out.value = `${l.name}, ${t.name.toLowerCase()}`; if (ov) { const os = vec(t.overlayGeom || (id === 'intersection' ? null : 'polygon')).filter(x => x !== l); ov.replaceChildren(...os.map(o => h('option', {value: o.id}, o.name))); } if (fld.s) fld.s.replaceChildren(h('option', {value: ''}, 'Nothing, merge everything'), ...l.fields.map(f => h('option', {value: f.name}, f.name))); }
  const err = h('p', {class: 'err', role: 'alert'}), run = h('button', {type: 'button', class: 'pri', onclick: async () => {
    const l = byId(inp.value), o = ov && byId(ov.value); err.textContent = ''; if (!l) return err.textContent = 'That layer was removed. Open the tool again.'; if (ov && !o) return err.textContent = 'This tool needs a second layer. Add one first.'; run.disabled = true; const done = progress(`${t.name}…`);
    try { const {runTool} = await import('./geoproc.js'); await new Promise(r => setTimeout(r, 30)); const r = await runTool(id, only.checked ? [...l.sel] : shown(l), {params: Object.fromEntries(Object.entries(P).map(([k, f]) => [k, f()])), overlay: o && shown(o), onProgress: (i, n) => done.text(`${t.name}… ${i} of ${n}`)}); if (r.feats.length) { await addVector(out.value || t.name, r.feats, {crs: state.crs, zoom: false}).then(x => { x.srcCRS = l.srcCRS; }); toast(`${r.feats.length} features created. ${r.note || ''}`); } else toast(r.note); } catch (e) { console.error(e); err.textContent = e.message || String(e); } done(); run.disabled = false;
  }}, 'Run ' + t.name.toLowerCase());
  openSide(t.name, [h('section', {}, h('p', {}, t.about), field('Layer', inp), h('label', {class: 'chk'}, only, ol), ov ? field(t.overlay, ov) : null, pr, field('Name of the result', out), run, err)], 'tool'); sync();
}
