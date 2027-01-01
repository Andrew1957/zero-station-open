/* Portable progress, save migrations and safe respawns in the packaged runtime. */
const assert = require('node:assert/strict');
const { createHarness } = require('./harness.cjs');
(async () => {
  const h = await createHarness();
  await h.bootGame();
  const { context, frame, click, elements, snap, saved, diffs } = h;
  const q = context.__qa,
    { profile } = q,
    ops = context.ZeroOps;
  const initial = profile.backup(),
    state = profile.state;
  const read = () => JSON.parse(profile.backup()).data;
  assert(ops.readBackup(initial));
  function award(mode, chapter, difficulty, score) {
    return profile.award(mode, chapter, difficulty, score, score);
  }
  for (const difficulty of ['relaxed', 'normal']) {
    for (const chapter of [0, 1]) {
      const amount = chapter ? 195 : 60;
      assert(award('raid', chapter, difficulty, amount).record);
      assert(!award('raid', chapter, difficulty, amount - 1).record);
      assert.equal(state.records[ops.recordSlot('raid', chapter, difficulty)], amount);
    }
  }
  assert(award('story', 0, 'normal', 63).record);
  assert(award('story', 0, 'normal', 39).record);
  assert(!award('story', 0, 'normal', 49).record);
  assert.equal(state.records[0], 39);
  const balance = state.credits;
  assert(profile.equip(3));
  assert(profile.equip(0));
  assert(profile.equip(3));
  assert.equal(balance - state.credits, 300);
  const transfer = profile.backup();
  assert(ops.readBackup(transfer));
  assert(profile.restore(initial));
  assert.equal(state.credits, 0);
  assert.equal(state.mod, 0);
  const invalid = [
    null,
    undefined,
    '',
    'not json',
    '{"format":"other"}',
    ' '.repeat(16385),
    transfer.slice(2),
  ];
  for (const change of [
    { credits: -50 },
    { credits: Infinity },
    { owned: 0 },
    { mod: 2 },
    { completed: 7 },
    { records: [] },
    { checkpoint: { chapter: 2, stage: 2 } },
    { extra: 'no' },
    { sensitivity: '1' },
    { difficulty: 'impossible' },
  ]) {
    const file = JSON.parse(transfer);
    Object.assign(file.data, change);
    invalid.push(JSON.stringify(file));
  }
  for (const text of invalid) {
    assert(!profile.restore(text));
    assert.equal(profile.backup(), initial);
  }
  // Exercise the actual file-selection, preview, cancel and confirm handlers.
  const input = elements.get('importFile'),
    rows = elements.get('rows');
  click('settings');
  rows.children[0].onclick();
  const inputFile = async (text, size = text.length) => {
    input.files = [{ size, text: async () => text }];
    await input.onchange();
  };
  await inputFile(transfer, 200000);
  assert.match(elements.get('panelText').textContent, /无效/);
  await inputFile(transfer);
  assert.equal(profile.backup(), initial);
  rows.children[0].onclick();
  assert.equal(profile.backup(), initial);
  await inputFile(transfer);
  rows.children[2].onclick();
  assert.equal(profile.backup(), transfer);
  assert.equal(ops.profile().backup(), transfer);
  click('closePanel');
  // Reload each valid objective. Never start inside a solid or within 12 m of a patrol.
  const spawns = [];
  for (const [chapter, last] of [3, 3, 2].entries())
    for (let stage = 0; stage <= last; stage++) {
      const data = read();
      data.unlocked = 2;
      data.completed = 3;
      data.difficulty = 'normal';
      data.checkpoint = {
        chapter,
        stage,
        mask: chapter === 1 ? (stage ? 7 : 5) : 0,
        difficulty: 'normal',
        relaxed: false,
        kills: 2,
        shots: 4,
        hits: 2,
        elapsed: 40,
      };
      const key = 'zero-tide-v5';
      saved.set(key, JSON.stringify(data));
      assert(profile.restore(ops.profile().backup()));
      click('campaign');
      frame(1);
      h.assertState('playing');
      const s = snap();
      assert.equal(s.mission.chapter, chapter);
      assert.equal(s.mission.stage, stage);
      assert.equal(s.stats.shots, 4);
      const pos = q.playerPos;
      assert(!q.collision(pos.x, pos.z), 'collision ' + JSON.stringify(s));
      assert(q.world.nav.reachable(pos, { x: 0, z: 30 }));
      for (const enemy of q.combat.getEnemies()) {
        assert(pos.distanceTo(enemy.position) >= 12, 'unsafe respawn');
        assert(q.world.nav.reachable(enemy.position, pos), 'unreachable patrol');
      }
      assert(ops.readBackup(profile.backup()));
      if (chapter === 1) assert.equal(q.field.jammers.filter((o) => o.group.visible).length, stage ? 0 : 1);
      if (chapter === 2) assert.equal(q.field.boss.group.visible, stage === 1);
      spawns.push({ chapter: chapter + 1, stage, patrols: s.enemies });
      click('pause');
      click('exitMenu');
      frame(1);
    }
  diffs[1].dispatch('click');
  click('campaign');
  click('pause');
  click('exitMenu');
  diffs[0].dispatch('click');
  click('campaign');
  q.setPosition(0, 30);
  frame(2);
  h.assertState('won');
  assert.equal(state.records[2], 0);
  assert(state.records[7] > 0);
  assert.equal(snap().errors.length, 0);
  assert.equal(h.consoleErrors.length, 0);
  console.log(
    JSON.stringify({
      passed: true,
      test: 'Portable save and checkpoint fixtures',
      spawns,
      checks: [
        'individual records per difficulty and area',
        'no duplicate purchase',
        'invalid backup isolation',
        'cancel and confirm import',
        'durable equipment',
        'all objective spawns',
        'saved jammer mask',
        'difficulty changes preserve record rules',
      ],
    })
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
