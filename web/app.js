import { lijktOp, matchCall, prepare, projectHits, ranges, rankPartners, snippet, vertaal } from './search.js';
import { csv, download } from './export.js';

/* ---------- hulpjes ---------- */
const $ = (s) => document.querySelector(s);
const main = $('#inhoud');
const dialog = $('#filterpaneel');

/** Bouwt een element. Tekst komt altijd als tekst binnen, nooit als HTML. */
function h(tag, attrs, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else if (k === 'style') el.style.cssText = v; // niet als attribuut: dat blokkeert de beveiliging (CSP) online
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((k) => k != null && k !== false));
  return el;
}
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', 'icons.svg#' + name);
  s.append(u);
  return s;
}
const ext = (url, ...kids) => h('a.ext', { href: url, target: '_blank', rel: 'noopener' }, ...kids, icon('external-link'), h('span.sr', null, '(opent in een nieuw tabblad)'));
const nl = new Intl.NumberFormat('nl-BE', { maximumFractionDigits: 1 });
const ONBEKEND = 'onbekend'; // ontbrekend land in CORDIS
const landen = new Intl.DisplayNames('nl', { type: 'region' });
const land = (c) => { if (!c || c === ONBEKEND) return 'Land onbekend'; try { return landen.of({ EL: 'GR', UK: 'GB' }[c] || c); } catch { return c; } };
const datum = (d) => new Intl.DateTimeFormat('nl-BE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d));
const vandaag = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Brussels' }).format(new Date());
const dagen = (d) => Math.round((new Date(d) - new Date(vandaag)) / 864e5);
const nogDagen = (d) => { const n = dagen(d); return n === 0 ? 'vandaag' : n === 1 ? 'nog 1 dag' : `nog ${nl.format(n)} dagen`; };
const veel = (n, een, meer) => `${nl.format(n)} ${n === 1 ? een : meer}`;

function mark(text, terms) {
  const out = []; let at = 0;
  for (const [s, e] of ranges(text, terms)) { out.push(text.slice(at, s), h('mark', null, text.slice(s, e))); at = e; }
  return [...out, text.slice(at)];
}

/* ---------- data ---------- */
const cache = {};
const load = (url) => (cache[url] ??= fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch((e) => { delete cache[url]; throw e; }));
let themas = [], termen = {}, info = null;
/** Nederlandse woorden naar Engelse zoektermen: de lijst en de namen van de thema's. */
const lijst = () => ({ ...termen, ...Object.fromEntries(themas.map((t) => [t.label.toLowerCase(), t.terms])) });
const lijsten = async () => { [themas, termen] = await Promise.all([load('themas.json'), load('termen.json')]); };
async function loadCalls() {
  if (info) return info;
  const m = await load('data/manifest.json');
  const calls = await load(`data/${m.path}/calls.json`);
  const open = calls.filter((c) => c.deadlines.at(-1) >= vandaag).map(prepare);
  for (const c of open) {
    c.deadline = c.deadlines.find((x) => x >= vandaag);
    c.soort = soortVan(c.type);
  }
  return (info = { ...m, calls: open });
}

/** Is er intussen een nieuwere dataversie dan die waarmee dit tabblad werkt? */
async function vernieuwd() {
  try {
    const nu = await fetch('data/manifest.json', { cache: 'no-store' }).then((r) => r.json());
    const mijn = info || await cache['data/manifest.json'];
    return Boolean(mijn) && nu.path !== mijn.path;
  } catch { return false; }
}
/** Melding bij een laadfout, met de knop die het probleem echt oplost. */
async function laadfout(tekst) {
  return await vernieuwd()
    ? [h('p', null, h('b', null, 'De gegevens zijn intussen vernieuwd.'), ' Laad de pagina opnieuw om verder te gaan. Je zoekopdracht en je selectie blijven bewaard.'), h('button.btn.primary', { type: 'button', id: 'herladen', onclick: () => location.reload() }, 'Pagina opnieuw laden')]
    : [h('p', null, `${tekst} Controleer je verbinding en probeer het opnieuw.`), h('button.btn.primary', { type: 'button', id: 'opnieuw', onclick: () => render() }, 'Opnieuw proberen')];
}

/** Projecten met hun treffers voor deze termen. De index komt in kleine stukken binnen. */
async function zoekProjecten(terms, bron) {
  const [data, hits] = await Promise.all([load(`data/${info.path}/${bron}/projects.json`),
    projectHits(terms, (n) => load(`data/${info.path}/${bron}/index/${n}.json`), info.shards)]);
  return { data, hits };
}

/* ---------- vaktaal ---------- */
const SOORT = {
  RIA: ['Onderzoek en innovatie', 'Nieuwe kennis, technologie of oplossingen ontwikkelen en testen.'],
  IA: ['Innovatieactie', 'Dichter bij de praktijk: prototypes, pilots en demonstraties.'],
  CSA: ['Coördinatie en ondersteuning', 'Netwerken, uitwisseling en beleid, zonder eigen onderzoek als kern.'],
  Andere: ['Andere vorm', 'Bijvoorbeeld een persoonsgebonden beurs, medefinanciering of een investering.'],
};
function soortVan(t) {
  if (/Research and Innovation/i.test(t)) return 'RIA';
  if (/Innovation Action/i.test(t)) return 'IA';
  if (/Coordination and Support/i.test(t)) return 'CSA';
  return 'Andere';
}
const ORG = { HES: 'Hoger onderwijs', REC: 'Onderzoeksinstelling', PRC: 'Bedrijf', PUB: 'Overheid', OTH: 'Andere organisatie' };
const TERMIJN = { 90: 'Binnen 3 maanden', 180: 'Binnen 6 maanden', 365: 'Binnen een jaar' };

/* ---------- route: alles achter de # blijft in de browser ---------- */
function route() {
  const [path, qs] = location.hash.replace(/^#/, '').split('?');
  const p = new URLSearchParams(qs);
  const deel = (k) => [...new Set((p.get(k) || '').split(',').map((s) => s.trim()).filter(Boolean))];
  return { path: path || '/', p, terms: deel('q'), nl: deel('nl') };
}
const link = (path, p) => { const s = new URLSearchParams(p).toString(); return '#' + path + (s ? '?' + s : ''); };
function setParams(change) {
  const { path, p } = route();
  for (const [k, v] of Object.entries(change)) v ? p.set(k, v) : p.delete(k);
  history.replaceState(history.state, '', link(path, p));
  render();
}
/** Zoekterm en vertaling, om mee te geven aan een ander scherm. */
const zoekP = (r) => ({ ...(r.terms.length && { q: r.terms.join(',') }), ...(r.nl.length && { nl: r.nl.join(',') }) });
const themaP = (t) => ({ q: t.terms.join(',') });
const zelfde = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
/** Naam van de zoekopdracht: het thema of Nederlandse woord als de termen precies kloppen, anders de termen zelf. */
function naamVan(r) {
  const t = themas.find((x) => zelfde(r.terms, x.terms));
  if (t) return t.label.replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase());
  const alle = lijst(); const uit = [...new Set(r.nl.flatMap((w) => alle[w] || []))];
  if (r.nl.length && zelfde(r.terms, uit)) return r.nl.join(' en ');
  return r.terms.slice(0, 3).join(', ') + (r.terms.length > 3 ? ` en nog ${veel(r.terms.length - 3, 'term', 'termen')}` : '');
}

/* ---------- selectie, alleen in deze browser ---------- */
const KEY = 'consortiumzoeker-selectie';
let sel;
function leesSelectie() {
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  let s = {};
  try { s = obj(JSON.parse(localStorage.getItem(KEY))); } catch { /* onleesbaar of geblokkeerd: leeg beginnen */ }
  sel = { calls: obj(s.calls), partners: obj(s.partners) };
}
leesSelectie();
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { leesSelectie(); render(); } }); // ander tabblad
function bewaar() {
  try { localStorage.setItem(KEY, JSON.stringify(sel)); return true; } catch { return false; }
}
function toggle(kind, id, item, naam) {
  const had = sel[kind][id];
  if (had) delete sel[kind][id]; else sel[kind][id] = item;
  const ok = bewaar();
  if (ok) meld(`${naam} ${had ? 'verwijderd uit' : 'bewaard in'} je selectie`); else waarschuw();
  render();
}
/** Zichtbaar voor iedereen, tot je ze sluit. */
function waarschuw() {
  if ($('.waarschuwing')) return;
  const balk = h('div.waarschuwing', { role: 'alert' }, h('div.wrap', null, icon('info'), h('p', null, h('b', null, 'Bewaren lukt niet in deze browser.'), ' Je selectie verdwijnt als je de pagina sluit. Druk ze af of open ze in Excel voor je weggaat.'), h('button.save', { type: 'button', 'aria-label': 'Melding sluiten', onclick: () => balk.remove() }, icon('x'))));
  main.before(balk);
}
const meld = (t) => { $('#melding').textContent = t; };
function saveBtn(kind, id, item, naam, groot) {
  const on = !!sel[kind][id];
  return h('button.save' + (groot ? '.btn.primary' : ''), { type: 'button', id: `bewaar-${id}`, 'aria-pressed': String(on), 'aria-label': groot ? null : `${on ? 'Verwijder' : 'Bewaar'} ${naam}`, title: groot ? null : on ? 'Uit selectie halen' : 'Bewaren', onclick: () => toggle(kind, id, item, naam) },
    icon('bookmark'), groot && (on ? 'Bewaard' : 'Call bewaren'));
}

