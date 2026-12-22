import GeoJSON from 'ol/format/GeoJSON.js';
import KML from 'ol/format/KML.js';
import GPX from 'ol/format/GPX.js';
import GML32 from 'ol/format/GML32.js';
import GML3 from 'ol/format/GML3.js';
import WKT from 'ol/format/WKT.js';
import WKB from 'ol/format/WKB.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import {createEmpty, extend} from 'ol/extent.js';
import {unzipSync, zipSync, strToU8} from 'fflate';
import {parseShp, parseDbf} from 'shpjs';
import {crsFromWkt, guessCRS, ensureCRS, state, LL, RD, WM, getProj, addLayer, zoomExtent, crsLabel} from './core.js';
import {addVector, inferFields} from './vector.js';
import {toast, askCRS, progress} from './ui.js';

const gj = new GeoJSON();
const ext = n => (n.split('.').pop() || '').toLowerCase(), base = n => n.split(/[\\/]/).pop().replace(/\.(shp\.zip|[^.]+)$/i, '');
const dec = b => { try { return new TextDecoder('utf-8', {fatal: true}).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); } };
const extentOf = fs => { const e = createEmpty(); fs.forEach(f => f.getGeometry() && extend(e, f.getGeometry().getExtent())); return e; };
async function pickCRS(name, fs) { return guessCRS(extentOf(fs)) || await askCRS(name); }

/** Entry point for files that were dropped or picked. */
export async function openFiles(files) {
  const bag = new Map();
  for (const f of files) bag.set(f.name, new Uint8Array(await f.arrayBuffer()));
  const done = progress(`Opening ${files.length === 1 ? files[0].name : files.length + ' files'}…`);
  let n = 0;
  try { n = await openBag(bag); } finally { done(); }
  if (n) toast(n === 1 ? 'Layer added.' : `${n} layers added.`);
}
async function openBag(bag, depth = 0) {
  if (depth > 3) throw new Error('This archive has too many archives inside it.');
  let n = 0; const names = [...bag.keys()], errs = [];
  const side = (stem, e) => { const k = names.find(x => x.toLowerCase() === (stem + '.' + e).toLowerCase()); return k && bag.get(k); };
  for (const name of names) {
    if (/(^|\/)(__MACOSX|\.)/.test(name)) continue;
    const e = ext(name), b = bag.get(name);
    try {
      if (e === 'zip' || e === 'kmz') { let total = 0; const z = unzipSync(b, {filter: f => { total += f.originalSize; if (total > 1e9) throw new Error('This archive unpacks to more than 1 GB, so it was not opened.'); return true; }}); const inner = new Map(Object.entries(z).filter(([k]) => !k.endsWith('/'))); if (e === 'kmz') for (const k of inner.keys()) if (ext(k) !== 'kml') inner.delete(k); n += await openBag(inner, depth + 1); } else if (e === 'shp') {
        const stem = name.slice(0, -4), prj = side(stem, 'prj'), dbf = side(stem, 'dbf'), cpg = side(stem, 'cpg');
        const geoms = parseShp(view(b)), rows = dbf ? parseDbf(view(dbf), cpg ? view(cpg) : undefined) : [];
        const fs = geoms.map((g, i) => { const f = new Feature(rows[i] || {}); if (g) f.setGeometry(gj.readGeometry(g)); return f; });
        const crs = crsFromWkt(prj && dec(prj)) || await pickCRS(base(name), fs); if (!crs) continue;
        await addVector(base(name), fs, {crs}); n++;
        if (!dbf) toast('No .dbf file came with this shapefile, so it has no attributes. Drop the .shp, .dbf and .prj together.');
      } else if (e === 'geojson' || e === 'json') {
        const o = JSON.parse(dec(b));
        if (o.webgis) { await (await import('./project.js')).loadProject(o); n++; continue; }
        const fs = gj.readFeatures(o); let crs = o.crs?.properties?.name ? await ensureCRS(o.crs.properties.name) : null;
        if (!crs) { const x = extentOf(fs), g = guessCRS(x); crs = g || await askCRS(base(name)); } if (!crs) continue;
        await addVector(base(name), fs, {crs}); n++;
      } else if (e === 'kml') { const fs = new KML({extractStyles: false}).readFeatures(dec(b)); await addVector(base(name), fs, {crs: LL}); n++; } else if (e === 'gpx') { const fs = new GPX().readFeatures(dec(b)); fs.forEach(f => f.unset('extensionsNode_')); await addVector(base(name), fs, {crs: LL}); n++; } else if (e === 'gml' || e === 'xml') { n += await openGML(base(name), dec(b)); } else if (e === 'csv' || e === 'txt' || e === 'tsv') { n += await openCSV(base(name), dec(b)); } else if (e === 'gpkg') { n += await openGPKG(base(name), b); } else if (e === 'tif' || e === 'tiff') { await openTiff(base(name), b); n++; } else if (!/^(dbf|prj|shx|cpg|qpj|qmd|sbn|sbx|xml|qix|fix|tfw|qml|sld)$/.test(e)) errs.push(`${name}: this file type is not supported.`);
    } catch (err) { console.error(err); errs.push(`${name}: ${err.message || err}`); }
  }
  if (errs.length) toast(errs.slice(0, 3).join('\n'), 'error');
  else if (!n && names.length && names.every(x => /^(dbf|prj|shx|cpg)$/.test(ext(x)))) toast('The .shp file is missing. Drop the .shp together with its .dbf and .prj.', 'error');
  return n;
}
const view = u => new DataView(u.buffer, u.byteOffset, u.byteLength);

