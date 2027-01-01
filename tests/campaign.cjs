/* End-to-end deterministic bot. Uses key and pointer events, never moves actors or edits HP. */
const assert = require('node:assert/strict');
const { createHarness } = require('./harness.cjs');
(async () => {
  const h = await createHarness();
  const { bootGame, frame, snap, assertState, elements, document, diffs, click, down, up, context } = h;
  await bootGame();
  const q = context.__qa,
    field = q.field;
  const steps = [],
    summaries = [];
  const debug = (...args) => {
    if (process.env.TRACE) console.error(...args);
  };
  const dt = 0.04;
  const tick = (n = 1) => frame(n, dt);
  const tap = (key) => {
    down(key);
    up(key);
  };
  const direction = (x, y, z) => {
    const s = snap(),
      dx = x - s.position.x,
      dz = z - s.position.z;
    const a = Math.atan2(-dx, -dz) - s.yaw;
    const pitch = Math.atan2(y - s.position.y, Math.hypot(dx, dz));
    document.dispatch('pointermove', {
      movementX: -Math.atan2(Math.sin(a), Math.cos(a)) / 0.0021,
      movementY: -(pitch - s.pitch) / 0.0021,
    });
  };
  const safe = (x, z) =>
    !q.collision(x, z) &&
    !q.friendlyNPCs.some((n) => Math.abs(n.spot.x - x) < 1 && Math.abs(n.spot.z - z) < 2.2);
  const route = (tx, tz) => {
    const { x, z } = snap().position,
      start = [Math.round(x), Math.round(z)];
    const queue = [start],
      parents = new Map([[String(start), null]]);
    for (let i = 0; i < queue.length; i++) {
      const [a, b] = queue[i];
      if (a === tx && b === tz) {
        const path = [];
        for (let n = queue[i]; parents.get(String(n)); n = parents.get(String(n))) path.unshift(n);
        return path;
      }
      for (const [dx, dz] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ]) {
        const n = [a + dx, b + dz];
        if (!parents.has(String(n)) && safe(...n) && safe(a + dx / 2, b + dz / 2)) {
          parents.set(String(n), queue[i]);
          queue.push(n);
        }
      }
    }
    throw Error('No path ' + tx + ',' + tz);
  };
  function walk(x, z) {
    const path = route(x, z);
    down('KeyW');
    for (const [a, b] of path) {
      let guard = 0;
      while (Math.hypot(snap().position.x - a, snap().position.z - b) > 0.11) {
        if (snap().state === 'won') {
          up('KeyW');
          return;
        }
        assertState('playing');
        direction(a, 1.68, b);
        tick();
        assert(++guard < 12, 'walk blocked at ' + [a, b]);
      }
    }
    up('KeyW');
    debug('reached', x, z, snap().hp, snap().shield, snap().mission.objective);
  }
  function interact(seconds) {
    down('KeyE');
    tick(Math.ceil(seconds / dt) + 2);
    up('KeyE');
  }
  function shootAt(p) {
    direction(p.x, p.y, p.z);
    tick();
    elements.get('view').dispatch('pointerdown');
    document.dispatch('pointerup');
    tick();
  }
  function stage(i) {
    const s = snap();
    assert.equal(s.mission.stage, i, JSON.stringify(s.mission));
    steps.push(s.mission.objective);
  }
  function record() {
    const s = snap();
    assertState('won');
    assert.equal(s.errors.length, 0);
    assert.equal(s.graphicsErrors.length, 0);
    assert(s.stats.hits <= s.stats.shots);
    assert.equal(q.profile.state.checkpoint, null);
    summaries.push([s.mission.title, s.hp, s.elapsed, s.stats]);
    debug('won', s.mission.title, s.hp, s.elapsed);
  }
  for (const o of [
    ...field.meds,
    ...field.logs,
    ...field.caches,
    ...field.barrels,
    field.wreck,
    field.escort.group,
  ]) {
    assert(q.world.nav.reachable(o.position, { x: 0, z: 30 }), 'inaccessible ' + JSON.stringify(o.position));
  }
  const normal = process.argv.includes('--normal');
  diffs[normal ? 0 : 1].dispatch('click');
  click('campaign');
  tick();
  stage(0);
  walk(-14, 21);
  interact(0.6);
  assert.equal(snap().logs, 1);
  walk(-19, 8);
  interact(1);
  stage(1);
  walk(-24, -3);
  interact(1.9);
  stage(2);
  walk(-16, -21);
  interact(1.2);
  stage(3);
  tap('KeyF');
  walk(0, 30);
  for (let i = 0; i < 350 && snap().state === 'playing'; i++) tick();
  debug('escort', field.escort.group.position);
  record();
  assert.equal(snap().credits, 150);
  click('afterLocker');
  elements.get('rows').children[1].onclick();
  assert.equal(snap().mod, 1);
  assert.equal(snap().credits, 30);
  click('closePanel');
  click('again');
  tick();
  stage(0);
  assert.equal(snap().shield, normal ? 95 : 125);
  tap('Digit3');
  tick(8);
  for (const [i, [x, z]] of [
    [-10, 21],
    [15, 19],
    [11, -17],
  ].entries()) {
    walk(x, z);
    const j = field.jammers[i];
    for (let t = 0; t < 4 && j.group.visible; t++) {
      shootAt(j.position);
      tick(15);
    }
    debug('jammer', i, j.hp);
    assert(!j.group.visible, 'jammer ' + i + ' blocked');
    assert.equal(snap().mission.mask, (1 << (i + 1)) - 1);
  }
  stage(1);
  walk(31, -14);
  interact(0.6);
  assert.equal(snap().logs, 3);
  walk(23, -8);
  interact(1.7);
  stage(2);
  tap('KeyF');
  // Move outside and verify the timer actually stops.
  walk(23, 0);
  const before = snap().mission.hold;
  tick(15);
  assert.equal(snap().mission.hold, before);
  walk(23, -7);
  const visible = (e) => {
    const origin = q.playerPos.clone(),
      target = e.npc.getHitSpheres()[0].center;
    const ray = new context.THREE.Raycaster(
      origin,
      target.clone().sub(origin).normalize(),
      0.06,
      target.distanceTo(origin)
    );
    return ray.intersectObjects(q.world.raycastMeshes, false).length === 0;
  };
  for (let t = 0; t < 800 && snap().mission.stage === 2; t++) {
    assertState('playing');
    if (t % 60 === 0) tap('KeyF');
    if (t % 16 === 0) {
      const e = q.combat
        .getEnemies()
        .filter((o) => o.active && o.spawnTime <= 0 && visible(o))
        .sort((a, b) => a.position.distanceTo(q.playerPos) - b.position.distanceTo(q.playerPos))[0];
      if (e) shootAt(e.npc.getHitSpheres()[0].center);
    }
    tick();
  }
  debug('defense', snap().hp, snap().shield, snap().stats);
  stage(3);
  walk(0, -27);
  interact(2.1);
  record();
  click('again');
  tick();
  stage(0);
  walk(-10, -33);
  interact(0.65);
  assert.equal(snap().logs, 7);
  walk(0, -27);
  interact(1.8);
  stage(1);
  tap('Digit3');
  tick(8);
  walk(2, -21);
  while (snap().mission.attack === 0 && snap().elapsed < 55) tick();
  assert(snap().mission.attack > 0);
  tap('KeyF');
  tick();
  assert(snap().mission.boss.stun > 0 && !snap().mission.attack);
  for (let i = 0; i < 35 && snap().mission.stage === 1; i++) {
    const boss = field.boss;
    const p = boss.group.localToWorld(new context.THREE.Vector3(0, -0.17, 1.38));
    shootAt(p);
    tick(15);
    debug('boss', i, boss.hp, snap().ammo);
  }
  stage(2);
  assert(snap().mission.remaining > 0);
  walk(0, 30);
  record();
  assert.equal(q.profile.state.completed, 7);
  assert.equal(q.profile.state.unlocked, 2);
  click('again');
  assertState('menu');
  assert.equal(snap().enemies, 0);
  assert.equal(h.consoleErrors.length, 0);
  console.log(
    JSON.stringify({
      passed: true,
      difficulty: snap().difficulty,
      test: 'Campaign via real movement, aiming, fire and interaction events in VM',
      steps,
      summaries,
      logs: snap().logs,
      credits: snap().credits,
    })
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
