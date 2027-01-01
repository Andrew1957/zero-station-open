// HTTPS rendezvous + bounded, per-player mailboxes for networks without WebRTC.
// Every request may run on a different edge instance. No process-local authority.
const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const codePattern = /^[A-HJ-NP-Z2-9]{8}$/;
const idPattern = /^[A-HJ-NP-Z2-9]{16}$/;
const keyPattern = /^[A-HJ-NP-Z2-9]{32}$/;
const hostOps = new Set(['welcome', 'room', 'pong', 'frame', 'over', 'bye', 'error']);
const guestOps = new Set(['hello', 'ping', 'pad', 'ready', 'leave']);
const reasons = new Set([
  'missing',
  'underway',
  'full',
  'expired',
  'kicked',
  'capacity',
  'invalid',
  'closed',
  'version',
  'busy',
  'left',
]);
const lifetime = 65000,
  linkLife = 30000;
const random = (n) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => letters[b & 31]).join('');
const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
};
const api = (data, status = 200) => Response.json(data, { status, headers });
const fail = (reason, status = 400) => api({ reason }, status);
function valid(yes) {
  if (!yes) throw new TypeError('input');
}
const seq = (n) => Number.isSafeInteger(n) && n >= 0;
const is = (v, re) => typeof v === 'string' && re.test(v);

async function read(req) {
  const max = 400 * 1024;
  valid(req.body && Number(req.headers.get('Content-Length') || 0) <= max);
  const reader = req.body.getReader(),
    decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0,
    text = '';
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes > max) {
      await reader.cancel();
      valid(false);
    }
    text += decoder.decode(part.value, { stream: true });
  }
  const m = JSON.parse(text + decoder.decode());
  valid(m && typeof m === 'object' && !Array.isArray(m));
  return m;
}
function mailbox(value, captain) {
  if (value == null) return null;
  const { a, q } = value;
  valid(seq(a) && Array.isArray(q) && q.length <= 64);
  let last = 0;
  for (const m of q) {
    valid(
      Array.isArray(m) &&
        m.length === 2 &&
        seq(m[0]) &&
        m[0] > last &&
        typeof m[1] === 'string' &&
        m[1].length <= (captain ? 49152 : 2048)
    );
    last = m[0];
    const p = JSON.parse(m[1]);
    valid((captain ? hostOps : guestOps).has(p?.op));
    if (p.op === 'hello') valid(['join', 'resume'].includes(p.kind));
  }
  const data = JSON.stringify({ a, q });
  valid(data.length <= (captain ? 108000 : 24000));
  return data;
}
function signal(s) {
  if (s == null) return null;
  valid(
    typeof s === 'string' &&
      s.length <= 15000 &&
      s.startsWith('v=0') &&
      (s.match(/^m=/gm) || []).length === 1 &&
      /^m=application /m.test(s) &&
      !s.includes('\0')
  );
  return s;
}
async function admit(req, db, op, now) {
  // Use the provider's network header only. Never log or retain a visitor address.
  const network = req.headers.get('CF-Connecting-IP');
  if (!network) return true;
  const minute = Math.floor(now / 60000);
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode([op, minute, network].join('|'))
  );
  const bucket = Array.from(new Uint8Array(digest, 0, 16), (x) => x.toString(16).padStart(2, '0')).join(
    ''
  );
  const [row] = await db.batch([
    db
      .prepare(
        `INSERT INTO squad_quota (bucket,expires,count) VALUES (?,?,1)
      ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count`
      )
      .bind(bucket, now + 120000),
    db.prepare('DELETE FROM squad_quota WHERE expires <= ?').bind(now),
  ]);
  return row.results[0].count <= (op === 'create' ? 18 : 60);
}