async function openGML(name, txt) {
  const srs = txt.match(/srsName\s*=\s*"([^"]+)"/)?.[1];
  const F = /gml\/3\.2/.test(txt) ? GML32 : GML3, fs = new F().readFeatures(txt);
  if (!fs.length) throw new Error('No features could be read from this GML file.');
  fs.forEach(f => { f.unset('boundedBy'); }); let crs = srs ? await ensureCRS(srs) : null; crs ||= await pickCRS(name, fs); if (!crs) return 0;
  await addVector(name, fs, {crs}); return 1;
}
export function parseCSV(t) {
  t = t.replace(/^\uFEFF/, ''); const first = t.split(/\r?\n/, 1)[0], d = [';', '\t', ',', '|'].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let r = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === d) { r.push(c); c = ''; } else if (ch === '\n') { r.push(c.replace(/\r$/, '')); rows.push(r); r = []; c = ''; } else c += ch;
  }
  if (c || r.length) { r.push(c); rows.push(r); }
  const h = rows.shift().map((x, i) => x.trim() || 'field_' + (i + 1));
  const body = rows.filter(x => x.some(v => v !== ''));
  const isNum = h.map((_, i) => { const v = body.map(x => x[i]).filter(x => x !== '' && x !== undefined); return v.length && v.every(x => /^-?(\d+([.,]\d+)?|[.,]\d+)(e[-+]?\d+)?$/i.test(x.trim()) && !/^-?0\d/.test(x.trim())); });
  return {h, rows: body.map(x => Object.fromEntries(h.map((k, i) => [k, x[i] === undefined || x[i] === '' ? null : isNum[i] ? +x[i].trim().replace(',', '.') : x[i]])))};
}
async function openCSV(name, txt) {
  const {h, rows} = parseCSV(txt), find = re => h.find(k => re.test(k.trim()));
  const w = find(/^(wkt|geom|geometry|the_geom|wkt_geom|geometrie)$/i), x = find(/^(x|x_?coord.*|lon|lng|long|longitude|rd_?x|easting|x_?rd)$/i), y = find(/^(y|y_?coord.*|lat|latitude|rd_?y|northing|y_?rd)$/i);
  let fs;
  if (w) { const F = new WKT(); fs = rows.map(r => { const f = new Feature({...r, [w]: undefined}); f.unset(w); if (r[w]) f.setGeometry(F.readGeometry(String(r[w]).replace(/^SRID=\d+;/i, ''))); return f; }); } else if (x && y) fs = rows.map(r => { const f = new Feature({...r}); if (isFinite(r[x]) && isFinite(r[y]) && r[x] !== null && r[y] !== null) f.setGeometry(new Point([+r[x], +r[y]])); return f; });
  else { await addVector(name, rows.map(r => new Feature(r)), {crs: state.crs, geom: 'none', zoom: false}); toast(`${name} has no x/y, lon/lat or WKT column, so it was added as a table without a map location.`); return 1; }
  const crs = await pickCRS(name, fs); if (!crs) return 0;
  await addVector(name, fs, {crs}); return 1;
}

