// node --test tests/regional-images.js (Node 20+, no network)
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');

// Use the same WK message transport and substitutions as pack-mobile.py.
const code = ['mobile', 'windows/feeds', 'windows/regional']
  .map(name => readFileSync(join(__dirname, '../prototypes/direct-radar', name + '.js'), 'utf8'))
  .join('\n')
  .replaceAll('await fetch(path,{cache:', 'await globeFetch(path,{cache:')
  .replaceAll('caches.open(', 'globalThis.caches?.open(');
const stamp = '20261220090000', next = '20261220090500';

test('JMA uses populated tile levels and keeps the view center in the mosaic', () => {
  const source = readFileSync(join(__dirname, '../prototypes/direct-radar/viewer.js'), 'utf8');
  const lon = 139.02374, lat = 38.28347, rad = Math.PI / 180;
  const frame = runInNewContext(source.slice(source.indexOf('function japanFrame('),
    source.indexOf('async function loadJapan(')) + '\nvalue => { zoom = value; return japanFrame({key:"JAPAN"}); }', {
    lon, lat, rad, viewBounds: () => ({dx: 3, north: lat + 2, south: lat - 2})
  });
  for (const [zoom, level] of [[5,4],[11.99,4],[12,6],[24,6],[47.99,6],[48,8],[800,8]]) {
    const {tiles: {z, left, top, cx, cy, width, height}} = frame(zoom);
    assert.equal(z, level);
    assert.equal(left + cx, 226 >> (8 - z));
    assert.equal(top + cy, 98 >> (8 - z));
    assert.ok(cx >= 0 && cx < width && cy >= 0 && cy < height);
    assert.ok(width <= 5 && height <= 5);
  }
});

function mobile(rejectDisk, decode = async () => ({})) {
  const requests = [];
  let reads = 0, now = Date.UTC(2026, 11, 20, 9, 30);
  const cache = {
    async match() { reads++; throw Error('Cache read denied'); },
    async put() { throw Error('Cache write denied'); }
  };
  const mrww = {async postMessage(url) {
    requests.push(url);
    if (url.endsWith('/99.png')) return {status: 404};
    if (url.endsWith('/98.png') && requests.indexOf(url) === requests.length - 1) return {status: 503};
    return {status: 200, data: btoa(String.fromCharCode(requests.length))};
  }};
  const app = runInNewContext(code + '\n({...desktopRegional, get bytes(){return downloaded;}})', {
    Blob, Response, atob, createImageBitmap: decode,
    Date: class extends Date { static now() { return now; } },
    document: {getElementById: () => ({})}, window: {webkit: {messageHandlers: {mrww}}},
    ...(rejectDisk && {caches: {open: async () => cache}})
  });
  return {app, requests, reads: () => reads, advance(ms) { now += ms; }};
}

for (const rejectDisk of [false, true]) {
  test(rejectDisk ? 'WK rejects disk access' : 'WK without CacheStorage', {timeout: 3000}, async () => {
    const {app, requests, reads} = mobile(rejectDisk);
    const paths = ['INDIA', 'CANADA', 'SINGAPORE'].map(region => '/regional/frame/' + region + '/' + stamp);
    paths.push('/regional/frame/INDIA/' + next);
    for (let lap = 0; lap < 3; lap++) {
      for (const [i, path] of paths.entries()) {
        const remote = i === 2 ? '/regional/sg-image?' + encodeURIComponent('https://example.org/sg.png?token=' + lap) : undefined;
        const file = await app.frame(path, remote);
        assert.equal(file.bytes[0], i + 1);
        await app.remember(path, file);
      }
    }
    assert.equal(reads(), rejectDisk ? paths.length : 0);
    assert.equal(requests.length, paths.length);
    assert.equal(new Set(requests).size, paths.length);
    assert.equal(app.bytes, paths.length);
  });
}

test('JMA shares a download during fetch and decode, never a closable bitmap', {timeout: 3000}, async () => {
  let start, finish;
  const decoding = new Promise(resolve => { start = resolve; });
  const gate = new Promise(resolve => { finish = resolve; });
  const {app, requests} = mobile(false, async blob => {
    start();
    await gate;
    return {id: new Uint8Array(await blob.arrayBuffer())[0]};
  });
  const tile = () => app.japanTile(stamp, 7, 110, 50);
  const first = tile(), second = tile();
  await decoding;
  const third = tile();
  finish();
  const images = await Promise.all([first, second, third]);
  images.push(await tile());
  assert.equal(requests.length, 1);
  assert.equal(new Set(images).size, 4);
  assert.deepEqual(images.map(i => i.id), [1, 1, 1, 1]);
  const others = [[next, 7, 110, 50], [stamp, 8, 110, 50], [stamp, 7, 111, 50], [stamp, 7, 110, 51]];
  for (const [i, args] of others.entries()) assert.equal((await app.japanTile(...args)).id, i + 2);
  assert.equal(new Set(requests).size, 5);
  assert.equal(app.bytes, 5);
});

test('JMA caches empty tiles but lets transient errors retry', {timeout: 3000}, async () => {
  const {app, requests} = mobile(true);
  const tile = y => app.japanTile(stamp, 8, 219, y);
  assert.deepEqual(await Promise.all([tile(99), tile(99)]), [null, null]);
  assert.equal(await tile(99), null);
  assert.equal(requests.length, 1);
  await assert.rejects(tile(98));
  assert.ok(await tile(98));
  assert.equal(requests.length, 3);
  assert.equal(app.bytes, 1);
});

test('JMA does not retain malformed PNGs', {timeout: 3000}, async () => {
  let failed = false;
  const {app, requests} = mobile(false, async () => {
    if (!failed) { failed = true; throw Error('invalid PNG'); }
    return {};
  });
  const tile = () => app.japanTile(stamp, 7, 110, 50);
  await assert.rejects(tile(), /invalid PNG/);
  assert.ok(await tile());
  assert.ok(await tile());
  assert.equal(requests.length, 2);
});

test('oversized loop cannot repeatedly redownload evicted images', {timeout: 3000}, async () => {
  const {app, requests, advance} = mobile(false);
  const paths = [0, 1, 2, 3].map(n => '/regional/frame/CANADA/2026122009' + n + '000');
  for (const path of paths)
    await app.remember(path, {hit: true, bytes: new Uint8Array(17 * 1024 * 1024)});
  await assert.rejects(app.frame(paths[0]), /capacity/);
  assert.ok((await app.frame(paths[3])).hit);
  assert.equal(requests.length, 0);
  advance(300000);
  assert.equal((await app.frame(paths[0])).hit, false);
  assert.equal(requests.length, 1);
});
