// node --test web/tests/proxy.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import proxy from '../proxy.js';

const W = 'een-lang-testwoord';
const get = (cookie) => proxy(new Request('https://x.test/data/calls.json', { headers: cookie ? { cookie } : {} }));
const post = (w) => proxy(new Request('https://x.test/', { method: 'POST', body: new URLSearchParams({ wachtwoord: w }) }));
const door = (r) => r.headers.get('x-middleware-next') === '1';

test('zonder of met te kort wachtwoord blijft de site dicht', async () => {
  for (const w of [undefined, '', 'kort']) {
    if (w === undefined) delete process.env.APP_WACHTWOORD; else process.env.APP_WACHTWOORD = w;
    assert.equal((await get()).status, 503);
    assert.equal((await post(w || '')).status, 503);
  }
});

test('alleen een geldig cookie geeft toegang', async () => {
  process.env.APP_WACHTWOORD = W;
  assert.equal((await get()).status, 401);
  assert.equal((await post('fout')).status, 401);
  const r = await post(W);
  assert.equal(r.status, 303);
  assert.match(r.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/);
  const c = r.headers.get('set-cookie').split(';')[0];
  assert.ok(door(await get(c)));
  assert.ok(door(await get(`ander=1; ${c}`)));
  const [naam, waarde] = c.split('='); const [tot, h] = waarde.split('.');
  for (const vals of [`${Number(tot) + 1}.${h}`, `${tot}.`, `${tot}.${'0'.repeat(64)}`, `1.${h}`, 'x', `NaN.${h}`]) assert.equal((await get(`${naam}=${vals}`)).status, 401, vals);
  process.env.APP_WACHTWOORD = W + '2';
  assert.equal((await get(c)).status, 401, 'nieuw wachtwoord maakt oude cookies ongeldig');
});

test('een verlopen cookie werkt niet meer', async (t) => {
  process.env.APP_WACHTWOORD = W;
  const c = (await post(W)).headers.get('set-cookie').split(';')[0];
  t.mock.method(Date, 'now', () => new Date().getTime() + 31 * 864e5);
  assert.equal((await get(c)).status, 401);
});
