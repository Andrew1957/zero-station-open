/* Exercise the Canvas2D fallback from the same HTML without creating a WebGL context. */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createHarness } = require('./harness.cjs');
(async () => {
  const h = await createHarness({ software: true });
  await h.bootGame();
  const { document, context, elements, frame, snap, click, assertState } = h;
  const q = context.__qa,
    renders = [];
  assert.equal(document.body.dataset.renderer, 'compatibility');
  const read = (name) => {
    const target = elements.get('view').nativeCanvas;
    const data = target.getContext('2d').getImageData(0, 0, target.width, target.height).data;
    const sampled = new Set();
    for (let i = 0; i < data.length; i += 632)
      sampled.add((data[i] << 16) + (data[i + 1] << 8) + data[i + 2]);
    assert(sampled.size > 90, 'blank scene ' + name);
    const hash = createHash('sha256').update(data).digest('hex');
    assert(!renders.some((r) => r.sha256 === hash), 'frame did not change');
    renders.push({ name, sha256: hash, sampledColors: sampled.size });
  };
  function checkPath(to) {
    const route = q.world.nav.trail(q.playerPos, to);
    assert(route.length > 1);
    assert(Math.hypot(route.at(-1).x - to.x, route.at(-1).z - to.z) < 2);
    for (let i = 1; i < route.length; i++) {
      const from = route[i - 1],
        dest = route[i];
      const dx = dest.x - from.x,
        dz = dest.z - from.z;
      assert(!dx || !dz);
      const length = Math.abs(dx + dz);
      for (let d = 0; d <= length; d += 0.25) {
        const x = from.x + (dx * d) / length,
          z = from.z + (dz * d) / length;
        assert(
          !q.world.colliders.some(
            (b) =>
              b.height >= 0.45 && x > b.minX - 0.4 && x < b.maxX + 0.4 && z > b.minZ - 0.4 && z < b.maxZ + 0.4
          ),
          'route through cover'
        );
      }
    }
  }
  frame(1, 0.04);
  read('port menu');
  click('campaign');
  frame(1, 0.04);
  assertState('playing');
  read('opening');
  for (const target of [q.field.wreck, ...q.world.relays, ...q.field.logs, ...q.field.caches])
    checkPath(target.position);
  click('pause');
  click('exitMenu');
  click('raid');
  elements.get('rows').children.at(-1).onclick();
  frame(1, 0.04);
  assertState('playing');
  read('night');
  for (const item of q.field.caches) checkPath(item.position);
  click('pause');
  click('exitMenu');
  const profile = q.profile.state;
  profile.completed = 3;
  profile.unlocked = 2;
  profile.checkpoint = {
    chapter: 2,
    stage: 2,
    mask: 0,
    difficulty: 'normal',
    elapsed: 36,
    kills: 3,
    shots: 12,
    hits: 9,
    relaxed: false,
  };
  click('campaign');
  q.setPosition(0, 30);
  frame(1, 0.04);
  assertState('won');
  read('final scene');
  assert.equal(snap().errors.length, 0);
  assert.equal(h.consoleErrors.length, 0);
  console.log(
    JSON.stringify({
      passed: true,
      test: 'Software renderer in Node with native Canvas2D at 640x360',
      checks: ['fallback context', 'nonblank changing scenes', 'map trails clear solid cover on both maps'],
      renders,
    })
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
