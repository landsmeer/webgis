/* Small UI toolkit: elements, icons, menus, dialogs, messages */
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k === 'html') e.innerHTML = v; else if (['value', 'checked', 'disabled', 'selected', 'textContent'].includes(k)) e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false)); return e;
}
import {ICONS} from './icons.js';
export function icon(n) { const s = h('span', {class: 'ic', 'aria-hidden': 'true'}); s.innerHTML = ICONS[n] || ''; return s; }
export const btn = (ic, label, onclick, o = {}) => h('button', {type: 'button', class: 'tb ' + (o.class || ''), title: o.title || label, 'aria-label': label, onclick, ...(o.attrs || {})}, icon(ic), o.text ? h('span', {}, o.text) : null);

export function toast(msg, kind = '') {
  const t = h('div', {class: 'toast ' + kind, role: kind === 'error' ? 'alert' : 'status'}, h('span', {}, msg), h('button', {type: 'button', 'aria-label': 'Dismiss', onclick: () => t.remove()}, icon('x')));
  $('#toasts').append(t); while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
  setTimeout(() => t.remove(), kind === 'error' ? 12000 : 5000);
}
export function progress(msg) { const s = h('span', {}, msg), t = h('div', {class: 'toast busy', role: 'status'}, h('i', {class: 'spin'}), s); $('#toasts').append(t); const f = () => t.remove(); f.text = m => { s.textContent = m; }; return f; }
export const guard = f => async (...a) => { try { return await f(...a); } catch (e) { console.error(e); toast(e.message || String(e), 'error'); } };

let openMenu;
export function closeMenu() { openMenu?.remove(); openMenu = null; document.querySelectorAll('[aria-expanded=true][aria-haspopup]').forEach(b => b.setAttribute('aria-expanded', 'false')); }
/** items: {label, icon, hint, run, danger, disabled, checked} | '-' | {head} */
export function menu(anchor, items, at) {
  const was = openMenu?.anchor === anchor; closeMenu(); if (was && !at) return;
  const m = h('div', {class: 'menu', role: 'menu'}, items.filter(Boolean).map(i => i === '-' ? h('hr') : i.head ? h('div', {class: 'mhead'}, i.head) : h('button', {type: 'button', role: i.checked === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': i.checked === undefined ? null : String(!!i.checked), class: i.danger ? 'danger' : '', disabled: i.disabled, onclick: () => { closeMenu(); anchor?.focus?.(); guard(i.run)(); }}, icon(i.checked ? 'check' : i.icon), h('span', {}, i.label, i.hint ? h('small', {}, i.hint) : null), i.key ? h('kbd', {}, i.key) : null)));
  document.body.append(m); m.anchor = anchor; openMenu = m; anchor?.setAttribute?.('aria-expanded', 'true');
  const r = at || anchor.getBoundingClientRect(), W = m.offsetWidth, H = m.offsetHeight;
  m.style.left = Math.max(6, Math.min(r.left, innerWidth - W - 6)) + 'px'; m.style.top = Math.max(6, Math.min((r.bottom ?? r.top) + 4, innerHeight - H - 6)) + 'px';
  const bs = [...m.querySelectorAll('button:not(:disabled)')]; bs[0]?.focus();
  m.addEventListener('keydown', e => { const i = bs.indexOf(document.activeElement); if (e.key === 'ArrowDown') { bs[(i + 1) % bs.length].focus(); e.preventDefault(); } else if (e.key === 'ArrowUp') { bs[(i - 1 + bs.length) % bs.length].focus(); e.preventDefault(); } else if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); anchor?.focus?.(); } });
}
addEventListener('pointerdown', e => { if (openMenu && !openMenu.contains(e.target) && !openMenu.anchor?.contains?.(e.target)) closeMenu(); }, true);

/** Modal dialog. Resolves with the value `ok` returns, or null when closed. */
export function dialog(title, body, {ok = 'OK', run, wide, cancel = 'Cancel'} = {}) {
  return new Promise(res => {
    const err = h('p', {class: 'err', role: 'alert'}), okB = run ? h('button', {class: 'pri', type: 'submit'}, ok) : null; let out = null;
    const d = h('dialog', {class: wide ? 'wide' : '', 'aria-label': title}, h('form', {method: 'dialog', novalidate: true, onsubmit: async e => {
      e.preventDefault(); if (!run) return d.close(); err.textContent = ''; okB.disabled = true;
      try { const v = await run(); if (v !== false) { out = v ?? true; d.close(); } } catch (x) { console.error(x); err.textContent = x.message || String(x); } okB.disabled = false;
    }}, h('header', {}, h('h2', {}, title), h('button', {type: 'button', class: 'tb', 'aria-label': 'Close', onclick: () => d.close()}, icon('x'))), h('div', {class: 'dbody'}, body, err), h('footer', {}, cancel ? h('button', {type: 'button', onclick: () => d.close()}, run ? cancel : 'Close') : null, okB)));
    d.addEventListener('close', () => { d.remove(); res(out); }); document.body.append(d); d.showModal(); d.querySelector('.dbody input,.dbody select,.dbody textarea')?.focus();
    d.done = v => { out = v ?? true; d.close(); }; body?.forEach?.(b => { if (b instanceof Element) b.dlg = d; });
  });
}
export const field = (label, input, hint) => h('label', {class: 'fld'}, h('span', {}, label), input, hint ? h('small', {}, hint) : null);
export const select = (opts, value, onchange, attrs = {}) => { const s = h('select', {...attrs, onchange: onchange && (e => onchange(e.target.value))}, opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', {value: v}, l); })); if (value !== undefined && value !== null) s.value = value; return s; };
export const confirmBox = (title, text, ok) => dialog(title, [h('p', {}, text)], {ok, run: () => true});
export async function prompt1(title, label, value = '', ok = 'Save') { const i = h('input', {value, type: 'text'}); return dialog(title, [field(label, i)], {ok, run: () => { if (!i.value.trim()) throw new Error('Enter a value.'); return i.value.trim(); }}); }
export async function askCRS(name) {
  const {ensureCRS} = await import('./core.js'), s = select([['EPSG:28992', 'RD New (EPSG:28992)'], ['EPSG:4326', 'WGS 84 (EPSG:4326)'], ['EPSG:3857', 'Web Mercator (EPSG:3857)'], ['EPSG:25831', 'ETRS89 / UTM 31N (EPSG:25831)'], ['EPSG:25832', 'ETRS89 / UTM 32N (EPSG:25832)'], ['EPSG:31370', 'Belgian Lambert 72 (EPSG:31370)'], ['', 'Another EPSG code']]), i = h('input', {type: 'text', inputmode: 'numeric', placeholder: 'for example 32636'});
  const more = field('EPSG code', i); more.hidden = true; s.onchange = () => { more.hidden = !!s.value; };
  return dialog(`Coordinate system of ${name}`, [h('p', {}, 'This file does not say which coordinate system it uses. Choose the one it was made in.'), field('Coordinate system', s), more], {ok: 'Use this system', run: () => ensureCRS(s.value || (/^\d{4,6}$/.test(i.value.trim()) ? 'EPSG:' + i.value.trim() : 'EPSG:0'))});
}
