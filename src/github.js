/* Publishes files straight to the GitHub repository of this site, with a key that only the user has.
   The key is kept in memory. It is only stored when the user asks, and then encrypted: with their password,
   or with a key that belongs to this browser and cannot be read out of it. */
import {h, dialog, field, progress} from './ui.js';
import {REPO, DIR, EXT, fileUrl} from './published.js';
const API = `https://api.github.com/repos/${REPO.owner}/${REPO.repo}`, SLOT = 'webgis-key', enc = new TextEncoder();
let key = null;
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }, un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const saved = () => { try { return JSON.parse(localStorage.getItem(SLOT)); } catch (e) { return null; } };
export const hasKey = () => !!(key || saved());
export function forgetKey() { key = null; try { indexedDB.deleteDatabase('webgis-device'); } catch (e) { /* nothing stored */ } try { localStorage.removeItem(SLOT); } catch (e) { /* nothing stored */ } }
async function lock(pw, salt) { const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256'}, k, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']); }
const dev = (mode, f) => new Promise((ok, no) => { const r = indexedDB.open('webgis-device', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction('k', mode), q = f(t.objectStore('k')); t.oncomplete = () => { r.result.close(); ok(q.result); }; t.onerror = () => { r.result.close(); no(t.error); }; }; });
async function storeDevice(val) { const k = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']), iv = crypto.getRandomValues(new Uint8Array(12)); await dev('readwrite', s => s.put(k, 'k')); localStorage.setItem(SLOT, JSON.stringify({device: 1, iv: b64(iv), c: b64(new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, k, enc.encode(val))))})); }
async function openDevice() { const s = saved(); return new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: un64(s.iv)}, await dev('readonly', x => x.get('k')), un64(s.c))); }
async function store(pw, val) { const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), c = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await lock(pw, salt), enc.encode(val)); localStorage.setItem(SLOT, JSON.stringify({salt: b64(salt), iv: b64(iv), c: b64(new Uint8Array(c))})); }
async function open(pw) { const s = saved(); try { return new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: un64(s.iv)}, await lock(pw, un64(s.salt)), un64(s.c))); } catch (e) { throw new Error('That password is not right.'); } }

async function call(path, o = {}, k = key) {
  let r; try { r = await fetch(API + (path && '/' + path), {...o, cache: 'no-store', headers: {Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + k}}); } catch (e) { throw new Error('GitHub could not be reached. Check your internet connection.'); }
  if (r.status === 401) { forgetKey(); throw new Error('GitHub does not accept this key. It may have expired. Set up a new one.'); }
  if (r.status === 403) throw new Error('This key may not change the site. Give it access to this repository, with Contents set to Read and write.');
  return r;
}
const NEW = `https://github.com/settings/personal-access-tokens/new?name=WebGIS+publishing&description=Publishes+maps+and+data&target_name=${REPO.owner}&expires_in=90&contents=write`;
/** Resolves with 'key', 'manual' or null (cancelled). */
async function ready() {
  if (key) return 'key'; let manual = false;
  const pw = h('input', {type: 'password', autocomplete: 'off'});
  if (saved()?.device) { try { key = await openDevice(); return 'key'; } catch (e) { forgetKey(); } }
  if (saved()) {
    const other = h('button', {type: 'button', onclick: () => { forgetKey(); other.dlg.done('again'); }}, 'Forgot it, set up a new key'), r = await dialog('Unlock publishing', [field('Password for publishing', pw, 'The one you chose on this computer.'), other], {ok: 'Unlock', run: async () => { key = await open(pw.value); return 'key'; }});
    if (r !== 'again') return r;
  }
  const k = h('input', {type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'github_pat_…'}), keep = h('input', {type: 'checkbox', onchange: () => { pf.hidden = !keep.checked; }}), pf = field('Password (optional)', pw, 'With a password, you enter it once per visit. Without one, publishing never asks anything, but anyone who uses this browser can publish.'); pf.hidden = true;
  const man = h('button', {type: 'button', onclick: () => { manual = true; man.dlg.done('manual'); }}, 'Publish by hand this time');
  const r = await dialog('Set up direct publishing', [h('p', {}, 'You do this once. After that, publishing takes one click.'), h('ol', {class: 'steps'}, h('li', {}, h('a', {href: NEW, target: '_blank', rel: 'noopener'}, 'Create a key on GitHub'), `, signed in as ${REPO.owner}.`), h('li', {}, `Under Repository access, choose Only select repositories, then ${REPO.repo}.`), h('li', {}, 'Check that Contents is set to Read and write under Permissions, and nothing else.'), h('li', {}, 'Choose Generate token, copy it and paste it here.')), field('Key', k), h('label', {class: 'chk'}, keep, 'Remember on this computer'), pf, h('p', {class: 'mut'}, 'Treat the key like a password: anyone who has it can change this site. Do not share it by mail or chat.'), man], {ok: 'Save key', wide: true, run: async () => {
    const v = k.value.trim(); if (!/^github_pat_\w{20,}$/.test(v)) throw new Error(/^gh[a-z]_/.test(v) ? 'This is an older kind of key that reaches all your repositories. Create one with the link above.' : 'Paste the whole key. It starts with github_pat_.');
    if (keep.checked && pw.value && pw.value.length < 10) throw new Error('Choose a password of at least 10 characters, or leave it empty.'); const c = await call('', {}, v); if (!c.ok) throw new Error(`This key cannot open ${REPO.owner}/${REPO.repo} (GitHub answered ${c.status}). Under Repository access, choose this repository.`);
    if (keep.checked) await (pw.value ? store(pw.value, v) : storeDevice(v)); key = v; return 'key';
  }});
  return manual ? 'manual' : r;
}
export const setupKey = ready;
const path = (kind, id) => `contents/${DIR[kind]}/${id}${EXT[kind]}`;
async function sha(kind, id) { const r = await call(path(kind, id)); if (r.status === 404) return null; if (!r.ok) throw new Error('GitHub gave an error. Try again later.'); return (await r.json()).sha; }
/** Returns {online}, 'manual' or null when cancelled. */
export async function publishFile(kind, id, text) {
  const m = await ready(); if (m !== 'key') return m;
  let done = progress('Uploading…');
  try {
    let s = await sha(kind, id);
    if (s) { done(); if (!await dialog('Replace what is online?', [h('p', {}, `“${id}” is already published. Replacing it changes it for everyone who uses it.`)], {ok: 'Replace', run: () => true})) return null; done = progress('Uploading…'); }
    const content = b64(enc.encode(text)), send = () => call(path(kind, id), {method: 'PUT', body: JSON.stringify({message: `Publish ${kind}: ${id}`, content, ...(s ? {sha: s} : {})})});
    let r = await send(); if (r.status === 409) { await new Promise(x => setTimeout(x, 1500)); s = await sha(kind, id); r = await send(); }
    if (!r.ok) throw new Error(r.status === 404 ? 'This key may not change the site. Give it access to this repository, with Contents set to Read and write.' : `GitHub did not accept the file (error ${r.status}).`);
    done.text('Uploaded. Waiting until it is online, usually one or two minutes…');
    for (const t0 = Date.now(); Date.now() - t0 < 300000;) { try { const x = await fetch(fileUrl(kind, id) + '?t=' + Date.now(), {cache: 'no-store'}); if (x.ok && await x.text() === text) return {online: true}; } catch (e) { /* try again */ } await new Promise(x => setTimeout(x, 5000)); }
    return {online: false};
  } finally { done(); }
}