/* ---------- schermen ---------- */
function zoekVeld(id, label, knop, hint) {
  const input = h('input', { id, name: 'q', type: 'search', placeholder: hint, autocomplete: 'off', enterkeyhint: 'search' });
  return h('form.zoek', { role: 'search', onsubmit: (e) => {
    e.preventDefault();
    const nieuw = vertaal(input.value, lijst());
    if (!nieuw.terms.length) return input.focus();
    const r = route();
    if (r.path === '/') { location.hash = link('/zoek', zoekP(nieuw)); return; }
    input.value = '';
    setParams(zoekP({ terms: [...new Set([...r.terms, ...nieuw.terms])], nl: [...new Set([...r.nl, ...nieuw.nl])] }));
  } }, h('label' + (id === 'zoek-start' ? '.sr' : ''), { for: id }, label), h('div.zoekbalk', null, icon('search'), input, h('button.btn.primary', { type: 'submit' }, knop)));
}

function start() {
  document.body.className = 'is-start';
  return [
    h('section.hero', null, ring(), h('div.wrap', null,
      h('h1', { tabindex: -1 }, 'Vind Europese calls en mogelijke partners'),
      h('p.lead', null, 'Zoek in de open en aangekondigde calls van Horizon Europe en zie welke organisaties al samenwerkten rond jouw onderwerp.'),
      zoekVeld('zoek-start', 'Onderwerp', 'Zoeken', 'Bijvoorbeeld dementie'),
      h('p.hint', null, 'De calls zijn in het Engels. De app vertaalt ', h('a', { href: '#/termen' }, 'veelgebruikte Nederlandse termen'), '.'),
      h('div.themas', null, h('h2', null, 'Begin met een thema'),
        h('ul', null, themas.map((t) => h('li', null, h('a', { href: link('/zoek', themaP(t)) }, icon(t.icon), t.label))))))),
    h('section.stappen.wrap', null, h('h2', null, 'Zo werkt het'),
      h('ol', null, [['Kies een onderwerp', 'Een eigen term of een van de thema’s.'], ['Vergelijk calls', 'Deadline, budget en status staan naast elkaar.'], ['Bekijk partners', 'Zie wie al meewerkte aan projecten over dit onderwerp.'], ['Bewaar je selectie', 'Neem calls en partners mee naar je overleg.']].map(([a, b]) => h('li', null, h('h3', null, a), h('p', null, b))))),
  ];
}
function ring() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', 'ring'); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [k, v] of Object.entries({ cx: 50, cy: 50, r: 40, fill: 'none', 'stroke-width': 19 })) c.setAttribute(k, v);
  s.append(c); return s;
}

const RANG = { titel: 0, kern: 0, trefwoorden: 1, tekst: 2, samenvatting: 2 };
const PLAATS = { titel: 'de titel', kern: 'titel of trefwoorden', trefwoorden: 'de trefwoorden', tekst: 'de tekst', samenvatting: 'de samenvatting' };
function zoekCalls({ p, terms }) {
  const alle = info.calls.map((c) => ({ c, hits: matchCall(c, terms) })).filter((x) => x.hits.length || !terms.length);
  const f = { status: p.get('status'), termijn: +p.get('termijn'), soort: (p.get('soort') || '').split(' ').filter(Boolean), kern: p.get('kern') };
  const test = {
    status: ({ c }) => !f.status || c.status === f.status,
    termijn: ({ c }) => !f.termijn || dagen(c.deadline) <= f.termijn,
    soort: ({ c }) => !f.soort.length || f.soort.includes(c.soort),
    kern: ({ hits }) => !f.kern || hits.some((x) => x.where !== 'tekst'),
  };
  const lijst = alle.filter((x) => Object.values(test).every((t) => t(x)));
  // Aantal bij een keuze: rekening houdend met de andere actieve filters, zodat het klopt met wat je na de klik ziet.
  const tel = (groep, keuze) => alle.filter((x) => keuze(x) && Object.entries(test).every(([g, t]) => g === groep || t(x))).length;
  const best = (x) => Math.min(...x.hits.map((t) => RANG[t.where]), 3);
  const op = (a, b) => a.c.deadline.localeCompare(b.c.deadline) || a.c.id.localeCompare(b.c.id);
  const sort = p.get('sort');
  lijst.sort(sort === 'vroeg' ? op : sort === 'laat' ? (a, b) => op(b, a) : (a, b) => best(a) - best(b) || op(a, b));
  return { alle, lijst, f, tel };
}