// Carry the same bounded mailboxes over a persistent socket where available.
// A socket has one identity. Two sockets need not land in the same isolate.
function live(req, db) {
  if (req.headers.get('Origin') !== new URL(req.url).origin) return fail('invalid', 403);
  const [browser, edge] = Object.values(new WebSocketPair());
  edge.accept();
  let seat,
    windowAt = Date.now(),
    count = 0,
    inFlight = 0,
    closed = false,
    timer;
  function finish(code = 1000) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    try {
      edge.close(code);
    } catch {}
  }
  function idle(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => finish(), ms);
  }
  idle(8500);
  edge.addEventListener('close', () => finish());
  edge.addEventListener('error', () => finish(1011));
  edge.addEventListener('message', async (event) => {
    if (closed) return;
    const now = Date.now();
    if (now - windowAt >= 1000) {
      windowAt = now;
      count = 0;
    }
    if (
      ++count > 24 ||
      inFlight >= 5 ||
      typeof event.data !== 'string' ||
      event.data.length > 400 * 1024
    )
      return finish(1008);
    inFlight++;
    try {
      const m = JSON.parse(event.data);
      valid(m && (m.op === 'host' || m.op === 'peer') && seq(m.n) && !m.depart);
      if (!seat) seat = { op: m.op, code: m.code, id: m.id, key: m.key };
      valid(seat.op === m.op && seat.code === m.code && seat.id === m.id && seat.key === m.key);
      const out = await exchange(m, db, now);
      if (closed) return;
      const value = await out.json();
      edge.send(JSON.stringify({ n: m.n, value }));
      if (!out.ok) return finish(1008);
      idle(22000);
    } catch {
      finish(1011);
    } finally {
      inFlight--;
    }
  });
  return new Response(null, { status: 101, webSocket: browser });
}
async function run(req, db, now) {
  if (!db) return fail('connect', 503);
  if (req.method === 'GET') {
    if (req.headers.get('Upgrade')?.toLowerCase() === 'websocket') return live(req, db);
    await db.prepare('SELECT 1 AS ok FROM squad_rooms LIMIT 1').all();
    return api({ game: 'zero-station', protocol: 1, capacity: 4, online: true });
  }
  if (req.method !== 'POST') return fail('invalid', 405);
  const origin = req.headers.get('Origin');
  // With no-referrer, WebKit can serialize even a same-origin POST's
  // Origin as "null". Only accept that form with positive Fetch Metadata.
  const site = req.headers.get('Sec-Fetch-Site');
  const privateOrigin = origin === 'null' && site === 'same-origin';
  if (
    (origin && origin !== new URL(req.url).origin && !privateOrigin) ||
    (site && site !== 'same-origin' && site !== 'none')
  )
    return fail('invalid', 403);
  if (req.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return fail('invalid', 415);
  return exchange(await read(req), db, now, req);
}
async function exchange(m, db, now, req) {
  const { op, code, key } = m;
  if (m.v !== 1) return fail('version', 409);
  const query = (sql, ...args) => db.prepare(sql).bind(...args);
  if (op === 'create' || op === 'join') {
    if (!(await admit(req, db, op, now))) return fail('slow', 429);
  }
  if (op === 'create') {
    const owner = random(32);
    for (let i = 0; i < 3; i++) {
      const invite = random(8);
      const [, row] = await db.batch([
        query('DELETE FROM squad_rooms WHERE expires <= ?', now),
        query(
          `INSERT OR IGNORE INTO squad_rooms (code,owner,expires)
          VALUES (?,?,?) RETURNING code`,
          invite,
          owner,
          now + lifetime
        ),
      ]);
      if (row.results.length) return api({ code: invite, key: owner });
    }
    return fail('capacity', 409);
  }
  valid(is(code, codePattern));
  if (op === 'join') {
    const id = random(16),
      ticket = random(32);
    const data = mailbox(m.box, false);
    const first = data && JSON.parse(m.box.q[0]?.[1] || 'null');
    valid(first?.op === 'hello' && first.code === code && m.box.q.length === 1);
    // Extra handshake slots allow a disconnected member to resume while a
    // previous connection winds down. The game enforces the four-player cap.
    const [, row, room] = await db.batch([
      query('DELETE FROM squad_links WHERE room=? AND expires <= ?', code, now),
      query(
        `INSERT INTO squad_links (id,room,ticket,expires,to_host,peer_seq)
        SELECT ?,code,?,?,?,1 FROM squad_rooms WHERE code=? AND expires>?
        AND (SELECT count(*) FROM squad_links WHERE room=? AND reason IS NULL AND departed=0)<6
        RETURNING id`,
        id,
        ticket,
        now + linkLife,
        data,
        code,
        now,
        code
      ),
      query('SELECT 1 AS ok FROM squad_rooms WHERE code=? AND expires>?', code, now),
    ]);
    if (!row.results.length) return fail(room.results.length ? 'full' : 'missing', 404);
    return api({ id, key: ticket });
  }
  valid(is(key, keyPattern));
  if (op === 'peer') {
    valid(is(m.id, idPattern) && seq(m.n) && m.n > 1);
    const data = mailbox(m.box, false),
      offer = signal(m.sdp);
    const until = m.depart ? now + 6000 : now + linkLife;
    const auth = `id=? AND room=? AND ticket=? AND expires>? AND EXISTS
       (SELECT 1 FROM squad_rooms WHERE code=? AND expires>?)`;
    const args = [m.id, code, key, now, code, now];
    const ops = [];
    if (data || offer || m.renew || m.depart) {
      ops.push(
        query(
          `UPDATE squad_links SET expires=?,peer_seq=?,to_host=coalesce(?,to_host),
         offer=coalesce(offer,?),departed=? WHERE ` +
            auth +
            ' AND departed=0 AND reason IS NULL AND peer_seq<?',
          until,
          m.n,
          data,
          offer,
          m.depart ? 1 : 0,
          ...args,
          m.n
        )
      );
    }
    ops.push(
      query(
        `SELECT reason,to_peer AS box, CASE WHEN ?=1 THEN answer END AS sdp
      FROM squad_links WHERE ` + auth,
        m.want ? 1 : 0,
        ...args
      )
    );
    const row = (await db.batch(ops)).at(-1).results[0];
    if (!row) return fail('closed', 410);
    if (row.reason) return fail(row.reason, 410);
    return api({ box: row.box && JSON.parse(row.box), sdp: row.sdp });
  }
  if (op === 'close') {
    await query('DELETE FROM squad_rooms WHERE code=? AND owner=?', code, key).run();
    return api({ closed: true });
  }
  valid(op === 'host' && seq(m.n) && m.n > 0 && Array.isArray(m.links) && m.links.length <= 12);
  const ops = [];
  const guard = 'SELECT 1 FROM squad_rooms WHERE code=? AND owner=? AND expires>?';
  if (m.renew)
    ops.push(
      query(
        `UPDATE squad_rooms SET expires=? WHERE code=? AND owner=?
        AND expires>?`,
        now + lifetime,
        code,
        key,
        now
      )
    );
  for (const link of m.links) {
    valid(is(link?.id, idPattern));
    const data = mailbox(link.box, true),
      answer = signal(link.sdp);
    const reason = link.reason || null;
    valid(!reason || reasons.has(reason));
    ops.push(
      query(
        `UPDATE squad_links SET host_seq=?,to_peer=coalesce(?,to_peer),
      answer=coalesce(answer,?),reason=?,expires=CASE WHEN ? IS NULL THEN expires ELSE min(expires,?) END
      WHERE room=? AND id=? AND host_seq<? AND expires>? AND reason IS NULL AND EXISTS (` +
          guard +
          ')',
        m.n,
        data,
        answer,
        reason,
        reason,
        now + 6000,
        code,
        link.id,
        m.n,
        now,
        code,
        key,
        now
      )
    );
  }
  // A left join distinguishes an empty lobby from an invalid owner lease.
  ops.push(
    query(
      `SELECT l.id, l.to_host AS box,l.departed,
      CASE WHEN l.answer IS NULL THEN l.offer END AS sdp FROM squad_rooms AS r
      LEFT JOIN squad_links AS l ON l.room=r.code AND l.expires>? AND l.reason IS NULL
      WHERE r.code=? AND r.owner=? AND r.expires>?`,
      now,
      code,
      key,
      now
    )
  );
  const rows = (await db.batch(ops)).at(-1).results;
  if (!rows.length) return fail('expired', 410);
  return api({
    links: rows.filter((r) => r.id).map((r) => ({ ...r, box: r.box && JSON.parse(r.box) })),
  });
}
export async function roomsAPI(req, db, now = Date.now()) {
  try {
    return await run(req, db, now);
  } catch (e) {
    if (e instanceof TypeError || e instanceof SyntaxError) return fail('invalid');
    return fail('connect', 503);
  }
}
