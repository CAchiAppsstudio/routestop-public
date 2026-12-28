import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../admin/app-v2.js', import.meta.url), 'utf8');

function example() {
  return {
    today: '2027-01-03', latest: '2027-01-03',
    periods: [
      { days: 1, start: '2027-01-02', end: '2027-01-02', covered: 1, total: 0, previous: 2 },
      { days: 7, start: '2026-12-27', end: '2027-01-02', covered: 7, total: 22, previous: 19 },
      { days: 30, start: '2026-12-04', end: '2027-01-02', covered: 29, total: null, previous: null },
    ],
  };
}

function dashboard(reply) {
  const calls = [];
  const section = { open: true };
  const home = { querySelector: () => section };
  const document = { visibilityState: 'visible', getElementById: () => home };
  const database = { rpc(name) { calls.push(name); return reply(); } };
  const env = vm.createContext({ window: { location: {} }, document, database, URL, Date });
  vm.runInContext(source.replace(/  boot\(\)\.catch\([\s\S]*$/, `
    client = database;
    session = { user: { id: 'test' } };
    globalThis.app = { state, loadApiActivity, renderHome, refreshApiActivity, parisDate };
  })();`), env);
  env.app.state.home = { reports: {}, data: {} };
  return { ...env.app, home, section, calls, document };
}

test('one aggregate call, true zero, signed comparisons and no fabricated partial month', async () => {
  const app = dashboard(() => ({ data: example() }));
  app.state.apiActivity = await app.loadApiActivity();
  app.renderHome();
  const content = app.home.innerHTML;
  assert.deepEqual(app.calls, ['admin_api_activity_v1']);
  assert.match(content, /Hier \(J-1\)[\s\S]*?<strong>0<\/strong>[\s\S]*?02\/01[\s\S]*?-2<\/small>/);
  assert.match(content, /7 jours[\s\S]*?<strong>22<\/strong>[\s\S]*?27\/12 – 02\/01[\s\S]*?\+3<\/small>/);
  assert.match(content, /30 jours[\s\S]*?<strong>—<\/strong>[\s\S]*?29\/30 j mesurés/);
  assert.match(content, /Téléchargements connus/);
  assert.match(content, /Apple · Appareils actifs/);
  assert.match(content, /Google Play · Appareils actifs/);
  assert.doesNotMatch(content, /Recherches d’itinéraires/);
});

test('server errors and malformed coverage do not become zero or block the dashboard', async () => {
  const invalid = example();
  invalid.periods[2].total = 42;
  for (const reply of [() => ({ error: 'denied' }), () => { throw Error('offline'); }, () => ({ data: invalid })]) {
    const app = dashboard(reply);
    app.state.apiActivity = await app.loadApiActivity();
    app.renderHome();
    assert.match(app.home.innerHTML, /Relevé indisponible/);
    assert.match(app.home.innerHTML, /Signalements reçus/);
  }
});

test('Paris midnight refresh runs only when visible and preserves the open panel', async () => {
  const app = dashboard(() => ({ data: example() }));
  assert.notEqual(app.parisDate.format(new Date('2026-03-29T21:59Z')), app.parisDate.format(new Date('2026-03-29T22:00Z')));
  assert.notEqual(app.parisDate.format(new Date('2026-10-25T22:59Z')), app.parisDate.format(new Date('2026-10-25T23:00Z')));
  app.state.apiActivity = await app.loadApiActivity();
  await app.refreshApiActivity();
  app.state.apiActivity.day = 'yesterday';
  app.document.visibilityState = 'hidden';
  await app.refreshApiActivity();
  assert.equal(app.calls.length, 1);
  app.document.visibilityState = 'visible';
  await app.refreshApiActivity();
  assert.equal(app.calls.length, 2);
  assert.match(app.section.outerHTML, /class="api-activity" open/);
});
