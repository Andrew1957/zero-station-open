// Live sockets plus a deterministic disconnect clock. Never include session
// keys or invite codes in the test report.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { WebSocket } = require('ws');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
require('../src/relay.js');
const sockets = [];
async function open(base, hello) {
  const ws = new WebSocket(base.replace('http', 'ws') + 'squad');
  sockets.push(ws);
  const messages = [];
  ws.on('message', (m) => messages.push(JSON.parse(m)));
  await once(ws, 'open');
  const send = (msg) => ws.send(JSON.stringify(msg));
  const wait = async (op, pred = () => true) => {
    for (let i = 0; i < 160; i++) {
      const j = messages.findIndex((m) => m.op === op && pred(m));
      if (j !== -1) return messages.splice(j, 1)[0];
      await delay(6);
    }
    throw Error('No expected ' + op + ' message');
  };
  send({ op: 'hello', v: 1, name: '七号', ...hello });
  return { ws, send, wait, messages };
}
async function main() {
  const { createStation } = await import('../scripts/serve.mjs');
  const app = createStation({ port: 0 });
  const base = await app.listen();
  try {
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.deepEqual(Buffer.from(await page.arrayBuffer()), fs.readFileSync('dist/index.html'));
    assert.equal((await fetch(base + '.git/config')).status, 404);
    assert.equal((await fetch(base + 'src/game.js')).status, 404);
    assert.equal((await fetch(base + 'sw.js')).status, 404);
    assert.equal((await fetch(base, { method: 'POST' })).status, 404);
    assert.equal((await fetch(base + 'station-sw.js')).status, 200);
    const meta = await (await fetch(base + 'station.webmanifest')).json();
    assert.equal(meta.display, 'standalone');
    for (const icon of meta.icons) {
      const buf = Buffer.from(await (await fetch(base + icon.src)).arrayBuffer());
      assert.equal(buf.readUInt32BE(16), parseInt(icon.sizes));
    }
    const h = await open(base, { kind: 'create', name: '<北极星>!!' });
    const { id, code, key } = await h.wait('welcome');
    assert.equal(id, 1);
    const initial = await h.wait('room');
    assert.equal(initial.players[0].name, '北极星');
    assert(!JSON.stringify(initial).includes(key));
    h.send({ op: 'launch' });
    assert.equal((await h.wait('error')).reason, 'notready');
    assert.equal(
      (await (await open(base, { kind: 'join', code: 'invalid' })).wait('bye')).reason,
      'missing'
    );
    const g = await open(base, { kind: 'join', code });
    const welcome = await g.wait('welcome');
    assert.equal(welcome.id, 2);
    const g3 = await open(base, { kind: 'join', code });
    const g4 = await open(base, { kind: 'join', code });
    assert.equal((await g3.wait('welcome')).id, 3);
    assert.equal((await g4.wait('welcome')).id, 4);
    assert.equal((await (await open(base, { kind: 'join', code })).wait('bye')).reason, 'full');
    g.send({ op: 'rules', mode: 'night', level: 'relaxed' });
    for (const p of [g, g3, g4]) p.send({ op: 'ready', on: true });
    const all = await h.wait('room', (m) => m.players.length === 4 && m.players.every((p) => p.ready));
    assert.equal(all.mode, 'relay');
    assert.equal(all.level, 'normal');
    h.send({ op: 'rules', mode: 'night', level: 'relaxed' });
    const reset = await h.wait('room', (m) => m.mode === 'night');
    assert(!reset.players[1].ready);
    for (const p of [g, g3, g4]) p.send({ op: 'ready', on: true });
    await h.wait('room', (m) => m.mode === 'night' && m.players.every((p) => p.ready));
    h.send({ op: 'launch' });
    const play = await g.wait('room', (m) => m.phase === 'play');
    assert.equal(play.round, 1);
    assert.equal((await (await open(base, { kind: 'join', code })).wait('bye')).reason, 'underway');
    g.send({ op: 'frame', round: 1, world: { fake: true } });
    g.send({ op: 'over', round: 1, won: true });
    g.send({ op: 'pad', round: 0, pad: { n: 1, x: 0, z: 0, yaw: 0, pitch: 0 } });
    g.send({
      op: 'pad',
      round: 1,
      from: 1,
      pad: { n: 2, x: 917, z: -991, yaw: 7, pitch: 9, hp: 300, kills: 999 },
    });
    const pad = await h.wait('pad');
    assert.equal(pad.from, 2);
    assert.equal(pad.pad.n, 2);
    assert.equal(pad.pad.x, 40);
    assert.equal(pad.pad.z, -43);
    assert.equal(pad.pad.pitch, 1.15);
    assert(!('hp' in pad.pad || 'kills' in pad.pad));
    h.send({ op: 'frame', round: 1, world: { real: true } });
    assert.deepEqual((await g4.wait('frame')).world, { real: true });
    assert(!g4.messages.some((m) => m.op === 'over'));
    h.send({ op: 'pause', on: true });
    await g.wait('room', (m) => m.paused);
    h.send({ op: 'pause', on: false });
    await g.wait('room', (m) => !m.paused && m.phase === 'play');
    g.ws.terminate();
    await h.wait('room', (m) => m.phase === 'play' && !m.players[1].online);
    const denied = await open(base, { kind: 'resume', code, key: 'invalid' });
    assert.equal((await denied.wait('bye')).reason, 'expired');
    const resumed = await open(base, { kind: 'resume', code, key: welcome.key });
    assert.equal((await resumed.wait('welcome')).id, 2);
    assert.equal((await resumed.wait('room')).phase, 'play');
    h.send({ op: 'over', round: 1, won: true, world: { score: 12 } });
    assert.equal((await resumed.wait('over')).won, true);
    h.send({ op: 'again' });
    assert.equal(
      (await resumed.wait('room', (m) => m.phase === 'lobby')).players.filter((p) => p.ready).length,
      1
    );
    h.send({ op: 'kick', id: 4 });
    assert.equal((await g4.wait('bye')).reason, 'kicked');
    h.send({ op: 'leave' });
    assert.equal((await g3.wait('bye')).reason, 'closed');
    assert.equal((await resumed.wait('bye')).reason, 'closed');

    let time = 0;
    const broker = global.createSquadBroker({ clock: () => time, grace: 45000 });
    const mailbox = () => {
      const packets = [];
      const wire = broker.accept({ send: (s) => packets.push(JSON.parse(s)), close() {} });
      return { ...wire, packets, say: (m) => wire.receive(JSON.stringify({ v: 1, op: 'hello', ...m })) };
    };
    const one = mailbox(),
      two = mailbox();
    one.say({ kind: 'create' });
    two.say({ kind: 'join', code: one.packets[0].code });
    one.drop();
    for (let i = 0; i < 5; i++) {
      time += 9000;
      two.say({ op: 'ping' });
      broker.tick();
    }
    assert.equal(two.packets.at(-1).reason, 'closed');
    const local = global.createSquadBroker();
    let deniedRemote;
    local
      .accept({ canCreate: false, send: (raw) => (deniedRemote = JSON.parse(raw).reason), close() {} })
      .receive(JSON.stringify({ op: 'hello', v: 1, kind: 'create' }));
    assert.equal(deniedRemote, 'capacity');
    local.dispose();
    broker.dispose();
    console.log(
      JSON.stringify({
        passed: true,
        test: 'Real HTTP and WebSockets on loopback plus virtual expiry clock',
        checks: [
          'asset allowlist',
          'standalone manifest and icon sizes',
          'private invitations',
          '4 slots and full room',
          'ready gate and rule reset',
          'guest permissions',
          'input bounds and previous-round rejection',
          'team pause',
          'reconnect with retained identity',
          'results and rematch',
          'kick, disband and 45s expiry',
          'no remote native room creation',
        ],
      })
    );
  } finally {
    for (const ws of sockets) ws.terminate();
    await app.stop();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