const oud = () => dagen(info.built) < -14;
function statusEl(c) {
  return c.status === 'OPEN' ? h('span.status.open', null, icon('circle-dot'), 'Open')
    : h('span.status', null, icon('clock'), 'Aangekondigd');
}
function opening(c) {
  if (!c.opening) return 'openingsdatum niet in de data';
  if (c.status === 'OPEN') return `sinds ${datum(c.opening)}`;
  // Tussen twee wekelijkse kopieën kan een aangekondigde call al geopend zijn.
  return c.opening > vandaag ? `opent ${datum(c.opening)}` : `zou openen op ${datum(c.opening)}, zie EU-portaal`;
}
function deadlineEl(c, lang) {
  const n = c.deadlines.length; const later = c.deadlines.filter((d) => d > c.deadline);
  return [h('strong', null, datum(c.deadline)), h('span', null, nogDagen(c.deadline)),
    n > 1 && h('span', null, lang && later.length ? `Daarna: ${later.map(datum).join(', ')}` : `${later.length === n - 1 ? 'eerste' : later.length ? 'volgende' : 'laatste'} van ${n} deadlines`)];
}
function budgetEl(b, lang) {
  if (!b) return [h('strong.leeg', null, 'Niet in de data'), h('span', null, 'zie EU-portaal')];
  const per = b.lo && (b.lo === b.hi ? `€ ${nl.format(b.lo)} miljoen` : `€ ${nl.format(b.lo)} tot ${nl.format(b.hi)} miljoen`);
  return [h('strong', null, `€ ${nl.format(b.total)} miljoen`), b.grants && h('span', null, `ongeveer ${veel(b.grants, 'project', 'projecten')}` + (lang && per ? ` van ${per}` : ''))];
}
function waarom(hits) {
  const groep = {};
  for (const x of hits) (groep[x.where] ??= []).push(x.term);
  return Object.entries(groep).sort((a, b) => RANG[a[0]] - RANG[b[0]]).map(([w, t], i) => [i ? ' en ' : '', h('b', null, t.join(', ')), ` in ${PLAATS[w]}`]);
}

function filterVelden(r, res, pre) {
  const { tel } = res;
  const optie = (type, name, value, label, on, n, uitleg, change) => h('label.optie', null,
    h('input', { type, name: pre + name, id: `${pre}${name}-${value}`, checked: on, onchange: change }), h('span', null, label, n != null && h('span.n', null, ' ' + n), uitleg && h('small', null, uitleg)));
  const f = res.f;
  return [
    h('fieldset', null, h('legend', null, 'Status'), [['', 'Alle'], ['OPEN', 'Open'], ['FORTHCOMING', 'Aangekondigd']].map(([v, l]) =>
      optie('radio', 'status', v || 'alle', l, (f.status || '') === v, tel('status', (x) => !v || x.c.status === v), v === 'FORTHCOMING' && 'Nog niet geopend, wel al bekend.', () => setParams({ status: v })))),
    h('fieldset', null, h('legend', null, 'Deadline'), [[0, 'Alle deadlines'], ...Object.entries(TERMIJN).map(([k, v]) => [+k, v])].map(([v, l]) =>
      optie('radio', 'termijn', v, l, (f.termijn || 0) === v, tel('termijn', (x) => !v || dagen(x.c.deadline) <= v), null, () => setParams({ termijn: v || '' })))),
    h('fieldset', null, h('legend', null, 'Soort project'), Object.entries(SOORT).filter(([k]) => res.alle.some((x) => x.c.soort === k)).map(([k, [naam, uitleg]]) =>
      optie('checkbox', 'soort', k, k === 'Andere' ? naam : `${naam} (${k})`, f.soort.includes(k), tel('soort', (x) => x.c.soort === k), uitleg, (e) => setParams({ soort: (e.target.checked ? [...f.soort, k] : f.soort.filter((s) => s !== k)).join(' ') })))),
    r.terms.length > 0 && h('fieldset', null, h('legend', null, 'Vindplaats'), optie('checkbox', 'kern', 'ja', 'Alleen titel en trefwoorden', !!f.kern, tel('kern', (x) => x.hits.some((y) => y.where !== 'tekst')), 'Strenger: het onderwerp staat centraal in de call.', (e) => setParams({ kern: e.target.checked ? 'ja' : '' }))),
  ];
}
function actief(r, f) {
  return [
    f.status && [f.status === 'OPEN' ? 'Open' : 'Aangekondigd', { status: '' }],
    f.termijn && [TERMIJN[f.termijn] || `Binnen ${f.termijn} dagen`, { termijn: '' }],
    ...f.soort.map((s) => [SOORT[s]?.[0] || s, { soort: f.soort.filter((x) => x !== s).join(' ') }]),
    f.kern && ['Alleen titel en trefwoorden', { kern: '' }],
  ].filter(Boolean);
}
const WIS = { status: '', termijn: '', soort: '', kern: '' };

