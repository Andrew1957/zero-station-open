/* Zero Station: animated human patrols, cover-aware projectiles and bone-based hits. */
window.createCombat = function createCombat(THREE, scene, world, hooks) {
  'use strict';
  hooks = hooks || {};
  const V = THREE.Vector3;
  const enemies = [],
    bolts = [];
  const stats = { shots: 0, hits: 0, kills: 0 };
  const raycaster = new THREE.Raycaster();
  const ray = new THREE.Ray();
  const sphere = new THREE.Sphere();
  const tmp = new V(),
    tmp2 = new V(),
    hitPoint = new V();
  const up = new V(0, 1, 0);
  let difficulty = 'normal',
    nextId = 1,
    elapsed = 0;
  const mats = {
    light: new THREE.MeshBasicMaterial({ color: 0xffd38e }),
    bolt: new THREE.MeshBasicMaterial({ color: 0xffa568, transparent: true, opacity: 0.85 }),
    hpBack: new THREE.MeshBasicMaterial({
      color: 0x0b1819,
      transparent: true,
      opacity: 0.8,
      depthTest: true,
    }),
    hp: new THREE.MeshBasicMaterial({ color: 0xffb561, depthTest: true }),
    spawn: new THREE.MeshBasicMaterial({
      color: 0xffa45b,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  };
  const geo = {
    spawnRing: new THREE.RingGeometry(0.52, 0.56, 24),
    plane: new THREE.PlaneGeometry(1, 1),
    bolt: new THREE.CylinderGeometry(0.022, 0.022, 0.48, 5),
    glow: new THREE.SphereGeometry(0.04, 6, 4),
  };
  function emit(name, ...args) {
    if (typeof hooks[name] === 'function') hooks[name](...args);
  }
  function player() {
    return hooks.getPlayer ? hooks.getPlayer() : null;
  }
  function participants() {
    return hooks.getTeam?.()?.filter((p) => p.alive) || [player()].filter(Boolean);
  }
  function collides(x, z, radius, floor = 0) {
    const b = world.bounds;
    if (x < b.minX + radius || x > b.maxX - radius || z < b.minZ + radius || z > b.maxZ - radius)
      return true;
    for (const c of world.colliders || []) {
      if ((c.height || 3) < floor) continue;
      const cx = Math.max(c.minX, Math.min(c.maxX, x));
      const cz = Math.max(c.minZ, Math.min(c.maxZ, z));
      if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < radius * radius) return true;
    }
    return false;
  }
  function coverDistance(origin, dir, range) {
    raycaster.set(origin, dir);
    raycaster.near = 0.06;
    raycaster.far = range;
    const hits = raycaster.intersectObjects(world.raycastMeshes || [], false);
    return hits.length ? hits[0].distance : range;
  }
  function clearSight(a, b) {
    tmp.subVectors(b, a);
    const distance = tmp.length();
    return distance < 0.01 || coverDistance(a, tmp.divideScalar(distance), distance) >= distance - 0.35;
  }
  function makeEnemy(type, pos, active) {
    const npc = window.createHumanNPC(THREE, {
      type,
      friendly: false,
      label: false,
      phase: Math.random(),
      height: type === 'guard' ? 1.84 : 1.79,
    });
    const group = npc.group;
    group.position.copy(pos);
    group.position.y = 0;
    scene.add(group);
    const bar = new THREE.Group();
    bar.position.y = 2.06;
    const back = new THREE.Mesh(geo.plane, mats.hpBack);
    back.scale.set(0.65, 0.065, 1);
    const fill = new THREE.Mesh(geo.plane, mats.hp);
    fill.scale.set(0.59, 0.032, 1);
    fill.position.z = 0.005;
    bar.add(back, fill);
    group.add(bar);
    bar.visible = false;
    const ring = new THREE.Mesh(geo.spawnRing, mats.spawn);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.035, pos.z);
    scene.add(ring);
    const health = { guard: 108, assault: 80, heavy: 195, marksman: 72 }[type];
    if (type === 'heavy' || type === 'marksman') {
      const heavy = type === 'heavy';
      npc.parts.band.material.color.setHex(heavy ? 0xffaa29 : 0xff364b);
      for (const mesh of npc.meshes)
        for (const mat of [mesh.material].flat())
          mat.color.multiply(new THREE.Color(heavy ? '#a8a9c7' : '#ffbf9e'));
      if (heavy) group.scale.set(1.22, 1.08, 1.22);
      else {
        const warning = new THREE.Mesh(geo.glow, mats.light);
        warning.scale.setScalar(3);
        warning.position.set(-0.08, 1.42, 0.35);
        group.add(warning);
        npc.warning = warning;
        warning.visible = false;
      }
    }
    const e = {
      id: nextId++,
      type,
      npc,
      group,
      position: group.position,
      alive: true,
      health,
      maxHealth: health,
      active: !!active,
      wake: active ? 20 : 0,
      phase: Math.random() * Math.PI * 2,
      cooldown: active ? 2 + Math.random() * 2 : 2.5,
      charge: 0,
      radius: 0.33,
      bodyY: 1.22,
      spawnTime: active ? 0.85 : 0.12,
      spawnRing: ring,
      flash: 0,
      deadTime: 0,
      shotPending: false,
      bar,
      fill,
      side: Math.random() < 0.5 ? -1 : 1,
      stun: 0,
      moveSpeed: { guard: 1.65, assault: 2.55, heavy: 1.32, marksman: 1.9 }[type],
      home: pos.clone(),
      patrolTarget: pos.clone(),
      patrolTimer: Math.random() * 2 + 1,
    };
    npc.update(0, { speed: 0, aim: active ? 1 : 0 });
    enemies.push(e);
    return e;
  }
  function spawnPosition(index, type) {
    const party = participants();
    const p = party[index % party.length] || player();
    const pp = (p && p.position) || new V(0, 1.65, 30);
    const candidates = (world.spawnPoints || []).map((v) => v.clone());
    const b = world.bounds;
    for (let i = 0; i < 16; i++) {
      const angle = ((i + index * 0.57) * Math.PI) / 8;
      candidates.push(new V(Math.sin(angle) * 30, 0, Math.cos(angle) * 29 - 2));
    }
    candidates.sort((a, b) => {
      const score = (v) => {
        const d = v.distanceTo(pp);
        let crowd = 0;
        for (const e of enemies) if (e.alive && e.position.distanceTo(v) < 4) crowd += 20;
        return d < 14 ? -1000 + d : -Math.abs(d - 25) - crowd + Math.sin(v.x * 3 + v.z + index) * 4;
      };
      return score(b) - score(a);
    });
    for (const v of candidates) {
      v.x = THREE.MathUtils.clamp(v.x, b.minX + 2, b.maxX - 2);
      v.z = THREE.MathUtils.clamp(v.z, b.minZ + 2, b.maxZ - 2);
      if (
        v.distanceTo(pp) >= 12 &&
        party.every((other) => other.position.distanceTo(v) >= 10) &&
        !collides(v.x, v.z, 0.9, 0) &&
        (!world.nav || world.nav.reachable(v, pp))
      )
        return v;
    }
    // Map normally supplies clear spawn points. Skip a wave slot if none is safe.
    return null;
  }
  function shoot(e, target) {
    const start = e.npc.getMuzzleWorldPosition(new V());
    const direction = target.clone().sub(start).normalize();
    start.addScaledVector(direction, 0.045);
    if (!clearSight(start, target)) return;
    makeBolt(
      start,
      direction.multiplyScalar(e.type === 'marksman' ? 40 : e.type === 'assault' ? 17 : 20),
      { assault: 8, guard: 10, marksman: 26, heavy: 16 }[e.type] * (difficulty === 'relaxed' ? 0.58 : 1),
      nextId++
    );
    e.shotPending = true;
    e.shots = (e.shots || 0) + 1;
    emit('sound', 'enemyFire');
  }
  function makeBolt(start, velocity, damage, id) {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(geo.bolt, mats.bolt);
    mesh.add(body);
    const core = new THREE.Mesh(geo.glow, mats.light);
    mesh.add(core);
    mesh.position.copy(start);
    mesh.quaternion.setFromUnitVectors(up, velocity.clone().normalize());
    scene.add(mesh);
    const bolt = {
      id,
      mesh,
      position: mesh.position,
      velocity,
      life: 4,
      damage,
    };
    bolts.push(bolt);
    return bolt;
  }
  function moveEnemy(e, dx, dz, dt) {
    const p = e.position,
      floor = 0,
      r = 0.34;
    const mx = dx * dt,
      mz = dz * dt;
    if (!collides(p.x + mx, p.z + mz, r, floor)) {
      p.x += mx;
      p.z += mz;
      return true;
    }
    if (!collides(p.x + mx, p.z, r, floor)) {
      p.x += mx;
      return true;
    }
    if (!collides(p.x, p.z + mz, r, floor)) {
      p.z += mz;
      return true;
    }
    // Stable sideways slide prevents agents repeatedly pushing the same wall.
    for (const sign of [e.side, -e.side]) {
      const tx = -mz * sign,
        tz = mx * sign;
      if (!collides(p.x + tx, p.z + tz, r, floor)) {
        p.x += tx;
        p.z += tz;
        e.side = sign;
        return true;
      }
    }
    return false;
  }
  function removeEnemy(e) {
    scene.remove(e.group);
    if (e.spawnRing) scene.remove(e.spawnRing);
    e.npc.dispose();
  }
  function kill(e, position) {
    e.alive = false;
    e.health = 0;
    e.deadTime = 2.4;
    e.charge = 0;
    e.bar.visible = false;
    stats.kills++;
    emit('effect', 'spark', position.clone(), 0xa7a893);
    emit('sound', 'enemyDown');
    emit('killed', { type: e.type, position: position.clone() });
  }
  function fire(origin, direction, opts = {}) {
    if (!opts.extraPellet) stats.shots++;
    const range = opts.range || 90,
      damage = opts.damage || 28;
    const dir = direction.clone().normalize();
    let nearest = coverDistance(origin, dir, range),
      victim = null,
      critical = false;
    ray.set(origin, dir);
    for (const e of enemies) {
      if (!e.alive || e.spawnTime > 0) continue;
      for (const zone of e.npc.getHitSpheres()) {
        sphere.center.copy(zone.center);
        sphere.radius = zone.radius;
        const intersection = ray.intersectSphere(sphere, hitPoint);
        if (!intersection) continue;
        const distance = origin.distanceTo(intersection);
        if (distance > nearest) continue;
        nearest = distance;
        victim = e;
        critical = !!zone.critical;
      }
    }
    const fieldHit = hooks.fieldHit?.(origin, dir, nearest, damage);
    if (fieldHit) {
      if (!opts.counted) stats.hits++;
      emit('hit', fieldHit);
      return fieldHit;
    }
    const point = origin.clone().addScaledVector(dir, nearest);
    if (victim) {
      if (!opts.counted) stats.hits++;
      const dealt = Math.round(damage * (critical ? 1.9 : victim.type === 'heavy' ? 0.65 : 1));
      victim.health = Math.max(0, victim.health - dealt);
      victim.flash = 0.12;
      victim.active = true;
      victim.wake = 30;
      // Nearby patrols react to weapon noise without waking the entire map.
      for (const e of enemies)
        if (e.alive && e.position.distanceTo(victim.position) < 13) {
          e.active = true;
          e.wake = 20;
        }
      emit('effect', 'spark', point.clone(), critical ? 0xffe2a0 : 0xffa05b);
      const dead = victim.health <= 0;
      if (dead) kill(victim, point);
      emit('hit', {
        position: point.clone(),
        damage: dealt,
        kill: dead,
        critical,
        armored: victim.type === 'heavy',
      });
      return { hit: true, point, kill: dead, critical, damage: dealt };
    }
    if (nearest < range) emit('effect', 'spark', point.clone(), 0xbedbd7);
    return { hit: false, point, kill: false, critical: false };
  }
  function update(dt, time) {
    elapsed = time === undefined ? elapsed + dt : time;
    const party = participants();
    if (!party.length) return;
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (!e.alive) {
        e.deadTime -= dt;
        e.npc.update(dt, { dead: true });
        if (e.deadTime <= 0) {
          removeEnemy(e);
          enemies.splice(i, 1);
        }
        continue;
      }
      if (e.spawnTime > 0) {
        e.spawnTime -= dt;
        e.npc.update(dt, { speed: 0, aim: e.active ? 1 : 0 });
        if (e.spawnRing) e.spawnRing.scale.setScalar(1 + Math.sin(Math.max(0, e.spawnTime) * 5) * 0.18);
        if (e.spawnTime <= 0 && e.spawnRing) {
          scene.remove(e.spawnRing);
          e.spawnRing = null;
        }
        continue;
      }
      e.flash = Math.max(0, e.flash - dt);
      const p = party.reduce((best, next) =>
        e.position.distanceToSquared(best.position) <= e.position.distanceToSquared(next.position)
          ? best
          : next
      );
      if (e.targetId !== p.id) {
        e.sightDelay = 0;
        e.targetId = p.id;
      }
      const pp = p.position;
      const dx = pp.x - e.position.x,
        dz = pp.z - e.position.z,
        dist = Math.hypot(dx, dz);
      const eye = e.position.clone();
      eye.y += 1.6;
      const sniper = e.type === 'marksman';
      if (e.npc.warning) e.npc.warning.visible = e.charge > 0;
      if (e.stun > 0) {
        e.stun -= dt;
        e.npc.update(dt, { speed: 0, aim: 0, hit: 0.06 });
        continue;
      }
      e.sightDelay = (e.sightDelay || 0) - dt;
      if (e.sightDelay <= 0) {
        e.hasSight = dist < (sniper ? 60 : 33) && clearSight(eye, pp);
        e.sightDelay = 0.11;
      }
      const canSee = e.hasSight;
      if ((dist < (sniper ? 43 : 18) && canSee) || e.charge > 0) {
        e.active = true;
        e.wake = 16;
      }
      if (e.wake > 0) e.wake -= dt;
      if (e.wake <= 0 && dist > 30) e.active = false;
      const oldX = e.position.x,
        oldZ = e.position.z;
      let targetYaw = e.group.rotation.y;
      if (e.active && p.alive !== false) {
        targetYaw = Math.atan2(dx, dz);
        const preferred = sniper ? 29 : e.type === 'heavy' ? 6 : e.type === 'assault' ? 8 : 11;
        const toward = dist > preferred ? 1 : dist < 4.5 ? -0.5 : 0;
        const strafe = (e.type === 'assault' ? 0.26 : 0.12) * Math.sin(elapsed * 0.55 + e.phase);
        const inv = 1 / Math.max(0.1, dist);
        if (!canSee && world.nav && dist > 2) {
          const node = world.nav.step(e.position, pp);
          const ax = node.x - e.position.x,
            az = node.z - e.position.z,
            len = Math.max(0.01, Math.hypot(ax, az));
          targetYaw = Math.atan2(ax, az);
          moveEnemy(e, (ax / len) * e.moveSpeed, (az / len) * e.moveSpeed, dt);
        } else if (!sniper || !e.charge) {
          const flank = e.type === 'assault' && dist > 9 ? 0.42 * e.side : strafe;
          moveEnemy(
            e,
            (dx * toward - dz * flank) * inv * e.moveSpeed,
            (dz * toward + dx * flank) * inv * e.moveSpeed,
            dt
          );
        }
        e.cooldown -= dt;
        if (e.charge > 0) {
          e.charge -= dt;
          if (e.charge <= 0) {
            if (canSee) shoot(e, pp);
            e.cooldown = (difficulty === 'relaxed' ? 3.8 : 2.5) + Math.random() * 1.7;
          }
        } else if (e.cooldown <= 0 && canSee && dist < (sniper ? 52 : 29)) {
          e.charge = sniper ? 1.65 : difficulty === 'relaxed' ? 0.85 : 0.6;
          e.cooldown = 1;
        }
      } else {
        e.patrolTimer -= dt;
        if (e.patrolTimer <= 0) {
          const a = e.phase + elapsed * 0.27;
          e.patrolTarget.set(e.home.x + Math.sin(a) * 3.4, 0, e.home.z + Math.cos(a) * 3.4);
          e.patrolTimer = 4.5 + Math.random() * 2;
        }
        const x = e.patrolTarget.x - e.position.x,
          z = e.patrolTarget.z - e.position.z,
          d = Math.hypot(x, z);
        if (d > 0.25) {
          targetYaw = Math.atan2(x, z);
          moveEnemy(e, (x / d) * 1.05, (z / d) * 1.05, dt);
        }
      }
      e.group.rotation.y +=
        Math.atan2(Math.sin(targetYaw - e.group.rotation.y), Math.cos(targetYaw - e.group.rotation.y)) *
        Math.min(1, dt * 5);
      const speed = Math.hypot(e.position.x - oldX, e.position.z - oldZ) / Math.max(0.001, dt);
      e.npc.update(dt, { speed, aim: e.active ? 1 : 0.08, hit: e.flash, shot: e.shotPending });
      e.shotPending = false;
      e.bar.visible = (e.health < e.maxHealth || e.charge > 0) && dist < 23;
      e.bar.lookAt(player()?.position || pp);
      const ratio = Math.max(0, e.health / e.maxHealth);
      e.fill.scale.x = 0.59 * ratio;
      e.fill.position.x = -0.295 * (1 - ratio);
    }

    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.life -= dt;
      const step = b.velocity.length() * dt;
      const dir = tmp2.copy(b.velocity).normalize();
      let collided = coverDistance(b.position, dir, step + 0.05) < step;
      let first = null,
        nearest = Infinity;
      for (const p of party) {
        if (collided || p.alive === false) continue;
        const pp = p.position;
        const t = THREE.MathUtils.clamp(pp.clone().sub(b.position).dot(dir), 0, step);
        const point = b.position.clone().addScaledVector(dir, t);
        // Vertical capsules, with the closest player absorbing a crossing shot.
        const y = THREE.MathUtils.clamp(point.y, pp.y - 0.75, pp.y + 0.12);
        if (t < nearest && Math.hypot(point.x - pp.x, point.z - pp.z, point.y - y) < 0.43) {
          first = p;
          nearest = t;
        }
      }
      if (first) {
        if (first.takeHit) first.takeHit(b.damage, b.velocity);
        else emit('hurt', b.damage, b.velocity);
        collided = true;
      }
      b.position.addScaledVector(b.velocity, dt);
      if (collided || b.life <= 0) {
        if (collided) emit('effect', 'spark', b.position.clone(), 0xffa36d);
        scene.remove(b.mesh);
        bolts.splice(i, 1);
      }
    }
  }
  function clear() {
    enemies.forEach(removeEnemy);
    enemies.length = 0;
    bolts.forEach((b) => scene.remove(b.mesh));
    bolts.length = 0;
  }
  function reset(mode = 'normal') {
    clear();
    difficulty = mode;
    stats.shots = 0;
    stats.hits = 0;
    stats.kills = 0;
    elapsed = 0;
    for (let i = 0; i < 4; i++) {
      const type = i % 2 ? 'guard' : 'assault';
      const pos = spawnPosition(i, type);
      if (pos) makeEnemy(type, pos, false);
    }
  }
  function spawnWave(index = 0, roster) {
    const count = Math.min(
      roster?.length ?? (index === 0 ? 3 : 4),
      13 - enemies.filter((e) => e.alive).length
    );
    for (let i = 0; i < count; i++) {
      const type = roster?.[i] || ((i + index) % 3 === 0 ? 'guard' : 'assault');
      const pos = spawnPosition(index * 4 + i, type);
      if (pos) makeEnemy(type, pos, true);
    }
    emit('sound', 'alarm');
  }
  function pulse(center, radius, damage, stun = 0) {
    for (const e of enemies) {
      if (!e.alive || e.position.distanceTo(center) > radius) continue;
      const chest = e.position.clone();
      chest.y += 1.2;
      if (!stun && !clearSight(center, chest)) continue;
      e.health = Math.max(0, e.health - damage);
      e.flash = 0.12;
      e.charge = 0;
      e.stun = stun;
      e.active = true;
      e.wake = 20;
      if (!e.health) kill(e, chest);
    }
    if (stun)
      for (let i = bolts.length - 1; i >= 0; i--)
        if (bolts[i].position.distanceTo(center) <= radius) {
          scene.remove(bolts[i].mesh);
          bolts.splice(i, 1);
        }
  }
  // One authoritative simulation. Replicas animate poses and effects only.
  const quant = (v) => Math.round(v * 100) / 100;
  function pack() {
    return {
      enemies: enemies.map((e) => [
        e.id,
        e.type,
        quant(e.position.x),
        quant(e.position.z),
        quant(e.group.rotation.y),
        e.health,
        quant(e.spawnTime),
        +e.active,
        +(e.charge > 0),
        +(e.stun > 0),
        e.shots || 0,
      ]),
      bolts: bolts.map((b) => [
        b.id,
        ...b.position.toArray().map(quant),
        ...b.velocity.toArray().map(quant),
      ]),
      stats: [stats.shots, stats.hits, stats.kills],
    };
  }
  function sync(packet) {
    if (
      !packet ||
      !Array.isArray(packet.enemies) ||
      !Array.isArray(packet.bolts) ||
      packet.enemies.length > 96 ||
      packet.bolts.length > 128
    )
      return;
    const keep = new Set();
    for (const row of packet.enemies) {
      if (
        !Array.isArray(row) ||
        row.length !== 11 ||
        !['guard', 'heavy', 'marksman', 'assault'].includes(row[1]) ||
        !row.every((v, i) => i === 1 || Number.isFinite(v))
      )
        continue;
      const [id, type, x, z, yaw, hp, spawn, active, charging, stunned, shots] = row;
      let e = enemies.find((e) => e.id === id && e.type === type);
      if (!e) {
        e = makeEnemy(type, new V(x, 0, z), active);
        e.id = id;
        e.group.rotation.y = yaw;
        e.shots = shots;
      }
      keep.add(e);
      if (e.health > hp) {
        e.flash = 0.12;
        emit('effect', 'spark', new V(x, 1.2, z), 0xffa05b);
        if (hp <= 0) emit('sound', 'enemyDown');
      }
      if (shots > e.shots) {
        e.shotPending = true;
        emit('sound', 'enemyFire');
      }
      e.shots = shots;
      e.goal = { x, z, yaw };
      e.health = hp;
      e.alive = hp > 0;
      e.active = !!active;
      e.spawnTime = spawn;
      e.charge = charging;
      e.stun = stunned;
      if (e.spawnRing && spawn <= 0) {
        scene.remove(e.spawnRing);
        e.spawnRing = null;
      }
    }
    for (let i = enemies.length - 1; i >= 0; i--) {
      if (!keep.has(enemies[i])) {
        removeEnemy(enemies[i]);
        enemies.splice(i, 1);
      }
    }
    const shots = new Set();
    for (const row of packet.bolts) {
      if (!Array.isArray(row) || row.length !== 7 || !row.every(Number.isFinite)) continue;
      const [id, x, y, z, vx, vy, vz] = row;
      const b = bolts.find((b) => b.id === id) || makeBolt(new V(x, y, z), new V(vx, vy, vz), 0, id);
      b.position.set(x, y, z);
      shots.add(b);
    }
    for (let i = bolts.length - 1; i >= 0; i--)
      if (!shots.has(bolts[i])) {
        scene.remove(bolts[i].mesh);
        bolts.splice(i, 1);
      }
    if (
      Array.isArray(packet.stats) &&
      packet.stats.length === 3 &&
      packet.stats.every(Number.isSafeInteger)
    )
      [stats.shots, stats.hits, stats.kills] = packet.stats;
  }
  function animateRemote(dt) {
    const pp = player().position;
    for (const e of enemies) {
      if (!e.goal) continue;
      const { x, z, yaw } = e.goal;
      const t = 1 - Math.exp(-dt * 24);
      const speed = Math.min(5, (Math.hypot(e.position.x - x, e.position.z - z) * t) / dt);
      const delta = yaw - e.group.rotation.y;
      e.group.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * t;
      e.position.x += (x - e.position.x) * t;
      e.position.z += (z - e.position.z) * t;
      e.flash = Math.max(0, e.flash - dt);
      e.npc.update(dt, {
        speed,
        dead: !e.alive,
        aim: e.active && !e.stun ? 1 : 0,
        hit: e.stun ? 0.06 : e.flash,
        shot: e.shotPending,
      });
      e.shotPending = false;
      if (e.npc.warning) e.npc.warning.visible = !!e.charge && e.alive;
      e.bar.visible =
        e.alive && (e.health < e.maxHealth || e.charge > 0) && e.position.distanceTo(pp) < 23;
      e.bar.lookAt(pp);
      e.fill.scale.x = (0.59 * e.health) / e.maxHealth;
      e.fill.position.x = -0.295 * (1 - e.health / e.maxHealth);
    }
    for (const b of bolts) b.position.addScaledVector(b.velocity, dt);
  }
  return {
    pack,
    sync,
    animateRemote,
    reset,
    spawnWave,
    pulse,
    update,
    fire,
    clear,
    getEnemies: () => enemies.filter((e) => e.alive),
    stats,
  };
};
