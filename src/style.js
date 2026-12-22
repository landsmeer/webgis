import {Style, Fill, Stroke, Circle, Text} from 'ol/style.js';
import {asArray} from 'ol/color.js';
export const PALETTE = ['#2f7fb8', '#d1662b', '#4d9a4a', '#9b4f96', '#c9a227', '#1f8f86', '#c2385a', '#6b6fb5', '#7d5a3c', '#5f7f1f'];
export const RAMPS = {
  Water: ['#e3eef5', '#9cc6de', '#4a93bf', '#1b5f8f', '#0b3254'], Polder: ['#eef4df', '#bcd79a', '#74ae6a', '#2f7a50', '#12442f'],
  Heat: ['#fdf0c4', '#f9c46b', '#ee8142', '#c73e3a', '#74163b'], Viridis: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
  Diverging: ['#2166ac', '#92c5de', '#f2f2f0', '#f4a582', '#b2182b'], Grey: ['#f0f0f0', '#c4c4c4', '#8f8f8f', '#575757', '#1f1f1f'],
};
let ci = 0;
export const newStyle = () => ({mode: 'single', color: PALETTE[ci++ % PALETTE.length], stroke: '#24303f', width: 1, lineWidth: 2.5, fill: 0.55, size: 6, dash: 'solid', field: '', ramp: 'Water', n: 5, method: 'quantile', classes: [], label: {on: false, field: '', size: 12, color: '#14213d', maxScale: 10000}});
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
export function rampColor(name, t) {
  const r = RAMPS[name] || RAMPS.Water, p = Math.min(Math.max(t, 0), 1) * (r.length - 1), i = Math.min(Math.floor(p), r.length - 2), a = asArray(r[i]), b = asArray(r[i + 1]);
  return hex([0, 1, 2].map(k => a[k] + (b[k] - a[k]) * (p - i)));
}
const fmt = v => +(+v).toPrecision(6) + '';
export function classify(rec) {
  const s = rec.style, vals = rec.src.getFeatures().map(f => f.get(s.field)).filter(v => v !== null && v !== undefined && v !== '');
  if (s.mode === 'cat') {
    const c = new Map(); vals.forEach(v => c.set(String(v), (c.get(String(v)) || 0) + 1));
    const all = [...c].sort((a, b) => b[1] - a[1]), top = all.slice(0, 40).sort((a, b) => a[0].localeCompare(b[0], undefined, {numeric: true}));
    s.classes = top.map(([v, n], i) => ({value: v, label: v, n, color: i < PALETTE.length ? PALETTE[i] : `#${hslHex(i * 137.5 % 360)}`}));
    s.classes.push({other: true, label: all.length > 40 ? `Other values (${all.length - 40})` : 'No value or other', color: '#a9b0b8'});
  } else if (s.mode === 'grad') {
    const v = vals.map(Number).filter(isFinite).sort((a, b) => a - b); s.classes = []; if (!v.length) return;
    const lo = v[0], hi = v.at(-1), br = [lo];
    for (let i = 1; i < s.n; i++) br.push(s.method === 'equal' ? lo + (hi - lo) * i / s.n : v[Math.floor(v.length * i / s.n)]);
    br.push(hi); const u = [...new Set(br)]; if (u.length === 1) u.push(u[0]);
    for (let i = 0; i < u.length - 1; i++) s.classes.push({min: u[i], max: u[i + 1], label: `${fmt(u[i])} – ${fmt(u[i + 1])}`, color: rampColor(s.ramp, u.length < 3 ? .6 : i / (u.length - 2))});
  }
}
function hslHex(h) { const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (.5 - .28 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return f(0) + f(8) + f(4); }
export function colorFor(s, f) {
  if (s.mode === 'single' || !s.classes.length) return s.color;
  const v = f.get(s.field);
  if (s.mode === 'cat') { const k = v == null ? null : String(v); return (s.classes.find(c => !c.other && c.value === k) || s.classes.at(-1)); }
  if (v === null || v === undefined || v === '' || !isFinite(+v)) return null;
  const last = s.classes.length - 1; return s.classes.find((c, i) => +v >= c.min && (+v < c.max || i === last)) || null;
}
const DASH = {solid: null, dashed: [8, 6], dotted: [1, 5]};
const rgba = (c, a) => { const x = asArray(c); return `rgba(${x[0]},${x[1]},${x[2]},${a})`; };
const SEL = '#ffd400';
export function makeStyleFn(rec, getScale) {
  const cache = new Map();
  rec.styleCache = cache;
  return (f, res) => {
    if (rec.filterFn && !rec.filterFn(f)) return null;
    const s = rec.style, c = colorFor(s, f); if (c === null || c?.off) return null;
    const color = typeof c === 'string' ? c : c.color, sel = rec.sel.has(f), t = f.getGeometry()?.getType(); if (!t) return null;
    const fam = /Point/.test(t) ? 'p' : /Line/.test(t) ? 'l' : t === 'GeometryCollection' ? 'g' : 'a', k = color + fam + sel;
    let st = cache.get(k);
    if (!st) {
      const dash = DASH[s.dash], fill = new Fill({color: sel ? rgba(SEL, .55) : rgba(color, s.fill)});
      const mk = o => new Style({zIndex: sel ? 2 : 1, ...o});
      if (fam === 'p' || fam === 'g') st = [mk({image: new Circle({declutterMode: 'none', radius: s.size, fill: new Fill({color: sel ? SEL : rgba(color, Math.max(s.fill, .85))}), stroke: s.width ? new Stroke({color: s.stroke, width: s.width}) : undefined}), ...(fam === 'g' ? {stroke: new Stroke({color, width: s.lineWidth}), fill} : {})})];
      else if (fam === 'l') st = [mk({stroke: new Stroke({color: sel ? SEL : color, width: sel ? s.lineWidth + 2 : s.lineWidth, lineDash: dash})})];
      else st = [mk({fill, stroke: s.width || sel ? new Stroke({color: sel ? '#b08900' : s.stroke, width: sel ? Math.max(2, s.width) : s.width, lineDash: dash}) : undefined})];
      cache.set(k, st);
    }
    const L = s.label;
    if (L.on && L.field && getScale(res) <= L.maxScale) {
      const v = f.get(L.field); if (v === null || v === undefined || v === '') return st;
      return [...st, new Style({zIndex: 3, text: new Text({text: String(v), font: `600 ${L.size}px Archivo, sans-serif`, fill: new Fill({color: L.color}), stroke: new Stroke({color: 'rgba(255,255,255,.92)', width: 3}), placement: fam === 'l' ? 'line' : 'point', offsetY: fam === 'p' ? -s.size - L.size * .7 : 0, overflow: false})})];
    }
    return st;
  };
}
