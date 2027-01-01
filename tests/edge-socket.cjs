/* Run against an isolated preview or the owner's live endpoint. No auth
   token or room code appears in the output, including on failure. */
'use strict';
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { WebSocket } = require('ws');
const base = process.env.STATION_TEST_SITE || 'http://127.0.0.1:8791';
const request = async (d) => {
  const r = await fetch(base + '/api/squad', {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ v: 1, ...d }),
  });
  if (!r.ok) throw Error('Room service returned ' + r.status);
  return r.json();
};
async function run() {
  const lease = await request({ op: 'create' });
  const ws = new WebSocket(base.replace(/^http/, 'ws') + '/api/squad', {
    origin: base,
    handshakeTimeout: 8500,
  });
  ws.on('unexpected-response', (_, res) => {
    console.log('upgrade response', res.statusCode, res.headers['content-type']);
    res.resume();
    ws.terminate();
  });
  try {
    await once(ws, 'open', { signal: AbortSignal.timeout(10500) });
    const times = [];
    for (let n = 1; n <= 8; n++) {
      const start = Date.now();
      const got = once(ws, 'message', { signal: AbortSignal.timeout(6500) });
      ws.send(JSON.stringify({ v: 1, n, op: 'host', ...lease, renew: n === 1, links: [] }));
      const [data] = await got;
      const out = JSON.parse(data.toString());
      assert.equal(out.n, n);
      assert(Array.isArray(out.value?.links));
      times.push(Date.now() - start);
    }
    console.log(JSON.stringify({ passed: true, mode: 'Worker WebSocket', times }));
  } finally {
    ws.close();
    await request({ ...lease, op: 'close' });
  }
}
run().catch((err) => {
  console.error(err.message.slice(0, 100));
  process.exitCode = 1;
});