function termenBlok(r) {
  return r.terms.length ? h('div.termen', null, h('span', null, 'Gezocht op'), h('ul', null, r.terms.map((t, i) => h('li', null, h('button.chip', { type: 'button', id: 'term-' + i, 'aria-label': `Term ${t} weglaten`, onclick: () => setParams({ q: r.terms.filter((x) => x !== t).join(','), nl: r.terms.length > 1 ? r.nl.join(',') : '' }) }, h('span', { lang: 'en' }, t), icon('x'))))),
    r.nl.length > 0 && h('p.vertaald', null, 'Vertaald uit het Nederlands: ', h('b', null, r.nl.join(', ')), '. ', h('a', { href: '#/termen' }, 'Bekijk de termenlijst')))
    : h('p.termen', null, 'Voeg een term toe om op onderwerp te zoeken.');
}
function resultaten(r) {
  const res = zoekCalls(r); const { lijst: calls, alle, f } = res;
  const act = actief(r, f); const onderwerp = naamVan(r);
  document.title = `${veel(calls.length, 'call', 'calls')}${onderwerp ? ' over ' + onderwerp : ''} | Consortiumzoeker`;
  paneel(r, res);
  return h('div.wrap.res', null,
    h('div.res-kop', null,
      h('h1', { tabindex: -1 }, act.length ? [nl.format(calls.length), h('span.van', null, ` van ${nl.format(alle.length)}`), alle.length === 1 ? ' call' : ' calls'] : veel(calls.length, 'call', 'calls'), onderwerp ? ` over ${onderwerp}` : act.length ? '' : ' in totaal'),
      termenBlok(r), zoekVeld('zoek-meer', 'Term toevoegen', 'Toevoegen', 'Extra term')),
    alle.length > 0 && h('aside.filters', { 'aria-label': 'Filters' }, h('h2', null, 'Filters'), filterVelden(r, res, 'f-')),
    h('div.res-lijst' + (alle.length ? '' : '.breed'), null,
      alle.length > 0 && h('div.balk', null,
        h('button.btn.filterknop', { type: 'button', id: 'open-filters', onclick: () => dialog.showModal() }, icon('sliders-horizontal'), 'Filters', act.length > 0 && ` (${act.length})`),
        h('div.actief', null, act.map(([l, ch], i) => h('button.chip', { type: 'button', id: 'actief-' + i, 'aria-label': `Filter ${l} wissen`, onclick: () => setParams(ch) }, l, icon('x'))),
          act.length > 1 && h('button.tekstknop', { type: 'button', id: 'wis-alles', onclick: () => setParams(WIS) }, 'Alle filters wissen')),
        h('label.sorteer', null, h('span', null, 'Sorteer op'), h('select', { id: 'sorteer', onchange: (e) => setParams({ sort: e.target.value }) },
          [['', 'Overeenkomst'], ['vroeg', 'Vroegste deadline'], ['laat', 'Laatste deadline']].map(([v, l]) => h('option', { value: v, selected: (r.p.get('sort') || '') === v }, l))))),
      h('p.bron', null, 'Bron: ', info.sources[0].name, `, gegevens van ${datum(info.built)}.`, oud() && ' Deze gegevens zijn ouder dan twee weken: recente wijzigingen kunnen ontbreken.'),
      calls.length ? h('ul.calls', null, calls.map(({ c, hits }) => callRij(c, hits, r))) : geenCalls(r, alle, act)));
}
function callRij(c, hits, r) {
  return h('li.call', null,
    h('div.wat', null, h('h2', { lang: 'en' }, h('a', { href: link('/call/' + encodeURIComponent(c.id), zoekP(r)) }, mark(c.title, r.terms))),
      h('p.id', null, c.id, ' · ', c.soort === 'Andere' ? c.type.replace('HORIZON ', '') : SOORT[c.soort][0]),
      h('p.snip', { lang: 'en' }, c.text ? mark(snippet(c.text, r.terms), r.terms) : h('span.leeg', { lang: 'nl' }, 'Geen beschrijving in de data, zie EU-portaal.')),
      hits.length > 0 && h('p.waarom', null, 'Gevonden: ', waarom(hits))),
    h('div.feiten', null, h('div.f-status', null, statusEl(c), h('span', null, opening(c))), h('div.f-dead', null, h('span.lbl', null, 'Deadline'), deadlineEl(c)), h('div.f-bud', null, h('span.lbl', null, 'Budget'), budgetEl(c.budget))),
    saveBtn('calls', c.id, bewaarCall(c, r), `call ${c.title}`));
}
/** Een momentopname: de selectie blijft leesbaar als de data later verandert. */
const selId = (o, bron) => (bron.id === 'cordis' ? o.id : `${bron.id}-${o.id}`); // een hogeschool kan in beide bronnen staan
const bewaarPartner = (o, d, r, bron) => ({ id: selId(o, bron), bron: bron.name, name: o.name, country: o.country, kind: o.kind, url: webadres(o.url), n: o.p.length, c: bron.id === 'cordis' ? o.c.length : null, q: r.terms.join(','), nl: r.nl.join(','), ruim: r.p.get('ruim') === 'ja', built: bron.built,
  projecten: o.p.slice(0, 5).map((i) => ({ naam: d.projects[i][1] || d.projects[i][bron.id === 'cordis' ? 0 : 2], titel: d.projects[i][2], url: projectUrl(bron, d.projects[i]) })) });
const bewaarCall = (c, r) => ({ id: c.id, title: c.title, deadline: c.deadline, url: c.url, q: r.terms.join(','), nl: r.nl.join(',') });
/** Zinvolle suggesties: lijkende Nederlandse termen, of losse woorden die wel iets opleveren. */
function hulp(r) {
  const alle = lijst(); const nl = [...new Set(r.terms.flatMap((t) => lijktOp(t, alle)))].slice(0, 5);
  const los = [...new Set(r.terms.flatMap((t) => t.split(/\s+/).length > 1 ? t.split(/\s+/) : []))].filter((w) => w.length > 3)
    .map((w) => [w, info.calls.filter((c) => matchCall(c, [w]).length).length]).filter(([, n]) => n).slice(0, 5);
  const knoppen = (items) => h('ul.themas-licht', null, items.map(([label, p, lang]) => h('li', null, h('a.btn', { href: link('/zoek', p), lang }, label))));
  return [
    h('p', null, 'De calls zijn in het Engels. Controleer de spelling of probeer een ruimere Engelse term.'),
    nl.length > 0 && [h('p', null, 'Deze Nederlandse termen kan de app wel vertalen:'), knoppen(nl.map((k) => [k, { q: alle[k].join(','), nl: k }]))],
    los.length > 0 && [h('p', null, 'Afzonderlijk leveren deze woorden wel calls op:'), knoppen(los.map(([w, n]) => [`${w} (${n})`, { q: w }, 'en']))],
  ].flat(3).filter(Boolean);
}
function termenScherm() {
  document.title = 'Nederlandse termen | Consortiumzoeker';
  return h('div.wrap.selectie', null, h('h1', { tabindex: -1 }, 'Nederlandse termen'),
    h('p.uitleg', null, 'De calls en projecten zijn in het Engels. Typ je een van deze woorden, dan zoekt de app op de Engelse termen ernaast. Je kunt ze daarna nog aanpassen. Andere Nederlandse woorden worden niet vertaald.'),
    h('div.tabel', null, h('table', null, h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Nederlands'), h('th', { scope: 'col' }, 'Engelse zoektermen'))),
      h('tbody', null, Object.entries(lijst()).sort((a, b) => a[0].localeCompare(b[0], 'nl')).map(([k, v]) => h('tr', null, h('th', { scope: 'row' }, h('a', { href: link('/zoek', { q: v.join(','), nl: k }) }, k)), h('td', { lang: 'en' }, v.join(', '))))))));
}
function geenCalls(r, alle, act) {
  return h('div.leegblok', null,
    h('h2', null, alle.length ? 'Geen calls met deze filters' : 'Geen calls gevonden'),
    alle.length ? [h('p', null, `Zonder filters zijn er ${veel(alle.length, 'call', 'calls')} voor deze zoekopdracht.`), act.length > 0 && h('button.btn.primary', { type: 'button', id: 'wis-leeg', onclick: () => setParams(WIS) }, 'Alle filters wissen')]
      : [...hulp(r), h('p', null, 'Of begin met een thema:'),
        h('ul.themas-licht', null, themas.map((t) => h('li', null, h('a.btn', { href: link('/zoek', themaP(t)) }, icon(t.icon), t.label))))]);
}
function paneel(r, res) {
  dialog.replaceChildren(h('div.fp-kop', null, h('h2', { id: 'fp-titel' }, 'Filters'), h('button.save', { type: 'button', 'aria-label': 'Filters sluiten', onclick: () => dialog.close() }, icon('x'))),
    h('div.fp-in', null, filterVelden(r, res, 'p-')), h('div.fp-voet', null, h('button.btn', { type: 'button', id: 'p-wis', onclick: () => setParams(WIS) }, 'Wissen'), h('button.btn.primary', { type: 'button', id: 'p-toon', onclick: () => dialog.close() }, `Toon ${veel(res.lijst.length, 'call', 'calls')}`)));
}

