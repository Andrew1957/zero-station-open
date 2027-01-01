/* Inject only save files and late clock values. Gameplay never exposes a write API. */
const assert = require('node:assert/strict');
const { createHarness } = require('./harness.cjs');
(async () => {
  const checkpoint = {
    chapter: 2,
    stage: 2,
    mask: 0,
    kills: 3,
    elapsed: 52,
    shots: 11,
    hits: 7,
    difficulty: 'normal',
  };
  const saved = new Map([['zero-tide-v5', JSON.stringify({ unlocked: 2, completed: 3, checkpoint })]]);
  const h = await createHarness({ saved });
  await h.bootGame();
  const { context, click, snap, assertState, frame, down, up, elements } = h;
  const q = context.__qa;
  click('campaign');
  frame(2);
  assert.equal(snap().mission.remaining, 55);
  assert.equal(snap().stats.kills, 3);
  assert(!q.collision(q.playerPos.x, q.playerPos.z));
  assert(!q.field.boss.group.visible);
  q.mission.update(0.01, 107.1, false);
  assertState('lost');
  assert.equal(snap().credits, 0);
  assert.match(elements.get('resultTitle').textContent, /错过/);
  click('again');
  frame(2);
  assert.equal(snap().mission.remaining, 55);
  click('pause');
  click('exitMenu');
  click('raid');
  elements.get('rows').children.at(-1).onclick();
  frame(4);
  q.setPosition(17, 20);
  down('KeyE');
  frame(80);
  up('KeyE');
  assert(snap().mission.cargo > 0);
  q.mission.update(0.04, 121, false);
  assertState('lost');
  assert.equal(snap().credits, 0);
  assert.equal(q.profile.state.checkpoint.stage, 2);
  click('resultMenu');
  click('campaign');
  frame(2);
  q.setPosition(0, 30);
  frame(4);
  assertState('won');
  assert(q.profile.state.completed === 7);
  assert(elements.get('result').classList.contains('epilogue'));
  const balance = snap().credits;
  frame(10);
  assert.equal(snap().credits, balance);
  click('again');
  assertState('menu');
  assert(q.field.root.visible);
  assert(q.world.root.visible);
  click('campaign');
  frame(2);
  assert.equal(snap().mission.chapter, 0);
  const original = JSON.stringify(q.profile.state.checkpoint);
  click('pause');
  click('exitMenu');
  click('chapters');
  elements.get('rows').children[1].onclick();
  click('closePanel');
  assert.equal(JSON.stringify(q.profile.state.checkpoint), original);
  assert.equal(snap().errors.length, 0);
  assert.equal(h.consoleErrors.length, 0);
  console.log(
    JSON.stringify({
      passed: true,
      test: 'Clock and checkpoint fixtures',
      checks: [
        'final checkpoint position',
        'timeout then new evacuation window',
        'raid timeout loses cargo',
        'cinematic and return to base',
        'no double payout',
        'replay after completion',
        'chapter selector cancel preserves progress',
      ],
    })
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
