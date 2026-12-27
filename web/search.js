// Woordherkenning, overgenomen uit fetch_calls.py van het origineel (stem, words, STOP).
const STOP = new Set(['and', 'of', 'the', 'for', 'in', 'on', 'to', 'a', 'with']);

export function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

function tokens(text) {
  const out = [];
  for (const m of text.toLowerCase().matchAll(/[a-z0-9]+/g)) {
    if (!STOP.has(m[0])) out.push({ w: stem(m[0]), s: m.index, e: m.index + m[0].length });
  }
  return out;
}

/** ' health care ' : genormaliseerde tekst waarin je hele woorden en woordgroepen kunt zoeken. */
export const norm = (text) => ' ' + tokens(text).map((t) => t.w).join(' ') + ' ';

/** Posities in de tekst waar een van de termen voorkomt, zonder overlap. */
export function ranges(text, terms) {
  const tk = tokens(text);
  const seqs = terms.map((t) => tokens(t).map((x) => x.w)).filter((s) => s.length).sort((a, b) => b.length - a.length);
  const out = [];
  for (let i = 0; i < tk.length; i++) {
    const hit = seqs.find((s) => s.every((w, j) => tk[i + j]?.w === w));
    if (hit) { out.push([tk[i].s, tk[i + hit.length - 1].e]); i += hit.length - 1; }
  }
  return out;
}

export function prepare(call) {
  call.nTitle = norm(call.title);
  call.nKeys = call.keywords.map(norm).join('|');
  call.nText = norm(call.text);
  return call;
}

/** Per term de sterkste vindplaats: titel, trefwoorden of tekst. Leeg als niets overeenkomt. */
export function matchCall(call, terms) {
  const hits = [];
  for (const term of terms) {
    const n = norm(term);
    if (!n.trim()) continue;
    const where = call.nTitle.includes(n) ? 'titel' : call.nKeys.includes(n) ? 'trefwoorden' : call.nText.includes(n) ? 'tekst' : null;
    if (where) hits.push({ term, where });
  }
  return hits;
}

/** Korte passage rond de eerste treffer, of het begin van de tekst. */
export function snippet(text, terms, size = 190) {
  const flat = text.replace(/\n\s*- /g, ' ').replace(/\s+/g, ' ').replace(/^(Expected Outcome|Scope|Objectives?):\s*/i, '');
  const hit = ranges(flat, terms)[0];
  let from = 0;
  if (hit && hit[1] > size) {
    from = Math.max(0, hit[0] - 80);
    from = flat.indexOf(' ', from) + 1;
  }
  let to = Math.min(flat.length, from + size);
  if (to < flat.length) to = flat.lastIndexOf(' ', to);
  return (from ? '… ' : '') + flat.slice(from, to) + (to < flat.length ? ' …' : '');
}
