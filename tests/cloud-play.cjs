/* Two independent shipping clients, browser RTC unavailable. Timed network
   requests are real. Fixtures place enemies and players as in squad.cjs. */
'use strict';
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { createHarness } = require('./harness.cjs');
const { sandbox } = require('./cloud-db.cjs');
async function play() {
  const external = process.env.STATION_TEST_SITE;
  const db = external ? null : await sandbox();
  const base = external || db.url,
    request = external ? fetch : db.fetch;
  const metrics = { calls: 0, failures: 0, maxBody: 0, peak: 0, reordered: 0 };
  const pending = [0, 0],
    returned = [0, 0];
  let loss = 0;
  const net = (i) => async (input, init) => {
    if (!String(input).startsWith(base + '/api/squad')) return fetch(input, init);
    metrics.calls++;
    metrics.maxBody = Math.max(metrics.maxBody, init.body.length);
    const packet = JSON.parse(init.body);
    metrics.peak = Math.max(metrics.peak, ++pending[i]);
    // Hold back a subset on different sides of the commit point.
    if (!external && packet.n % 9 === 5) await delay(245);
    const out = await request(input, init);
    if (!external && packet.n % 11 === 8) await delay(205);
    --pending[i];
    if (packet.n < returned[i]) metrics.reordered++;
    returned[i] = Math.max(returned[i], packet.n || 0);
    if (i === 1 && loss) {
      loss--;
      metrics.failures++;
      throw new Error('Fixture lost the reply after the server committed');
    }
    return out;
  };
  const clients = [];
  const frame = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      clients.forEach((c) => c.frame(1, 1 / 30));
      await delay(10);
    }
  };
  const wait = async (label, f, advance = false) => {
    const start = Date.now();
    while (!f()) {
      if (Date.now() - start > (external ? 25000 : 8500))
        throw Error(
          'Timed out at ' +
            label +
            ' ' +
            clients
              .map((c) =>
                [
                  c.snap().state,
                  c.elements.get('teamStatus').textContent,
                  c.snap().team?.phase,
                  c.snap().team?.transport,
                ].join('/')
              )
              .join('; ')
        );
      if (advance) await frame();
      else await delay(18);
    }
  };
  try {
    for (let i = 0; i < 2; i++) {
      const c = await createHarness({
        location: new URL(base),
        cloud: true,
        fetch: net(i),
        touch: i === 1,
      });
      clients.push(c);
      await c.bootGame();
      c.click('teamOpen');
      c.elements.get('teamName').value = i ? '潮声' : '北岸';
      c.elements.get('relayOnly').checked = true;
    }
    const [host, peer] = clients;
    const h = host.context.__qa,
      g = peer.context.__qa;
    assert.equal(metrics.calls, 0);
    host.click('teamCreate');
    await wait('create', () => host.snap().team);
    const code = host.elements.get('roomCode').textContent.replace(' ', '');
    assert.equal(code.length, 8);
    peer.elements.get('teamCode').value = base + '/#join=' + code;
    peer.click('teamJoin');
    await wait('join', () => clients.every((c) => c.snap().team?.players.length === 2));
    assert(clients.every((c) => c.snap().team.transport === 'relay'));
    const launch = async () => {
      peer.click('teamStart');
      await wait('ready', () => host.snap().team.players[1].ready);
      host.click('teamStart');
      await wait('launch', () => clients.every((c) => c.snap().state === 'playing'));
      await frame(6);
    };
    await launch();
    host.click('pause');
    await wait('pause', () => peer.snap().team.paused);
    host.click('resume');
    await wait('resume', () => !peer.snap().team.paused);
    peer.down('KeyW');
    await frame(10);
    peer.up('KeyW');
    await wait('movement', () => h.squad.members[1].position.z < 29, true);
    if (!external) loss = 1;
    peer.click('teamMark');
    await wait('mark', () => clients.every((c) => c.snap().cooperation?.mark?.id === 2), true);
    peer.click('touchEMP');
    await wait('pulse', () => peer.snap().cooperation.actors[1].emp > 0, true);
    h.combat.clear();
    h.combat.spawnWave(1, ['assault']);
    const enemy = h.combat.getEnemies()[0];
    enemy.position.set(-1.6, 0, 20);
    enemy.spawnTime = 0;
    enemy.stun = 10;
    await frame(20);
    const chest = enemy.npc.getHitSpheres().find((z) => !z.critical).center;
    const dir = chest.clone().sub(g.playerPos);
    g.setAim(Math.atan2(-dir.x, -dir.z), Math.atan2(dir.y, Math.hypot(dir.x, dir.z)));
    peer.down('KeyJ');
    await wait('kill', () => clients.every((c) => c.snap().stats.kills > 0), true);
    peer.up('KeyJ');
    await frame(15);
    peer.click('touchReload');
    await wait('reload', () => h.squad.members[1].ammo[0] === 30 && peer.snap().ammo === 30, true);
    for (const [x, z] of [
      [-24, -2.4],
      [23, -12.5],
      [1, -27],
    ]) {
      h.setPosition(x, z);
      host.down('KeyE');
      await frame(88);
      host.up('KeyE');
      assert(h.combat.getEnemies().length > 0);
      h.combat.clear();
    }
    await wait('three towers', () => peer.snap().captured === 3, true);
    h.setPosition(0, 30);
    h.squad.members[1].position.set(-1.5, 1.68, 30);
    g.setPosition(-1.5, 30);
    await wait('win', () => clients.every((c) => c.snap().state === 'won'), true);
    for (const c of clients) assert.equal(c.snap().credits, 110);
    host.click('again');
    await wait('replay', () => clients.every((c) => c.snap().team?.phase === 'lobby'));
    host.click('mapNight');
    await wait('rules', () => peer.snap().team?.mode === 'night');
    await launch();
    for (let i = 1; i <= 4; i++) {
      await wait('wave ' + i, () => h.squad.summary().wave === i && g.squad.summary().wave === i, true);
      const targets = h.combat.getEnemies();
      assert(targets.length >= 4);
      for (const e of targets) {
        e.spawnTime = 0;
        const hit = e.npc.getHitSpheres()[0].center;
        h.combat.fire(
          hit.clone().add(new host.context.THREE.Vector3(0, 0, 0.5)),
          new host.context.THREE.Vector3(0, 0, -1),
          { damage: 600 }
        );
      }
      assert.equal(h.combat.getEnemies().length, 0);
    }
    await wait('night win', () => clients.every((c) => c.snap().state === 'won'), true);
    for (const c of clients) {
      assert.equal(c.snap().credits, 250);
      assert.equal(c.snap().stats.kills, 20);
      assert.equal(c.snap().errors.length, 0);
      assert.equal(c.consoleErrors.length, 0);
    }
    host.click('resultMenu');
    await wait('disband', () => clients.every((c) => !c.snap().team));
    if (!external) {
      assert.equal(metrics.failures, 1);
      assert(metrics.reordered > 0 && metrics.peak > 1 && metrics.peak <= 3);
    }
    console.log(
      JSON.stringify({
        passed: true,
        transport: external ? 'HTTPS/HTTP' : 'SQLite',
        verified:
          'relay-only, invite, two players, pause, move, marker, EMP, shoot, reload, two missions, rematch, 250 credits, disband',
        metrics,
      })
    );
  } finally {
    for (const c of clients) if (c.snap().team) c.click('teamBack');
    if (db) db.sqlite.close();
  }
}
play().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