const ui = {}; // per bezoek: wat openstaat, zodat teruggaan hetzelfde toont
const staat = () => (ui[history.state?.k] ??= { open: new Set(), alle: new Set(), n: 15, tekst: false });

function callScherm(r, partnerDeel) {
  const id = decodeURIComponent(r.path.slice(6));
  const c = info.calls.find((x) => x.id === id);
  if (!c) return h('div.wrap.leegblok', null, h('h1', { tabindex: -1 }, 'Deze call staat niet meer in de lijst'), h('p', null, 'De deadline is voorbij of de topic-ID klopt niet.'), h('a.btn.primary', { href: '#/' }, 'Nieuwe zoekopdracht'));
  document.title = `${c.title} | Consortiumzoeker`;
  const s = staat(); const hits = matchCall(c, r.terms);
  const [naam, uitleg] = SOORT[c.soort];
  const [terugNaar, terug] = vorige === '/selectie' ? ['Terug naar je selectie', '#/selectie']
    : r.terms.length || vorige === '/zoek' ? ['Terug naar de calls', link('/zoek', zoekP(r))] : ['Naar het startscherm', '#/'];
  return [
    h('article.wrap.detail', null,
      h('a.terug', { href: terug, onclick: (e) => { if (vorige === '/zoek' || vorige === '/selectie') { e.preventDefault(); history.back(); } } }, icon('arrow-left'), terugNaar),
      h('h1', { tabindex: -1, lang: 'en' }, c.title),
      h('p.id', null, c.id, c.group && ` · ${c.group}`),
      h('dl.kern', null,
        h('div', null, h('dt', null, 'Status'), h('dd', null, h('strong', null, statusEl(c)), h('span', null, opening(c)))),
        h('div', null, h('dt', null, 'Deadline'), h('dd', null, deadlineEl(c, true))),
        h('div', null, h('dt', null, 'Budget van de call'), h('dd', null, budgetEl(c.budget, true))),
        h('div', null, h('dt', null, 'Soort project'), h('dd', null, h('strong', null, c.soort === 'Andere' ? c.type.replace('HORIZON ', '') : `${naam} (${c.soort})`), h('span', null, uitleg)))),
      h('div.acties', null, saveBtn('calls', c.id, bewaarCall(c, r), `Call ${c.title}`, true), h('button.btn', { type: 'button', id: 'naar-partners', onclick: () => { $('#partners').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); $('#partners h2').focus({ preventScroll: true }); } }, 'Bekijk mogelijke partners'), ext(c.url, 'Officiële call op het EU-portaal')),
      h('div.tekst', null, h('h2', null, 'Over deze call'),
        hits.length > 0 && h('p.waarom', null, 'Gevonden: ', waarom(hits)),
        c.text ? [h('div.proza' + (s.tekst ? '' : '.kort'), { lang: 'en', id: 'calltekst' }, c.text.split(/\n+/).filter((x) => x.trim()).map((x) => /^[A-Z][\w &]{3,40}:$/.test(x.trim()) ? h('h3', null, x.trim().slice(0, -1)) : h('p' + (x.startsWith('- ') ? '.punt' : ''), null, mark(x.replace(/^- /, ''), r.terms)))),
          h('button.tekstknop', { type: 'button', id: 'meer-tekst', 'aria-expanded': String(s.tekst), 'aria-controls': 'calltekst', onclick: () => { s.tekst = !s.tekst; render(); } }, s.tekst ? 'Toon minder' : 'Lees de volledige tekst', icon('chevron-down'))]
          : h('p.leeg', null, 'De beschrijving ontbreekt in de data. Lees ze op het EU-portaal.'))),
    h('section.partners', { id: 'partners' }, h('div.wrap', null, h('h2', { tabindex: -1 }, 'Mogelijke partners'), partnerDeel)),
  ];
}