let SQL;
const sql = async () => SQL ||= await (await import('sql.js/dist/sql-wasm-browser.js')).default({locateFile: () => 'sql-wasm.wasm'});
const qi = s => '"' + String(s).replace(/"/g, '""') + '"';
async function openGPKG(file, bytes) {
  const S = await sql(), db = new S.Database(bytes), all = (q, p) => { const st = db.prepare(q, p), o = []; while (st.step()) o.push(st.getAsObject()); st.free(); return o; };
  try {
    const layers = all("SELECT c.table_name, c.identifier, g.column_name, g.srs_id, s.organization, s.organization_coordsys_id AS code, s.definition FROM gpkg_contents c JOIN gpkg_geometry_columns g ON g.table_name=c.table_name LEFT JOIN gpkg_spatial_ref_sys s ON s.srs_id=g.srs_id WHERE c.data_type='features'");
    if (!layers.length) throw new Error('This GeoPackage has no vector layers.');
    const F = new WKB(); let n = 0;
    for (const L of layers) {
      const fs = [], cols = all(`PRAGMA table_info(${qi(L.table_name)})`), pk = cols.find(c => c.pk)?.name, st = db.prepare(`SELECT * FROM ${qi(L.table_name)}`);
      while (st.step()) {
        const r = st.getAsObject(), b = r[L.column_name]; delete r[L.column_name]; if (pk && /^(fid|ogc_fid|id)$/i.test(pk) && pk !== 'id') delete r[pk];
        for (const k in r) if (r[k] instanceof Uint8Array) r[k] = `(${r[k].length} bytes)`;
        const f = new Feature(r);
        if (b && b[0] === 0x47 && b[1] === 0x50) { const fl = b[3], env = [0, 32, 48, 48, 64][(fl >> 1) & 7] || 0; if (!((fl >> 4) & 1)) f.setGeometry(F.readGeometry(b.slice(8 + env).buffer)); }
        fs.push(f);
      }
      st.free();
      let crs = null; if (String(L.organization).toUpperCase() === 'EPSG') crs = await ensureCRS('EPSG:' + L.code); crs ||= crsFromWkt(L.definition) || await pickCRS(L.table_name, fs); if (!crs) continue;
      const T = {INT: 'int', INTEGER: 'int', MEDIUMINT: 'int', SMALLINT: 'int', REAL: 'real', DOUBLE: 'real', FLOAT: 'real', BOOLEAN: 'int'};
      const fields = cols.filter(c => c.name !== L.column_name && c.name !== '__fid' && !(c.name === pk && /^(fid|ogc_fid)$/i.test(pk))).map(c => ({name: c.name, type: T[c.type.toUpperCase().split('(')[0]] || 'text'}));
      await addVector(L.identifier && layers.length > 1 ? L.identifier : L.table_name || file, fs, {crs, fields}); n++;
    }
    return n;
  } finally { db.close(); }
}
async function openTiff(name, bytes) {
  const [{default: GeoTIFF}, {default: WebGLTile}] = await Promise.all([import('ol/source/GeoTIFF.js'), import('ol/layer/WebGLTile.js')]);
  const src = new GeoTIFF({sources: [{blob: new Blob([bytes])}], convertToRGB: 'auto', interpolate: false});
  const v = await src.getView().catch(e => { throw new Error('This GeoTIFF could not be read, or it has no location. ' + (e?.message || '')); });
  if (!v?.extent) throw new Error('This GeoTIFF has no location information.');
  const code = typeof v.projection === 'string' ? v.projection : v.projection?.getCode(); await ensureCRS(code);
  const rec = {kind: 'raster', name, ol: new WebGLTile({source: src}), extent: v.extent, crs: code};
  addLayer(rec); zoomExtent(v.extent, code);
}

/* ---------- export ---------- */
export const PRJ = {
  [RD]: 'PROJCS["RD_New",GEOGCS["GCS_Amersfoort",DATUM["D_Amersfoort",SPHEROID["Bessel_1841",6377397.155,299.1528128]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Double_Stereographic"],PARAMETER["False_Easting",155000.0],PARAMETER["False_Northing",463000.0],PARAMETER["Central_Meridian",5.38763888888889],PARAMETER["Scale_Factor",0.9999079],PARAMETER["Latitude_Of_Origin",52.15616055555555],UNIT["Meter",1.0]]',
  [LL]: 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]',
  [WM]: 'PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Mercator_Auxiliary_Sphere"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",0.0],PARAMETER["Standard_Parallel_1",0.0],PARAMETER["Auxiliary_Sphere_Type",0.0],UNIT["Meter",1.0]]',
};
export const safe = s => s.replace(/[^\p{L}\p{N}._ -]+/gu, '_').trim() || 'layer';
export function download(data, name, type = 'application/octet-stream') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], {type})); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
export function toGeoJSON(rec, feats, crs) {
  const o = gj.writeFeaturesObject(feats.map(f => { const c = f.clone(); c.unset('__fid', true); c.setId(undefined); return c; }), {featureProjection: state.crs, dataProjection: crs, decimals: getProj(crs).getUnits() === 'degrees' ? 8 : 4});
  if (crs !== LL) o.crs = {type: 'name', properties: {name: 'urn:ogc:def:crs:EPSG::' + crs.split(':')[1]}}; return o;
}
const conv = (feats, crs) => feats.map(f => { const g = f.getGeometry()?.clone(); if (g && crs !== state.crs) g.transform(state.crs, crs); return {g, p: f.getProperties()}; });
export async function exportLayer(rec, feats, fmt, crs) {
  const n = safe(rec.name);
  if (fmt === 'geojson') return download(JSON.stringify(toGeoJSON(rec, feats, crs)), n + '.geojson', 'application/geo+json');
  if (fmt === 'kml') { const fs = feats.map(f => { const c = f.clone(); c.unset('__fid', true); return c; }); return download(new KML().writeFeatures(fs, {featureProjection: state.crs, dataProjection: LL}), n + '.kml', 'application/vnd.google-earth.kml+xml'); }
  if (fmt === 'csv') { const W = new WKT(), q = v => v === null || v === undefined ? '' : /[;"\n\r]/.test(v = String(v)) ? `"${v.replace(/"/g, '""')}"` : v; const h = rec.fields.map(f => f.name); return download('\uFEFF' + [[...h, 'WKT'].map(q).join(';'), ...conv(feats, crs).map(({g, p}) => [...h.map(k => q(p[k])), g ? W.writeGeometry(g, {decimals: crs === LL ? 8 : 3}) : ''].join(';'))].join('\r\n'), n + '.csv', 'text/csv'); }
  if (fmt === 'gpkg') return download(await gpkg(rec, conv(feats, crs), crs), n + '.gpkg', 'application/geopackage+sqlite3');
  if (fmt === 'shp') { const z = {}; writeShp(z, n, rec, conv(feats, crs), crs); if (!Object.keys(z).length) throw new Error('This layer has no geometry to export.'); return download(zipSync(z), n + '.zip', 'application/zip'); }
}
async function gpkg(rec, rows, crs) {
  const S = await sql(), db = new S.Database(), W = new WKB({littleEndian: true, ewkb: false, hex: false, layout: 'XY'}), srid = +crs.split(':')[1], t = safe(rec.name).replace(/[^\p{L}\p{N}_]+/gu, '_');
  const kinds = new Set(rows.filter(r => r.g).map(r => r.g.getType().toUpperCase())); let gt = kinds.size === 1 ? [...kinds][0] : 'GEOMETRY';
  // promote mixed single/multi layers so that QGIS sees a single type
  const fam = new Set([...kinds].map(k => k.replace('MULTI', ''))); const multi = kinds.size === 2 && fam.size === 1 ? 'MULTI' + [...fam][0] : null; if (multi) gt = multi;
  db.run(`PRAGMA application_id=1196444487; PRAGMA user_version=10300;
CREATE TABLE gpkg_spatial_ref_sys(srs_name TEXT NOT NULL,srs_id INTEGER NOT NULL PRIMARY KEY,organization TEXT NOT NULL,organization_coordsys_id INTEGER NOT NULL,definition TEXT NOT NULL,description TEXT);
CREATE TABLE gpkg_contents(table_name TEXT NOT NULL PRIMARY KEY,data_type TEXT NOT NULL,identifier TEXT UNIQUE,description TEXT DEFAULT '',last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),min_x DOUBLE,min_y DOUBLE,max_x DOUBLE,max_y DOUBLE,srs_id INTEGER,CONSTRAINT fk_gc_r_srs_id FOREIGN KEY(srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id));
CREATE TABLE gpkg_geometry_columns(table_name TEXT NOT NULL,column_name TEXT NOT NULL,geometry_type_name TEXT NOT NULL,srs_id INTEGER NOT NULL,z TINYINT NOT NULL,m TINYINT NOT NULL,CONSTRAINT pk_geom_cols PRIMARY KEY(table_name,column_name));
INSERT INTO gpkg_spatial_ref_sys VALUES('Undefined cartesian SRS',-1,'NONE',-1,'undefined',''),('Undefined geographic SRS',0,'NONE',0,'undefined','');`);
  db.run('INSERT INTO gpkg_spatial_ref_sys VALUES(?,?,?,?,?,?)', ['WGS 84', 4326, 'EPSG', 4326, PRJ[LL], '']);
  if (srid !== 4326) db.run('INSERT INTO gpkg_spatial_ref_sys VALUES(?,?,?,?,?,?)', [crsLabel(crs), srid, 'EPSG', srid, PRJ[crs] || 'undefined', '']);
  const T = {int: 'INTEGER', real: 'DOUBLE', bool: 'BOOLEAN'}, flds = rec.fields.filter(f => !/^(fid|geom)$/i.test(f.name));
  db.run(`CREATE TABLE ${qi(t)}(fid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, geom ${gt}${flds.map(f => `, ${qi(f.name)} ${T[f.type] || 'TEXT'}`).join('')})`);
  const st = db.prepare(`INSERT INTO ${qi(t)}(geom${flds.map(f => ',' + qi(f.name)).join('')}) VALUES(?${',?'.repeat(flds.length)})`), e = createEmpty();
  db.run('BEGIN');
  for (const {g, p} of rows) {
    let blob = null;
    if (g) { extend(e, g.getExtent()); let w = new Uint8Array(W.writeGeometry(g)); if (multi && !g.getType().startsWith('Multi')) { const m = new Uint8Array(9 + w.length), d = new DataView(m.buffer); m[0] = 1; d.setUint32(1, {MULTIPOINT: 4, MULTILINESTRING: 5, MULTIPOLYGON: 6}[multi], true); d.setUint32(5, 1, true); m.set(w, 9); w = m; } blob = new Uint8Array(8 + w.length); blob.set([0x47, 0x50, 0, 1]); new DataView(blob.buffer).setInt32(4, srid, true); blob.set(w, 8); }
    st.run([blob, ...flds.map(f => { const v = p[f.name]; return v === undefined ? null : typeof v === 'boolean' ? +v : v; })]);
  }
  st.free(); db.run('COMMIT');
  const b = isFinite(e[0]) ? e : [null, null, null, null];
  db.run("INSERT INTO gpkg_contents(table_name,data_type,identifier,min_x,min_y,max_x,max_y,srs_id) VALUES(?,'features',?,?,?,?,?,?)", [t, t, ...b, srid]);
  db.run("INSERT INTO gpkg_geometry_columns VALUES(?,'geom',?,?,0,0)", [t, gt, srid]);
  const out = db.export(); db.close(); return out;
}
function writeShp(zip, name, rec, rows, crs) {
  const groups = {punt: [], lijn: [], vlak: []};
  for (const r of rows) { if (!r.g) continue; const t = r.g.getType(); (/Point/.test(t) ? groups.punt : /Line/.test(t) ? groups.lijn : /Polygon/.test(t) ? groups.vlak : []).push(r); }
  const used = Object.entries(groups).filter(([, v]) => v.length);
  const EN = {punt: 'points', lijn: 'lines', vlak: 'polygons'};
  for (const [k, rs] of used) {
    const n = used.length > 1 ? `${name}_${EN[k]}` : name, multiPt = k === 'punt' && rs.some(r => r.g.getType() === 'MultiPoint'), type = k === 'punt' ? (multiPt ? 8 : 1) : k === 'lijn' ? 3 : 5;
    const recs = rs.map(({g}) => {
      const t = g.getType();
      if (type === 1) { const b = new DataView(new ArrayBuffer(20)), c = g.getCoordinates(); b.setInt32(0, 1, true); b.setFloat64(4, c[0], true); b.setFloat64(12, c[1], true); return b; }
      const e = g.getExtent();
      if (type === 8) { const c = t === 'Point' ? [g.getCoordinates()] : g.getCoordinates(), b = new DataView(new ArrayBuffer(40 + 16 * c.length)); b.setInt32(0, 8, true); e.forEach((v, i) => b.setFloat64(4 + 8 * i, v, true)); b.setInt32(36, c.length, true); c.forEach((p, i) => { b.setFloat64(40 + 16 * i, p[0], true); b.setFloat64(48 + 16 * i, p[1], true); }); return b; }
      // shapefile outer rings run clockwise, holes counter-clockwise
      const parts = type === 3 ? (t === 'LineString' ? [g.getCoordinates()] : g.getCoordinates()) : (t === 'Polygon' ? [g] : g.getPolygons()).flatMap(p => p.getCoordinates().map((r, i) => { let a = 0; for (let j = 1; j < r.length; j++) a += (r[j][0] - r[j - 1][0]) * (r[j][1] + r[j - 1][1]); return (a > 0) === (i === 0) ? r : [...r].reverse(); }));
      const np = parts.reduce((s, p) => s + p.length, 0), b = new DataView(new ArrayBuffer(44 + 4 * parts.length + 16 * np));
      b.setInt32(0, type, true); e.forEach((v, i) => b.setFloat64(4 + 8 * i, v, true)); b.setInt32(36, parts.length, true); b.setInt32(40, np, true);
      let o = 44 + 4 * parts.length, c = 0; parts.forEach((p, i) => { b.setInt32(44 + 4 * i, c, true); c += p.length; p.forEach(q => { b.setFloat64(o, q[0], true); b.setFloat64(o + 8, q[1], true); o += 16; }); }); return b;
    });
    const ex = createEmpty(); rs.forEach(r => extend(ex, r.g.getExtent()));
    const head = len => { const b = new DataView(new ArrayBuffer(100)); b.setInt32(0, 9994); b.setInt32(24, len / 2); b.setInt32(28, 1000, true); b.setInt32(32, type, true); ex.forEach((v, i) => b.setFloat64(36 + 8 * i, v, true)); return new Uint8Array(b.buffer); };
    const total = 100 + recs.reduce((s, r) => s + 8 + r.byteLength, 0), shp = new Uint8Array(total), shx = new Uint8Array(100 + 8 * recs.length), dv = new DataView(shp.buffer), dx = new DataView(shx.buffer);
    shp.set(head(total)); shx.set(head(shx.length)); let o = 100;
    recs.forEach((r, i) => { dv.setInt32(o, i + 1); dv.setInt32(o + 4, r.byteLength / 2); dx.setInt32(100 + 8 * i, o / 2); dx.setInt32(104 + 8 * i, r.byteLength / 2); shp.set(new Uint8Array(r.buffer), o + 8); o += 8 + r.byteLength; });
    zip[n + '.shp'] = shp; zip[n + '.shx'] = shx; zip[n + '.dbf'] = dbf(rec.fields, rs.map(r => r.p)); zip[n + '.cpg'] = strToU8('UTF-8');
    if (PRJ[crs]) zip[n + '.prj'] = strToU8(PRJ[crs]);
  }
}
function dbf(fields, rows) {
  const enc = new TextEncoder(), taken = new Set();
  if (!fields.length) { fields = [{name: 'id', type: 'int'}]; rows = rows.map((_, i) => ({id: i + 1})); }
  const cut = (s, n) => { let b = enc.encode(s); if (b.length <= n) return b; while (n > 0 && (b[n] & 0xC0) === 0x80) n--; return b.slice(0, n); };
  const F = fields.map(f => {
    let nm = f.name.replace(/[^\w]/g, '_').slice(0, 10), i = 1; while (taken.has(nm.toLowerCase())) nm = nm.slice(0, 8) + '_' + i++; taken.add(nm.toLowerCase());
    const vals = rows.map(r => r[f.name]);
    const str = v => v === null || v === undefined ? '' : f.type === 'int' ? String(Math.round(v)) : f.type === 'real' ? (+(+v).toFixed(6)).toString() : String(v);
    const cells = vals.map(v => cut(str(v), 254)), num = f.type === 'int' || f.type === 'real';
    const len = Math.max(1, cells.reduce((m, c) => Math.max(m, c.length), 0));
    return {nm, num, dec: f.type === 'real' ? 6 : 0, len: f.type === 'real' ? Math.max(len, 9) : len, cells};
  });
  const rl = 1 + F.reduce((s, f) => s + f.len, 0), hl = 33 + 32 * F.length, out = new Uint8Array(hl + rl * rows.length + 1).fill(0x20), d = new DataView(out.buffer), now = new Date();
  out.fill(0, 0, hl); out[0] = 3; out[1] = now.getFullYear() - 1900; out[2] = now.getMonth() + 1; out[3] = now.getDate(); d.setUint32(4, rows.length, true); d.setUint16(8, hl, true); d.setUint16(10, rl, true);
  F.forEach((f, i) => { const o = 32 + 32 * i; out.set(enc.encode(f.nm), o); out[o + 11] = f.num ? 78 : 67; out[o + 16] = f.len; out[o + 17] = f.dec; }); out[hl - 1] = 0x0D;
  let o = hl; rows.forEach((_, i) => { let p = o + 1; F.forEach(f => { const c = f.cells[i]; out.set(c, f.num ? p + f.len - c.length : p); p += f.len; }); o += rl; }); out[o] = 0x1A; return out;
}
