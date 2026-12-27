import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../admin/' + file, import.meta.url), 'utf8');
const env = vm.createContext({ window: { location: {}, confirm: () => true }, document: {}, URL, Date });
vm.runInContext(read('play-chart.js'), env);
const parse = env.window.RouteStopChart.parse;
const chart = [
  'Date,"Acquisition d\'appareils (Nouveaux appareils, Cumul, Quotidiennes) : Tous les pays/régions","Acquisition d\'appareils (Nouveaux appareils, Cumul, Quotidiennes) : France",Notes',
  '31 déc. 2026,16,14,"Version 3, test"',
  '1 janv. 2027,16,14,',
  '2 janv. 2027,17,15,',
].join('\r\n');

test('only worldwide cumulative devices, including days with no change', () => {
  const values = parse('\uFEFF' + chart.normalize('NFD'));
  assert.deepEqual(Array.from(values, item => item.total), [16,16,17]);
  assert.equal(values[2].day, '2027-01-02');
});

test('rejects users, partial countries, changes, inconsistent totals and broken dates', () => {
  for (const bad of [chart.replace('Nouveaux appareils', 'Nouveaux utilisateurs'), chart.replace('Cumul', 'Variation'),
    chart.replace('Tous les pays/régions','Belgique'), chart.replace('2 janv.', '1 janv.'), chart.replace('1 janv.', '4 janv.'),
    chart.replace('31 déc.', '32 déc.'), chart.replace('17,15', '10,9'), chart.replace('17,15', ',15')]) {
    assert.throws(() => parse(bad));
  }
});

test('admin shows only one total, identifies the earlier chart and sends no file or local breakdown', async () => {
  const calls = [];
  env.capture = (name, args) => { calls.push([name,args]); return { data: { changed:true } }; };
  const page = read('app-v2.js').replace(/  boot\(\)\.catch\([\s\S]*?\n  \}\);\n\}\)\(\);\s*$/, `
    client = { rpc: capture };
    loadView = async () => {};
    showFeedback = () => {};
    globalThis.preview = { state, renderStoreDownloads, importDeviceChart };
  })();`);
  vm.runInContext(page,env);
  env.preview.state.storeDownloads = { automatic:true,deviceImport:true,platforms:[
    { platform:'ios',periodStart:'2026-01-01',asOf:'2027-01-02',firstDownloads:12,source:'apple_sales_summary' },
    { platform:'android',periodStart:'2026-01-01',asOf:'2027-01-02',firstDownloads:17,source:'play_console_devices' }
  ] };
  const html = env.preview.renderStoreDownloads();
  assert.match(html,/29 téléchargements connus/);
  assert.match(html,/Play Console · en attente/);
  assert.match(html,/data-device-chart/);
  assert.ok(!html.includes('Nouveaux utilisateurs'));
  const button = {}, message = {};
  const form = { isConnected:true,querySelector:selector=>selector==='button'?button:message,
    elements:{chart:{files:[{ text:async()=>chart, size:chart.length }]}} };
  await env.preview.importDeviceChart(form);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'admin_import_device_chart_v1');
  assert.equal(JSON.stringify(calls[0][1]),JSON.stringify({p_points:parse(chart)}));
  env.window.confirm = () => false;
  await env.preview.importDeviceChart(form);
  assert.equal(calls.length,1);
  assert.equal(button.disabled,false);
});
