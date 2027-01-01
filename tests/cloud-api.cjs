'use strict';
const assert = require('node:assert/strict');
const { sandbox } = require('./cloud-db.cjs');
async function check() {
  const external = process.env.STATION_TEST_SITE;
  const local = external ? null : await sandbox();
  const base = external || local.url;
  const send = external ? fetch : local.fetch;
  const post = async (msg, headers = {}) => {
    const response = await send(base + '/api/squad', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
      body: JSON.stringify({ v: 1, ...msg }),
    });
    assert.match(response.headers.get('Cache-Control') || '', /no-store/);
    return response.json();
  };
  const health = await send(base + '/api/squad');
  assert.equal((await health.json()).capacity, 4);
  const test = await post({ op: 'create' });
  assert(test.code && test.key, 'create failed');
  const { code, key } = test;
  const hello = { op: 'hello', kind: 'join', code, v: 1, name: '水手' };
  const box = (i, msg, a = 0) => ({ a, q: [[i, JSON.stringify(msg)]] });
  const guest = { op: 'join', code, box: box(1, hello) };
  const host = { op: 'host', code, key, links: [], n: 1, renew: true };
  const close = { op: 'close', code, key };
  try {
    const sameApp = { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' };
    const peer = await post(guest, sameApp);
    assert(peer.id && peer.key && peer.key !== key);
    assert.equal((await post({ ...host, key: peer.key })).reason, 'expired');
    const pull = await post(host);
    assert.equal(pull.links[0].id, peer.id);
    assert.equal(pull.links[0].box.q[0][1], JSON.stringify(hello));
    assert(!JSON.stringify(pull).includes(peer.key));
    const message = box(1, { op: 'welcome', id: 2, code }, 1);
    await post({ ...host, n: 3, links: [{ id: peer.id, box: message }] });
    // Reordering after retry cannot silently replace a newer mailbox.
    await post({ ...host, n: 2, links: [{ id: peer.id, box: box(2, { op: 'pong' }) }] });
    const guestPoll = { op: 'peer', code, ...peer, n: 2, renew: true };
    const reply = await post({ ...guestPoll, box: box(2, { op: 'ready', on: true }, 1) });
    assert.deepEqual(reply.box, message);
    assert(!JSON.stringify(reply).includes(key));
    assert.equal((await post({ ...guestPoll, key })).reason, 'closed');
    assert.equal(
      (await post({ ...guestPoll, box: box(3, { op: 'frame', world: {} }) })).reason,
      'invalid'
    );
    assert.equal((await post({ ...guestPoll, sdp: 'v=0\r\nm=audio 0' })).reason, 'invalid');
    assert.equal((await post({ ...host, n: 4 })).links[0].box.q[0][0], 2);
    await post({ ...close, key: peer.key });
    assert.equal((await post({ ...host, n: 5 })).links.length, 1);
    await post({ ...host, n: 6, links: [{ id: peer.id, reason: 'kicked' }] });
    assert.equal((await post(guestPoll)).reason, 'kicked');
    assert.equal((await post({ ...host, n: 7 })).links.length, 0);
    if (local) {
      assert.equal((await post(guest, { Origin: 'https://elsewhere.test' })).reason, 'invalid');
      assert.equal((await post(guest, { Origin: 'null' })).reason, 'invalid');
      assert.equal(
        (await post(guest, { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' })).reason,
        'invalid'
      );
      assert.equal(
        (await post(guest, { Origin: base, 'Sec-Fetch-Site': 'same-site' })).reason,
        'invalid'
      );
      const guests = await Promise.all(Array.from({ length: 7 }, () => post(guest)));
      assert.equal(guests.filter((x) => x.reason === 'full').length, 1);
      assert.equal(guests.filter((x) => x.id).length, 6);
      local.meter.offset = 66000;
      assert.equal((await post(host)).reason, 'expired');
      assert.equal((await post(guest)).reason, 'missing');
      const net = { 'CF-Connecting-IP': '192.0.2.10' };
      for (let i = 0; i < 18; i++) assert((await post({ op: 'create' }, net)).code);
      assert.equal((await post({ op: 'create' }, net)).reason, 'slow');
    }
  } finally {
    await post(close);
  }
  assert.equal((await post(guest)).reason, 'missing');
  if (local) {
    assert.equal(local.sqlite.prepare('select count(*) as c from squad_links').get().c, 0);
    local.sqlite.close();
  }
  console.log(
    JSON.stringify({
      passed: true,
      transport: external ? 'HTTP' : 'SQLite',
      verified: 'room isolation, mailbox sequence, one-way controls, removal and room closure',
    })
  );
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
