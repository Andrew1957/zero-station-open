/* Exercise both installable browser editions with the shipped service worker. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const home = 'https://station.example/';
const hash = (data) => createHash('sha256').update(data).digest('hex');
async function exercise(dir, cloud) {
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const worker = fs.readFileSync(path.join(dir, 'station-sw.js'), 'utf8');
  const name = 'zero-station-' + hash(html);
  assert(worker.includes(name), 'worker version tied to HTML');
  assert.equal(html.includes('data-network="cloud"'), cloud);
  assert.match(html, /id="relayOnly" checked/);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'station.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.short_name, cloud ? '零号哨站·联机' : '零号哨站');
  const slots = new Map(),
    deleted = [],
    handlers = {};
  let network = 0,
    offline = false,
    allowInstall = false,
    claimed = false,
    skip = false;
  const cache = {
    put: async (url, data) => slots.set(url, data),
    match: async (req) => slots.get(req.url || req),
    addAll: async (urls) => {
      for (const url of urls) {
        const filename = path.join(dir, new URL(url).pathname.slice(1));
        assert(fs.existsSync(filename), 'cache member exists');
        slots.set(url, new Response(fs.readFileSync(filename)));
      }
    },
  };
  const ctx = vm.createContext({
    URL,
    self: {
      registration: { scope: home },
      addEventListener(name, cb) {
        handlers[name] = cb;
      },
      skipWaiting: async () => {
        skip = true;
      },
      clients: {
        claim: async () => {
          claimed = true;
        },
      },
    },
    caches: {
      keys: async () => ['zero-station-previous', name, 'other-app'],
      delete: async (k) => deleted.push(k),
      open: async (key) => {
        assert.equal(key, name);
        return cache;
      },
    },
    fetch: async (req) => {
      network++;
      if (offline) throw Error('offline');
      assert.equal(req.url || req, home);
      return new Response(allowInstall ? html : '<html><title>Sign in</title></html>', {
        headers: { 'content-type': 'text/html' },
      });
    },
  });
  vm.runInContext(worker, ctx);
  const run = (type, request) => {
    let promise;
    handlers[type]({
      request,
      waitUntil(p) {
        promise = p;
      },
      respondWith(p) {
        promise = p;
      },
    });
    return promise;
  };
  await assert.rejects(run('install'), /Game page expected/);
  assert(!skip && !slots.size, 'login page is never cached');
  allowInstall = true;
  await run('install');
  await run('activate');
  assert(skip && claimed);
  assert.deepEqual(deleted, ['zero-station-previous']);
  assert.equal(slots.size, 5);
  const go = (req = {}) =>
    run('fetch', { method: 'GET', mode: 'navigate', url: home, cache: 'default', ...req });
  offline = true;
  for (const req of [
    {},
    { url: home + 'index.html' },
    { url: home + 'station-180.png', mode: 'no-cors' },
  ]) {
    const result = await go(req);
    assert(result.ok);
    if (req.mode !== 'no-cors') assert.equal(hash(await result.clone().text()), hash(html));
  }
  assert.equal(network, 2, 'cached launch does not wait for network');
  assert((await go({ cache: 'reload' })).ok);
  assert.equal(network, 3);
  for (const req of [
    { method: 'POST', url: home + 'api/squad' },
    { url: home + 'api/squad' },
    { url: home + '?invite=private' },
    { url: home + 'unknown' },
    { url: 'https://other.example/' },
  ]) {
    assert.equal(go(req), undefined, 'non-static request bypasses the cache');
  }
  assert.equal(slots.size, 5);
}
async function run() {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'station-web-'));
  try {
    execFileSync(process.execPath, [path.join(root, 'cloud/stage.mjs'), dir], { cwd: root });
    await exercise(path.join(root, 'dist'), false);
    await exercise(dir, true);
    console.log(
      JSON.stringify({
        passed: true,
        test: 'Web app',
        checks: [
          'versioned install',
          'reject sign-in screens',
          'cache-only normal launch',
          'offline reload',
          'bypass room API and private URLs',
          'preserve unrelated caches',
        ],
      })
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
