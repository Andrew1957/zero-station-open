/* Rooms are ephemeral. This broker runs unchanged in the iPhone and Node hosts.
   Only player 1 can publish a world. Guests can post their own controls only. */
(function (root) {
  'use strict';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function random(length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    return Array.from(bytes, (byte) => alphabet[byte & 31]).join('');
  }
  function nickname(s) {
    const clean = typeof s === 'string' ? s.normalize('NFKC').replace(/[^\p{L}\p{N}_-]/gu, '') : '';
    return Array.from(clean).slice(0, 8).join('') || '救援员';
  }
  const bounded = (v, min, max) => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : 0);
  function controls(pad) {
    if (
      !pad ||
      !Number.isSafeInteger(pad.n) ||
      pad.n <= 0 ||
      ![pad.x, pad.z, pad.yaw, pad.pitch].every(Number.isFinite)
    )
      return null;
    const move = {
      n: pad.n,
      x: bounded(pad.x, -40, 40),
      z: bounded(pad.z, -43, 40),
      yaw: pad.yaw % (2 * Math.PI),
      pitch: bounded(pad.pitch, -1.2, 1.15),
      slot: [0, 1, 2].includes(pad.slot) ? pad.slot : 0,
      hold: !!pad.hold,
      reload: !!pad.reload,
      dash: !!pad.dash,
      pulse: !!pad.pulse,
      mark: !!pad.mark,
      ads: !!pad.ads,
    };
    if (Array.isArray(pad.shot) && pad.shot.length === 3 && pad.shot.every(Number.isFinite))
      move.shot = pad.shot.map((v) => bounded(v, -1, 1));
    return move;
  }
  root.createSquadBroker = function createSquadBroker({
    clock = Date.now,
    maxRooms = 32,
    grace = 45000,
    assignedCode = '',
  } = {}) {
    const rooms = new Map(),
      connections = new Set();
    const send = (p, message) => p?.wire?.send(JSON.stringify(message));
    function publish(room, message, ignore) {
      const data = JSON.stringify(message);
      for (const p of room.players) if (p !== ignore) p.wire?.send(data);
    }
    function status(room) {
      const { code, phase, round, mode, level, paused } = room;
      publish(room, {
        op: 'room',
        code,
        phase,
        round,
        mode,
        level,
        paused,
        players: room.players.map(({ id, name, ready, wire }) => ({ id, name, ready, online: !!wire })),
      });
    }
    function remove(room, p, reason) {
      const disband = p.id === 1;
      if (disband) rooms.delete(room.code);
      for (const player of disband ? room.players : [p]) {
        const wire = player.wire;
        player.wire = null;
        if (wire) {
          connections.delete(wire);
          wire.player = null;
          wire.send(JSON.stringify({ op: 'bye', reason: player === p ? reason : 'closed' }));
          wire.close();
        }
      }
      room.players = disband ? [] : room.players.filter((x) => x !== p);
      if (!disband) status(room);
    }
    function tick() {
      const now = clock();
      for (const wire of connections) {
        if (!wire.embedded && now - wire.last > (wire.player ? 14500 : 8500)) {
          wire.drop();
          wire.close();
        }
      }
      for (const room of rooms.values()) {
        for (const p of room.players) {
          if (!p.wire && now - p.lost >= grace) {
            remove(room, p, 'expired');
            if (p.id === 1) break;
          }
        }
      }
    }
    function accept({ send: deliver, close, canCreate = true, embedded = false, base = '' }) {
      const wire = {
        send: deliver,
        close,
        embedded,
        player: null,
        last: clock(),
        at: clock(),
        count: 0,
        drop() {
          if (!connections.delete(wire)) return;
          const p = wire.player;
          wire.player = null;
          if (!p || p.wire !== wire) return;
          p.wire = null;
          p.lost = clock();
          if (p.id !== 1) p.ready = false;
          status(p.room);
        },
      };
      connections.add(wire);
      function reject(reason) {
        if (!connections.has(wire)) return;
        wire.send(JSON.stringify({ op: 'bye', reason }));
        wire.drop();
        close();
      }
      const error = (reason) => send(wire.player, { op: 'error', reason });
      function hello(m) {
        if (m.v !== 1 || m.op !== 'hello') return reject('version');
        let room = rooms.get(m.code),
          player;
        if (m.kind === 'create') {
          if (!canCreate || rooms.size >= maxRooms) return reject('capacity');
          let code = assignedCode;
          if (code && (rooms.has(code) || !/^[A-HJ-NP-Z2-9]{8}$/.test(code))) return reject('capacity');
          if (!code) {
            do {
              code = random(8);
            } while (rooms.has(code));
          }
          room = {
            code,
            players: [],
            round: 0,
            phase: 'lobby',
            paused: false,
            mode: m.mode === 'night' ? 'night' : 'relay',
            level: m.level === 'relaxed' ? 'relaxed' : 'normal',
          };
          rooms.set(code, room);
        } else if (!room) return reject('missing');
        if (m.kind === 'resume') {
          player = room.players.find((p) => p.key === m.key);
          if (!player || player.wire) return reject(player ? 'busy' : 'expired');
        } else {
          if (m.kind !== 'create' && m.kind !== 'join') return reject('missing');
          if (room.phase !== 'lobby') return reject('underway');
          if (room.players.length >= 4) return reject('full');
          const id = [1, 2, 3, 4].find((i) => !room.players.some((p) => p.id === i));
          let name = nickname(m.name);
          if (room.players.some((p) => p.name === name))
            name = Array.from(name).slice(0, 6).join('') + '·' + id;
          player = { room, id, name, ready: id === 1, key: random(32) };
          room.players.push(player);
        }
        player.wire = wire;
        wire.player = player;
        send(player, { op: 'welcome', id: player.id, key: player.key, code: room.code, base });
        status(room);
        if (room.result) send(player, room.result);
      }
      function receive(data) {
        if (!connections.has(wire)) return;
        const now = clock();
        if (now - wire.at >= 1000) {
          wire.count = 0;
          wire.at = now;
        }
        if (
          ++wire.count > 95 ||
          typeof data !== 'string' ||
          data.length > (wire.player?.id === 1 ? 49152 : 2048)
        )
          return reject('invalid');
        let m;
        try {
          m = JSON.parse(data);
        } catch {
          return reject('invalid');
        }
        if (!m || typeof m.op !== 'string') return reject('invalid');
        wire.last = now;
        const p = wire.player;
        if (!p) return hello(m);
        const r = p.room,
          host = r.players[0];
        switch (m.op) {
          case 'ping':
            return send(p, { op: 'pong', t: Number.isFinite(m.t) ? m.t : 0 });
          case 'leave':
            return remove(r, p, 'left');
          case 'ready':
            if (p !== host && r.phase === 'lobby') {
              p.ready = !!m.on;
              status(r);
            }
            break;
          case 'kick':
            if (p === host && r.phase !== 'play') {
              const member = r.players.find((x) => x !== host && x.id === m.id);
              if (member) remove(r, member, 'kicked');
            }
            break;
          case 'rules':
            if (p === host && r.phase === 'lobby') {
              r.mode = m.mode === 'night' ? 'night' : 'relay';
              r.level = m.level === 'relaxed' ? 'relaxed' : 'normal';
              for (const x of r.players) x.ready = x === host;
              status(r);
            }
            break;
          case 'launch':
            if (p !== host || r.phase !== 'lobby') break;
            if (r.players.length < 2 || r.players.some((x) => !x.ready || !x.wire))
              return error('notready');
            r.phase = 'play';
            r.round++;
            r.paused = false;
            status(r);
            break;
          case 'pause':
            if (p === host && r.phase === 'play') {
              r.paused = !!m.on;
              status(r);
            }
            break;
          case 'pad': {
            if (p === host || r.paused || r.phase !== 'play' || m.round !== r.round) break;
            const pad = controls(m.pad);
            if (pad) send(host, { op: 'pad', round: r.round, from: p.id, pad });
            break;
          }
          case 'frame':
            if (p === host && r.phase === 'play' && !r.paused && m.round === r.round)
              publish(r, { op: 'frame', round: r.round, world: m.world }, host);
            break;
          case 'over':
            if (p !== host || r.phase !== 'play' || m.round !== r.round) break;
            r.phase = 'over';
            r.paused = false;
            r.result = { op: 'over', round: r.round, won: !!m.won, world: m.world };
            publish(r, r.result);
            status(r);
            break;
          case 'again':
            if (p === host && r.phase === 'over') {
              r.phase = 'lobby';
              r.result = null;
              for (const x of r.players) x.ready = x === host;
              status(r);
            }
            break;
        }
      }
      return { receive, drop: wire.drop };
    }
    function dispose() {
      for (const room of rooms.values()) remove(room, room.players[0], 'closed');
      for (const wire of connections) {
        wire.drop();
        wire.close();
      }
    }
    return { accept, tick, dispose };
  };
})(globalThis);
