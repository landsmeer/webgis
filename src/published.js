/* Published maps (maps/<id>.json) and data (data/<id>.geojson) are plain files next to this site */
const host = location.hostname;
export const REPO = host.endsWith('.github.io') ? {owner: host.split('.')[0], repo: location.pathname.split('/')[1]} : {owner: 'landsmeer', repo: 'webgis'};
export const BASE = new URL('.', location.href).href;
export const DIR = {map: 'maps', data: 'data'}, EXT = {map: '.json', data: '.geojson'};
export const validId = s => /^[a-z0-9][a-z0-9-]{0,79}$/.test(s || '');
export const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
export const fileUrl = (kind, id) => BASE + DIR[kind] + '/' + id + EXT[kind];
export const viewerUrl = id => BASE + 'viewer.html?map=' + id;
export const uploadUrl = kind => `https://github.com/${REPO.owner}/${REPO.repo}/upload/main/${DIR[kind]}`;
export const manageUrl = kind => `https://github.com/${REPO.owner}/${REPO.repo}/tree/main/${DIR[kind]}`;
export const pretty = id => (s => s[0].toUpperCase() + s.slice(1))(id.replace(/-/g, ' '));
/** Published data as a ready-made map: the layer in its own style on a grey background. */
export async function dataAsMap(id) {
  const fc = await load('data', id), m = fc.webgis || {};
  return {webgis: 1, name: String(m.name || pretty(id)), crs: 'EPSG:28992', fitLayers: true, tools: {search: true, legend: true, popup: true, measure: true}, layers: [
    {kind: 'vector', name: String(m.name || pretty(id)), visible: true, opacity: 1, dataId: id, style: m.style},
    {kind: 'tile', name: 'Achtergrondkaart', visible: true, opacity: 1, basemap: true, def: {type: 'pdok', layer: 'grijs'}}]};
}
/** What is published right now, read from the public repository. */
export async function list(kind) {
  const r = await fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.repo}/contents/${DIR[kind]}`);
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'GitHub allows a limited number of requests per hour. Try again later.' : 'The list of published files could not be read.');
  return (await r.json()).filter(f => f.type === 'file' && f.name.endsWith(EXT[kind])).map(f => ({id: f.name.slice(0, -EXT[kind].length), size: f.size})).filter(f => validId(f.id));
}
export async function load(kind, id) {
  if (!validId(id)) throw new Error('This is not a valid name.');
  const r = await fetch(fileUrl(kind, id), {cache: 'no-cache'});
  if (!r.ok) throw new Error(`“${id}” was not found. A file that was just published can take a few minutes to appear.`);
  return r.json();
}
