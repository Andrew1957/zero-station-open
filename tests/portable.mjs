// Check the actual player ZIP in isolation. No parent node_modules, no npm ci.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const { version, dependencies } = JSON.parse(await readFile(join(root, 'package.json')));
const zip = join(root, 'dist', 'zero-station-v' + version + '.zip');
const dir = await mkdtemp(join(await realpath(tmpdir()), 'zero station '));
const clients = [];
let server;
const checksum = (data) => createHash('sha256').update(data).digest('hex');
const until = async (name, test) => {
  for (let i = 0; i < 300; i++) {
    const value = test();
    if (value) return value;
    await delay(20);
  }
  throw Error('Timeout: ' + name);
};

try {
  execFileSync('unzip', ['-qq', zip, '-d', dir]);
  const require = createRequire(join(dir, 'guest.cjs'));
  assert(require.resolve('ws').startsWith(dir));
  assert.equal(require('ws/package.json').version, dependencies.ws);
  const WebSocket = require('ws');
  const output = [];
  server = spawn(join(dir, 'start-lan.command'), [], {
    cwd: tmpdir(),
    env: { ...process.env, NODE_PATH: '', STATION_HOST: '127.0.0.1', STATION_URL: '', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  server.stdout.on('data', (data) => output.push(data));
  const base = await until('starting', () => output.join('').match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]);
  const html = Buffer.from(await (await fetch(base)).arrayBuffer());
  const release = JSON.parse(await readFile(join(root, 'docs/verification.json')));
  assert.equal(checksum(html), release.sha256);
  assert(html.equals(await readFile(join(dir, 'zero-station-offline.html'))));
  const head = await fetch(base, { method: 'HEAD' });
  assert.equal(Number(head.headers.get('content-length')), html.length);
  const manifest = await (await fetch(base + 'station.webmanifest')).json();
  assert.equal(manifest.short_name, '零号哨站');
  for (const file of [...manifest.icons.map((i) => i.src), 'station-180.png', 'station-sw.js']) {
    const response = await fetch(base + file);
    assert.equal(response.status, 200);
    assert(Buffer.from(await response.arrayBuffer()).equals(await readFile(join(root, 'dist', file))));
  }
  assert.equal((await fetch(base + 'src/relay.js')).status, 404);
  async function joinLobby(code) {
    const ws = new WebSocket(base.replace('http:', 'ws:') + 'squad');
    clients.push(ws);
    const messages = [];
    const send = (data) => ws.send(JSON.stringify(data));
    const wait = (op, test = () => true) => until(op, () => messages.find((m) => m.op === op && test(m)));
    ws.on('message', (data) => messages.push(JSON.parse(data)));
    await once(ws, 'open');
    send({ op: 'hello', kind: code ? 'join' : 'create', v: 1, code, name: code ? '海燕' : '远灯' });
    const welcome = await wait('welcome');
    return { send, wait, welcome };
  }
  const host = await joinLobby();
  assert.equal(host.welcome.base, base);
  const peer = await joinLobby(host.welcome.code);
  peer.send({ op: 'ready', on: true });
  await host.wait('room', (m) => m.players.length === 2 && m.players.every((p) => p.ready));
  host.send({ op: 'launch' });
  for (const player of [host, peer]) await player.wait('room', (m) => m.phase === 'play');
  host.send({ op: 'leave' });
  await peer.wait('bye', (m) => m.reason === 'closed');
  console.log('PASS standalone ZIP, launcher, web assets, two clients, start and disband.');
} finally {
  for (const ws of clients) ws.terminate();
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const exit = once(server, 'exit');
    server.kill('SIGTERM');
    await exit;
  }
  await rm(dir, { recursive: true, force: true });
}
