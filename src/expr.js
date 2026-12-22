import {measure, state} from './core.js';
import {getCenter} from 'ol/extent.js';
/* A small QGIS-style expression language. It is parsed, never eval'ed. */
const TOK = /\s*(?:("(?:[^"]|"")*")|('(?:[^']|'')*')|(\d+(?:\.\d+)?|\.\d+)|(\|\||<=|>=|<>|!=|[-+*\/%^=<>(),])|(\$?[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*))/y;
function lex(s) {
  const out = []; TOK.lastIndex = 0; s = s.trimEnd();
  while (TOK.lastIndex < s.length) {
    const p = TOK.lastIndex, m = TOK.exec(s);
    if (!m) throw new Error(`Unexpected "${s.slice(p).trim()[0]}" at position ${p + 1}`);
    if (m[1]) out.push({t: 'f', v: m[1].slice(1, -1).replace(/""/g, '"')});
    else if (m[2]) out.push({t: 's', v: m[2].slice(1, -1).replace(/''/g, "'")});
    else if (m[3]) out.push({t: 'n', v: +m[3]});
    else if (m[4]) out.push({t: 'o', v: m[4]});
    else out.push({t: 'w', v: m[5]});
  }
  return out;
}
const nul = v => v === null || v === undefined || v === '';
const num = v => nul(v) ? null : typeof v === 'number' ? v : (isNaN(+v) ? null : +v);
const cmp = (a, b) => { if (typeof a === 'number' || typeof b === 'number') { const x = num(a), y = num(b); if (x !== null && y !== null) return x - y; } a = String(a); b = String(b); return a < b ? -1 : a > b ? 1 : 0; };
const FN = {
  round: (v, d = 0) => nul(v) ? null : Math.round(num(v) * 10 ** d) / 10 ** d, abs: v => nul(v) ? null : Math.abs(v), floor: v => nul(v) ? null : Math.floor(v), ceil: v => nul(v) ? null : Math.ceil(v), sqrt: v => nul(v) ? null : Math.sqrt(v),
  upper: v => nul(v) ? null : String(v).toUpperCase(), lower: v => nul(v) ? null : String(v).toLowerCase(), trim: v => nul(v) ? null : String(v).trim(), length: v => nul(v) ? null : String(v).length,
  concat: (...a) => a.map(v => v ?? '').join(''), coalesce: (...a) => a.find(v => !nul(v)) ?? null, if: (c, a, b = null) => c ? a : b,
  to_int: v => nul(v) ? null : Math.round(num(v)), to_real: num, to_string: v => nul(v) ? null : String(v), left: (v, n) => nul(v) ? null : String(v).slice(0, n), right: (v, n) => nul(v) ? null : String(v).slice(-n),
  substr: (v, s, n) => nul(v) ? null : String(v).substr(s - 1, n), replace: (v, a, b) => nul(v) ? null : String(v).split(a).join(b), min: (...a) => Math.min(...a.map(num)), max: (...a) => Math.max(...a.map(num)),
};
const GEO = {
  $area: f => measure(f.getGeometry()).area, $length: f => measure(f.getGeometry()).length, $perimeter: f => measure(f.getGeometry()).perimeter,
  $x: f => getCenter(f.getGeometry().getExtent())[0], $y: f => getCenter(f.getGeometry().getExtent())[1], $id: f => f.get('__fid'),
};
export const FUNCTIONS = [...Object.keys(GEO), ...Object.keys(FN).map(f => f + '()')];
export function compile(src, fields) {
  const T = lex(src); let i = 0;
  const pk = () => T[i], isO = v => pk()?.t === 'o' && pk().v === v, isW = v => pk()?.t === 'w' && pk().v.toUpperCase() === v;
  const eatO = v => isO(v) && ++i, eatW = v => isW(v) && ++i;
  const need = v => { if (!eatO(v)) throw new Error(`Expected "${v}"${pk() ? ` before "${pk().v}"` : ' at the end'}`); };
  const field = n => { if (fields && !fields.includes(n)) throw new Error(`There is no field called "${n}"`); return f => f.get(n) ?? null; };
  const or = () => { let a = and(); while (eatW('OR')) { const l = a, r = and(); a = f => !!(l(f) || r(f)); } return a; };
  const and = () => { let a = not(); while (eatW('AND')) { const l = a, r = not(); a = f => !!(l(f) && r(f)); } return a; };
  const not = () => { if (eatW('NOT')) { const a = not(); return f => !a(f); } return comp(); };
  const comp = () => {
    const l = add();
    for (const op of ['=', '<>', '!=', '<=', '>=', '<', '>']) if (eatO(op)) {
      const r = add();
      return f => { const a = l(f), b = r(f); if (a === null || b === null) return false; const c = cmp(a, b); return op === '=' ? c === 0 : op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : op === '>=' ? c >= 0 : c !== 0; };
    }
    if (eatW('IS')) { const n = eatW('NOT'); if (!eatW('NULL')) throw new Error('Expected NULL after IS'); return f => nul(l(f)) !== !!n; }
    const neg = eatW('NOT');
    if (isW('LIKE') || isW('ILIKE')) {
      const ci = pk().v.toUpperCase() === 'ILIKE'; i++; const r = add();
      return f => { const a = l(f); if (a === null) return false; const re = new RegExp('^' + String(r(f)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', ci ? 'is' : 's'); return re.test(String(a)) !== !!neg; };
    }
    if (eatW('IN')) { need('('); const xs = []; do xs.push(add()); while (eatO(',')); need(')'); return f => { const a = l(f); return a !== null && xs.some(x => cmp(a, x(f)) === 0) !== !!neg; }; }
    if (neg) throw new Error('Expected LIKE or IN after NOT');
    return l;
  };
  const ar = (l, r, g) => f => { const a = num(l(f)), b = num(r(f)); return a === null || b === null ? null : g(a, b); };
  const add = () => { let a = mul(); for (;;) { const l = a; if (eatO('+')) { const r = mul(); a = f => { const x = l(f), y = r(f); if (x === null || y === null) return null; return num(x) !== null && num(y) !== null ? num(x) + num(y) : String(x) + y; }; } else if (eatO('-')) a = ar(l, mul(), (x, y) => x - y); else if (eatO('||')) { const r = mul(); a = f => { const x = l(f), y = r(f); return x === null || y === null ? null : String(x) + y; }; } else return a; } };
  const mul = () => { let a = pow(); for (;;) { const l = a; if (eatO('*')) a = ar(l, pow(), (x, y) => x * y); else if (eatO('/')) a = ar(l, pow(), (x, y) => y === 0 ? null : x / y); else if (eatO('%')) a = ar(l, pow(), (x, y) => y === 0 ? null : x % y); else return a; } };
  const pow = () => { const a = un(); return eatO('^') ? ar(a, pow(), (x, y) => x ** y) : a; };
  const un = () => { if (eatO('-')) { const a = un(); return f => { const v = num(a(f)); return v === null ? null : -v; }; } return prim(); };
  const prim = () => {
    const t = T[i++]; if (!t) throw new Error('The expression is not complete');
    if (t.t === 'n' || t.t === 's') return () => t.v;
    if (t.t === 'f') return field(t.v);
    if (t.t === 'o' && t.v === '(') { const a = or(); need(')'); return a; }
    if (t.t === 'w') {
      const w = t.v, lo = w.toLowerCase();
      if (GEO[lo]) return GEO[lo];
      if (lo === 'null') return () => null; if (lo === 'true') return () => true; if (lo === 'false') return () => false;
      if (isO('(')) { i++; const fn = Object.hasOwn(FN, lo) ? FN[lo] : null; if (!fn) throw new Error(`There is no function called ${w}()`); const as = []; if (!isO(')')) do as.push(or()); while (eatO(',')); need(')'); return f => fn(...as.map(a => a(f))); }
      return field(w);
    }
    throw new Error(`Unexpected "${t.v}"`);
  };
  if (!T.length) throw new Error('Enter an expression');
  const r = or(); if (i < T.length) throw new Error(`Unexpected "${T[i].v}"`);
  return r;
}
