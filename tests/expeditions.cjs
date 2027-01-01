/* Save isolation, edge cases and map switching. Uses test-only snapshots/fixtures for distance and damage. */
const assert = require('node:assert/strict');
const { createHarness } = require('./harness.cjs');
(async () => {
  const h = await createHarness();
  const { bootGame, frame, snap, assertState, elements, document, diffs, click, down, up, context, saved } =
    h;
  await bootGame();
  const q = context.__qa;
  const tick = (n = 1) => frame(n, 0.04);
  const interact = () => {
    down('KeyE');
    tick(36);
    up('KeyE');
  };
  const move = (o) => q.setPosition(o.position.x + 1, o.position.z);
  const tap = (k) => {
    down(k);
    up(k);
  };
  const raid = (i) => {
    click('raid');
    elements
      .get('rows')
      .children.at(i ? -1 : -2)
      .onclick();
    tick();
    assertState('playing');
  };
  const results = [];
  diffs[1].dispatch('click');
  click('campaign');
  tick();
  move(q.field.wreck);
  interact();
  const key = 'zero-tide-v5',
    cp = JSON.parse(saved.get(key)).checkpoint;
  assert.equal(cp.stage, 1);
  assert.equal(cp.difficulty, 'relaxed');
  const loaded = context.ZeroOps.profile();
  assert.equal(loaded.state.checkpoint.stage, 1);
  assert.equal(loaded.state.difficulty, 'relaxed');
  q.hurt(9999);
  assertState('lost');
  click('again');
  tick();
  assert.equal(snap().mission.stage, 1);
  assert.equal(snap().hp, 100);
  assert.equal(q.field.wreck.group.visible, false);
  // Each weapon has its own magazine. One shell still counts as one trigger pull.
  tap('Digit2');
  tick(9);
  tap('KeyJ');
  tick(20);
  assert.equal(snap().ammo, 6);
  assert.equal(snap().stats.shots, 1);
  assert(snap().stats.hits <= 1);
  tap('Digit1');
  tick(9);
  assert.equal(snap().ammo, 30);
  tap('Digit2');
  tick(9);
  assert.equal(snap().ammo, 6);
  tap('KeyR');
  tick(48);
  assert.equal(snap().ammo, 7);
  down('ArrowLeft');
  tick(10);
  up('ArrowLeft');
  assert(Math.abs(snap().yaw) > 0.05);
  tap('Digit3');
  tick(9);
  tap('KeyZ');
  tick(10);
  assert(!elements.get('optic').classList.contains('hidden'));
  tap('KeyZ');
  tick(10);
  assert(elements.get('optic').classList.contains('hidden'));
  const barrel = q.field.barrels[0];
  const origin = barrel.position.clone();
  origin.z += 3;
  const hit = q.combat.fire(origin, new context.THREE.Vector3(0, 0, -1));
  assert.equal(hit.device, 'barrel');
  assert.equal(barrel.group.visible, false);
  q.hurt(200);
  move(q.field.meds[0]);
  interact();
  assert.equal(snap().hp, 100);
  assert(!q.field.meds[0].group.visible);
  click('pause');
  click('exitMenu');
  assertState('menu');
  const port = q.world.colliders;
  for (const i of [1, 0, 1]) {
    raid(i);
    assert.equal(q.scene.userData.platform, !!i);
    assert.equal(q.world.colliders === port, !i);
    assert.equal(snap().mission.remaining, i ? 265 : 300);
    const order = q.field.caches.slice().sort((a, b) => a.type - b.type);
    for (const item of [...order, ...q.field.barrels, ...q.field.meds]) {
      assert(
        q.world.nav.reachable(item.position, { x: 0, z: 30 }),
        'unreachable ' + item.kind + JSON.stringify(item.position)
      );
    }
    for (const chest of order.slice(0, 4)) {
      move(chest);
      interact();
    }
    const before = snap().mission.cargo;
    assert.equal(snap().mission.bag.length, 4);
    move(order.at(-1));
    interact();
    const cargo = snap().mission.cargo;
    assert.equal(cargo - before, 120 * (i ? 1.5 : 1));
    assert.equal(snap().mission.bag.length, 4);
    const bank = snap().credits;
    if (!results.length) {
      q.hurt(9999);
      assertState('lost');
      assert.equal(snap().credits, bank);
      click('again');
      tick();
      assert.equal(snap().mission.bag.length, 0);
      move(q.field.caches[0]);
      interact();
    }
    const expected = snap().mission.cargo;
    q.setPosition(0, 31);
    tick(35);
    assertState('playing');
    assert(snap().mission.hold > 1);
    q.setPosition(0, 25);
    tick();
    assert.equal(snap().mission.hold, 0);
    assert.equal(snap().credits, bank);
    q.setPosition(0, 31);
    tick(101);
    assertState('won');
    assert.equal(snap().credits, bank + expected);
    tick(10);
    assert.equal(snap().credits, bank + expected);
    assert.deepEqual(JSON.parse(saved.get(key)).checkpoint, cp);
    results.push({ platform: !!i, expected, credits: snap().credits });
    click('resultMenu');
    tick();
    assertState('menu');
    assert.strictEqual(q.world.colliders, port);
    assert.equal(q.scene.userData.platform, false);
  }
  click('campaign');
  tick();
  assert.equal(snap().mission.stage, 1);
  click('pause');
  click('exitMenu');
  saved.set(key, '{"checkpoint":{"stage":22,"chapter":3},"credits":-2,"owned":999,"mod":20}');
  const bad = context.ZeroOps.profile();
  assert.equal(bad.state.checkpoint, null);
  assert.equal(bad.state.credits, 0);
  assert(!bad.equip(1));
  saved.set(key, 'bad json');
  assert.equal(context.ZeroOps.profile().state.unlocked, 0);
  context.localStorage.setItem = () => {
    throw Error('blocked storage');
  };
  const offline = context.ZeroOps.profile();
  assert.equal(offline.writable, false);
  offline.award('story', 0, 'normal', 12, 0);
  assert.equal(offline.state.unlocked, 1);
  assert.equal(h.consoleErrors.length, 0);
  assert.equal(snap().errors.length, 0);
  console.log(
    JSON.stringify({
      passed: true,
      test: 'Shipped game with test-only positions and damage fixtures',
      checks: [
        'checkpoint after death',
        'storage reload',
        'isolated shotgun ammo and pellet count',
        'keyboard aim',
        'explosive barrel',
        'medkit',
        'both maps reachable',
        'loot replacement',
        'no payout on death',
        'retry',
        'single payout',
        'preserves campaign',
        'map cleanup',
        'invalid and blocked storage',
      ],
      results,
    })
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
