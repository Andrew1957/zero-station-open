/* Campaign, excursions and saved objectives. No clock advances outside play. */
window.createMission = function (T, world, field, combat, profile, h) {
  const { episodes, loot } = window.ZeroOps;
  const { state: save } = profile;
  const V = T.Vector3;
  const { boss, escort, perimeter } = field;
  const pos = escort.group.position;
  const landing = world.extraction.position;
  let mode = 'menu',
    chapter = 0,
    stage = 0,
    mask = 0,
    hold = 0,
    progress = 0,
    focus = null;
  let relaxed = false,
    pending = false,
    deadline = 0,
    extraction = 0,
    attack = null,
    pulseLeft = 0,
    panic = false;
  let bag = [],
    nextWave = 0,
    elapsed = 0,
    player,
    difficulty,
    recent = '',
    pulseDelay = 0;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const text = (message, seconds = 4) => {
    recent = message;
    h.toast(message, seconds);
  };
  const point = (position, label, color = 'lime') => ({ position, label, color });
  const relay = (i) => world.relays[i].position;
  const allLoot = () => field.caches.filter((o) => o.group.visible);
  const price = (i) => loot[i].value * (mode === 'raid' && chapter === 1 ? 1.5 : 1);
  const value = () => bag.reduce((n, i) => n + price(i), 0);
  const jammed = () => field.jammers.filter((o) => o.group.visible);
  const underFire = () => chapter === 2 && stage === 1 && mode === 'story';
  function title() {
    return mode === 'story'
      ? '0' + (chapter + 1) + ' / ' + episodes[chapter].name
      : mode === 'raid'
        ? chapter === 1
          ? '夜航 / 十九号平台'
          : '海雾 / 西港回收'
        : mode === 'classic'
          ? '三塔夺回'
          : '行动选择';
  }
  function objective() {
    if (mode === 'menu' || mode === 'classic') return '';
    if (mode === 'raid')
      return hold
        ? '坚守 H 点 · ' + Math.ceil(4 - hold) + 's'
        : bag.length
          ? '继续搜索或返回 H 撤离'
          : '搜寻蓝色物资箱';
    if (chapter === 0)
      return ['回收西港求救信标', '恢复 A 站备用电源', '找到通讯员林遥', '护送林遥到 H 撤离区'][stage];
    if (chapter === 1)
      return [
        '击毁干扰器 · ' + (3 - jammed().length) + '/3',
        '启动东堤 B 站',
        '留在 B 站绿圈内 · ' + Math.ceil(28 - hold) + 's',
        '上传航线到 C 站',
      ][stage];
    return ['切换 C 站追踪信号', '击毁「潮汐」截击机', '限时返回 H 撤离区'][stage];
  }
  function targets() {
    if (mode === 'raid') {
      const list = allLoot()
        .filter((o) => bag.length < 4 || o.type > Math.min(...bag))
        .map((o) => point(o.position, '箱', 'blue'))
        .sort((a, b) => dist(a.position, player) - dist(b.position, player));
      return bag.length ? [point(landing, 'H'), ...list] : list;
    }
    if (mode !== 'story') return [];
    if (chapter === 0) {
      if (stage === 0) return [point(field.wreck.position, '信标')];
      if (stage === 1) return [point(relay(0), 'A')];
      if (stage === 2) return [point(pos, '林遥')];
      return [point(landing, 'H'), point(pos, '林遥', 'blue')];
    }
    if (chapter === 1) {
      if (stage === 0) return jammed().map((o) => point(o.position, '击毁', 'red'));
      return [stage === 3 ? point(relay(2), 'C') : point(relay(1), 'B')];
    }
    return [
      stage === 0
        ? point(relay(2), 'C')
        : stage === 1
          ? point(boss.position, '潮汐', 'red')
          : point(landing, 'H'),
    ];
  }
  function checkpoint() {
    if (mode !== 'story') return;
    const { kills, shots, hits } = combat.stats;
    save.checkpoint = {
      chapter,
      stage,
      mask,
      difficulty,
      kills,
      shots,
      hits,
      elapsed: Math.round(elapsed),
      relaxed,
    };
    profile.save();
    pending = false;
  }
  function startBoss() {
    boss.group.visible = true;
    boss.max = difficulty === 'relaxed' ? 1140 : 1950;
    boss.hp = boss.max;
    boss.stun = 0;
    boss.flash = 0;
    boss.cooldown = 4;
    boss.fury = false;
    boss.age = 0;
    boss.position.set(0, 8, -8);
    boss.group.rotation.set(0, Math.PI, 0);
  }
  function configure() {
    if (mode !== 'story') return;
    if (chapter === 0) {
      field.wreck.group.visible = stage === 0;
      world.relays[0].setActive(stage >= 2);
    }
    if (chapter === 1) {
      world.relays[1].setActive(stage >= 2);
      perimeter.visible = stage === 2;
    }
    if (chapter === 2) {
      world.relays[2].setActive(stage >= 1);
      if (stage === 1) startBoss();
      if (stage === 2) deadline = elapsed + (difficulty === 'relaxed' ? 105 : 55);
    }
    if ((chapter === 0 && stage === 3) || (chapter === 2 && stage === 2)) {
      world.extraction.setActive(true);
      extraction = 0.01;
    }
  }
  function begin(spec, playerPos, level) {
    player = playerPos;
    difficulty = level;
    mode = spec.mode;
    chapter = spec.chapter || 0;
    const cp = spec.resume;
    // Changing to normal at the last objective must not create a normal speed record.
    relaxed = difficulty === 'relaxed' || !!cp?.relaxed;
    stage = cp?.stage || 0;
    mask = cp?.mask || 0;
    hold = progress = extraction = pulseLeft = pulseDelay = deadline = 0;
    focus = attack = null;
    pending = panic = false;
    bag = [];
    elapsed = cp?.elapsed || 0;
    recent = '';
    field.reset(mode, chapter, mask);
    // Patrols must spawn relative to this checkpoint, not the start of the chapter.
    if (cp) {
      const spawn = [
        [
          [0, 30],
          [-18, 9],
          [-24, -2],
          [-15, -21],
        ],
        [
          [0, 30],
          [15, 7],
          [23, -7],
          [23, -7],
        ],
        [
          [0, 30],
          [0, -26],
          [0, -26],
        ],
      ][chapter][stage];
      player.set(spawn[0], 1.68, spawn[1]);
    }
    combat.reset(difficulty);
    if (mode === 'classic') return;
    if (mode === 'raid') {
      deadline = (difficulty === 'relaxed' ? 300 : 155) - (chapter ? 35 : 0);
      nextWave = 32;
      const types = [0, 1, 2, 3, 0, 1, 2, 0];
      for (const o of field.caches) o.type = types.splice(Math.floor(Math.random() * types.length), 1)[0];
      combat.spawnWave(0, chapter ? ['marksman', 'guard', 'heavy', 'assault'] : ['marksman', 'guard']);
      text(
        chapter
          ? '十九号平台 · 物资价值提升 50%。装满四格后可替换较低价值物资，返回 H 撤离。'
          : '蓝色箱子里有物资。背包只能装四件，带回 H 才能结算。',
        6
      );
      return;
    }
    if (cp) {
      for (const name of ['kills', 'shots', 'hits']) combat.stats[name] = cp[name];
    }
    configure();
    if (chapter === 1 && stage === 2) combat.spawnWave(0, ['guard', 'assault', 'assault']);
    if (chapter === 2 && stage === 2) combat.spawnWave(1, ['marksman', 'assault']);
    text(cp ? '从检查点继续 · ' + objective() : episodes[chapter].intro, 7);
    checkpoint();
  }
  function advance(message, roster) {
    stage++;
    progress = 0;
    focus = null;
    pending = true;
    h.refill();
    h.sound('relay');
    configure();
    if (roster) combat.spawnWave(stage, roster);
    text(message, 5.6);
  }
  function escortHome(dt) {
    const d = dist(pos, player),
      home = dist(pos, landing);
    let velocity = 0;
    if (home > 3.35 && (d > 2.25 || dist(player, landing) < 4)) {
      const goal = dist(player, landing) < 4 ? landing : player;
      const node = world.nav.step(pos, goal);
      const x = node.x - pos.x,
        z = node.z - pos.z;
      const angle = Math.atan2(x, z),
        length = Math.hypot(x, z);
      velocity = Math.min(length / dt, d > 7 ? 6.8 : 4.8);
      const nx = pos.x + Math.sin(angle) * velocity * dt,
        nz = pos.z + Math.cos(angle) * velocity * dt;
      if (!h.collision(nx, nz)) {
        pos.set(nx, 0, nz);
      } else if (!h.collision(nx, pos.z)) pos.x = nx;
      else if (!h.collision(pos.x, nz)) pos.z = nz;
      const delta = angle - escort.group.rotation.y;
      escort.group.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * Math.min(1, dt * 8);
    }
    escort.update(dt, { speed: velocity, friendly: true });
    if (dist(player, landing) < 3.6) {
      if (home < 4.7) h.finish(true);
      else h.prompt('等待林遥 · ' + Math.ceil(home) + ' m', 0, false);
    }
  }
  function intercept(dt) {
    boss.age += dt;
    const t = boss.age,
      p = boss.position;
    boss.flash = Math.max(0, boss.flash - dt);
    boss.stun = Math.max(0, boss.stun - dt);
    const active = boss.stun <= 0;
    if (active) {
      p.x = Math.sin(t * 0.24) * 10;
      p.z = -10 + Math.sin(t * 0.36) * 4;
    }
    p.y = active ? 8.7 + Math.cos(t * 0.88) * 1.1 : 7.1;
    boss.group.rotation.set(
      Math.min(0.54, Math.atan2(p.y - player.y, dist(p, player))),
      Math.atan2(player.x - p.x, player.z - p.z),
      Math.cos(t * 0.77) * 0.09,
      'YXZ'
    );
    if (!active) return;
    if (!boss.fury && boss.hp <= boss.max * 0.48) {
      boss.fury = true;
      combat.spawnWave(2, ['assault', 'marksman']);
      text('潮汐进入过载 · 闪避红圈，击中橙色核心可造成双倍伤害。');
    }
    if (!attack) {
      boss.cooldown -= dt;
      if (boss.cooldown <= 0) {
        attack = { position: player.clone(), left: boss.fury ? 1.58 : 2.1 };
        attack.duration = attack.left;
        h.sound('warning');
      }
    }
    if (attack) {
      attack.left -= dt;
      field.aim(attack.position, Math.max(0, attack.left / attack.duration));
      if (attack.left <= 0) {
        const blast = attack.position;
        blast.y = 0.32;
        h.effect('explosion', blast);
        h.sound('blast');
        h.explode(blast);
        if (dist(player, blast) < 3.9) h.hurt(boss.fury ? 51 : 39);
        attack = null;
        field.aim(null);
        boss.cooldown = boss.fury ? 1.5 : 2.5;
      }
    }
  }
  function hit(origin, dir, nearest, damage) {
    if (mode === 'classic') return;
    const impact = field.cast(origin, dir, nearest);
    if (!impact) return;
    const { obj, point, critical } = impact;
    const dealt = Math.round(damage * (critical ? 2 : 1));
    obj.hp = (obj.hp || 0) - dealt;
    if (obj === boss) boss.flash = 0.095;
    h.effect('spark', point, 0xffb663);
    const dead = obj.hp <= 0;
    if (dead) {
      obj.group.visible = false;
      h.effect('explosion', point);
      h.sound('blast');
      h.explode(point);
      if (obj === boss) {
        field.aim(null);
        attack = null;
        combat.stats.kills++;
        advance('白鹭号已脱险！救援机正在降落，立即撤离。', ['marksman', 'assault']);
      } else if (obj.kind === 'jammer') {
        mask |= 1 << field.jammers.indexOf(obj);
        pending = true;
        if (!jammed().length) advance('干扰已清除。前往东堤 B 站，启动引航发射机。', ['assault', 'marksman']);
        else {
          combat.spawnWave(0, ['assault']);
          text('干扰器已摧毁 · 剩余 ' + jammed().length + ' 台');
        }
      } else {
        combat.pulse(obj.position, 7, 170);
        if (dist(player, obj.position) < 5.5) h.hurt(38);
      }
    }
    return { hit: true, point, critical, kill: dead, damage: dealt, device: obj.kind };
  }
  function pulse() {
    if (pulseDelay > 0) return;
    pulseDelay = save.mod === 2 ? 10 : 18;
    pulseLeft = 1;
    field.shock.position.set(player.x, 0.15, player.z);
    combat.pulse(player, 18, 22, 4);
    if (underFire() && dist(player, boss.position) <= 18) {
      boss.stun = 4;
      attack = null;
      boss.cooldown = 2;
      field.aim(null);
    } else if (underFire()) text('目标超出脉冲范围 · 靠近至 18 米以内', 2);
    h.sound('pulse');
    h.effect('spark', player.clone().add(new V(0, -1, 0)), 0x76f4ff);
  }
  function interact(dt, held) {
    let action = null;
    function offer(id, at, label, seconds, done, radius = 3.35) {
      if (dist(player, at) > radius || action) return;
      action = { id, label, seconds, done };
    }
    if (mode === 'story') {
      if (chapter === 0) {
        if (stage === 0)
          offer('find', field.wreck.position, '读取求救信标', 1, () =>
            advance('「我是林遥，在西边仓库外。A 站断电了，能帮我把灯打开吗？」', ['assault', 'guard'])
          );
        if (stage === 1)
          offer('power', relay(0), '恢复备用电源', 1.8, () =>
            advance('电源恢复。林遥正在西仓外等你。', ['guard', 'assault'])
          );
        if (stage === 2)
          offer('rescue', pos, '接应林遥', 1.1, () =>
            advance('「我跟着你走。把船票收好，我们得让 47 个人回家。」', ['assault', 'marksman'])
          );
      } else if (chapter === 1) {
        if (stage === 1)
          offer('transmit', relay(1), '启动引航发射机', 1.6, () =>
            advance('发射机就绪。留在绿圈内守住信号，离开会暂停传输。', ['guard', 'assault', 'assault'])
          );
        if (stage === 3)
          offer('send', relay(2), '向白鹭号上传航线', 2, () => {
            world.relays[2].setActive(true);
            h.finish(true);
          });
      } else if (stage === 0)
        offer('lure', relay(2), '接管追踪信号', 1.7, () =>
          advance('抬头！瞄准橙色核心。红圈出现后立即离开，近距离脉冲可打断攻击。')
        );
      const log = field.logs[chapter];
      if (log.group.visible)
        offer(
          'log',
          log.position,
          '拾取航海档案',
          0.54,
          () => {
            log.group.visible = false;
            save.logs |= 1 << chapter;
            profile.save();
            h.sound('relay');
            text(episodes[chapter].message, 7);
          },
          2.65
        );
    }
    if (mode === 'raid') {
      for (const obj of allLoot()) {
        const data = loot[obj.type];
        if (bag.length === 4 && Math.min(...bag) >= obj.type) continue;
        offer(
          obj,
          obj.position,
          (bag.length === 4 ? '替换最低价值物资 · ' : '搜索 · ') + data.name + ' +' + price(obj.type),
          1.25,
          () => {
            const swap = bag.length === 4;
            if (swap) bag.splice(bag.indexOf(Math.min(...bag)), 1);
            bag.push(obj.type);
            obj.group.visible = false;
            if (!extraction) {
              extraction = 0.01;
              world.extraction.setActive(true);
            }
            text('已装入' + data.name + ' · 背包 ' + bag.length + '/4 · 携带 ' + value() + ' 点', 3);
            combat.spawnWave(bag.length, bag.length >= 3 ? ['heavy', 'assault'] : ['assault', 'guard']);
            h.sound('relay');
          },
          2.8
        );
      }
    }
    for (const med of field.meds)
      if (med.group.visible)
        offer(
          med,
          med.position,
          '使用医疗箱 · 恢复生命与护盾',
          0.65,
          () => {
            med.group.visible = false;
            h.refill(true);
            h.sound('relay');
            text('已恢复全部生命、护盾和弹匣');
          },
          2.35
        );
    if (!action) {
      progress = 0;
      focus = null;
      return;
    }
    if (action.id !== focus) {
      progress = 0;
      focus = action.id;
    }
    progress = Math.max(0, progress + (held ? dt / action.seconds : -dt * 0.46));
    h.prompt(action.label, progress, true);
    if (progress >= 1) {
      progress = 0;
      focus = null;
      action.done();
    }
  }
  function update(dt, seconds, held) {
    elapsed = seconds;
    pulseDelay = Math.max(0, pulseDelay - dt);
    pulseLeft = Math.max(0, pulseLeft - dt);
    if (extraction) extraction += dt;
    if (mode === 'classic') return;
    h.prompt(null);
    if (deadline && seconds >= deadline) {
      h.finish(false, 'timeout');
      return;
    }
    if (mode === 'raid') {
      if (seconds >= nextWave) {
        nextWave += chapter ? 23 : 32;
        combat.spawnWave(2, [chapter ? 'heavy' : 'guard', 'marksman']);
        text(chapter ? '探照灯发现了你，重装巡逻队已出动。' : '海雾加重，巡逻队正在接近。');
      }
      if (bag.length && dist(player, landing) < 3.6) {
        if (!hold) {
          h.sound('relay');
          text('已呼叫救援机 · 留在绿圈内，离开会重新计时。', 3);
        }
        hold = Math.min(4, hold + dt);
        h.prompt('正在撤离 · ' + Math.ceil(4 - hold) + 's', hold / 4, false);
        if (hold >= 4) h.finish(true);
        return;
      }
      if (hold) {
        hold = 0;
        text('撤离中止 · 返回 H 点重新接应', 2.5);
      }
    } else if (chapter === 0) {
      if (stage === 3) escortHome(dt);
      else escort.update(dt, { speed: 0, friendly: true });
    } else if (chapter === 1 && stage === 2) {
      if (dist(player, relay(1)) < 8) {
        const prev = hold;
        hold = Math.min(28, hold + dt);
        h.prompt('加密传输 · ' + Math.floor((hold / 28) * 100) + '%', hold / 28, false);
        if (prev < 12 && hold >= 12) {
          text('重装兵逼近。瞄准头部或使用脉冲。');
          combat.spawnWave(2, ['heavy', 'assault']);
        }
        if (hold >= 28) advance('数据校验通过！赶到北岸 C 站上传航线。', ['marksman', 'guard']);
      } else h.prompt('返回 B 站绿圈 · 传输已暂停', hold / 28, false);
    } else if (underFire()) intercept(dt);
    if (!h.playing()) return;
    if (deadline && !panic && deadline - seconds <= 20) {
      panic = true;
      h.sound('warning');
      text('撤离窗口即将关闭，快回 H 点！');
    }
    if (chapter === 2 && stage === 2 && dist(player, landing) < 3.6) {
      h.finish(true);
      return;
    }
    interact(dt, held);
    if (pending && h.playing()) checkpoint();
  }
  function snapshot() {
    return {
      mode,
      chapter,
      stage,
      mask,
      hold,
      relaxed,
      title: title(),
      objective: objective(),
      remaining: deadline ? Math.ceil(deadline - elapsed) : null,
      cargo: value(),
      bag: bag.slice(),
      recent,
      pulseDelay,
      attack: attack?.left || 0,
      boss: underFire() ? { hp: boss.hp, max: boss.max, stun: boss.stun } : null,
    };
  }
  return {
    begin,
    hit,
    pulse,
    update,
    targets,
    snapshot,
    menu() {
      mode = 'menu';
      deadline = extraction = pulseLeft = 0;
      field.reset('menu');
    },
    render(time, menu) {
      field.animate(time, menu, extraction, pulseLeft);
    },
  };
};
