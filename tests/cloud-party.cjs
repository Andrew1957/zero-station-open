/* The actual shipping transports and broker, including reserve slots, without graphics. */
'use strict';
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { sandbox } = require('./cloud-db.cjs');
const { readRelease } = require('./packed-assets.cjs');
const path = require('node:path'),
  vm = require('node:vm');

async function check() {
  const site = process.env.STATION_TEST_SITE?.replace(/\/$/, '');
  const useSocket = site && process.env.STATION_USE_SOCKET === '1';
  const sockets = [];
  let replies = 0,
    recoveries = 0;
  let retry;
  class TestSocket extends require('ws').WebSocket {
    constructor(url) {
      super(url, { origin: site, handshakeTimeout: 8500 });
      sockets.push(this);
      this.on('message', () => replies++);
    }
    send(text) {
      const request = JSON.parse(text);
      if (this.breakNext) {
        this.breakNext = false;
        retry = request.n;
        this.terminate();
        return;
      }
      super.send(text);
    }
  }
  const db = site ? null : await sandbox(),
    base = (site || db.url) + '/';
  const release = readRelease(path.join(__dirname, '..'));
  const context = vm.createContext({
    fetch: site
      ? (url, options) => {
          const packet = JSON.parse(options.body);
          if (retry && packet.op === 'host' && packet.n === retry) recoveries++;
          return fetch(url, options);
        }
      : db.fetch,
    WebSocket: useSocket ? TestSocket : undefined,
    crypto,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    queueMicrotask,
  });
  context.window = context;
  for (const name of ['src/relay.js', 'src/cloud-link.js'])
    vm.runInContext(release.scripts.get(name), context, { filename: name });
  const all = [],
    pings = setInterval(() => {
      for (const w of all)
        if (w.socket.readyState === 1) {
          w.socket.pulse();
          if (w.accepted && Date.now() - w.sent > 2100) w.send({ op: 'ping', t: Date.now() });
        }
    }, 400);
  const wait = async (label, condition) => {
    const start = Date.now();
    while (!condition()) {
      if (Date.now() - start > (site ? 18000 : 6000)) throw Error('Timeout: ' + label);
      await delay(20);
    }
  };
  function connect(hello) {
    const w = {
      socket: context.createCloudSocket({ base, captain: hello.kind === 'create', direct: false }),
      sent: 0,
      count: 0,
      send(m) {
        w.socket.send(JSON.stringify(m));
        w.sent = Date.now();
      },
    };
    all.push(w);
    w.socket.onopen = () => w.send({ op: 'hello', v: 1, ...hello });
    w.socket.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.op === 'room') w.room = m;
      if (m.op === 'welcome') {
        w.accepted = m;
        w.count++;
      }
      if (m.op === 'bye') w.bye = m.reason;
      if (m.op === 'pad') w.pad = m;
      if (m.op === 'frame') w.frame = m;
    };
    return w;
  }
  try {
    const host = connect({ kind: 'create', name: '远帆' });
    await wait('created', () => host.accepted && host.room);
    const code = host.room.code;
    const join = (name) => connect({ kind: 'join', code, name });
    const crew = ['海风', '山岚', '北星'].map(join);
    await wait('four', () => [host, ...crew].every((w) => w.room?.players?.length === 4));
    assert.equal(new Set([host, ...crew].map((w) => w.accepted.id)).size, 4);
    if (useSocket) {
      await wait(
        'open persistent links',
        () => [host, ...crew].every((w) => w.socket.carrier === 'websocket') && replies >= 4
      );
      sockets[0].breakNext = true;
      await wait(
        'retry same sequence over HTTPS',
        () => recoveries === 1 && host.socket.carrier === 'http'
      );
    }
    const fifth = join('第五人');
    await wait('full', () => fifth.bye === 'full');
    for (const w of crew) w.send({ op: 'ready', on: true });
    await wait('ready', () => host.room.players.every((p) => p.ready));
    host.send({ op: 'launch' });
    await wait('start', () => crew.every((w) => w.room.phase === 'play'));
    const m = crew[0].accepted;
    host.send({ op: 'frame', round: 1, world: { revision: 3 } });
    await wait('fanout', () => crew.every((w) => w.frame?.world.revision === 3));
    crew[0].socket.close();
    await wait('seat retained', () => !host.room.players.find((p) => p.id === m.id).online);
    const resumed = connect({ kind: 'resume', code, key: m.key });
    await wait('reconnect', () => resumed.room?.phase === 'play');
    assert.equal(resumed.accepted.id, m.id);
    assert.equal(resumed.count, 1);
    resumed.send({ op: 'pad', round: 1, pad: { n: 7, x: 2, z: 2, yaw: 0, pitch: 0, mark: true } });
    await wait('post reconnect', () => host.pad?.from === m.id && host.pad.pad.mark);
    host.send({ op: 'over', round: 1, won: true, world: { revision: 9 } });
    await wait('result', () => resumed.room.phase === 'over');
    host.send({ op: 'again' });
    await wait('rematch', () => resumed.room.phase === 'lobby');
    host.send({ op: 'kick', id: m.id });
    await wait('kicked', () => resumed.bye === 'kicked');
    const newGuy = join('新成员');
    await wait('replacement', () => newGuy.accepted?.id === m.id);
    newGuy.send({ op: 'leave' });
    newGuy.socket.close();
    await wait('left', () => host.room.players.length === 3);
    host.socket.close();
    await wait('disband', () => crew.slice(1).every((w) => w.bye === 'closed'));
    console.log(
      JSON.stringify({
        passed: true,
        transport: useSocket ? 'WebSocket with HTTP failover' : site ? 'HTTPS/HTTP' : 'SQLite',
        ...(useSocket ? { replies, recoveries } : {}),
        verified:
          '4 clients, concurrent joins, full, ready, fanout, resume and input, kick, reuse slot, leave, close',
      })
    );
  } finally {
    clearInterval(pings);
    for (const w of all) w.socket.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
