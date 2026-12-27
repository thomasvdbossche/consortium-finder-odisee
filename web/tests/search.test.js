// node --test web/tests/search.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { matchCall, norm, prepare, projectHits, ranges, rankPartners, snippet, lijktOp, vertaal } from '../search.js';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const python = (code, input) => JSON.parse(execFileSync('python3', ['-c', `import json,sys\nsys.path.insert(0,${JSON.stringify(WEB)})\nimport prepare as p\nd=json.load(sys.stdin)\n${code}`], { input: JSON.stringify(input), maxBuffer: 1e8 }));
const call = (o) => prepare({ id: 'X', title: '', keywords: [], text: '', ...o });

test('woordherkenning in browser en Python is gelijk', () => {
  const t = ['Studies of the Health-Care systems', 'crisis status class', 'Café, naïve R&I 2027', 'AI’s analyses — buses', 'the of', '', 'İstanbul ÉCOLES'];
  assert.deepEqual(t.map((x) => norm(x).trim()), python('print(json.dumps([" ".join(p.norm(x)) for x in d]))', t));
});

test('call: alle woorden van een term moeten als groep voorkomen', () => {
  const c = call({ title: 'Social innovation at work', text: 'We work on social services.' });
  assert.deepEqual(matchCall(c, ['social work']), []);
  assert.deepEqual(matchCall(c, ['social service']), [{ term: 'social service', where: 'tekst' }]);
});

test('call: geen treffer op een stukje van een woord', () => {
  assert.deepEqual(matchCall(call({ title: 'Maintaining air quality' }), ['AI']), []);
});

test('call: sterkste vindplaats telt, trefwoorden lopen niet in elkaar over', () => {
  const c = call({ title: 'Schools', keywords: ['Primary', 'Education policy'], text: 'schools and primary education' });
  assert.deepEqual(matchCall(c, ['school', 'education', 'primary education', 'the', '']), [
    { term: 'school', where: 'titel' }, { term: 'education', where: 'trefwoorden' }, { term: 'primary education', where: 'tekst' }]);
});

test('markeren geeft de juiste posities, ook over een streepje', () => {
  const t = 'Better health-care systems'; const [[a, b]] = ranges(t, ['health care']);
  assert.equal(t.slice(a, b), 'health-care');
});

test('passage toont de treffer en breekt geen woorden af', () => {
  const s = snippet('Scope:\n' + 'lorem ipsum '.repeat(60) + 'nursing homes ' + 'dolor sit '.repeat(60), ['nursing']);
  assert.match(s, /nursing homes/); assert.match(s, /^… /); assert.ok(s.length < 210);
  assert.equal(snippet('', ['x']), '');
});

test('index: zelfde resultaat als rechtstreeks zoeken in de projecten', async () => {
  const w = ['health', 'care', 'nursing', 'schools', 'of', 'food', 'constructor', 'systems'];
  let r = 7; const rnd = (n) => (r = (r * 48271) % 2147483647) % n;
  const zin = (n) => Array.from({ length: n }, () => w[rnd(w.length)]).join(' ');
  const projects = Array.from({ length: 150 }, () => ({ title: zin(3), keywords: [zin(2), zin(1)], summary: zin(6) }));
  const shards = python('print(json.dumps(p.build_index(d)))', projects);
  for (const term of ['care', 'health care', 'nursing schools', 'constructor', 'hasOwnProperty', 'food system']) {
    const n = norm(term);
    const verwacht = projects.flatMap((p, i) => {
      const kern = [p.title, ...p.keywords].some((t) => norm(t).includes(n));
      return kern || norm(p.summary).includes(n) ? [[i, kern ? 'kern' : 'samenvatting']] : [];
    });
    const hits = await projectHits([term], async (s) => shards[s], shards.length);
    assert.deepEqual([...hits].map(([i, [h]]) => [i, h.where]).sort((a, b) => a[0] - b[0]), verwacht, term);
  }
});

test('partners: telt projecten en coördinator, ruim telt ook samenvattingen', () => {
  const d = { projects: [['1', 'A', 'a', '2021', '2024', 1], ['2', 'B', 'b', '2023', '2025', 1]], orgs: [['9', 'Odisee', 'BE', 'HES', ''], ['8', 'VIA', 'DK', 'HES', '']], links: [[0, 3], [1]] };
  const hits = new Map([[0, [{ term: 't', where: 'kern' }]], [1, [{ term: 't', where: 'samenvatting' }]]]);
  const kern = rankPartners(d, hits, false);
  assert.equal(kern.projecten, 1);
  assert.deepEqual(kern.orgs.map((o) => [o.name, o.p.length, o.c.length]), [['VIA', 1, 1], ['Odisee', 1, 0]]);
  assert.deepEqual(rankPartners(d, hits, true).orgs[0], { id: '9', name: 'Odisee', country: 'BE', kind: 'HES', url: '', p: [0, 1], c: [1] });
});

test('Nederlandse termen worden vertaald, Engelse blijven staan', () => {
  const l = { zorg: ['health care'], onderwijs: ['education'], 'artificiële intelligentie': ['artificial intelligence'], ouderenzorg: ['elderly care'] };
  assert.deepEqual(vertaal('Zorg en onderwijs, robots', l), { terms: ['health care', 'education', 'robots'], nl: ['zorg', 'onderwijs'] });
  assert.deepEqual(vertaal('Artificiele  Intelligentie', l).terms, ['artificial intelligence']);
  assert.deepEqual(vertaal('arts en crafts', l), { terms: ['arts en crafts'], nl: [] });
  assert.deepEqual(vertaal(' , ', l), { terms: [], nl: [] });
  assert.deepEqual(lijktOp('zorgverlening', l), ['zorg']);
  assert.deepEqual(lijktOp('ai', l), []);
});

test('csv: scheidingsteken, aanhalingstekens, getallen en formules', async () => {
  const { csv } = await import('../export.js');
  assert.equal(csv(['A', 'B'], [['x;y "z"', 12.5], ['=SOM(1)', null], ['a\nb', -3]]), '\ufeffA;B\r\n"x;y ""z""";12,5\r\n\'=SOM(1);\r\na b;-3\r\n');
});
