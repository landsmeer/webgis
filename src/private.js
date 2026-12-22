/* Private mode and page protection. Imported first, so it is in force before anything else can run. */
if (window.top !== window.self) { document.documentElement.replaceChildren(); throw new Error('This site does not run inside another website.'); }
const KEY = 'webgis-private';
export const isPrivate = (() => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } })();
if (isPrivate) {
  // A second policy can only make the page stricter. The browser enforces it and scripts cannot lift it.
  const m = document.createElement('meta'); m.httpEquiv = 'Content-Security-Policy';
  m.content = "connect-src 'self' blob: data:; img-src 'self' blob: data:"; document.head.append(m);
}
export const setPrivate = v => { localStorage.setItem(KEY, v ? '1' : '0'); };
export function needOnline() { if (isPrivate) throw new Error('Private mode is on, so this site does not contact other servers. Turn it off under Project > Private mode.'); }
