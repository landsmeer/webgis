import {h, $, icon, btn, menu, toast, guard, dialog, field, select, confirmBox} from './ui.js';
import {state, on, emit, byId, active} from './core.js';
import {setSelection, shown, zoomTo} from './vector.js';
import {setValues, deleteFeatures, highlight} from './tools.js';
import {calcDialog, selectDialog, parseVal, exportDialog} from './panels.js';
const RH = 28; let rec = null, rows = [], sort = null, dir = 1, only = false, q = '', anchor = 0, W = {};
export function openTable(l) { if (!l || l.kind !== 'vector') return toast('Choose a vector layer in the Layers panel first.'); if (rec !== l) { sort = null; q = ''; only = false; W = {}; } rec = l; $('#table').hidden = false; document.body.classList.add('hastable'); build(); emit('resize'); }
export function closeTable() { rec = null; $('#table').hidden = true; document.body.classList.remove('hastable'); emit('resize'); }
export const tableOpen = () => !!rec;
function collect() {
  rows = shown(rec); if (only) rows = rows.filter(f => rec.sel.has(f)); if (q) { const s = q.toLowerCase(); rows = rows.filter(f => rec.fields.some(x => String(f.get(x.name) ?? '').toLowerCase().includes(s))); }
  const k = sort || '__fid', num = k === '__fid' || /int|real/.test(rec.fields.find(f => f.name === k)?.type), n = v => v === null || v === undefined || v === '';
  rows = [...rows].sort((a, b) => { const x = a.get(k), y = b.get(k); return n(x) ? (n(y) ? 0 : 1) : n(y) ? -1 : dir * (num ? x - y : String(x).localeCompare(String(y), undefined, {numeric: true})); });
}
function width(f) { return W[f.name] ||= Math.min(320, Math.max(90, f.name.length * 8 + 40, ...rows.slice(0, 60).map(r => String(r.get(f.name) ?? '').length * 7.2 + 24))); }
function build() {
  collect(); const T = $('#table');
  const s = h('input', {type: 'search', placeholder: 'Search in table', 'aria-label': 'Search in table', value: q, oninput: e => { q = e.target.value; collect(); draw(true); }});
  T.replaceChildren(h('div', {class: 'thead'}, h('h2', {}, rec.name), h('span', {id: 'tinfo', class: 'mut'}), h('div', {class: 'grow'}), s, h('label', {class: 'chk'}, h('input', {type: 'checkbox', checked: only, onchange: e => { only = e.target.checked; collect(); draw(true); }}), 'Selected only'),
    btn('square-function', 'Select by expression', () => selectDialog(rec)), btn('scan', 'Zoom to selection', () => rec.sel.size ? zoomTo([...rec.sel]) : toast('Nothing is selected.')), btn('calculator', 'Field calculator', () => calcDialog(rec)), btn('columns-3', 'Fields', e => fieldsMenu(e.currentTarget), {attrs: {'aria-haspopup': 'menu'}}), btn('trash-2', 'Delete selected features', async () => { if (!rec.sel.size) return toast('Nothing is selected.'); deleteFeatures(rec, rec.sel); }), btn('download', 'Export', () => exportDialog(rec)), btn('x', 'Close table', closeTable)),
  h('div', {class: 'tscroll', tabindex: 0, role: 'grid', 'aria-label': `Attributes of ${rec.name}`, onscroll: () => draw(), onclick: click, ondblclick: edit}, h('div', {class: 'thr', role: 'row'}), h('div', {class: 'tb0'})));
  draw(true);
}
function draw(reset) {
  if (!rec) return; const sc = $('#table .tscroll'); if (!sc) return; const hd = $('.thr', sc), bd = $('.tb0', sc); if (reset) sc.scrollTop = 0;
  const tot = 56 + rec.fields.reduce((s, f) => s + width(f), 0);
  if (reset || !hd.children.length) { hd.style.width = tot + 'px'; hd.replaceChildren(h('button', {type: 'button', style: 'width:56px', onclick: () => sorter('__fid')}, '#'), ...rec.fields.map(f => h('button', {type: 'button', role: 'columnheader', 'aria-sort': sort === f.name ? (dir > 0 ? 'ascending' : 'descending') : 'none', title: `${f.name} (${{int: 'whole number', real: 'decimal number', text: 'text', bool: 'yes/no'}[f.type]})`, style: `width:${width(f)}px`, onclick: () => sorter(f.name)}, f.name, sort === f.name ? icon(dir > 0 ? 'arrow-up' : 'arrow-down') : null))); }
  bd.style.cssText = `height:${rows.length * RH}px;width:${tot}px`; const a = Math.max(0, Math.floor(sc.scrollTop / RH) - 6), z = Math.min(rows.length, a + Math.ceil(sc.clientHeight / RH) + 14), out = [];
  for (let i = a; i < z; i++) { const f = rows[i]; out.push(h('div', {class: 'tr' + (rec.sel.has(f) ? ' sel' : ''), role: 'row', 'aria-selected': String(rec.sel.has(f)), 'data-i': i, style: `top:${i * RH}px`}, h('span', {class: 'rn', style: 'width:56px'}, String(f.get('__fid'))), rec.fields.map(x => { const v = f.get(x.name); return h('span', {role: 'gridcell', 'data-f': x.name, class: (x.type === 'int' || x.type === 'real' ? 'n' : '') + (v === null || v === undefined || v === '' ? ' nul' : ''), style: `width:${width(x)}px`}, v === null || v === undefined ? '' : String(v)); }))); }
  bd.replaceChildren(...out);
  info();
}
/* Update highlights in place: replacing the rows would swallow double-clicks */
function mark() { document.querySelectorAll('#table .tr').forEach(r => { const x = rec.sel.has(rows[+r.dataset.i]); r.classList.toggle('sel', x); r.setAttribute('aria-selected', String(x)); }); info(); }
const info = () => { $('#tinfo').textContent = `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}, ${rec.sel.size} selected`; };
function sorter(k) { if (sort === k || (!sort && k === '__fid')) dir = -dir; else { sort = k; dir = 1; } sort = k; collect(); draw(true); }
function click(e) { const r = e.target.closest('.tr'); if (!r || e.target.closest('input')) return; const i = +r.dataset.i, f = rows[i]; if (e.shiftKey) { getSelection()?.removeAllRanges(); setSelection(rec, rows.slice(Math.min(anchor, i), Math.max(anchor, i) + 1), e.ctrlKey || e.metaKey ? 'add' : 'set'); } else { anchor = i; setSelection(rec, [f], e.ctrlKey || e.metaKey ? 'toggle' : 'set'); } }
function edit(e) {
  const c = e.target.closest('[data-f]'), r = e.target.closest('.tr'); if (!r) return; const f = rows[+r.dataset.i];
  if (!c) return zoomTo([f]);
  if (state.editing !== rec.id && rec.geom !== 'none') return toast('To change values, first turn on editing with the pencil in the toolbar.');
  const x = rec.fields.find(y => y.name === c.dataset.f), i = h('input', {type: 'text', value: f.get(x.name) ?? ''}); let done = false;
  const save = guard(() => { if (done) return; done = true; const v = parseVal(i.value, x.type); if (v !== (f.get(x.name) ?? null)) setValues(rec, [[f, x.name, v]]); else draw(); });
  i.onblur = () => save().then(() => draw()); i.onkeydown = k => { k.stopPropagation(); if (k.key === 'Enter') i.blur(); if (k.key === 'Escape') { done = true; draw(); } }; const cell = $(`.tr[data-i="${r.dataset.i}"] [data-f="${CSS.escape(x.name)}"]`) || c; cell.replaceChildren(i); i.focus(); i.select();
}
function fieldsMenu(a) {
  const l = rec; menu(a, [{label: 'Add field', icon: 'plus', run: () => { const n = h('input', {type: 'text', maxlength: 60}), t = select([['text', 'Text'], ['int', 'Whole number'], ['real', 'Decimal number']], 'text'); return dialog('Add field', [field('Name', n), field('Type', t)], {ok: 'Add field', run: () => { const v = n.value.trim(); if (!v) throw new Error('Enter a name.'); if (l.fields.some(f => f.name === v) || /^(geometry|__fid)$/.test(v)) throw new Error('That name is already in use.'); l.fields.push({name: v, type: t.value}); l.src.getFeatures().forEach(f => f.set(v, null, true)); emit('fields', l); emit('dirty'); }}); }}, l.fields.length ? '-' : null, l.fields.length ? {head: 'Delete field'} : null,
    ...l.fields.map(f => ({label: f.name, icon: 'trash-2', run: async () => { if (!await confirmBox('Delete field', `Delete the field “${f.name}” and all its values? This cannot be undone here; your original file stays as it is.`, 'Delete field')) return; const s = l.style; l.fields = l.fields.filter(x => x !== f); l.src.getFeatures().forEach(x => x.unset(f.name, true)); if (s.field === f.name) { s.mode = 'single'; s.field = ''; } if (s.label.field === f.name) { s.label.on = false; s.label.field = ''; } const v = await import('./vector.js'); if (l.filter) { try { v.setFilter(l, l.filter); } catch (e) { v.setFilter(l, ''); toast('The filter used this field, so it was removed.'); } } v.restyle(l); emit('fields', l); }}))]);
}
on('data', l => { if (l === rec && rec) { collect(); draw(); } }); on('fields', l => { if (l === rec && rec) { collect(); draw(true); $('#table .thr').replaceChildren(); draw(); } });
on('selection', l => { if (l === rec && rec) { if (only) { collect(); draw(); } else mark(); const i = rec.sel.size === 1 ? rows.indexOf([...rec.sel][0]) : -1, s = $('#table .tscroll'); if (i >= 0 && s && (i * RH < s.scrollTop || (i + 2) * RH > s.scrollTop + s.clientHeight)) { s.scrollTop = Math.max(0, i * RH - s.clientHeight / 2); } } });
on('removed', l => { if (l === rec) closeTable(); }); on('active', () => { const l = active(); if (rec && l && l !== rec && l.kind === 'vector') openTable(l); });
on('resize', () => requestAnimationFrame(() => rec && draw()));
