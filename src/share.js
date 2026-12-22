import {$, h, select, field} from './ui.js';
import {BASE, list, viewerUrl, fileUrl, pretty, manageUrl, uploadUrl} from './published.js';
const copy = (t, b) => navigator.clipboard.writeText(t).then(() => { const o = b.textContent; b.textContent = 'Copied'; setTimeout(() => { b.textContent = o; }, 1500); });
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const rows = (box, ls, empty, make) => box.replaceChildren(...(ls.length ? ls.map(f => h('li', {}, h('span', {}, h('b', {}, pretty(f.id)), h('small', {}, `${f.id}, ${Math.max(1, Math.round(f.size / 1000))} kB`)), h('span', {class: 'acts'}, make(f)))) : [h('li', {class: 'mut'}, empty)]));
$('#managemaps').href = manageUrl('map'); $('#managedata').href = manageUrl('data');
document.querySelectorAll('[data-base]').forEach(e => { e.textContent = e.textContent.replaceAll('BASE/', BASE); });
document.querySelectorAll('pre').forEach(p => { const b = h('button', {type: 'button', onclick: () => copy(p.textContent, b)}, 'Copy'); p.after(b); });
const c = {title: 1, search: 1, legend: 1}, box = $('#conf'), mapSel = select([], null, () => draw()), kind = select([['widget', 'Widget (can use the API)'], ['iframe', 'Plain iframe']], 'widget', () => draw()), ht = h('input', {type: 'text', inputmode: 'numeric', value: 480, onchange: () => draw()}), addr = h('input', {type: 'text', placeholder: 'for example Raadhuisstraat 1, Landsmeer', onchange: () => draw()}), sc = select([['', 'As published'], [500, '1:500'], [1000, '1:1 000'], [2500, '1:2 500'], [5000, '1:5 000'], [10000, '1:10 000'], [25000, '1:25 000'], [50000, '1:50 000']], '', () => draw()), lang = select([['', 'As published'], ['nl', 'Nederlands'], ['en', 'English']], '', () => draw()), out = h('textarea', {rows: 5, readonly: true, spellcheck: 'false', 'aria-label': 'Embed code'}), prev = $('#preview');
function draw() {
  const id = mapSel.value, H = Math.min(2000, Math.max(200, +ht.value || 480)), o = {}; if (!id) return; for (const k in c) if (!c[k]) o[k] = '0'; if (addr.value.trim()) { o.address = addr.value.trim(); o.marker = ''; } if (sc.value) o.scale = sc.value; if (lang.value) o.lang = lang.value;
  const u = viewerUrl(id) + Object.entries(o).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
  out.value = kind.value === 'iframe' ? `<iframe src="${esc(u)}" title="${esc(pretty(id))}" style="border:0;width:100%;height:${H}px" loading="lazy" allowfullscreen></iframe>` : `<div data-webgis-map="${id}" data-name="${esc(pretty(id))}" data-height="${H}"${Object.entries(o).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}></div>\n<script src="${BASE}widget.js" async></script>`;
  const f = h('iframe', {src: u, title: 'Preview'}); f.style.height = H + 'px'; prev.replaceChildren(f);
}
const cb = (k, t) => h('label', {class: 'chk'}, h('input', {type: 'checkbox', checked: true, onchange: e => { c[k] = e.target.checked; draw(); }}), t), cp = h('button', {type: 'button', class: 'pri', onclick: () => copy(out.value, cp)}, 'Copy code');
box.append(field('Map', mapSel), field('Kind of code', kind), field('Height in pixels', ht), field('Start at address (optional)', addr), field('Start scale', sc), field('Language', lang), h('div', {class: 'checks'}, cb('title', 'Title'), cb('search', 'Place search'), cb('legend', 'Layer list')), out, cp);
(async () => {
  const embed = id => h('button', {type: 'button', onclick: () => { mapSel.value = id; draw(); $('#embed').scrollIntoView(); }}, 'Embed'), all = [];
  try { const ls = await list('map'); all.push(...ls); rows($('#maps'), ls, 'No maps yet. In the editor, choose Publish > Publish this map.', f => [h('a', {href: viewerUrl(f.id)}, 'Open'), h('a', {href: './?open=' + f.id}, 'Edit a copy'), embed(f.id)]); } catch (e) { rows($('#maps'), [], e.message); }
  try { const ls = await list('data'); all.push(...ls.filter(f => !all.some(x => x.id === f.id))); rows($('#data'), ls, 'No data yet. In the editor, choose Publish > Publish layer as data.', f => { const b = h('button', {type: 'button', onclick: () => copy(fileUrl('data', f.id), b)}, 'Copy data address'); return [h('a', {href: viewerUrl(f.id)}, 'Open as map'), b, embed(f.id)]; }); } catch (e) { rows($('#data'), [], e.message); }
  mapSel.replaceChildren(...all.map(f => h('option', {value: f.id}, pretty(f.id)))); if (all.length) draw(); else box.replaceChildren(h('p', {class: 'mut'}, 'Publish a map or a layer first, then set it up here.'));
})();
