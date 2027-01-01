/* Two cooperative operations. Player 1 simulates damage, ammo limits, abilities,
   patrols, rescues and objectives. Remote players predict their own movement. */
window.createSquad = function createSquad(T, scene, world, combat, link, h) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const q = (v) => Math.round(v * 100) / 100;
  const point = (x, z) => new T.Vector3(x, 1.68, z);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const weapons = window.ZeroOps.weapons;
  const room = link.room;
  const night = room.mode === 'night',
    relaxed = room.level === 'relaxed',
    host = link.host();
  const maxShield = relaxed ? 90 : 60;
  const meId = link.describe().id;
  const colors = ['', '#d2f59b', '#66edff', '#ffcd79', '#dfb0ff'];
  const members = [],
    towers = [0, 0, 0],
    sent = new Map();
  const landing = world.extraction.position;
  let t = 0,
    tx = 0,
    seq = 0,
    gunSeq = 0,
    wave = 0,
    rest = 0,
    exit = 0,
    regroup = 0,
    ended = false,
    revision = 0;
  let mark = null,
    markLeft = 0,
    pulseFx = 0,
    samples = 0,
    lastWorld = -1;
  const own = h.local().position;
  function actor(p) {
    const npc = window.createHumanNPC(T, { friendly: true, label: false, name: p.name, phase: p.id / 5 });
    npc.parts.band.material.color.set(colors[p.id]);
    npc.group.position.copy(p.position);
    npc.group.position.y = 0;
    scene.add(npc.group);
    const badge = document.createElement('div');
    badge.classList.add('member-badge');
    badge.style.color = colors[p.id];
    $('teamMarkers').append(badge);
    const hud = document.createElement('div');
    hud.classList.add('team-bar');
    hud.style.color = colors[p.id];
    const name = document.createElement('span'),
      value = document.createElement('i');
    hud.append(name);
    hud.append(value);
    $('teamBars').append(hud);
    return { npc, badge, hud, name, value };
  }
  function make(config) {
    const id = config.id;
    const position = id === meId ? own : point(0, 30);
    const offset = [0, 0, -1.6, 1.6, 0][id];
    position.set(world.spawn.x + offset, 1.68, world.spawn.z + (id === 4 ? 1.7 : 0));
    const p = {
      id,
      position,
      name: config.name,
      online: config.online,
      hp: 100,
      shield: maxShield,
      safe: 2.5,
      down: 0,
      help: 0,
      hurtAt: -100,
      hold: false,
      yaw: 0,
      pitch: 0,
      dash: 0,
      dashWait: 0,
      emp: 0,
      markWait: 0,
      n: 0,
      budget: 1.2,
      acted: 0,
      ammo: weapons.map((g) => g.size),
      slot: 0,
      fireAt: 0,
      reloadAt: 0,
      shots: 0,
      hits: 0,
      kills: 0,
      saves: 0,
      radio: 0,
      supplies: 0,
      life: 0,
      lastHit: null,
      lastRay: null,
      get alive() {
        return this.online && this.hp > 0;
      },
      takeHit(amount, v) {
        hurt(p, amount, v);
      },
    };
    if (id !== meId) p.view = actor(p);
    return p;
  }
  function remove(p) {
    if (!p.view) return;
    scene.remove(p.view.npc.group);
    p.view.npc.dispose();
    p.view.badge.remove?.();
    p.view.hud.remove?.();
  }
  function changed(room) {
    for (let i = members.length - 1; i >= 0; i--) {
      const p = members[i],
        player = room.players.find((x) => x.id === p.id);
      if (!player) {
        h.toast(p.name + ' 已离队');
        remove(p);
        members.splice(i, 1);
      } else if (p.online !== player.online) {
        p.online = player.online;
        p.hold = false;
        p.safe = 2;
        h.toast(p.name + (p.online ? ' 已归队' : ' 暂时掉线'));
      }
    }
  }
  const pin = document.createElement('div');
  pin.classList.add('member-badge', 'team-pin');
  $('teamMarkers').append(pin);
  for (const p of room.players) members.push(make(p));
  const me = members.find((p) => p.id === meId);
  if (!host) combat.clear();
  if (night && host) {
    combat.clear();
    nextWave();
  } else if (host && members.length > 2) combat.spawnWave(0, ['guard', 'assault']);
  document.body.classList.add('in-team');
  $('teamBars').classList.remove('hidden');
  $('teamMark').classList.remove('hidden');
  $('teamMark').textContent = h.touch ? '集合' : 'G  集合';
  $('teamMark').onclick = () => action('mark');
  function hurt(p, amount, v) {
    if (!host || !p.alive || p.safe > 0 || p.dash > 0 || ended) return;
    if (relaxed) amount *= 0.6;
    const absorbed = Math.min(p.shield, amount);
    p.shield -= absorbed;
    p.hp = Math.max(0, p.hp - (amount - absorbed));
    p.hurtAt = t;
    p.angle = v ? Math.atan2(-v.x, v.z) : 0;
    if (p === me) h.damage(p.angle);
    if (p.hp <= 0) {
      p.down = 22;
      p.hold = false;
      p.help = 0;
      if (p === me) h.release();
      else h.toast(p.name + ' 倒地 · 靠近并长按互动进行救援', 4);
    }
  }
  function supply(p) {
    if (!p.alive) return;
    p.shield = Math.min(maxShield, p.shield + 42);
    p.hp = Math.min(100, p.hp + 32);
    p.ammo = weapons.map((g) => g.size);
    p.reloadAt = 0;
    p.supplies++;
    if (p === me) h.restock();
  }
  function revive(p, medic) {
    p.hp = medic ? 68 : 48;
    p.shield = medic ? 45 : 24;
    p.down = p.help = 0;
    p.safe = 3.5;
    p.hurtAt = t;
    p.life++;
    if (medic) {
      medic.saves++;
      h.toast(medic.name + ' 扶起了 ' + p.name);
    } else {
      p.position.set(0, 1.68, 30);
      h.toast(p.name + ' 已在 H 点重新部署');
    }
    if (p === me) h.release();
    h.sound('relay');
  }
  function nextWave() {
    wave++;
    const rosters = [
      ['guard', 'assault', 'assault', 'guard'],
      ['assault', 'marksman', 'guard', 'assault', 'assault'],
      ['heavy', 'assault', 'assault', 'guard', 'marksman'],
      ['heavy', 'heavy', 'guard', 'marksman', 'assault', 'assault'],
    ];
    const types = [...rosters[wave - 1], ...Array(Math.max(0, members.length - 2)).fill('assault')];
    combat.spawnWave(wave, types);
    h.toast('十九号平台 · 第 ' + wave + ' / 4 轮来袭', 3);
  }
  function activate() {
    if (exit) return;
    exit = 0.01;
    world.extraction.setActive(true);
    h.sound('relay');
    h.toast('接应机抵达 · 全员在 H 点集合 3 秒', 5);
  }
  function downNear(p) {
    return members.find((m) => m.online && m.down > 0 && dist(p.position, m.position) < 3.1);
  }
  function towerNear(p) {
    if (night || exit) return -1;
    return world.relays.findIndex((r, i) => towers[i] < 1 && dist(p.position, r.position) < 3.4);
  }
  function tickMission(dt) {
    if (ended) return;
    const active = members.filter((p) => p.online),
      live = active.filter((p) => p.alive);
    if (!live.length) return end(false);
    for (const p of active) {
      if (p.down > 0) {
        p.down = Math.max(0, p.down - dt);
        const helper = live.find((m) => m.hold && downNear(m) === p);
        p.help = helper ? Math.min(1, p.help + dt / 2) : Math.max(0, p.help - dt);
        if (p.help >= 1 || !p.down) revive(p, p.help >= 1 ? helper : null);
      }
      if (!p.alive) continue;
      if (t - p.hurtAt > 5.5) p.shield = Math.min(maxShield, p.shield + dt * 11);
      p.safe = Math.max(0, p.safe - dt);
      p.dash = Math.max(0, p.dash - dt);
      p.dashWait = Math.max(0, p.dashWait - dt);
      p.emp = Math.max(0, p.emp - dt);
      p.markWait = Math.max(0, p.markWait - dt);
      if (p !== me) {
        p.budget = Math.min(p.dash > 0 ? 5.6 : 1.75, p.budget + 7.5 * dt);
        if (t - p.acted > 0.5) p.hold = false;
        if (p.reloadAt && t >= p.reloadAt) {
          p.ammo[p.slot] = weapons[p.slot].size;
          p.reloadAt = 0;
        }
      }
    }
    if (exit) {
      exit += dt;
      regroup = active.every((p) => p.alive && dist(landing, p.position) < world.extraction.radius)
        ? Math.min(3, regroup + dt)
        : 0;
      if (regroup >= 3) end(true);
    } else if (night) {
      if (rest > 0) {
        rest = Math.max(0, rest - dt);
        if (!rest) nextWave();
      } else if (!combat.getEnemies().length) {
        for (const p of members) supply(p);
        if (wave >= 4) activate();
        else {
          rest = 6;
          h.sound('relay');
          h.toast('区域安全 · 弹匣已满，抓紧救援队友');
        }
      }
    } else {
      for (let i = 0; i < 3; i++) {
        if (towers[i] >= 1) continue;
        const crew = live.filter((p) => p.hold && !downNear(p) && towerNear(p) === i);
        towers[i] = crew.length
          ? Math.min(1, towers[i] + (dt * (1 + 0.6 * (crew.length - 1))) / 2.8)
          : Math.max(0, towers[i] - dt * 0.24);
        if (towers[i] < 1) continue;
        for (const p of crew) p.radio++;
        world.relays[i].setActive(true);
        const count = towers.filter((x) => x === 1).length;
        for (const p of members) supply(p);
        const types = [
          'guard',
          'assault',
          count === 2 ? 'marksman' : 'guard',
          count === 3 ? 'heavy' : 'assault',
        ];
        if (members.length > 2) types.push('assault');
        combat.spawnWave(count, types);
        h.sound('relay');
        if (count === 3) activate();
        else h.toast(crew[0].name + ' 已接入 ' + world.relays[i].name + ' 塔 · 注意增援');
      }
    }
  }
  function triggerShot(p, dir, ads) {
    const before = combat.stats.kills;
    const result = h.volley(p.position, dir, p.slot, p.yaw, ads, p === me);
    p.shots++;
    p.lastRay = result.point.toArray().map(q);
    p.kills += combat.stats.kills - before;
    if (result.hit) {
      p.hits++;
      p.lastHit = [result.damage, +result.kill, +result.critical];
      if (p === me) h.hit(result);
    }
    if (p.view) p.view.fired = true;
  }
  function pulseEffect(p) {
    pulseFx = 1;
    h.pulse(p.position);
    h.sound('pulse');
  }
  function special(p, a) {
    if (a.pulse && p.emp <= 0) {
      p.emp = 15;
      const before = combat.stats.kills;
      combat.pulse(p.position, 18, 22, 4);
      p.kills += combat.stats.kills - before;
      pulseEffect(p);
    }
    if (a.mark && p.markWait <= 0) {
      p.markWait = 2;
      mark = { id: p.id, x: q(p.position.x), z: q(p.position.z) };
      markLeft = 10;
      h.sound('relay');
      h.toast(p.name + ' · 在我这里集合');
    }
    if (a.dash && p.dashWait <= 0) {
      p.dashWait = 3.8;
      p.dash = 0.21;
      p.budget += 4.6;
    }
  }
  function updateLocal() {
    const l = h.local();
    me.yaw = l.yaw;
    me.pitch = l.pitch;
    me.hold = me.alive && l.hold;
    me.slot = l.slot;
  }
  function report(action = {}) {
    if (ended || link.blocked || host) return;
    updateLocal();
    const pad = {
      n: ++seq,
      x: q(own.x),
      z: q(own.z),
      yaw: q(me.yaw),
      pitch: q(me.pitch),
      slot: me.slot,
      hold: me.hold,
      ads: h.local().ads,
      ...action,
    };
    sent.set(seq, [pad.x, pad.z]);
    if (pad.shot || pad.reload) gunSeq = seq;
    if (sent.size > 100) sent.delete(sent.keys().next().value);
    link.pad(pad);
    tx = 0;
  }
  function action(kind, dir) {
    if (!me.alive || link.blocked || ended) return;
    updateLocal();
    if (kind === 'shot') {
      if (host) triggerShot(me, dir, h.local().ads);
      else {
        report({ shot: dir.toArray() });
        const start = own.clone().addScaledVector(dir, 0.8);
        start.y -= 0.11;
        h.tracer(start, own.clone().addScaledVector(dir, 32));
      }
    } else if (host) special(me, { [kind]: true });
    else report({ [kind]: true });
  }
  function pad(id, a) {
    const p = members.find((m) => m.id === id);
    if (!host || !p || p === me || !p.alive || link.blocked || ended || !a || a.n <= p.n) return;
    p.n = a.n;
    p.acted = t;
    p.yaw = a.yaw;
    p.pitch = a.pitch;
    p.hold = a.hold;
    special(p, a);
    // Consume a time-based distance budget and re-run map collision in small
    // steps, including during dashes. Client coordinates never teleport an ally.
    const d = dist(p.position, a),
      step = Math.min(p.budget, d);
    if (step > 0) {
      const steps = Math.ceil(step / 0.14),
        k = step / (d * steps);
      const dx = (a.x - p.position.x) * k,
        dz = (a.z - p.position.z) * k;
      for (let i = 0; i < steps; i++) {
        if (!h.collision(p.position.x + dx, p.position.z)) p.position.x += dx;
        if (!h.collision(p.position.x, p.position.z + dz)) p.position.z += dz;
      }
      p.budget -= step;
    }
    if (a.slot !== p.slot) {
      p.slot = a.slot;
      p.reloadAt = 0;
      p.fireAt = Math.max(t + 0.18, p.fireAt);
    }
    const g = weapons[p.slot];
    if (a.reload && !p.reloadAt && p.ammo[p.slot] < g.size) p.reloadAt = t + g.reload - 0.07;
    if (!a.shot || t + 0.045 < p.fireAt || p.reloadAt || !p.ammo[p.slot]) return;
    const dir = new T.Vector3(...a.shot);
    if (dir.lengthSq() < 0.8 || dir.lengthSq() > 1.2) return;
    p.ammo[p.slot]--;
    p.fireAt = Math.max(t - 0.025, p.fireAt) + g.delay;
    triggerShot(p, dir.normalize(), a.ads);
  }
  function pack() {
    return {
      revision: ++revision,
      t: q(t),
      towers: towers.map((x) => (x === 1 ? 1 : Math.min(0.999, q(x)))),
      wave,
      rest: q(rest),
      exit: q(exit),
      regroup: q(regroup),
      mark,
      markLeft: q(markLeft),
      members: members.map((p) => ({
        id: p.id,
        x: q(p.position.x),
        z: q(p.position.z),
        yaw: q(p.yaw),
        n: p.n,
        ammo: p === me ? undefined : p.ammo,
        slot: p.slot,
        reloading: !!p.reloadAt,
        hp: q(p.hp),
        shield: q(p.shield),
        emp: q(p.emp),
        down: q(p.down),
        help: q(p.help),
        angle: q(p.angle || 0),
        life: p.life,
        supplies: p.supplies,
        shots: p.shots,
        hits: p.hits,
        kills: p.kills,
        saves: p.saves,
        radio: p.radio,
        lastHit: p.lastHit,
        lastRay: p.lastRay,
      })),
      ...combat.pack(),
    };
  }
  function sync(w) {
    if (
      host ||
      !w ||
      !Number.isFinite(w.revision) ||
      w.revision <= lastWorld ||
      !Array.isArray(w.members) ||
      w.members.length > 4 ||
      !Array.isArray(w.towers) ||
      w.towers.length !== 3 ||
      ![w.t, w.wave, w.rest, w.regroup, w.exit, ...w.towers].every(Number.isFinite)
    )
      return;
    lastWorld = w.revision;
    t = w.t;
    if (wave !== w.wave && w.wave) h.toast('十九号平台 · 第 ' + w.wave + ' / 4 轮来袭');
    wave = w.wave;
    if (!rest && w.rest > 0) h.toast('区域安全 · 弹匣已满，抓紧救援队友');
    rest = w.rest;
    if (!exit && w.exit) activate();
    exit = w.exit;
    regroup = w.regroup;
    w.towers.forEach((v, i) => {
      if (v === 1 && towers[i] !== 1) {
        world.relays[i].setActive(true);
        h.sound('relay');
        if (!exit) h.toast('信号塔 ' + world.relays[i].name + ' 已接入 · 注意增援');
      }
      towers[i] = v;
    });
    if (w.mark && Number.isFinite(w.mark.x) && Number.isFinite(w.mark.z) && Number.isFinite(w.markLeft)) {
      if (!mark || w.markLeft > markLeft + 0.5) {
        h.toast((members.find((p) => p.id === w.mark.id)?.name || '队友') + ' · 在我这里集合');
        h.sound('relay');
      }
      mark = w.mark;
      markLeft = w.markLeft;
    } else mark = null;
    for (const s of w.members) {
      const p = members.find((x) => x.id === s?.id);
      if (
        !p ||
        ![
          s.x,
          s.z,
          s.yaw,
          s.n,
          s.hp,
          s.shield,
          s.emp,
          s.down,
          s.help,
          s.life,
          s.shots,
          s.hits,
          s.kills,
          s.saves,
          s.radio,
          s.supplies,
        ].every(Number.isFinite)
      )
        continue;
      if (p === me) {
        const ack = sent.get(s.n);
        if (!samples || s.life !== me.life || !s.hp || dist(own, s) > 4.5) {
          own.set(s.x, 1.68, s.z);
          sent.clear();
        } else if (ack) {
          const dx = s.x - ack[0],
            dz = s.z - ack[1];
          if (Math.hypot(dx, dz) > 0.35) {
            own.set(s.x, 1.68, s.z);
            sent.clear();
          }
        }
        if (s.hp < p.hp || s.shield < p.shield) h.damage(s.angle);
        if (!s.hp && p.hp > 0) h.release();
        if (s.hits > p.hits && Array.isArray(s.lastHit)) {
          const [damage, kill, critical] = s.lastHit;
          h.hit({ damage, kill, critical });
        }
        if (s.supplies > p.supplies) h.restock();
        // A disconnect during a reload can leave a local animation running
        // for an action the captain never saw. Wait for its sequence number
        // (or a later update), so older frames never undo a predicted shot.
        if (
          s.n >= gunSeq &&
          s.slot === h.local().slot &&
          !s.reloading &&
          Array.isArray(s.ammo) &&
          s.ammo.length === weapons.length &&
          s.ammo.every((n, i) => Number.isInteger(n) && n >= 0 && n <= weapons[i].size)
        ) h.ammunition(s.ammo);
      } else {
        p.position.set(s.x, 1.68, s.z);
        p.yaw = s.yaw;
        if (
          samples &&
          s.shots > p.shots &&
          Array.isArray(s.lastRay) &&
          s.lastRay.length === 3 &&
          s.lastRay.every(Number.isFinite)
        ) {
          h.tracer(p.position.clone(), new T.Vector3(...s.lastRay));
          p.view.fired = true;
        }
        if (s.down > 0 && !p.down) h.toast(p.name + ' 倒地 · 靠近并长按互动进行救援');
      }
      if (s.emp > p.emp + 3) pulseEffect(p);
      if (s.life > p.life) h.toast(p.name + ' 已重返战斗');
      for (const k of [
        'n',
        'hp',
        'shield',
        'emp',
        'down',
        'help',
        'life',
        'supplies',
        'shots',
        'hits',
        'kills',
        'saves',
        'radio',
      ])
        p[k] = s[k];
    }
    samples++;
    combat.sync(w);
    refresh();
  }
  function refresh() {
    const live = members.filter((p) => p.online);
    const gathered = live.filter((p) => p.alive && dist(p.position, landing) < world.extraction.radius);
    const count = towers.filter((v) => v === 1).length;
    const objective = exit
      ? 'H 点集合  ' + gathered.length + ' / ' + live.length
      : night
        ? rest > 0
          ? '下一轮  ' + Math.ceil(rest) + 's'
          : '第 ' + wave + ' / 4 轮 · 余 ' + combat.getEnemies().length + ' 人'
        : '恢复信号塔  ' + count + ' / 3';
    h.sync(me, t, towers, exit, objective);
    const down = downNear(me),
      tower = towerNear(me);
    $('teamDown').classList.toggle('hidden', !!me.hp);
    if (!me.hp) {
      $('teamDown').textContent =
        me.help > 0
          ? '正在救援 · ' + Math.round(me.help * 100) + '%'
          : '等待队友救援 · ' + Math.ceil(me.down) + ' 秒后重新部署';
      h.prompt(null);
    } else if (down) h.prompt('救援 ' + down.name, down.help, true);
    else if (tower >= 0) h.prompt('接入 ' + world.relays[tower].name + ' 塔', towers[tower], true);
    else if (exit && gathered.includes(me))
      h.prompt(
        regroup ? '全员撤离 · ' + Math.ceil(3 - regroup) + 's' : '等待队友抵达 H 点',
        regroup / 3,
        false
      );
    else h.prompt(null);
  }
  function animate(dt) {
    for (const p of members) {
      if (!p.view) continue;
      const v = p.view,
        g = v.npc.group;
      g.visible = p.online;
      if (!p.online) continue;
      const distance = dist(g.position, p.position);
      const k = distance > 4 ? 1 : 1 - Math.exp(-dt * 26);
      g.position.x += (p.position.x - g.position.x) * k;
      g.position.z += (p.position.z - g.position.z) * k;
      const angle = p.yaw + Math.PI - g.rotation.y;
      g.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * k;
      v.npc.update(dt, {
        speed: Math.min(7, (distance * k) / dt),
        aim: 1,
        shot: v.fired,
        dead: !p.hp,
        friendly: true,
      });
      v.fired = false;
    }
  }
  function label(el, position, text, height, camera) {
    const v = point(position.x, position.z);
    v.y = height;
    v.project(camera);
    if (v.z < 0 || v.z > 1 || Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.88) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'block';
    el.textContent = text;
    el.style.left = 50 + v.x * 50 + '%';
    el.style.top = 50 - v.y * 50 + '%';
  }
  function hud(camera) {
    for (const p of members) {
      if (!p.view) continue;
      const { badge, hud, name, value } = p.view;
      name.textContent =
        p.id + ' ' + p.name + (!p.online ? ' · 断线' : p.hp ? '' : ' · ' + Math.ceil(p.down) + 's');
      hud.style.opacity = p.online ? '1' : '.5';
      value.style.width = p.hp + '%';
      if (p.online) {
        badge.style.color = p.hp ? colors[p.id] : '#ffac82';
        label(
          badge,
          p.view.npc.group.position,
          (p.hp ? '' : '✚ ') + p.name + '  ' + Math.round(dist(own, p.position)) + 'm',
          p.hp ? 2.25 : 1.15,
          camera
        );
      } else badge.style.display = 'none';
    }
    if (mark) label(pin, mark, '◆ 集合  ' + Math.round(dist(own, mark)) + 'm', 3.1, camera);
    else pin.style.display = 'none';
  }
  function draw(c, x, z) {
    for (const p of members) {
      if (p === me || !p.online) continue;
      c.fillStyle = colors[p.id];
      c.beginPath();
      c.arc(x(p.position.x), z(p.position.z), 6, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#0d1b20';
      c.font = 'bold 11px monospace';
      c.textAlign = 'center';
      c.fillText(p.hp ? p.id : '+', x(p.position.x), z(p.position.z) + 4);
    }
    if (mark) {
      c.strokeStyle = '#ffeaaa';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x(mark.x), z(mark.z), 10, 0, Math.PI * 2);
      c.stroke();
    }
  }
  function tick(dt) {
    if (ended || link.blocked) return;
    updateLocal();
    tx += dt;
    pulseFx = Math.max(0, pulseFx - dt);
    if (mark && (markLeft -= dt) <= 0) mark = null;
    if (host) {
      t += dt;
      tickMission(dt);
      if (!ended) combat.update(dt, t);
      if (tx >= 0.05 && !ended) {
        link.frame(pack());
        tx %= 0.05;
      }
      refresh();
    } else {
      combat.animateRemote(dt);
      if (tx >= 0.05) report();
    }
    animate(dt);
  }
  function end(won) {
    if (ended) return;
    ended = true;
    refresh();
    link.over(won, pack());
  }
  function dispose() {
    ended = true;
    for (const p of members) remove(p);
    $('teamBars').replaceChildren();
    $('teamMarkers').replaceChildren();
    $('teamMark').onclick = null;
    for (const id of ['teamBars', 'teamMark', 'teamDown', 'teamAlert']) $(id).classList.add('hidden');
    document.body.classList.remove('in-team');
  }
  function summary() {
    return {
      wave,
      rest,
      exit,
      regroup,
      towers: [...towers],
      mark,
      me: meId,
      actors: members.map((p) => ({
        id: p.id,
        x: q(p.position.x),
        z: q(p.position.z),
        hp: q(p.hp),
        shield: q(p.shield),
        down: q(p.down),
        help: q(p.help),
        emp: q(p.emp),
        online: p.online,
        shots: p.shots,
        hits: p.hits,
        kills: p.kills,
        saves: p.saves,
        radio: p.radio,
      })),
    };
  }
  refresh();
  return {
    me,
    members,
    night,
    changed,
    action,
    pad,
    sync,
    hud,
    draw,
    tick,
    dispose,
    summary,
    get locked() {
      return ended || link.blocked || !me.alive;
    },
    get exit() {
      return exit;
    },
    get pulseFx() {
      return pulseFx;
    },
    waypoint() {
      return night && !exit
        ? combat.getEnemies().sort((a, b) => dist(a.position, own) - dist(b.position, own))[0]?.position
        : null;
    },
  };
};
