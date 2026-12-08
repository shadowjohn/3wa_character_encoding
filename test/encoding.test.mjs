import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('manifest defaults to no permanently granted websites or content scripts', () => {
  const m = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url)));
  assert.equal(m.manifest_version, 3);
  assert.deepEqual(m.permissions.sort(), ['activeTab', 'contextMenus', 'declarativeNetRequestWithHostAccess']);
  assert.deepEqual(m.optional_host_permissions, ['http://*/*', 'https://*/*']);
  for (const key of ['host_permissions','content_scripts','externally_connectable','web_accessible_resources'])
    assert.equal(m[key], undefined);
});

test('site permission and rule use the chosen origin, including explicit port in the rule', async () => {
  const { siteFor, rulesFor } = await import('../extension/encoding.mjs');
  const site = siteFor('https://example.test:8443/a?private=1#fragment');
  assert.equal(site.permission, 'https://example.test/*');
  const rules = rulesFor(3, 'big5', site, [4, 5]);
  assert.equal(rules.length, 2);
  for (const [i, mime] of ['text/html', 'text/plain'].entries()) {
    const {id, condition, action} = rules[i];
    assert.equal(id, i + 4);
    assert.deepEqual(condition.tabIds, [3]);
    assert.equal(condition.urlFilter, '|https://example.test:8443/');
    assert.deepEqual(condition.resourceTypes, ['main_frame']);
    assert.deepEqual(condition.requestMethods, ['get']);
    assert.equal(condition.responseHeaders[0].header, 'content-type');
    assert.deepEqual(condition.responseHeaders[0].values, [mime, mime + ';*']);
    assert.ok(condition.excludedResponseHeaders.some(h => h.header === 'content-disposition'));
    assert.deepEqual(action, {type:'modifyHeaders', responseHeaders:[{header:'content-type', operation:'set', value:mime + '; charset=big5'}]});
  }
});

test('unsupported URLs and unknown encodings are refused', async () => {
  const { siteFor, rulesFor } = await import('../extension/encoding.mjs');
  for (const url of ['file:///C:/a.html','brave://settings','javascript:alert(1)','https://u:p@example.test/','https://x.test/?q=%ZZ'.replace('https:', 'blob:')])
    assert.equal(siteFor(url), null);
  assert.throws(() => rulesFor(4, 'bad', siteFor('https://x.test'), [1, 2]), /encoding/i);
});

test('direct JavaScript source is shown as inert text only for that exact URL', async () => {
  const { siteFor, rulesFor } = await import('../extension/encoding.mjs');
  const site = siteFor('https://example.test:8443/path/a.js?v=1#L5');
  const rules = rulesFor(3, 'utf-8', site, [4, 5, 6]);
  assert.equal(rules.length, 3);
  const rule = rules[2];
  assert.equal(rule.id, 6);
  assert.deepEqual(rule.condition.tabIds, [3]);
  assert.deepEqual(rule.condition.resourceTypes, ['main_frame']);
  assert.deepEqual(rule.condition.requestMethods, ['get']);
  const filter = new RegExp(rule.condition.regexFilter);
  assert.equal(filter.test('https://example.test:8443/path/a.js?v=1'),true);
  for (const url of ['https://example.test:8443/path/b.js?v=1','https://example.test:8443/path/a.js?v=2','https://example.test.evil:8443/path/a.js?v=1'])
    assert.equal(filter.test(url),false);
  assert.ok(rule.condition.responseHeaders[0].values.includes('application/javascript;*'));
  assert.ok(rule.condition.excludedResponseHeaders.some(h => h.header === 'content-disposition'));
  assert.equal(rule.action.responseHeaders[0].value, 'text/plain; charset=utf-8');
});

test('menu marks the active choice only for its tab and scope', async () => {
  const { siteFor, rulesFor, selectedEncoding } = await import('../extension/encoding.mjs');
  const page = 'https://example.test:8443/start';
  const source = 'https://example.test:8443/source.js?v=1';
  const fromPage = rulesFor(3, 'big5', siteFor(page), [1,2]);
  const fromJs = rulesFor(3, 'shift_jis', siteFor(source), [4,5,6]);
  assert.equal(selectedEncoding(fromPage, 3, page), 'big5');
  assert.equal(selectedEncoding(fromPage, 8, page), 'default');
  assert.equal(selectedEncoding(fromPage, 3, 'https://example.test/start'), 'default');
  assert.equal(selectedEncoding(fromPage, 3, 'file:///tmp/readme'), 'default');
  assert.equal(selectedEncoding(fromJs, 3, source + '#L10'), 'shift_jis');
  assert.equal(selectedEncoding(fromJs, 3, source.replace('v=1','v=2')), 'default');
  assert.equal(selectedEncoding([], 3, page), 'default');
});

test('direct JSON and CSV respond as text without catching HTML, streaming or binary', async () => {
  const { siteFor, rulesFor } = await import('../extension/encoding.mjs');
  const rule = rulesFor(7,'big5',siteFor('https://example.test/api?format=csv'),[1,2,3])[2];
  assert.equal(rule.action.responseHeaders[0].value,'text/plain; charset=big5');
  assert.ok(rule.condition.responseHeaders[0].values.includes('application/json'));
  assert.ok(rule.condition.responseHeaders[0].values.includes('text/*'));
  assert.ok(rule.condition.responseHeaders[0].values.includes('application/*+xml'));
  assert.ok(!rule.condition.responseHeaders[0].values.includes('application/octet-stream'));
  assert.ok(rule.condition.excludedResponseHeaders.some(h=>h.values?.includes('text/event-stream;*')));
  assert.ok(rule.condition.excludedResponseHeaders.some(h=>h.values?.includes('text/html;*')));
  assert.ok(rule.condition.excludedResponseHeaders.some(h=>h.values?.includes('text/plain;*')));
  assert.deepEqual(rule.condition.resourceTypes,['main_frame']);
  assert.deepEqual(rule.condition.tabIds,[7]);
});
