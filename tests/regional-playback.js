// node tests/regional-playback.js [OPERA.tiff]  (Node 20+, no network or CacheStorage)
const assert = require('node:assert/strict');
const {resolveObjectURL} = require('node:buffer');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const js = name => readFileSync(join(__dirname, '../prototypes/direct-radar', name + '.js'), 'utf8');
const sample = process.argv[2] && readFileSync(process.argv[2]);
let now = Date.UTC(2026, 11, 20, 9, 30), mirror = false;
let downloads = 0, parses = 0, restores = 0, evictions = 0;
const stamps = Array.from({length: 26}, (_, i) =>
  new Date(now + (i - 24) * 300000).toISOString().replace(/\D/g, '').slice(0, 14));

// Exercise the real listing, prefetch and mirror selection with a moving clock.
async function fetch(path) {
  const [, , action, host, stamp] = path.split('/');
  if (action === 'index') {
    if (mirror && host === 'EUROPE') return new Response(null, {status: 503});
    return new Response(stamps.filter(s => s.startsWith(stamp)).map(s =>
      'OPERA@' + s.slice(0, 8) + 'T' + s.slice(8, 12) + '@0@DBZH.tiff').join('\n'));
  }
  assert.equal(action, 'frame');
  assert.ok(stamps.includes(stamp));
  downloads++;
  return new Response(sample || Uint8Array.of(stamps.indexOf(stamp) + 1));
}
class DOMParser {
  parseFromString(text) {
    return {getElementsByTagName: () => text.split('\n').map(textContent => ({textContent}))};
  }
}

// Run the emitted worker and transfer buffers like a real Worker. By default
// only the TIFF parser is substituted, keeping the actual 3800 × 4400 grids.
class Worker {
  static compression = CompressionStream;
  constructor(url) {
    let original;
    this.ready = resolveObjectURL(url).text().then(source => {
      if (!sample) source = source.replace('async function europe(bytes,g){',
        '$&return new Uint8Array(g.width*g.height).fill(bytes[0]);');
      return new Function('postMessage', 'CompressionStream', 'let onmessage;' + source + ';return onmessage')(
        (data, transfer) => {
          const result = structuredClone(data, {transfer});
          if (sample && result.grids) {
            // All fixture timestamps use the same real scan. Compare every
            // byte of the recovered 1, 2, 4 and 8 km planes to the first parse.
            original ??= result.grids;
            assert.deepEqual(result.grids, original, 'restoring a scan changed radar pixels');
          }
          this.onmessage({data:result});
        }, Worker.compression);
    });
  }
  async postMessage(data, transfer) {
    if (data.packed) restores++;
    else parses++;
    const receive = await this.ready;
    await receive({data: structuredClone(data, {transfer})});
  }
}

const regional = js('windows/regional').replaceAll('caches.open(', 'globalThis.caches?.open(');
const viewer = js('viewer');
const part = (from, to) => viewer.slice(viewer.indexOf(from), viewer.indexOf(to, viewer.indexOf(from)));
const gl = {getParameter: () => 16384, deleteTexture() { evictions++; },
  texImage2D(...args) { texture.first = args.at(-1)[0]; }};
let texture;
const makeApp = () => new Function('fetch', 'DOMParser', 'Worker', 'Date', 'gl', 'texture', 'readWeather', `
  const mobile=true, decodeMobileGif=()=>{};
  ${regional}
  ${part('  const raw=new Map()', '  function script(')}
  ${part('  function prune()', '  async function warmEuropeanFrames(')}
  let active=new Set(), previous=[];
  return {list:desktopRegional.list, async render(g,step) {
    const next=[g.id+'-'+step,g.id+'-8'];
    active=new Set([...previous,...next]);previous=next;
    return Promise.all([load(g,step),load(g,8),load(g,step)]);
  }};
`)(fetch, DOMParser, Worker, class extends Date { static now() {return now;} }, gl,
   () => texture = {}, async r => new Uint8Array(await r.arrayBuffer()));

async function play(app, frames, step) {
  for (const {layers:[grid]} of [frames.at(-1), ...frames.slice(0,-1)]) {
    const [image, mask, duplicate] = await app.render(grid, step);
    assert.equal(duplicate, image);
    if (!sample) {
      const expected = stamps.indexOf(grid.id.slice(-14)) + 1;
      assert.equal(image.t.first, expected);
      assert.equal(mask.t.first, expected);
    }
  }
}

(async () => {
  const app = makeApp();
  let {frames} = await app.list('EUROPE', false);
  assert.equal(frames.length, 10);
  await play(app, frames, 1);
  assert.ok(evictions > 0, 'must exceed mobile texture budget');
  assert.deepEqual([downloads, parses], [10, 10], 'one request and parse per scan, including prefetch');
  now += 61000;
  mirror = true;
  ({frames} = await app.list('EUROPE', false));
  assert.ok(frames[0].layers[0].endpoint.includes('/EUROPE2/'));
  for (const step of [1, 4, 2, 1]) await play(app, frames, step);
  assert.deepEqual([downloads, parses], [10, 10], 'replay, mirror and zoom reuse scans');
  assert.ok(restores > 0, 'evicted textures must use packed grids');
  ({frames} = await app.list('EUROPE', true));
  assert.equal(frames.length, 25);
  for (const step of [2, 2]) await play(app, frames, step);
  assert.deepEqual([downloads, parses], [25, 25], 'two-hour replay reuses the short window');
  now += 300000;
  ({frames} = await app.list('EUROPE', false));
  await play(app, frames, 1);
  assert.deepEqual([downloads, parses], [26, 26], 'only the new scan downloads after refresh');
  console.log('OPERA playback passed', {downloads, parses, restores, evictions});

  Worker.compression = undefined;
  downloads = parses = restores = 0;
  const fallback = makeApp();
  const scans = (await fallback.list('EUROPE', false)).frames.slice(-5);
  await play(fallback, scans, 1);
  await play(fallback, scans, 1);
  assert.equal(downloads, 5, 'without CompressionStream, reuse original TIFFs');
  assert.ok(parses > 5 && !restores, 'must exercise uncompressed fallback');
  console.log('OPERA fallback passed', {downloads, parses});
})().catch(error => { console.error(error); process.exitCode = 1; });
