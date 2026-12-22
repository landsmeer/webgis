import {h} from './ui.js';
export function swatch(rec, color) {
  const s = rec.style, c = color || s.color, g = rec.geom;
  if (g === 'line') return h('i', {class: 'sw line', style: `background:${c};height:${Math.min(s.lineWidth, 6)}px`});
  if (g === 'point') return h('i', {class: 'sw pt', style: `background:${c};box-shadow:0 0 0 1px ${s.stroke}`});
  return h('i', {class: 'sw', style: `border-color:${s.width ? s.stroke : 'transparent'}`}, h('b', {style: `background:${c};opacity:${Math.max(s.fill, .1)}`}));
}
