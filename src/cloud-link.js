/* One reliable ordered stream per guest. Signalling and fallback transit the
   room service. With consent on both sides, a data-only peer channel can carry
   exactly the same packets. No audio, video, or local save is transmitted. */
(function (root) {
  'use strict';
  const clock = Date.now;
  const idOK = (s) => typeof s === 'string' && /^[A-HJ-NP-Z2-9]{16}$/.test(s);
  const keyOK = (s) => typeof s === 'string' && /^[A-HJ-NP-Z2-9]{32}$/.test(s);
  const allowed = new Set([
    'missing',
    'closed',
    'kicked',
    'slow',
    'full',
    'capacity',
    'version',
    'expired',
    'underway',
    'invalid',
    'busy',
    'left',
  ]);
  const failed = (reason) => Object.assign(new Error('Room request failed'), { reason });
  function replaceable(m) {
    if (m.op === 'frame') return 'frame';
    if (m.op !== 'pad') return '';
    const p = m.pad;
    return p.shot || p.reload || p.mark || p.pulse || p.dash ? '' : 'pad';
  }

  function stream({ captain, direct, deliver, wake, broken }) {
    let tx = 0,
      rx = 0,
      confirmed = 0,
      packets = [],
      bytes = 0,
      change = 0,
      stored = 0,
      storedDirect = false;
    let pc,
      dc,
      timeout,
      answer,
      offered = false,
      signal = '',
      negotiated = false;
    let started = 0,
      fromRTC = 0,
      toRTC = 0,
      viaRTC = false,
      closed = false;
    const isOpen = () => dc?.readyState === 'open';
    const envelope = () => ({ a: rx, q: packets.map((p) => [p.n, p.text]) });
    function useRelay() {
      if (viaRTC) {
        viaRTC = false;
        change++;
        wake();
      }
    }
    function stopRTC() {
      clearTimeout(timeout);
      if (pc) {
        const old = pc;
        pc = null;
        dc = null;
        old.close();
      }
      useRelay();
    }
    function transmit() {
      if (!isOpen() || dc.bufferedAmount > 160000) return;
      try {
        dc.send(JSON.stringify(envelope()));
        toRTC = clock();
      } catch {
        stopRTC();
      }
    }
    function receive(box) {
      if (!box || closed) return;
      const { a, q } = box;
      if (!Array.isArray(q) || q.length > 64 || !Number.isSafeInteger(a) || a < 0 || a > tx) return;
      if (a > confirmed) {
        confirmed = a;
        while (packets.length && packets[0].n <= a) bytes -= packets.shift().text.length;
        change++;
      }
      for (const pair of q) {
        if (
          !Array.isArray(pair) ||
          !Number.isSafeInteger(pair[0]) ||
          pair[0] <= rx ||
          typeof pair[1] !== 'string' ||
          pair[1].length > (captain ? 2048 : 49152)
        )
          continue;
        rx = pair[0];
        change++;
        deliver(pair[1]);
        if (closed) return;
      }
    }
    function enqueue(text) {
      if (closed) return;
      const m = JSON.parse(text),
        type = replaceable(m);
      if (type || m.op === 'over') {
        const old = packets.findIndex((p) => p.type === (type || 'frame'));
        if (old >= 0) bytes -= packets.splice(old, 1)[0].text.length;
      }
      if (packets.length >= 60 || bytes + text.length > (captain ? 95000 : 18600)) {
        broken();
        return;
      }
      packets.push({ n: ++tx, text, type });
      bytes += text.length;
      change++;
      if (isOpen()) transmit();
      if (!viaRTC && !type && m.op !== 'ping' && m.op !== 'pong') wake();
    }
    function attach(channel) {
      if (closed || dc || channel.label !== 'squad-1') {
        channel.close();
        return;
      }
      dc = channel;
      dc.onopen = transmit;
      dc.onmessage = (event) => {
        if (dc !== channel || closed || typeof event.data !== 'string' || event.data.length > 130000)
          return;
        try {
          const box = JSON.parse(event.data);
          if (!Array.isArray(box?.q)) return;
          fromRTC = clock();
          if (!viaRTC) {
            viaRTC = true;
            change++;
            wake();
          }
          receive(box);
        } catch {
          stopRTC();
        }
      };
      dc.onclose = dc.onerror = () => {
        if (dc === channel) stopRTC();
      };
      if (isOpen()) transmit();
    }
    function peer() {
      const c = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] });
      pc = c;
      started = clock();
      c.onconnectionstatechange = () => {
        if (pc === c && ['failed', 'closed'].includes(c.connectionState)) stopRTC();
      };
      c.ondatachannel = (e) => attach(e.channel);
      return c;
    }
    async function local(c, description) {
      const done = () => {
        if (closed || pc !== c || signal || negotiated || !c.localDescription?.sdp) return;
        clearTimeout(timeout);
        signal = c.localDescription.sdp;
        if (signal.length > 15000) {
          signal = '';
          stopRTC();
          return;
        }
        wake();
      };
      c.onicecandidate = (e) => {
        if (!e.candidate) done();
      };
      await c.setLocalDescription(description);
      if (c.iceGatheringState === 'complete') done();
      else if (pc === c && !signal) timeout = setTimeout(done, 2500);
    }
    async function negotiate(remote = '') {
      if (!direct || !root.RTCPeerConnection || closed) return;
      try {
        if (
          remote &&
          (remote.length > 15000 ||
            !/^m=application /m.test(remote) ||
            (remote.match(/^m=/gm) || []).length !== 1)
        )
          return;
        if (captain) {
          if (offered || !remote) return;
          offered = true;
          const c = peer();
          await c.setRemoteDescription({ type: 'offer', sdp: remote });
          await local(c, await c.createAnswer());
        } else if (!remote && !offered) {
          offered = true;
          const c = peer();
          attach(c.createDataChannel('squad-1', { ordered: true }));
          await local(c, await c.createOffer());
        } else if (remote && pc && !answer) {
          answer = true;
          await pc.setRemoteDescription({ type: 'answer', sdp: remote });
        }
      } catch {
        stopRTC();
      }
    }
    return {
      enqueue,
      receive,
      negotiate,
      envelope,
      get direct() {
        return viaRTC;
      },
      get wantsAnswer() {
        return !!pc && !captain && !answer;
      },
      get bytes() {
        return bytes;
      },
      snapshot() {
        const rev = change,
          sdp = signal,
          directNow = viaRTC;
        // Erase the stale relay once the direct path is live. Data channel
        // acknowledgements don't need database writes on every heartbeat.
        const box =
          rev === stored || (directNow && storedDirect)
            ? null
            : directNow
              ? { a: rx, q: [] }
              : envelope();
        return {
          box,
          sdp: sdp || null,
          commit() {
            if (rev >= stored) {
              stored = rev;
              storedDirect = directNow;
            }
            if (sdp && sdp === signal) {
              signal = '';
              negotiated = true;
            }
          },
        };
      },
      pulse() {
        if (!pc || closed) return;
        if (isOpen()) {
          const t = clock();
          if (viaRTC && t - fromRTC > 3200) useRelay();
          if (t - toRTC >= 900) transmit();
          if (t - (fromRTC || started) > 16000) stopRTC();
        } else if (clock() - started > 17000) stopRTC();
      },
      dispose() {
        closed = true;
        stopRTC();
        packets = [];
        bytes = 0;
      },
    };
  }

  // A persistent same-origin connection carries the very same sequence
  // numbers as HTTPS. On link loss, retry outstanding exchanges over HTTPS.
  // Only mailbox reads and sequence-guarded updates are eligible for retries.
  function channel(url) {
    const tickets = new Map();
    const target = new URL(url);
    target.protocol = target.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws,
      guard,
      retired = false,
      next = 0,
      delay = 15000;
    function reset(connection) {
      if (connection !== ws) return;
      ws = null;
      next = clock() + delay;
      delay = Math.min(120000, delay * 2);
      clearTimeout(guard);
      for (const entry of tickets.values()) {
        clearTimeout(entry.guard);
        entry.resolve(null);
      }
      tickets.clear();
      try {
        connection?.close();
      } catch {}
    }
    function connect() {
      if (retired || ws || !root.WebSocket || clock() < next) return;
      try {
        const connection = new root.WebSocket(target.href);
        ws = connection;
        guard = setTimeout(() => reset(connection), 5500);
        connection.onopen = () => {
          if (ws === connection) clearTimeout(guard);
        };
        connection.onerror = connection.onclose = () => reset(connection);
        connection.onmessage = (event) => {
          if (ws !== connection) return;
          try {
            if (typeof event.data !== 'string' || event.data.length > 420000) return reset(connection);
            const { n, value } = JSON.parse(event.data);
            const item = tickets.get(n);
            if (!item || !value || typeof value !== 'object') return reset(connection);
            clearTimeout(item.guard);
            tickets.delete(n);
            delay = 15000;
            item.resolve(value);
          } catch {
            reset(connection);
          }
        };
      } catch {
        reset(ws);
      }
    }
    return {
      connect,
      get active() {
        return ws?.readyState === 1;
      },
      exchange(data) {
        connect();
        const connection = ws;
        if (!this.active || tickets.size >= 3 || connection.bufferedAmount > 400000) return null;
        return new Promise((resolve) => {
          tickets.set(data.n, { resolve, guard: setTimeout(() => reset(connection), 2000) });
          try {
            connection.send(JSON.stringify({ v: 1, ...data }));
          } catch {
            reset(connection);
          }
        });
      },
      close() {
        retired = true;
        reset(ws);
      },
    };
  }

  root.createCloudSocket = function createCloudSocket({ base, captain, direct }) {
    const url = new URL('/api/squad', base).href;
    const persistent = channel(url);
    const clients = new Map();
    let timer,
      active = 0,
      applied = 0,
      lastSent = 0,
      backoff = 0,
      urgent = false,
      due = 0,
      ready = false;
    let n = 1,
      code = '',
      key = '',
      id = '',
      self,
      broker,
      remote;
    let good = clock(),
      renewed = 0,
      inGame = false,
      leaving = false,
      started = false;
    const alive = () => socket.readyState === 1;
    function message(text) {
      if (!alive()) return;
      const m = JSON.parse(text);
      if (m.op === 'room') inGame = m.phase === 'play' && !m.paused;
      if (!captain && m.op === 'welcome' && m.direct) remote.negotiate();
      socket.onmessage?.({ data: text });
    }
    function deny(reason) {
      message(JSON.stringify({ op: 'bye', reason }));
      if (alive()) socket.close();
    }
    async function call(data, final = false) {
      if (!final && (data.op === 'host' || data.op === 'peer')) {
        const reply = await persistent.exchange(data);
        if (!alive()) throw failed('closed');
        if (reply?.reason) throw failed(allowed.has(reply.reason) ? reply.reason : 'connect');
        if (reply) return reply;
      }
      const ctrl = new AbortController();
      const guard = setTimeout(() => ctrl.abort(), final ? 3000 : 6500);
      try {
        const response = await fetch(url, {
          method: 'POST',
          mode: 'same-origin',
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          referrerPolicy: 'same-origin',
          body: JSON.stringify({ v: 1, ...data }),
          signal: ctrl.signal,
          keepalive: final,
        });
        if (response.status >= 500) throw failed('connect');
        const value = await response.json();
        if (!response.ok || value.reason)
          throw failed(allowed.has(value.reason) ? value.reason : 'connect');
        return value;
      } finally {
        clearTimeout(guard);
      }
    }
    function schedule(ms) {
      if (!alive() || !ready) return;
      const combat = interval() < 200;
      if (active >= (combat ? 3 : 1)) {
        if (ms === 0) urgent = true;
        return;
      }
      const now = clock();
      const at = Math.max(now + ms, backoff, lastSent + (combat ? 68 : 12));
      if (timer && at >= due) return;
      clearTimeout(timer);
      due = at;
      timer = setTimeout(poll, at - now);
    }
    const wake = () => schedule(0);
    function attachGuest(row) {
      const item = { id: row.id, reason: '', admitted: false };
      clients.set(row.id, item);
      const end = (cause = 'expired') => {
        item.reason ||= cause;
        item.wire.drop();
        item.pipe.dispose();
        wake();
      };
      item.pipe = stream({
        captain: true,
        direct,
        wake,
        broken: () => end('invalid'),
        deliver: (data) => item.wire.receive(data),
      });
      item.wire = broker.accept({
        canCreate: false,
        base,
        send(text) {
          const m = JSON.parse(text);
          if (m.op === 'welcome') {
            item.admitted = true;
            text = JSON.stringify({ ...m, direct: direct && !!root.RTCPeerConnection });
          }
          if (m.op === 'bye') item.reason = m.reason;
          item.pipe.enqueue(text);
        },
        close: () => end(),
      });
      return item;
    }
    function drop(item) {
      item.wire.drop();
      item.pipe.dispose();
      clients.delete(item.id);
    }
    function unpack(rows) {
      const seen = new Set();
      for (const row of rows) {
        if (!idOK(row.id)) continue;
        seen.add(row.id);
        const item = clients.get(row.id) || attachGuest(row);
        if (item.reason) continue;
        item.pipe.receive(row.box);
        if (row.departed) {
          item.wire.drop();
          item.pipe.dispose();
          item.reason ||= 'expired';
          wake();
        } else if (row.sdp && item.admitted) item.pipe.negotiate(row.sdp);
      }
      for (const item of clients.values()) if (!seen.has(item.id)) drop(item);
    }
    function pipes() {
      return captain
        ? Array.from(clients.values())
            .filter((i) => !i.reason)
            .map((i) => i.pipe)
        : remote
          ? [remote]
          : [];
    }
    function interval() {
      const all = pipes();
      if (all.length && all.every((p) => p.direct)) return inGame ? 3300 : captain ? 1150 : 3500;
      if (all.length && inGame) return 96;
      return all.length ? 270 : 650;
    }
    async function poll() {
      timer = null;
      if (!alive() || !ready || active >= (interval() < 200 ? 3 : 1)) return;
      active++;
      urgent = false;
      const renew = clock() - renewed > 9500;
      const body = { op: captain ? 'host' : 'peer', n: ++n, code, key, renew };
      const changes = [];
      if (captain) {
        body.links = [];
        for (const item of clients.values()) {
          const view = item.pipe.snapshot();
          if (!view.box && !view.sdp && !item.reason) continue;
          body.links.push({ id: item.id, box: view.box, sdp: view.sdp, reason: item.reason || null });
          changes.push(view);
        }
      } else {
        const view = remote.snapshot();
        Object.assign(body, { id, box: view.box, sdp: view.sdp, want: remote.wantsAnswer });
        changes.push(view);
      }
      const sent = clock();
      lastSent = sent;
      // Limit overlap to three requests during a relayed battle. Both D1
      // mutations and responses are sequence guarded. A late response cannot
      // roll the roster back or acknowledge data that was never delivered.
      if (interval() < 200) schedule(interval());
      try {
        const result = await call(body);
        if (!alive() || body.n <= applied) return;
        applied = body.n;
        backoff = 0;
        if (renew) renewed = sent;
        good = clock();
        for (const view of changes) view.commit();
        if (captain) unpack(result.links);
        else {
          remote.receive(result.box);
          if (result.sdp) remote.negotiate(result.sdp);
        }
      } catch (e) {
        if (!alive() || body.n < applied) return;
        if (allowed.has(e.reason)) return deny(e.reason);
        if (clock() - good > 59000) return deny('expired');
        backoff = clock() + Math.min(2200, 250 + (clock() - good) * 0.12);
        clearTimeout(timer);
        timer = null;
      } finally {
        active--;
        if (alive()) schedule(urgent ? 0 : Math.max(12, interval() - (clock() - lastSent)));
      }
    }
    async function begin(text, hello) {
      try {
        if (captain) {
          const lease = await call({ op: 'create' });
          if (!keyOK(lease.key) || !/^[A-HJ-NP-Z2-9]{8}$/.test(lease.code)) throw failed('version');
          ({ code, key } = lease);
          if (!alive()) {
            call({ op: 'close', code, key }, true).catch(() => {});
            return;
          }
          broker = root.createSquadBroker({ maxRooms: 1, assignedCode: code });
          self = broker.accept({
            base,
            embedded: true,
            send: (data) => queueMicrotask(() => message(data)),
            close: () => {},
          });
          self.receive(text);
        } else {
          code = hello.code;
          remote = stream({
            captain: false,
            direct,
            wake,
            deliver: message,
            broken: () => deny('connect'),
          });
          remote.enqueue(text);
          const view = remote.snapshot();
          const lease = await call({ op: 'join', code, box: view.box });
          if (!idOK(lease.id) || !keyOK(lease.key)) throw failed('version');
          ({ id, key } = lease);
          if (!alive()) {
            call({ op: 'peer', code, id, key, n: ++n, depart: true }, true).catch(() => {});
            return;
          }
          view.commit();
        }
        good = renewed = clock();
        ready = true;
        persistent.connect();
        schedule(captain ? 420 : 90);
      } catch (e) {
        if (alive()) deny(e.reason || 'connect');
      }
    }
    const socket = {
      readyState: 0,
      get bufferedAmount() {
        return remote?.bytes || 0;
      },
      get carrier() {
        return persistent.active ? 'websocket' : 'http';
      },
      get path() {
        if (clock() - good > 9000) return 'retry';
        const all = pipes();
        if (!all.length) return 'cloud';
        const count = all.filter((p) => p.direct).length;
        return count === all.length ? 'direct' : count ? 'mixed' : 'relay';
      },
      pulse() {
        broker?.tick();
        for (const pipe of pipes()) pipe.pulse();
      },
      send(text) {
        if (!alive()) return;
        if (!started) {
          started = true;
          begin(text, JSON.parse(text));
          return;
        }
        if (!ready) return;
        if (captain) self.receive(text);
        else {
          if (JSON.parse(text).op === 'leave') leaving = true;
          remote.enqueue(text);
        }
      },
      close() {
        if (socket.readyState >= 2) return;
        socket.readyState = 3;
        persistent.close();
        clearTimeout(timer);
        if (ready && captain) call({ op: 'close', code, key }, true).catch(() => {});
        if (ready && !captain) {
          call(
            { op: 'peer', code, id, key, n: ++n, depart: true, box: leaving ? remote.envelope() : null },
            true
          ).catch(() => {});
        }
        remote?.dispose();
        for (const p of clients.values()) drop(p);
        broker?.dispose();
        socket.onclose?.();
      },
    };
    queueMicrotask(() => {
      if (socket.readyState === 0) {
        socket.readyState = 1;
        socket.onopen?.();
      }
    });
    return socket;
  };
})(window);