async function partners(r, s) {
  const zoeker = h('div.p-termen', null, r.terms.length > 0 && termenBlok(r), zoekVeld('zoek-partner', r.terms.length ? 'Term toevoegen' : 'Onderwerp', r.terms.length ? 'Toevoegen' : 'Zoeken', r.terms.length ? 'Extra term' : 'Bijvoorbeeld dementie'));
  if (!r.terms.length) return [h('p.uitleg', null, 'Kies een onderwerp om te zien welke organisaties er al rond samenwerkten.'), zoeker,
    h('ul.themas-licht', null, themas.map((t) => h('li', null, h('button.btn', { type: 'button', id: 'thema-' + t.id, onclick: () => setParams(themaP(t)) }, icon(t.icon), t.label))))];
  const fris = bronVan('fris'); const vlaams = r.p.get('bron') === 'fris' && fris && !fris.missing;
  const bron = vlaams ? fris : bronVan('cordis');
  const wissel = fris && (fris.missing ? h('p.bron', null, 'De projecten van Vlaamse hogescholen (FRIS) zijn nu niet beschikbaar. Ze komen terug zodra de bron weer bereikbaar is.')
    : h('div.snel.bronkeuze', { role: 'group', 'aria-label': 'Waar zoeken' }, [['', 'Horizon Europe'], ['fris', 'Vlaamse hogescholen']].map(([v, l]) =>
      h('button', { type: 'button', id: 'bron-' + (v || 'cordis'), 'aria-pressed': String(vlaams ? v === 'fris' : !v), onclick: () => { s.n = 15; s.open.clear(); s.alle.clear(); setParams({ bron: v, land: '' }); } }, l))));
  let d, hits;
  try { ({ data: d, hits } = await zoekProjecten(r.terms, bron.id)); } catch (e) {
    console.error(e);
    return [wissel, h('div.leegblok', { role: 'alert' }, await laadfout('De partners konden niet geladen worden.'))];
  }
  const ruim = r.p.get('ruim') === 'ja';
  const { projecten, orgs: alleOrgs } = rankPartners(d, hits, ruim);
  // In FRIS tonen we de hogescholen zelf; hun partners staan bij elk project.
  const orgs = vlaams ? alleOrgs.filter((o) => o.kind) : alleOrgs;
  const meer = hits.size - projecten; // projecten die er met ruimer zoeken bij komen
  const keuze = (ruim || meer > 0) && h('label.optie.ruim', null, h('input', { type: 'checkbox', id: 'ruim', checked: ruim, onchange: (e) => { s.n = 15; setParams({ ruim: e.target.checked ? 'ja' : '' }); } }),
    h('span', null, 'Zoek ruimer', meer > 0 && h('span.n', null, ` ${nl.format(meer)} extra`), h('small', null, 'Tel ook projecten mee waar de term alleen in de samenvatting staat, niet in titel of trefwoorden.')));
  if (!orgs.length) return [wissel, zoeker, h('div.leegblok', null, h('h3', null, 'Geen projecten gevonden'),
    h('p', null, meer > 0 ? `De term staat niet in een titel of trefwoord, wel in de samenvatting van ${veel(meer, 'project', 'projecten')}.` : `Geen enkel project ${vlaams ? 'van de Vlaamse hogescholen' : `met minstens ${bron.min_partners} deelnemers`} bevat deze woorden. Voeg een ruimere Engelse term toe.`),
    meer > 0 && h('button.btn.primary', { type: 'button', id: 'ruim-knop', onclick: () => setParams({ ruim: 'ja' }) }, 'Zoek ruimer'))];
  const weinig = projecten < 10 && meer > 0 && !ruim && h('p.uitleg', null, 'Dit zijn weinig projecten. Zoek ruimer of voeg een term toe voor een beter beeld.');
  if (vlaams) return [wissel,
    h('p.uitleg', null, `Vlaamse hogescholen met ${veel(projecten, 'onderzoeksproject', 'onderzoeksprojecten')} over ${naamVan(r)}. Het gaat vaak om Vlaamse financiering, dus vergelijk de aantallen niet met Horizon Europe.`),
    zoeker, keuze, weinig,
    h('p.bron.boven', null, `Bron: ${bron.name}, het onderzoeksportaal van de Vlaamse overheid, gegevens van ${datum(bron.built)}.`),
    h('ul.orgs', null, orgs.map((o) => orgRij(o, d, hits, r, s, bron)))];
  const perLand = {}; for (const o of orgs) { o.country ||= ONBEKEND; perLand[o.country] = (perLand[o.country] || 0) + 1; }
  const volg = Object.entries(perLand).sort((a, b) => b[1] - a[1]);
  const top = volg.slice(0, 8); if (perLand.BE && !top.some(([l]) => l === 'BE')) top.push(['BE', perLand.BE]);
  const gekozen = r.p.get('land') || ''; const rijen = gekozen ? orgs.filter((o) => o.country === gekozen) : orgs;
  const kies = (l) => { s.n = 15; s.open.clear(); setParams({ land: l }); };
  const max = volg[0][1];
  return [wissel,
    h('p.uitleg', null, `Organisaties die al samenwerkten in ${veel(projecten, 'project', 'projecten')} van Horizon Europe over ${naamVan(r)}, telkens met minstens ${bron.min_partners} deelnemers. Ze zijn niet aan deze call verbonden: de lijst toont ervaring met het thema.`),
    zoeker, keuze,
    weinig,
    h('div.p-grid', null,
      h('div.landen', null, h('h3', { id: 'land-titel' }, 'Organisaties per land'),
        h('ul', { 'aria-labelledby': 'land-titel' }, top.map(([l, n]) => h('li' + (l === 'BE' ? '.thuis' : ''), null, h('button.staaf' + (l === 'BE' ? '.be' : ''), { type: 'button', id: 'staaf-' + l, 'aria-pressed': String(gekozen === l), 'aria-label': `${land(l)}, ${veel(n, 'organisatie', 'organisaties')}`, onclick: () => kies(gekozen === l ? '' : l) }, h('span.sl', null, land(l)), h('span.sb', null, h('i', { style: `width:${(100 * n / max).toFixed(1)}%` })), h('span.sn', null, nl.format(n)))))),
        h('p.klein', null, 'Kies een land om de lijst te filteren.')),
      h('div', null,
        h('div.balk', null, h('p.aantal', null, h('strong', null, veel(rijen.length, 'organisatie', 'organisaties')), gekozen ? ` in ${land(gekozen)}` : ` uit ${veel(volg.length, 'land', 'landen')}`),
          h('div.snel', { role: 'group', 'aria-label': 'Snel filteren' }, [['', 'Alle landen'], ['BE', 'België']].map(([v, l]) => h('button', { type: 'button', id: 'snel-' + (v || 'alle'), 'aria-pressed': String(gekozen === v), onclick: () => kies(v) }, l))),
          h('label.sorteer', null, 'Land', h('select', { id: 'land', onchange: (e) => kies(e.target.value) }, h('option', { value: '' }, 'Alle landen'), volg.map(([l, n]) => [land(l), l, n]).sort((a, b) => a[0].localeCompare(b[0], 'nl')).map(([naam, l, n]) => h('option', { value: l, selected: l === gekozen }, `${naam} (${n})`))))),
        h('p.bron', null, `De coördinator leidt een project en is het aanspreekpunt voor de Europese Commissie. Bron: ${bron.name}, gegevens van ${datum(bron.built)}.`),
        rijen.length ? h('ul.orgs', null, rijen.slice(0, s.n).map((o) => orgRij(o, d, hits, r, s, bron))) : h('div.leegblok', null, h('p', null, `Geen organisaties uit ${land(gekozen)} voor deze termen.`), h('button.btn', { type: 'button', id: 'alle-landen', onclick: () => kies('') }, 'Toon alle landen')),
        rijen.length > s.n && h('button.btn.meer', { type: 'button', id: 'meer-orgs', onclick: () => { s.n += 15; render(); } }, `Toon meer, nog ${nl.format(rijen.length - s.n)}`)))];
}
const bronVan = (id) => info.sources.find((x) => x.id === id);
/** Eigen pagina van het project, anders het vaste adres bij de bron. Kan ontbreken. */
const projectUrl = (bron, p) => webadres(p[5]) || bron.project_url?.replace('{id}', encodeURIComponent(p[0])) || null;
/** Webadres uit CORDIS: alleen http(s), anders niets tonen. */
function webadres(u) {
  if (!u) return null;
  try { const x = new URL(/^[a-z]+:/i.test(u) ? u : 'https://' + u); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : null; } catch { return null; }
}
function samenMet(o, d, i) {
  const namen = d.links[i].map((l) => d.orgs[l >> 1]).filter((x) => x[0] !== o.id).map((x) => x[1]).sort((a, b) => a.localeCompare(b, 'nl'));
  return namen.length ? `Samen met ${namen.join(', ')}` : 'Geen partners vermeld in de data';
}
function orgRij(o, d, hits, r, s, bron) {
  const open = s.open.has(o.id); const vlaams = bron.id === 'fris'; const sid = selId(o, bron);
  const web = webadres(o.url);
  return h('li.org' + (open ? '.open' : '') + (vlaams ? '.vlaams' : ''), null,
    h('div.wie', null, h('h3', null, o.name), h('p', null, land(o.country), ' · ', ORG[o.kind] || 'Soort niet in de data')),
    h('p.cijfer', null, h('strong', null, nl.format(o.p.length)), h('span', null, o.p.length === 1 ? 'project' : 'projecten')),
    !vlaams && h('p.cijfer', null, h('strong', null, nl.format(o.c.length)), h('span', null, 'keer coördinator')),
    saveBtn('partners', sid, bewaarPartner(o, d, r, bron), o.name),
    h('button.tekstknop', { type: 'button', id: 'open-' + o.id, 'aria-expanded': String(open), 'aria-label': `${open ? 'Verberg' : 'Toon'} projecten van ${o.name}`, onclick: () => { open ? s.open.delete(o.id) : s.open.add(o.id); render(); } }, open ? 'Verberg projecten' : 'Toon projecten', icon('chevron-down')),
    open && h('div.projecten', null, h('ul', null, o.p.slice(0, s.alle.has(o.id) ? undefined : 8).map((i) => { const p = d.projects[i]; const url = projectUrl(bron, p); const naam = p[1] || (vlaams ? p[2] : p[0]); return h('li', null, url ? ext(url, h('b', { lang: 'en' }, naam)) : h('b.titel', { lang: 'en' }, naam), o.c.includes(i) && h('em', null, 'coördinator'), naam !== p[2] && h('span', { lang: 'en' }, p[2]), vlaams && h('span.samen', null, samenMet(o, d, i)), h('small', null, `${p[3] || 'start onbekend'} tot ${p[4] || 'einde onbekend'} · gevonden: `, waarom(hits.get(i)))); })),
      o.p.length > 8 && !s.alle.has(o.id) && h('button.tekstknop', { type: 'button', id: 'alle-' + o.id, onclick: () => { s.alle.add(o.id); render(); } }, `Toon alle ${o.p.length} projecten`), web ? h('p', null, ext(web, 'Website van de organisatie')) : !vlaams && h('p.klein', null, 'Geen website in de data.')));
}

