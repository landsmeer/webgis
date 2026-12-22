/* Looks for signs of personal data before something is published. It helps, but cannot recognise everything. */
const NAME = /(^|[^a-z])(voornaam|achternaam|eigenaar|bewoner|huurder|pachter|contact(persoon)?|tel|telefoon(nummer)?|mobiel|phone|e-?mail(adres)?|bsn|geb(oorte)?_?datum|geboren|iban|rekening(nummer)?|medewerker|aannemer|uitvoerder|opmerking(en)?|remarks?|notities?|melder|klant|owner|kenteken)($|[^a-z])/i;
const bsn = v => { const s = v.padStart(9, '0'); return /^\d{9}$/.test(s) && !/^0+$/.test(s) && [9, 8, 7, 6, 5, 4, 3, 2, -1].reduce((t, w, i) => t + w * s[i], 0) % 11 === 0; };
export function scan(feats, field) {
  const n = field.name, out = [], vals = feats.map(f => f.get(n)).filter(v => v !== null && v !== undefined && v !== '').map(v => String(v).trim()); if (!vals.length) return out;
  const count = f => vals.filter(f).length;
  if (count(v => /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(v))) out.push('contains e-mail addresses');
  if (count(v => /\b[A-Z]{2}\d{2}[ ]?[A-Z]{4}[ ]?(\d[ ]?){10}\b/.test(v))) out.push('contains bank account numbers');
  if (field.type !== 'real' && count(v => /(^|\s)(\+31|0031|0)[ -]?\(?[1-9](\)?[ -]?\d){8}(?!\d)/.test(v))) out.push('contains phone numbers');
  if (count(v => /^\d{8,9}$/.test(v) && bsn(v)) > vals.length / 2) out.push('looks like citizen service numbers (BSN)');
  if (!out.length && NAME.test(n.replace(/([a-z])([A-Z])/g, '$1_$2'))) out.push('may hold personal details, judging by its name');
  return out;
}
