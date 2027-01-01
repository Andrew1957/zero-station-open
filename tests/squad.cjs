/* Two independently booted release archives, real room server and sockets.
   Precise positioning and damage are fixture-only, as in the campaign suite. */
'use strict';
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { WebSocket } = require('ws');
const { createHarness } = require('./harness.cjs');
const sockets = [];
class Client extends WebSocket {
  constructor(url) {
    super(url);
    sockets.push(this);
  }
}
async function run() {
  const { createStation } = await import('../scripts/serve.mjs');
  const server = createStation({ port: 0 });
  const base = await server.listen();
  const wait = async (label, match) => {
    for (let n = 0; n < 450; n++) {
      if (match()) return;
      await delay(10);
    }
    throw Error('Timed out waiting for ' + label);
  };
  const host = await createHarness({ location: new URL(base), WebSocket: Client });
  const peer = await createHarness({ location: new URL(base), WebSocket: Client, touch: true });
  const clients = [host, peer];
  let h, g;
  const frame = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      host.frame(1, 1 / 30);
      peer.frame(1, 1 / 30);
      await delay(9);
    }
  };
  const launch = async () => {
    peer.click('teamStart');
    await wait('ready', () => host.snap().team.players[1].ready);
    host.click('teamStart');
    await wait('start', () => clients.every((x) => x.snap().state === 'playing'));
    await frame(4);
  };
  const again = async () => {
    host.click('again');
    await wait('lobby', () =>
      clients.every((x) => x.snap().team?.phase === 'lobby' && x.snap().state === 'menu')
    );
    assert.equal(host.snap().cooperation, null);
    assert.equal(peer.elements.get('teamMarkers').children.length, 0);
  };
  try {
    for (const c of clients) await c.bootGame();
    h = host.context.__qa;
    g = peer.context.__qa;
    assert.equal(sockets.length, 0, 'single player makes no network connection');
    host.click('teamOpen');
    host.elements.get('teamName').value = '岸灯';
    host.click('teamCreate');
    await wait('created', () => host.snap().team);
    peer.click('teamOpen');
    peer.elements.get('teamName').value = '小舟';
    peer.elements.get('teamCode').value =
      base + '#join=' + host.elements.get('roomCode').textContent.replace(' ', '');
    peer.click('teamJoin');
    await wait('joined', () => peer.snap().team?.players.length === 2);
    await launch();
    assert.equal(host.snap().team.id, 1);
    assert.equal(peer.snap().team.id, 2);
    assert.equal(peer.snap().enemies, host.snap().enemies);
    assert(h.squad.members[1].view.npc.meshes.some((x) => x.isSkinnedMesh));
    host.click('pause');
    await wait('captain pause', () => peer.snap().team.paused);
    const t = host.snap().elapsed;
    await frame(3);
    assert.equal(host.snap().elapsed, t);
    host.click('resume');
    await wait('resume', () => !peer.snap().team.paused);
    peer.down('KeyW');
    await frame(9);
    peer.up('KeyW');
    await frame(3);
    assert(h.squad.members[1].position.z < 29);
    peer.click('teamMark');
    await frame(3);
    assert.equal(host.snap().cooperation.mark.id, 2);
    assert.equal(peer.snap().cooperation.mark.id, 2);
    peer.click('touchEMP');
    await frame(4);
    assert(h.squad.members[1].emp > 14 && peer.snap().cooperation.actors[1].emp > 14);
    // Remote movement, shots and ammunition are judged by the host.
    h.combat.clear();
    h.combat.spawnWave(1, ['assault']);
    const enemy = h.combat.getEnemies()[0];
    enemy.position.set(-1.6, 0, 21.3);
    enemy.spawnTime = 0;
    enemy.stun = 5;
    await frame(8);
    const chest = enemy.npc.getHitSpheres().find((z) => !z.critical).center;
    const direction = chest.clone().sub(g.playerPos);
    g.setAim(
      Math.atan2(-direction.x, -direction.z),
      Math.atan2(direction.y, Math.hypot(direction.x, direction.z))
    );
    peer.down('KeyJ');
    await frame(24);
    peer.up('KeyJ');
    await frame(5);
    assert.equal(host.snap().stats.kills, 1);
    assert.equal(peer.snap().stats.kills, 1);
    assert(h.squad.members[1].hits > 0);
    assert.equal(peer.snap().cooperation.actors[1].kills, 1);
    peer.click('touchReload');
    await frame(50);
    assert.equal(peer.snap().ammo, 30);
    assert.equal(h.squad.members[1].ammo[0], 30);
    const buddy = h.squad.members[1];
    h.setPosition(buddy.position.x + 1, buddy.position.z);
    buddy.takeHit(999, new host.context.THREE.Vector3(1, 0, 0));
    await frame(4);
    assert.equal(peer.snap().hp, 0);
    host.down('KeyE');
    await frame(65);
    host.up('KeyE');
    assert(peer.snap().hp > 0);
    assert.equal(host.snap().cooperation.actors[0].saves, 1);
    peer.down('KeyJ');
    peer.up('KeyJ');
    await frame(5);
    assert.equal(buddy.ammo[0], 29);
    // Cut the wire at the exact instant the client starts a reload. The
    // local animation alone must not create a cartridge after rejoining.
    const old = sockets.at(-1);
    const original = old.send.bind(old);
    old.send = (raw) => {
      if (JSON.parse(raw).pad?.reload) return old.terminate();
      return original(raw);
    };
    peer.click('touchReload');
    await wait('connection release', () => !host.snap().team.players[1].online);
    await wait(
      'reconnected',
      () => sockets.length >= 3 && peer.snap().team.online && host.snap().team.players[1].online
    );
    await frame(4);
    assert.equal(peer.snap().team.id, 2);
    assert.equal(peer.snap().cooperation.actors[1].kills, 1);
    assert(peer.snap().hp > 0);
    await frame(55);
    assert.equal(
      peer.snap().ammo,
      buddy.ammo[0],
      'recover authoritative magazines after interrupted reload'
    );
    peer.click('touchReload');
    await frame(55);
    assert.equal(buddy.ammo[0], 30);
    assert.equal(peer.snap().ammo, 30);
    // A forged displacement can't jump through the arena.
    const from = buddy.position.clone();
    g.setPosition(-33, -33);
    await frame(4);
    assert(buddy.position.distanceTo(from) < 2.5);
    assert(g.playerPos.distanceTo(buddy.position) < 0.5);
    // Real hold/decay, wave generation and extraction rules at the fixture sites.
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
    assert.equal(peer.snap().captured, 3);
    assert.equal(host.snap().captured, 3);
    h.setPosition(0, 30);
    await frame(12);
    assert.equal(host.snap().cooperation.regroup, 0, 'wait for every online member');
    buddy.position.set(-1.5, 1.68, 30);
    g.setPosition(-1.5, 30);
    await frame(94);
    for (const c of clients) {
      c.assertState('won');
      assert.equal(c.snap().credits, 110);
      assert.equal(
        c.context.__qa.profile.state.records.every((x) => !x),
        true
      );
    }
    await again();
    host.click('mapNight');
    await wait('night', () => peer.snap().team.mode === 'night');
    await launch();
    for (let i = 1; i <= 4; i++) {
      assert.equal(h.squad.summary().wave, i);
      assert.equal(g.squad.summary().wave, i);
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
      await frame(i === 4 ? 95 : 188);
    }
    for (const c of clients) {
      c.assertState('won');
      assert.equal(c.snap().credits, 250);
      assert.equal(c.snap().stats.kills, 20);
    }
    await again();
    await launch();
    for (const p of h.squad.members) {
      p.safe = 0;
      p.takeHit(999, new host.context.THREE.Vector3(1, 0, 0));
    }
    await frame(4);
    for (const c of clients) {
      c.assertState('lost');
      assert.equal(c.snap().credits, 250);
    }
    host.click('resultMenu');
    await wait('disband', () => clients.every((c) => !c.snap().team));
    for (const c of clients) {
      c.assertState('menu');
      assert(!c.context.__qa.squad);
      assert(c.context.__qa.friendlyNPCs.every((n) => n.actor.group.visible));
      assert.equal(c.snap().errors.length, 0);
      assert.equal(c.consoleErrors.length, 0);
    }
    host.click('start');
    await frame(3);
    assert.equal(host.snap().mission.mode, 'classic');
    assert.equal(host.snap().enemies, 4);
    assert.equal(h.scene.userData.platform, false);
    console.log(
      JSON.stringify({
        passed: true,
        test: 'Two VM clients over live loopback WebSockets. Fixture placement, no GPU',
        checks: [
          'no automatic networking',
          'invite + ready',
          'shared pause',
          'movement + marker',
          'EMP',
          'guest fire and reload',
          'downed ally and rescue',
          'reconnect retains player and stats',
          'reload interrupted by disconnection',
          'movement bounds',
          'three radio towers',
          'all-player extraction',
          'separate single-player record',
          'four night waves and reward',
          'rematch',
          'wipe and disband',
          'return to solo',
        ],
      })
    );
  } finally {
    for (const c of clients) if (c.snap().team) c.click('teamBack');
    for (const ws of sockets) ws.terminate();
    await server.stop();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