function selectie() {
  document.title = 'Mijn selectie | Consortiumzoeker';
  // Calls altijd met de nieuwste gegevens tonen; staat een call er niet meer in, dan is de deadline voorbij.
  const cs = Object.values(sel.calls).map((x) => ({ x, c: info.calls.find((c) => c.id === x.id) })).sort((a, b) => a.x.deadline.localeCompare(b.x.deadline));
  const ps = Object.values(sel.partners).sort((a, b) => land(a.country).localeCompare(land(b.country), 'nl') || a.name.localeCompare(b.name));
  if (!cs.length && !ps.length) return h('div.wrap.selectie', null, h('h1', { tabindex: -1 }, 'Mijn selectie'), h('div.leegblok', null, h('p', null, 'Je selectie is nog leeg. Bewaar calls en partners met het bladwijzericoon. Ze blijven alleen in deze browser staan.'), h('a.btn.primary', { href: '#/' }, 'Zoek calls')));
  const over = (x) => (x.nl || x.q || '').split(',').join(', ');
  return h('div.wrap.selectie', null, h('h1', { tabindex: -1 }, 'Mijn selectie'),
    h('p.uitleg.scherm', null, 'Alleen in deze browser bewaard. Druk je selectie af, bewaar ze als pdf of open ze in Excel.'),
    h('p.uitleg.papier', null, `Consortiumzoeker, testversie. Afgedrukt op ${datum(vandaag)}. Gegevens van ${datum(info.built)}.`),
    h('div.acties.scherm', null,
      h('button.btn.primary', { type: 'button', id: 'afdrukken', onclick: () => print() }, icon('printer'), 'Afdrukken of pdf'),
      cs.length > 0 && h('button.btn', { type: 'button', id: 'csv-calls', onclick: () => { download(`calls-${vandaag}.csv`, callsCsv(cs)); meld('Calls gedownload'); } }, icon('download'), 'Calls voor Excel'),
      ps.length > 0 && h('button.btn', { type: 'button', id: 'csv-partners', onclick: () => { download(`partners-${vandaag}.csv`, partnersCsv(ps)); meld('Partners gedownload'); } }, icon('download'), 'Partners voor Excel'),
      h('button.tekstknop', { type: 'button', id: 'alles-weg', onclick: () => { if (confirm('Wil je alle bewaarde calls en partners verwijderen? Dit kan je niet ongedaan maken.')) { sel = { calls: {}, partners: {} }; bewaar(); meld('Selectie gewist'); render(); } } }, 'Alles verwijderen')),
    cs.length > 0 && h('section', null, h('h2', null, veel(cs.length, 'call', 'calls')), h('ul.bewaard', null, cs.map(({ x, c }) => h('li.b-call', null,
      h('div', null, h('h3', { lang: 'en' }, c ? h('a', { href: link('/call/' + encodeURIComponent(x.id), zoekP(uitSelectie(x))) }, c.title) : x.title), h('p.id', null, x.id, c && ` · ${soortNaam(c)}`),
        h('p', null, ext(c?.url || x.url, 'Officiële call op het EU-portaal'))),
      c ? h('div.feiten', null, h('div.f-status', null, statusEl(c), h('span', null, opening(c))), h('div', null, h('span.lbl', null, 'Deadline'), deadlineEl(c)), h('div', null, h('span.lbl', null, 'Budget'), budgetEl(c.budget)))
        : h('div.feiten', null, h('div.f-status', null, h('span.status', null, icon('clock'), 'Niet meer in de lijst'), h('span', null, `Laatst bekende deadline: ${datum(x.deadline)}. Kijk op het EU-portaal.`))),
      saveBtn('calls', x.id, x, `call ${x.title}`))))),
    ps.length > 0 && h('section', null, h('h2', null, veel(ps.length, 'partner', 'partners')), h('ul.bewaard', null, ps.map((x) => h('li.b-partner', null,
      h('div', null, h('h3', null, x.name), h('p', null, land(x.country), ' · ', ORG[x.kind] || 'Soort niet in de data'),
        h('p', null, h('b', null, veel(x.n, 'project', 'projecten')), ` over ${over(x)}`, x.c != null && `, ${x.c} keer coördinator`, x.ruim && ' (ruim gezocht)', `. Bron: ${x.bron || 'CORDIS'}, gegevens van ${datum(x.built)}.`),
        h('p.b-proj', null, x.n > x.projecten.length ? 'Enkele projecten: ' : 'Projecten: ', x.projecten.map((p, i) => [i ? (x.c == null ? '; ' : ', ') : '', p.url ? h('a', { href: p.url, target: '_blank', rel: 'noopener', title: p.titel }, p.naam) : p.naam])),
        x.url && h('p', null, ext(x.url, 'Website'))),
      saveBtn('partners', x.id, x, x.name))))),
    h('p.uitleg.papier', null, 'Bronnen: EU Funding & Tenders Portal en CORDIS, © Europese Unie, en FRIS, Vlaamse overheid. Dit is geen officiële dienst van Odisee. Controleer deadline en voorwaarden altijd op het EU-portaal.'));
}
const uitSelectie = (x) => ({ terms: (x.q || '').split(',').filter(Boolean), nl: (x.nl || '').split(',').filter(Boolean) });
const soortNaam = (c) => (c.soort === 'Andere' ? c.type.replace('HORIZON ', '') : `${SOORT[c.soort][0]} (${c.soort})`);
const callsCsv = (cs) => csv(['Titel', 'Topic-ID', 'Status', 'Deadline', 'Budget (miljoen euro)', 'Verwacht aantal projecten', 'Soort project', 'EU-portaal', 'Gegevens van'],
  cs.map(({ x, c }) => (c ? [c.title, c.id, c.status === 'OPEN' ? 'Open' : 'Aangekondigd', c.deadline, c.budget?.total ?? 'niet in de data', c.budget?.grants ?? '', soortNaam(c), c.url, info.built]
    : [x.title, x.id, 'Niet meer in de lijst', x.deadline, '', '', '', x.url, info.built])));
