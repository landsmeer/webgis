/* WebGIS widget: puts a published map on any website. See share.html for examples. */
(() => {
  const base = new URL('.', document.currentScript.src).href, origin = new URL(base).origin, OPT = ['lang', 'title', 'search', 'legend', 'address', 'lon', 'lat', 'x', 'y', 'scale', 'marker'];
  const CMD = ['goTo', 'addMarker', 'clearMarkers', 'showLayer', 'filter', 'zoomTo', 'getLayers', 'getView', 'reset'];
  function open(target, o = {}) {
    const el = typeof target === 'string' ? document.querySelector(target) : target; if (!el) return Promise.reject(new Error('WebGIS: element not found'));
    const u = new URL('viewer.html', base); u.searchParams.set('map', o.map); for (const k of OPT) if (o[k] !== undefined && o[k] !== null) u.searchParams.set(k, o[k] === false ? '0' : o[k] === true ? '1' : o[k]);
    const f = document.createElement('iframe'); f.src = u; f.title = o.name || 'Kaart'; f.loading = o.lazy ? 'lazy' : 'eager'; f.style.cssText = 'border:0;width:100%;display:block'; f.style.height = /^\d+$/.test(o.height || 480) ? (o.height || 480) + 'px' : o.height; f.allow = 'fullscreen'; el.replaceChildren(f);
    let n = 0; const wait = new Map(), on = {}, api = {element: f, on(e, fn) { (on[e] ||= []).push(fn); return api; }, remove() { removeEventListener('message', got); f.remove(); }};
    for (const c of CMD) api[c] = (...args) => new Promise((ok, no) => { const id = ++n; wait.set(id, [ok, no]); f.contentWindow.postMessage({webgis: 1, id, cmd: c, args}, origin); });
    let start; const ready = new Promise((ok, no) => { start = [ok, no]; });
    function got(e) { if (e.source !== f.contentWindow || e.origin !== origin || e.data?.webgis !== 1) return; const m = e.data; if (m.id) { const w = wait.get(m.id); wait.delete(m.id); if (w) m.ok ? w[0](m.result) : w[1](new Error(m.error)); } else { if (m.event === 'ready') start[0](api); if (m.event === 'error') start[1](new Error(m.data)); (on[m.event] || []).forEach(fn => fn(m.data)); } }
    addEventListener('message', got); return ready;
  }
  window.WebGIS = {open};
  const auto = () => document.querySelectorAll('[data-webgis-map]').forEach(el => { if (el.dataset.webgisDone) return; el.dataset.webgisDone = '1'; const o = {map: el.dataset.webgisMap, height: el.dataset.height, name: el.dataset.name}; for (const k of OPT) if (el.dataset[k] !== undefined) o[k] = el.dataset[k]; open(el, o).then(m => { el.webgis = m; el.dispatchEvent(new CustomEvent('webgis-ready', {detail: m, bubbles: true})); }, e => console.warn('WebGIS:', e.message)); });
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', auto) : auto();
})();
