const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function reader(source = html, duplicate = false, available = null) {
  let code = source.slice(source.indexOf('const fileNames1 ='), source.indexOf('const pendingImageLoads'));
  if (duplicate) code = code.replace('const pages =', 'fileNames1.push("007_ENT소개.JPG", "006.JPG");\nconst pages =');
  const calls = [];
  const context = { URLSearchParams, location: { search: '' }, supabase: { createClient: () => ({storage: {from: () => ({createSignedUrl: async p => {
    calls.push(p);
    return (available ? available.has(p) : /\/\d{3}(?:_inserted_\d+)?\.JPG$/.test(p)) ? {data: {signedUrl: p}} : {error: new Error('missing')};
  }})}})} };
  const api = vm.runInNewContext(code + '\n({pages, buildPages, assetPath, memoKeyForPage, fetchImageBlobUrl})', context);
  return { ...api, calls };
}
test('both distinct pharmacy timetables, ENT, URO resolve once each in order', async () => {
  const api = reader();
  const actual = await Promise.all(api.pages.slice(4, 8).map(api.fetchImageBlobUrl));
  assert.deepEqual(actual, ['ebook1/005.JPG', 'ebook1/006_inserted_20260831.JPG', 'ebook1/006.JPG', 'ebook1/007.JPG']);
});
test('duplicate list entries are removed by resolved storage path, keeping inserted and ENT', () => {
  const api = reader(html, true);
  const paths = Array.from(api.pages, api.assetPath);
  assert.equal(paths.length, 163);
  assert.equal(new Set(paths).size, 163);
  assert.equal(paths.filter(p => p === 'ebook1/006.JPG').length, 1);
  assert.equal(paths.filter(p => p === 'ebook1/006_inserted_20260831.JPG').length, 1);
});
test('all numbered pages and ebook folder boundary retain their original order', () => {
  const api = reader();
  const expected = Array.from({length: 162}, (_, i) => `${i < 100 ? 'ebook1' : 'ebook2'}/${String(i + 1).padStart(3, '0')}.JPG`);
  expected.splice(5, 0, 'ebook1/006_inserted_20260831.JPG');
  assert.deepEqual(Array.from(api.pages, api.assetPath), expected);
});
test('existing memo identities survive the inserted page', () => {
  const api = reader();
  assert.deepEqual([4, 5, 6, 7, 100, 101, 162].map(api.memoKeyForPage), ['memo_4', 'memo_inserted_20260831_006', 'memo_5', 'memo_6', 'memo_99', 'memo_100', 'memo_161']);
});
test('different files with the same number remain; aliases of one storage object deduplicate', () => {
  const api = reader();
  const items = [
    {folder:'ebook1', name:'006.JPG', storagePath:'ebook1/006.JPG'},
    {folder:'ebook1', name:'006_inserted_20260831.JPG', storagePath:'ebook1/006_inserted_20260831.JPG'},
    {folder:'ebook1', name:'007_ENT소개.JPG', storagePath:'ebook1/006.JPG'},
    {folder:'other', name:'006.JPG', storagePath:'other/006.JPG'}
  ];
  assert.deepEqual(Array.from(api.buildPages(items), api.assetPath), ['ebook1/006.JPG', 'ebook1/006_inserted_20260831.JPG', 'other/006.JPG']);
});

test('retains named-image lookup from the newer reader for other pages', async () => {
  const api = reader(html, false, new Set(['ebook1/002_입원수속.JPG']));
  assert.equal(await api.fetchImageBlobUrl(api.pages[1]), 'ebook1/002_입원수속.JPG');
});

test('missing inserted timetable never falls back to the existing ENT object', async () => {
  const api = reader(html, false, new Set(['ebook1/006.JPG']));
  await assert.rejects(api.fetchImageBlobUrl(api.pages[5]), /missing|이미지/);
  assert.deepEqual(api.calls, ['ebook1/006_inserted_20260831.JPG']);
});