const partnersCsv = (ps) => csv(['Organisatie', 'Bron', 'Land', 'Soort', 'Projecten in het thema', 'Keer coördinator', 'Gezocht op', 'Voorbeeldprojecten', 'Links naar projecten', 'Website', 'Gegevens van'],
  ps.map((x) => [x.name, x.bron || 'CORDIS', land(x.country), ORG[x.kind] || '', x.n, x.c ?? 'niet in de data', x.q.split(',').join(', '), x.projecten.map((p) => p.naam).join(' | '), x.projecten.map((p) => p.url).filter(Boolean).join(' '), x.url || '', x.built]));

const fout = (t) => h('div.wrap.leegblok', { role: 'alert' }, h('h1', { tabindex: -1 }, t), h('p', null, 'Controleer je verbinding en probeer het opnieuw.'), h('button.btn.primary', { type: 'button', onclick: () => render() }, 'Opnieuw proberen'));
const laden = () => h('div.wrap.laden', { 'aria-busy': 'true' }, h('p', null, 'Calls laden'), Array.from({ length: 5 }, () => h('div.bot')));

/* ---------- tekenen ---------- */
let beurt = 0, vorige = '', huidig = '';
const teken = (el) => {
  const focus = document.activeElement?.id;
  main.replaceChildren(...[el].flat());
  if (focus && focus !== 'inhoud') {
    // Is het aangeklikte element weg, zoals een gewiste filter, ga dan naar de titel in plaats van naar het begin.
    (document.getElementById(focus) || (dialog.open ? null : main.querySelector('h1')))?.focus({ preventScroll: true });
  }
};
async function render(naTekenen = () => {}) {
  const mijn = ++beurt; const r = route();
  const n = Object.keys(sel.calls).length + Object.keys(sel.partners).length;
  $('#nav-selectie').replaceChildren(icon('bookmark'), h('span.lang', null, 'Mijn selectie'), h('span.telling', null, String(n), h('span.sr', null, ' bewaard')));
  let el;
  try { await lijsten(); } catch { if (mijn === beurt) main.replaceChildren(fout('De app kon niet geladen worden.')); return; }
  if (r.path === '/') { document.title = 'Consortiumzoeker'; el = start(); } else {
    if (!info) { document.body.className = ''; main.replaceChildren(laden()); }
    try {
      if (r.path !== '/termen') await loadCalls();
      let deel;
      if (r.path.startsWith('/call/')) {
        // De call zelf meteen tonen; de partners volgen zodra hun data binnen is.
        const klaar = partners(r, staat());
        deel = await Promise.race([klaar, new Promise((ok) => setTimeout(ok, 120))]);
        if (mijn !== beurt) return;
        if (!deel) {
          document.body.className = '';
          teken(callScherm(r, h('div.laden', { 'aria-busy': 'true' }, h('p', null, 'Partners laden'), Array.from({ length: 3 }, () => h('div.bot')))));
          naTekenen(); naTekenen = () => {};
          deel = await klaar;
        }
      }
      el = r.path === '/zoek' ? resultaten(r) : r.path.startsWith('/call/') ? callScherm(r, deel) : r.path === '/selectie' ? selectie() : r.path === '/termen' ? termenScherm() : h('div.wrap.leegblok', null, h('h1', { tabindex: -1 }, 'Deze pagina bestaat niet'), h('p', null, 'Het adres klopt niet of is verouderd.'), h('a.btn.primary', { href: '#/' }, 'Nieuwe zoekopdracht'));
    } catch (e) { console.error(e); el = h('div.wrap.leegblok', { role: 'alert' }, h('h1', { tabindex: -1 }, 'Dit scherm kon niet geladen worden'), await laadfout('De gegevens zijn niet bereikbaar.')); }
    if (mijn !== beurt) return;
    document.body.className = '';
  }
  teken(el); naTekenen();
}
const plek = {}; // scrollpositie per stap in de geschiedenis
addEventListener('scroll', () => { if (history.state?.k) plek[history.state.k] = scrollY; }, { passive: true });
history.scrollRestoration = 'manual';
async function ga(eerste) {
  dialog.open && dialog.close();
  const terug = history.state?.k; const y = terug ? plek[terug] || 0 : 0;
  if (!terug) history.replaceState({ k: Date.now() + '-' + Math.round(Math.random() * 1e6) }, '');
  vorige = huidig; huidig = route().path;
  await render(() => {
    scrollTo({ top: y, behavior: 'instant' });
    if (!eerste) main.querySelector('h1')?.focus({ preventScroll: true });
  });
}
addEventListener('popstate', () => ga());
$('.skip').addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
await ga(true);
loadCalls().then((d) => $('#voet').replaceChildren(
  h('p', null, `Gegevens van ${datum(d.built)}: calls uit het `, ext('https://ec.europa.eu/info/funding-tenders/opportunities/portal/', 'EU Funding & Tenders Portal'), ', projecten en organisaties uit ', ext('https://cordis.europa.eu/', 'CORDIS'), ', © Europese Unie. Projecten van Vlaamse hogescholen uit ', ext('https://www.researchportal.be/nl', 'FRIS'), ', Vlaamse overheid. Controleer deadline en voorwaarden altijd op het EU-portaal.'),
  h('p', null, 'Gebouwd op ', ext('https://github.com/madsberggreen/Horizon-Europe-Consortium-Finder', 'Horizon Europe Consortium Finder'), ' van Mads Lykke Berggreen, MIT-licentie.'))).catch(() => {});
