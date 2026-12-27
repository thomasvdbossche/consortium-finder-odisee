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

/* ---------- projecten: zoeken in de vooraf gemaakte index (zie prepare.py) ---------- */

/** FNV-1a: in welk indexbestand staat deze sleutel? */
export function shard(key, shards) {
  let x = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) x = Math.imul(x ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return x % shards;
}
const undelta = (list) => { let n = 0; return list.map((d) => (n += d)); };

/**
 * Projecten waarin een term als woordgroep voorkomt.
 * Geeft Map(projectnummer -> [{term, where: 'kern' | 'samenvatting'}]); kern is titel of trefwoorden.
 * ponytail: een term van drie of meer woorden wordt herkend via paren van opeenvolgende woorden.
 * In theorie kunnen die paren verspreid staan; een index op positie lost dat op als het ooit stoort.
 */
export async function projectHits(terms, getShard, shards) {
  const found = new Map();
  await Promise.all(terms.map(async (term) => {
    const w = norm(term).trim().split(' ').filter(Boolean);
    if (!w.length) return [];
    const keys = w.length === 1 ? w : w.slice(1).map((x, i) => `${w[i]} ${x}`);
    const lists = await Promise.all(keys.map(async (k) => {
      const data = await getShard(shard(k, shards));
      const [core, rest] = (Object.hasOwn(data, k) ? data[k] : [[], []]).map(undelta);
      return { core: new Set(core), all: new Set([...core, ...rest]) };
    }));
    return [...lists[0].all].filter((n) => lists.every((l) => l.all.has(n)))
      .map((n) => [n, { term, where: lists.every((l) => l.core.has(n)) ? 'kern' : 'samenvatting' }]);
  })).then((all) => { for (const [n, hit] of all.flat()) found.set(n, [...(found.get(n) || []), hit]); });
  return found;
}

/** Telt per organisatie de projecten waarin ze meewerkte. Zonder `ruim` telt alleen titel of trefwoorden. */
export function rankPartners(data, hits, ruim) {
  const orgs = new Map(); let n = 0;
  for (const [i, h] of hits) {
    if (!ruim && !h.some((x) => x.where === 'kern')) continue;
    n++;
    for (const l of data.links[i]) {
      const k = l >> 1;
      if (!orgs.has(k)) { const [id, name, country, kind, url] = data.orgs[k]; orgs.set(k, { id, name, country, kind, url, p: [], c: [] }); }
      orgs.get(k).p.push(i); if (l & 1) orgs.get(k).c.push(i);
    }
  }
  const jaar = (i) => data.projects[i][3]; const kern = (i) => hits.get(i).some((x) => x.where === 'kern');
  for (const o of orgs.values()) o.p.sort((a, b) => kern(b) - kern(a) || jaar(b).localeCompare(jaar(a)));
  return { projecten: n, orgs: [...orgs.values()].sort((a, b) => b.p.length - a.p.length || b.c.length - a.c.length || a.name.localeCompare(b.name)) };
}

/* ---------- Nederlandse termen (termen.json en de thema's) ---------- */
const plat = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Zet invoer om in Engelse zoektermen. `nl` bevat de herkende Nederlandse woorden. */
export function vertaal(invoer, lijst) {
  const zoek = (w) => Object.keys(lijst).find((k) => plat(k) === plat(w));
  const terms = [], nl = [];
  for (const deel of invoer.split(/[,;]/).map((s) => s.trim()).filter(Boolean)) {
    // 'zorg en onderwijs': alleen splitsen als elk stuk in de lijst staat.
    const stukken = deel.split(/\s+(?:en|of)\s+/i);
    for (const w of !zoek(deel) && stukken.every(zoek) ? stukken : [deel]) {
      const k = zoek(w);
      if (k) { nl.push(k); terms.push(...lijst[k]); } else terms.push(w);
    }
  }
  return { terms: [...new Set(terms)], nl: [...new Set(nl)] };
}

/** Nederlandse termen die op het woord lijken, voor als niets gevonden is. */
export function lijktOp(woord, lijst, max = 4) {
  const w = plat(woord);
  if (w.length < 4) return [];
  return Object.keys(lijst).filter((k) => {
    const p = plat(k);
    return (p.length > 3 && w.includes(p)) || p.includes(w) || p.slice(0, 5) === w.slice(0, 5);
  }).sort((a, b) => Math.abs(a.length - w.length) - Math.abs(b.length - w.length)).slice(0, max);
}
