/* ZERO STATION · original game orchestration, controls, weapon, sound and HUD. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isTouch = navigator.maxTouchPoints > 0 || new URLSearchParams(location.search).has('touch');
  if (isTouch) {
    document.body.classList.add('touch');
    $('menuTip').textContent = '左手移动 · 右手瞄准与开火 · 横屏体验更好';
  }
  if (location.protocol === 'file:') $('download').classList.add('hidden');
  const errors = [];
  window.addEventListener('error', (e) => {
    errors.push(String(e.message));
  });
  const friendlyNPCs = [];
  const { weapons, episodes } = window.ZeroOps;
  const profile = window.ZeroOps.profile(),
    prefs = profile.state;
  let ending,
    endingTime = 0,
    endingActive = false;
  let field,
    mission,
    terminal,
    link,
    squad,
    spec = { mode: 'classic' },
    slot = 0,
    magazines = [];
  let muzzleTime = 0,
    indicator = 0,
    threatAngle = 0,
    drift = 0,
    batchSavings = 0;
  let swapping = 0,
    stepAt = 0,
    blastLight,
    flashTime = 0;
  const gunData = () => weapons[slot];
  const reloadTime = () => gunData().reload * (!squad && prefs.mod === 3 ? 0.65 : 1);
  const missionMarkers = [];
  function soundtrack() {
    const rainy = spec.mode === 'raid' ? spec.chapter === 0 : spec.mode === 'story' && spec.chapter === 1;
    const active = !muted && !document.hidden && (state === 'playing' || endingActive);
    audio.weather?.set(active ? (rainy ? 'squall' : 'harbor') : null);
    const track = $('score');
    if (!track.play) return;
    track.volume = endingActive ? 0.65 : 0.42;
    if (muted || prefs.scoreMuted || (state !== 'playing' && !endingActive) || document.hidden)
      track.pause();
    else track.play().catch(() => {});
  }
  function applySettings() {
    if (quality !== prefs.quality) {
      quality = prefs.quality;
      forceDraw = true;
      applyQuality();
    }
    document.body.classList.toggle('reduced', prefs.reduced);
    soundtrack();
  }
  function explode(position) {
    flashTime = 0.26;
    blastLight.position.copy(position);
    blastLight.position.y += 1;
    shake = Math.max(shake, 0.042);
    flashAlpha = 0.14;
  }
  function refill(full = false) {
    hp = full ? 100 : Math.min(100, hp + 32);
    shield = full ? maxShield : Math.min(maxShield, shield + 42);
    magazines = weapons.map((g) => g.size);
    ammo = magazines[slot];
    reloadLeft = 0;
  }
  function prompt(label, percent, interactive) {
    $('prompt').classList.toggle('hidden', !label);
    captureIndex = interactive ? 0 : -1;
    if (!label) return;
    $('promptText').textContent = (interactive ? '按住' + (isTouch ? '互动' : ' E ') : '') + label;
    $('prompt').querySelector('kbd').textContent = interactive ? (isTouch ? '◎' : 'E') : '◷';
    ui.captureFill.style.width = clamp(percent, 0, 1) * 100 + '%';
  }
  function switchWeapon(index) {
    if (state !== 'playing' || slot === index || swapping > 0) return;
    magazines[slot] = ammo;
    slot = index;
    ammo = magazines[index];
    swapping = 0.28;
    reloadLeft = ads = muzzleTime = 0;
    input.ads = false;
    shotLeft = Math.max(shotLeft, 0.26);
    weaponModel.select(slot);
    tone(490, 0.09, 'triangle', 0.055, 105);
    updateHUD();
  }
  let state = 'loading',
    difficulty = prefs.difficulty,
    quality = 'auto',
    muted = false;
  try {
    muted = localStorage.getItem('zero-muted') === '1';
  } catch (_) {}
  let canvas = $('view'),
    softwareMode = false;
  let renderer,
    scene,
    camera,
    world,
    combat,
    weaponScene,
    weaponCamera,
    gun,
    muzzle,
    muzzleLight,
    weaponModel,
    graphics;
  let width = innerWidth,
    height = innerHeight,
    time = 0,
    elapsed = 0,
    lastFrame = performance.now();
  let yaw = 0,
    pitch = 0,
    ads = 0,
    kick = 0,
    shake = 0,
    damageAlpha = 0,
    flashAlpha = 0;
  let hp = 100,
    shield = 60,
    maxShield = 60,
    lastHurt = -100,
    ammo = 30,
    reloadLeft = 0,
    shotLeft = 0;
  let dashLeft = 0,
    dashCooldown = 0,
    captured = 0,
    captureIndex = -1;
  let hudAt = 0,
    toastUntil = 0,
    markerFlash = 0,
    movingAmount = 0,
    capture = [0, 0, 0];
  let frameAverage = 0.016,
    adapted = false,
    dragLook = null,
    touchLook = null,
    helpReturn = 'menu';
  let playerPos, dashDirection, cameraForward, scratch, shotOrigin, shotDirection;
  let idleDraw = 0,
    forceDraw = true;
  const keys = Object.create(null),
    input = { fire: false, ads: false, interact: false, joyX: 0, joyY: 0 };
  const particles = [],
    tracers = [],
    markers = [];
  const audio = { ctx: null, master: null, noise: null };
  const ui = {
    health: $('health'),
    healthFill: $('healthFill'),
    shieldLabel: $('shieldLabel'),
    shieldFill: $('shieldFill'),
    ammo: $('ammo'),
    timer: $('timer'),
    kills: $('kills'),
    weaponStatus: $('weaponStatus'),
    captureFill: $('captureFill'),
  };
  const compassNames = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const timeLabel = (seconds) =>
    `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

  function setMuted(value) {
    muted = value;
    soundtrack();
    $('menuSound').textContent = $('pauseSound').textContent = '声音 ' + (muted ? '关' : '开');
    if (audio.master) audio.master.gain.setTargetAtTime(muted ? 0 : 0.62, audio.ctx.currentTime, 0.05);
    try {
      localStorage.setItem('zero-muted', muted ? '1' : '0');
    } catch (_) {}
  }
  function unlockAudio() {
    try {
      if (!audio.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const ctx = (audio.ctx = new AC());
        audio.master = ctx.createGain();
        audio.master.gain.value = muted ? 0 : 0.62;
        audio.master.connect(ctx.destination);
        audio.weather = window.createSoundscape(ctx, audio.master, window.ZERO_ASSETS.audio);
        audio.noise = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
        const a = audio.noise.getChannelData(0);
        for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / a.length);
      }
      if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
    } catch (_) {}
  }
  function tone(frequency, duration, type = 'sine', volume = 0.1, endFrequency = frequency, delay = 0) {
    if (!audio.ctx || muted || audio.ctx.state !== 'running') return;
    const ctx = audio.ctx,
      now = ctx.currentTime + delay;
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + duration);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audio.master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }
  function sound(kind) {
    if (!audio.ctx || muted) return;
    if (kind === 'shoot') {
      tone([160, 108, 134][slot], [0.115, 0.34, 0.25][slot], 'triangle', slot ? 0.23 : 0.15, 40);
      tone(slot === 2 ? 1300 : 730, 0.046, 'sawtooth', 0.026, 190);
      if (slot) tone(85, 0.26, 'triangle', 0.095, 30, 0.061);
      const n = audio.ctx.createBufferSource(),
        f = audio.ctx.createBiquadFilter(),
        g = audio.ctx.createGain();
      n.buffer = audio.noise;
      f.type = 'highpass';
      f.frequency.value = [650, 270, 890][slot];
      g.gain.value = slot ? 0.18 : 0.105;
      n.connect(f);
      f.connect(g);
      g.connect(audio.master);
      n.start();
      n.stop(audio.ctx.currentTime + (slot ? 0.19 : 0.08));
    } else if (kind === 'hit') {
      tone(920, 0.05, 'triangle', 0.06, 420);
    } else if (kind === 'kill' || kind === 'explosion') {
      tone(90, 0.2, 'sawtooth', 0.09, 30);
      tone(1250, 0.08, 'sine', 0.06, 550);
    } else if (kind === 'hurt') tone(130, 0.16, 'triangle', 0.13, 50);
    else if (kind === 'reload') {
      tone(370, 0.06, 'square', 0.035, 130);
      tone(530, 0.05, 'square', 0.025, 270, 0.7);
    } else if (kind === 'dash') tone(420, 0.16, 'sine', 0.065, 70);
    else if (kind === 'relay' || kind === 'win') {
      [392, 523, 659, 784].forEach((n, i) => tone(n, 0.38, 'sine', 0.085, n, i * 0.12));
    } else if (kind === 'enemyShoot' || kind === 'enemy_shoot' || kind === 'enemyFire')
      tone(230, 0.1, 'triangle', 0.022, 90);
    else if (kind === 'blast') {
      tone(110, 0.74, 'sawtooth', 0.15, 23);
      tone(55, 0.45, 'sine', 0.2, 28);
    } else if (kind === 'warning' || kind === 'alarm') {
      tone(640, 0.16, 'triangle', 0.09, 360);
      tone(640, 0.17, 'triangle', 0.07, 330, 0.25);
    } else if (kind === 'pulse') {
      tone(1140, 0.61, 'sine', 0.16, 44);
      tone(56, 0.52, 'triangle', 0.15, 180);
    } else if (kind === 'step') {
      tone(104, 0.095, 'triangle', 0.047, 49);
      tone(490, 0.04, 'sawtooth', 0.006, 190);
    } else if (kind === 'empty') tone(110, 0.04, 'square', 0.025, 85);
    else if (kind === 'spawn') tone(330, 0.2, 'sine', 0.025, 480);
  }

  function toast(message, seconds = 3) {
    $('toast').textContent = message;
    $('toast').classList.add('visible');
    toastUntil = elapsed + seconds;
  }
  function updateObjective() {
    $('objective').textContent =
      captured === 3
        ? '返回绿色撤离区'
        : captured
          ? '恢复剩余 ' + (3 - captured) + ' 座信号塔'
          : '夺回三座信号塔';
    world.relays.forEach((r, i) => {
      const done = capture[i] >= 1;
      $('relay' + i).classList.toggle('active', done);
      $('relay' + i).querySelector('b').textContent = done ? '在线' : '离线';
    });
  }
  function createWeapon() {
    if (typeof window.createDetailedWeapon !== 'function') throw new Error('Weapon asset unavailable');
    weaponModel = window.createDetailedWeapon(THREE, {
      aspect: width / height,
      environment: graphics?.environment || scene.environment,
      surfaces: world.surfaceKit,
    });
    weaponScene = weaponModel.scene;
    weaponCamera = weaponModel.camera;
    gun = weaponModel.gun;
    muzzle = weaponModel.muzzle;
    muzzleLight = weaponModel.muzzleLight;
    weaponScene.environment = graphics?.environment || scene.environment || null;
    weaponScene.environmentIntensity = 0.85;
  }

  function clearEffects() {
    for (const p of particles) {
      scene.remove(p.mesh);
      p.mesh.material.dispose();
    }
    particles.length = 0;
    for (const t of tracers) {
      scene.remove(t.mesh);
      t.mesh.geometry.dispose();
      t.mesh.material.dispose();
    }
    tracers.length = 0;
  }
  let particleGeo;
  function effect(kind, position, color = 0xffb66b) {
    if (!scene || !position) return;
    const count = kind === 'explosion' ? 15 : kind === 'spawn' ? 4 : 6;
    for (let i = 0; i < count && particles.length < 110; i++) {
      const mesh = new THREE.Mesh(
        particleGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false })
      );
      mesh.position.copy(position);
      const scale = kind === 'explosion' ? 0.11 : 0.048;
      mesh.scale.setScalar(scale * (0.6 + Math.random()));
      scene.add(mesh);
      const speed = kind === 'explosion' ? 4 : 2;
      particles.push({
        mesh,
        velocity: vec(
          (Math.random() - 0.5) * speed,
          Math.random() * speed + 0.3,
          (Math.random() - 0.5) * speed
        ),
        life: kind === 'explosion' ? 0.7 : 0.35,
        max: kind === 'explosion' ? 0.7 : 0.35,
      });
    }
  }
  function tracer(from, to) {
    const delta = to.clone().sub(from),
      length = delta.length();
    if (length < 0.1) return;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, length, 4),
      new THREE.MeshBasicMaterial({ color: 0xe5ffb0, transparent: true, opacity: 0.6, depthWrite: false })
    );
    mesh.position.copy(from).addScaledVector(delta, 0.5);
    mesh.quaternion.setFromUnitVectors(vec(0, 1, 0), delta.normalize());
    scene.add(mesh);
    tracers.push({ mesh, life: 0.055 });
  }
  function updateEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.velocity.y -= 7 * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.mesh.rotation.x += dt * 5;
      p.mesh.material.opacity = Math.max(0, p.life / p.max);
      if (p.life <= 0) {
        scene.remove(p.mesh);
        p.mesh.material.dispose();
        particles.splice(i, 1);
      }
    }
    for (let i = tracers.length - 1; i >= 0; i--) {
      const t = tracers[i];
      t.life -= dt;
      t.mesh.material.opacity = Math.max(0, t.life / 0.055) * 0.6;
      if (t.life <= 0) {
        scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        t.mesh.material.dispose();
        tracers.splice(i, 1);
      }
    }
  }
  function confirmHit(hit) {
    markerFlash = hit.kill ? 0.52 : 0.22;
    $('hitmarker').style.color = hit.kill ? '#ffbc7d' : hit.critical ? '#fff09c' : '#d2f59b';
    $('confirmHit').textContent =
      (hit.device
        ? hit.kill
          ? '摧毁'
          : '命中'
        : hit.kill
          ? hit.critical
            ? '爆头击倒'
            : '击倒'
          : hit.critical
            ? '头部'
            : hit.armored
              ? '护甲'
              : '命中') +
      '  ' +
      hit.damage;
    sound(hit.kill ? 'kill' : 'hit');
  }
  function hurt(amount, velocity) {
    if (state !== 'playing' || dashLeft > 0) return;
    if (difficulty === 'relaxed') amount *= 0.6;
    const absorbed = Math.min(shield, amount);
    shield -= absorbed;
    hp = Math.max(0, hp - (amount - absorbed));
    lastHurt = elapsed;
    indicator = velocity ? 0.95 : 0;
    if (velocity) threatAngle = Math.atan2(-velocity.x, velocity.z);
    damageAlpha = 0.65;
    shake = 0.055;
    sound('hurt');
    if (hp <= 0) finish(false);
  }
  function createFriendlyNPCs() {
    if (!window.createHumanNPC) return;
    const spots = world.npcSpots || [
      { x: -2.6, z: 24.8, yaw: 0.12, name: '值守队员' },
      { x: 3.2, z: 23.2, yaw: 2.6, name: '巡逻队员' },
    ];
    for (let i = 0; i < Math.min(2, spots.length); i++) {
      const spot = spots[i],
        actor = window.createHumanNPC(THREE, {
          type: i ? 'assault' : 'guard',
          friendly: true,
          name: spot.name,
          phase: i * 0.37,
        });
      actor.group.position.set(spot.x, spot.y || 0, spot.z);
      actor.group.rotation.y = spot.yaw || 0;
      actor.group.userData.dynamicNPC = true;
      scene.add(actor.group);
      friendlyNPCs.push({ actor, spot, index: i });
    }
  }
  function updateFriendlyNPCs(dt, now) {
    for (const item of friendlyNPCs) {
      const { actor, spot, index } = item;
      let speed = 0;
      if (index === 1) {
        const phase = now * 0.55,
          travel = Math.sin(phase) * 1.25;
        const nextZ = spot.z + travel;
        if (!playerPos || Math.hypot(actor.group.position.x - playerPos.x, nextZ - playerPos.z) > 1) {
          actor.group.position.z = nextZ;
          speed = Math.abs(Math.cos(phase)) * 0.6875;
          actor.group.rotation.y = Math.cos(phase) >= 0 ? 0 : Math.PI;
        }
      } else if (state === 'playing' && playerPos) {
        const dx = playerPos.x - actor.group.position.x,
          dz = playerPos.z - actor.group.position.z;
        if (Math.hypot(dx, dz) < 10) {
          const desired = Math.atan2(dx, dz),
            delta = Math.atan2(
              Math.sin(desired - actor.group.rotation.y),
              Math.cos(desired - actor.group.rotation.y)
            );
          actor.group.rotation.y += delta * Math.min(1, dt * 2);
        }
      }
      actor.update(dt, { speed, aim: 0, friendly: true });
    }
  }
  function collision(x, z) {
    const radius = 0.4,
      b = world.bounds;
    if (x < b.minX + radius || x > b.maxX - radius || z < b.minZ + radius || z > b.maxZ - radius)
      return true;
    for (const c of world.colliders) {
      if (c.height < 0.45) continue;
      const nx = clamp(x, c.minX, c.maxX),
        nz = clamp(z, c.minZ, c.maxZ);
      if ((x - nx) ** 2 + (z - nz) ** 2 < radius * radius) return true;
    }
    for (const npc of friendlyNPCs) {
      if (!npc.actor.group.visible) continue;
      const p = npc.actor.group.position;
      if (Math.hypot(x - p.x, z - p.z) < 0.7) return true;
    }
    return false;
  }
  function move(dx, dz) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.15));
    dx /= steps;
    dz /= steps;
    for (let i = 0; i < steps; i++) {
      if (!collision(playerPos.x + dx, playerPos.z)) playerPos.x += dx;
      if (!collision(playerPos.x, playerPos.z + dz)) playerPos.z += dz;
    }
  }
  function look(dx, dy, touch = false) {
    if (state !== 'playing') return;
    const sensitivity =
      (touch ? 0.0042 : 0.0021) * (input.ads ? (slot === 2 ? 0.32 : 0.6) : 1) * prefs.sensitivity;
    drift = clamp(drift + dx * 0.00017, -0.042, 0.042);
    yaw -= dx * sensitivity;
    pitch = clamp(pitch - dy * sensitivity, -1.2, 1.15);
  }
  function reload() {
    if (state !== 'playing' || ammo === gunData().size || reloadLeft > 0 || swapping > 0) return;
    if (squad?.locked) return;
    reloadLeft = reloadTime();
    squad?.action('reload');
    sound('reload');
  }
  function dash() {
    if (state !== 'playing' || dashCooldown > 0 || squad?.locked) return;
    squad?.action('dash');
    let x = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + input.joyX,
      z = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - input.joyY;
    if (Math.hypot(x, z) < 0.1) {
      x = 0;
      z = 1;
    }
    dashDirection
      .set(x * Math.cos(yaw) - z * Math.sin(yaw), 0, -x * Math.sin(yaw) - z * Math.cos(yaw))
      .normalize();
    dashLeft = 0.17;
    dashCooldown = 3.8;
    sound('dash');
  }
  function shoot() {
    if (state !== 'playing' || reloadLeft > 0 || shotLeft > 0 || swapping > 0 || squad?.locked) return;
    if (ammo <= 0) {
      reload();
      return;
    }
    const g = gunData();
    shotLeft = g.delay;
    ammo--;
    kick = Math.min(0.16, kick + (slot ? 0.12 : 0.055));
    shake = Math.max(shake, slot ? 0.018 : 0.008);
    weaponModel.eject();
    muzzleTime = 0.044;
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.getWorldDirection(shotDirection);
    shotOrigin.copy(playerPos);
    if (isTouch) {
      let best = 0.985,
        target = null;
      for (const e of combat.getEnemies()) {
        scratch.copy(e.position);
        scratch.y += e.bodyY || 1.22;
        scratch.sub(shotOrigin);
        const d = scratch.length();
        const dot = scratch.divideScalar(d).dot(shotDirection);
        if (d < 36 && dot > best) {
          best = dot;
          target = scratch.clone();
        }
      }
      if (spec.mode !== 'classic') {
        for (const o of [field.boss, ...field.jammers])
          if (o.group.visible) {
            scratch.copy(o.position).sub(shotOrigin).normalize();
            if (scratch.dot(shotDirection) > best) {
              target = scratch.clone();
              best = target.dot(shotDirection);
            }
          }
      }
      if (target) shotDirection.lerp(target, 0.78).normalize();
    }
    if (squad) squad.action('shot', shotDirection);
    else volley(shotOrigin, shotDirection, slot, yaw, ads > 0.5, true);
    sound('shoot');
    pitch = clamp(pitch + g.kick * (ads > 0.5 ? 0.7 : 1), -1.2, 1.15);
  }
  function volley(shotOrigin, shotDirection, slot, yaw, aiming, local) {
    const g = weapons[slot];
    let counted = false,
      best;
    const right = vec(Math.cos(yaw), 0, -Math.sin(yaw)),
      up = right.clone().cross(shotDirection);
    const start = shotOrigin.clone().addScaledVector(shotDirection, 0.8).addScaledVector(right, 0.18);
    start.y -= 0.11;
    for (let i = 0; i < g.pellets; i++) {
      const radius =
        g.spread *
        (aiming ? (slot === 1 ? 0.78 : 0.12) : 1) *
        (g.pellets === 1 ? Math.random() : Math.sqrt(i / 8));
      const angle = i * 2.4 + Math.random() * 0.42 + (g.pellets === 1 ? Math.random() * 6 : 0);
      const dir = shotDirection
        .clone()
        .addScaledVector(right, radius * Math.cos(angle))
        .addScaledVector(up, radius * Math.sin(angle))
        .normalize();
      const result = combat.fire(shotOrigin, dir, {
        damage: g.damage,
        range: g.range,
        extraPellet: i > 0,
        counted,
      });
      if (!best || result.kill || (result.hit && !best.hit)) best = result;
      counted = counted || result.hit;
      if (i % 3 === 0) tracer(start, result.point);
      if (state !== 'playing') break;
    }
    if (!local) sound('enemyFire');
    return best;
  }
  function updatePlayer(dt) {
    if (squad?.locked) {
      resetInput();
      if (!squad.me.hp) {
        camera.position.copy(playerPos);
        camera.position.y = 0.72;
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        camera.updateMatrixWorld();
      }
      return;
    }
    if (keys.ArrowLeft || keys.ArrowRight || keys.ArrowUp || keys.ArrowDown) {
      const dx = Number(!!keys.ArrowRight) - Number(!!keys.ArrowLeft);
      const dy = Number(!!keys.ArrowDown) - Number(!!keys.ArrowUp);
      look(dx * dt * 980, dy * dt * 560);
    }
    swapping = Math.max(0, swapping - dt);
    muzzleTime = Math.max(0, muzzleTime - dt);
    shotLeft = Math.max(0, shotLeft - dt);
    dashCooldown = Math.max(0, dashCooldown - dt);
    if (reloadLeft > 0) {
      reloadLeft = Math.max(0, reloadLeft - dt);
      if (reloadLeft === 0) {
        ammo = gunData().size;
        tone(540, 0.06, 'square', 0.04, 350);
      }
    }
    if (!squad && elapsed - lastHurt > 5.5) shield = Math.min(maxShield, shield + dt * 11);
    let x = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + input.joyX,
      z = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - input.joyY;
    const norm = Math.max(1, Math.hypot(x, z));
    x /= norm;
    z /= norm;
    movingAmount = Math.hypot(x, z);
    const sprint =
      (keys.ShiftLeft || keys.ShiftRight || (isTouch && movingAmount > 0.91)) &&
      !input.fire &&
      !keys.KeyJ &&
      !input.ads;
    const speed = input.ads ? 2.7 : sprint ? 7.4 : 5.0;
    if (dashLeft > 0) {
      move(dashDirection.x * 25 * dt, dashDirection.z * 25 * dt);
      dashLeft = Math.max(0, dashLeft - dt);
    } else
      move(
        (x * Math.cos(yaw) - z * Math.sin(yaw)) * speed * dt,
        (-x * Math.sin(yaw) - z * Math.cos(yaw)) * speed * dt
      );
    if (movingAmount > 0.18 && elapsed > stepAt) {
      stepAt = elapsed + (sprint ? 0.285 : 0.42);
      sound('step');
    }
    const bob = prefs.reduced ? 0 : Math.sin(elapsed * (sprint ? 13 : 10)) * 0.026 * movingAmount;
    camera.position.copy(playerPos);
    camera.position.y += bob;
    const jitter = prefs.reduced ? 0 : shake;
    camera.rotation.set(
      pitch + (Math.random() - 0.5) * jitter,
      yaw + (Math.random() - 0.5) * jitter * 0.5,
      0,
      'YXZ'
    );
    ads += (Number(input.ads) - ads) * Math.min(1, dt * 11);
    const fov = (isTouch ? 77 : 72) - ads * gunData().zoom + (sprint && movingAmount > 0.1 ? 3 : 0);
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    if (input.fire || keys.KeyJ) shoot();
    if (state !== 'playing') return;
    if (squad) return;
    mission.update(dt, elapsed, input.interact || keys.KeyE);
    if (spec.mode === 'classic') updateMission(dt);
  }
  function updateMission(dt) {
    let closest = -1,
      distance = 3.4;
    world.relays.forEach((r, i) => {
      if (capture[i] >= 1) return;
      const d = Math.hypot(r.position.x - playerPos.x, r.position.z - playerPos.z);
      if (d < distance) {
        distance = d;
        closest = i;
      }
    });
    captureIndex = closest;
    $('prompt').classList.toggle('hidden', closest < 0);
    if (closest >= 0) {
      $('promptText').textContent =
        (isTouch ? '按住右侧「互动」' : '按住 E 接入') + ' · 信号塔 ' + world.relays[closest].name;
      $('prompt').querySelector('kbd').textContent = isTouch ? '◎' : 'E';
      if (input.interact || keys.KeyE) {
        capture[closest] = Math.min(1, capture[closest] + dt / 2.4);
        if (capture[closest] >= 1) {
          captured++;
          world.relays[closest].setActive(true);
          refill();
          combat.spawnWave(captured - 1);
          flashAlpha = 0.1;
          sound('relay');
          updateObjective();
          if (captured === 3) {
            world.extraction.setActive(true);
            toast('全部信号已恢复 · 返回绿色撤离区', 5);
          } else toast('信号塔 ' + world.relays[closest].name + ' 已恢复 · 增援正在靠近', 4);
        }
      } else capture[closest] = Math.max(0, capture[closest] - dt * 0.24);
      ui.captureFill.style.width = capture[closest] * 100 + '%';
    }
    for (let i = 0; i < 3; i++)
      if (i !== closest && capture[i] < 1) capture[i] = Math.max(0, capture[i] - dt * 0.24);
    if (
      captured === 3 &&
      Math.hypot(playerPos.x - world.extraction.position.x, playerPos.z - world.extraction.position.z) <
        world.extraction.radius
    )
      finish(true);
  }
  function resetInput() {
    for (const key of Object.keys(keys)) keys[key] = false;
    input.fire = false;
    input.ads = false;
    input.interact = false;
    input.joyX = input.joyY = 0;
    dragLook = touchLook = null;
    $('joyKnob').style.transform = '';
  }
  function lockNotice() {
    $('lookHelp').classList.toggle(
      'hidden',
      isTouch || state !== 'playing' || document.pointerLockElement === canvas
    );
  }
  function requestLock() {
    if (isTouch) return;
    lockNotice();
    try {
      canvas.requestPointerLock?.()?.catch?.(lockNotice);
    } catch {
      lockNotice();
    }
  }
  function exitLock() {
    try {
      if (document.pointerLockElement) document.exitPointerLock();
    } catch (_) {}
  }
  function begin(options = { mode: 'classic' }) {
    if (!world) return;
    spec = { mode: options.mode, chapter: options.chapter || 0 };
    link?.setAwake(true);
    const coop = options.squad;
    const night = coop?.mode === 'night';
    if (coop) difficulty = coop.level;
    for (const npc of friendlyNPCs) npc.actor.group.visible = !coop;
    $('restartPause').classList.toggle('hidden', !!coop);
    $('afterLocker').classList.toggle('hidden', !!coop);
    $('pauseTitle').textContent = coop && !link.host() ? '小队仍在行动' : '行动暂停';
    $('exitMenu').textContent = coop ? (link.host() ? '解散小队并退出' : '退出小队') : '返回主菜单';
    unlockAudio();
    forceDraw = true;
    resetInput();
    clearEffects();
    world.reset();
    elapsed = options.resume?.elapsed || 0;
    stepAt = 0;
    hp = 100;
    maxShield = (difficulty === 'relaxed' ? 90 : 60) + (!coop && prefs.mod === 1 ? 35 : 0);
    shield = maxShield;
    lastHurt = -100;
    slot = 0;
    refill(true);
    weaponModel.select(0);
    muzzleTime = indicator = flashTime = swapping = drift = markerFlash = 0;
    reloadLeft = shotLeft = dashLeft = dashCooldown = 0;
    captured = 0;
    capture = [0, 0, 0];
    captureIndex = -1;
    ads = kick = shake = damageAlpha = flashAlpha = 0;
    playerPos.set(world.spawn.x, 1.68, world.spawn.z);
    yaw = world.spawn.yaw || 0;
    pitch = 0;
    field.selectMap(night || (spec.mode === 'raid' && spec.chapter === 1));
    prompt(null);
    state = 'playing';
    mission.begin(options, playerPos, difficulty);
    if (coop) {
      if (night) world.weather('rig', softwareMode);
      squad = window.createSquad(THREE, scene, world, combat, link, {
        touch: isTouch,
        toast,
        sound,
        volley,
        hit: confirmHit,
        tracer,
        collision,
        prompt,
        local: () => ({
          position: playerPos,
          yaw,
          pitch,
          slot,
          ads: ads > 0.5,
          hold: !!(keys.KeyE || input.interact),
        }),
        pulse(pos) {
          field.shock.position.set(pos.x, 0.15, pos.z);
          effect('spark', pos.clone().add(vec(0, -1, 0)), 0x76f4ff);
        },
        sync(p, seconds, towers, exit, objective) {
          elapsed = seconds;
          hp = p.hp;
          shield = p.shield;
          capture = towers;
          captured = exit ? 3 : towers.filter((v) => v === 1).length;
          if ($('objective').textContent !== objective) $('objective').textContent = objective;
          if (night) return;
          for (let i = 0; i < 3; i++) {
            const el = $('relay' + i);
            el.classList.toggle('active', towers[i] === 1);
            const text =
              towers[i] === 1 ? '在线' : towers[i] > 0 ? Math.floor(towers[i] * 100) + '%' : '离线';
            if (el.querySelector('b').textContent !== text) el.querySelector('b').textContent = text;
          }
        },
        damage(angle) {
          indicator = 0.95;
          threatAngle = angle;
          damageAlpha = 0.65;
          shake = 0.055;
          sound('hurt');
        },
        release() {
          resetInput();
          dashLeft = ads = 0;
        },
        restock() {
          magazines = weapons.map((g) => g.size);
          ammo = magazines[slot];
          reloadLeft = 0;
        },
        ammunition(counts) {
          magazines = counts.slice();
          ammo = magazines[slot];
          if (ammo < gunData().size) reloadLeft = 0;
        },
      });
    }
    const classic = spec.mode === 'classic';
    if (!classic) {
      const aim = mission.targets()[0]?.position;
      if (aim) yaw = Math.atan2(playerPos.x - aim.x, playerPos.z - aim.z);
    }
    camera.position.copy(playerPos);
    camera.rotation.set(0, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    $('relayChips').classList.toggle('hidden', !classic || night);
    $('subtask').classList.toggle('hidden', classic);
    for (const el of markers) el.style.display = classic ? 'flex' : 'none';
    for (const el of missionMarkers) el.style.display = 'none';
    if (classic && !squad) updateObjective();
    for (const id of ['menu', 'pauseScreen', 'result', 'helpScreen', 'panel'])
      $(id).classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('tutorial').style.opacity = '.85';
    $('crosshair').style.opacity = '.85';
    requestLock();
    canvas.focus({ preventScroll: true });
    if (squad)
      toast(
        (night ? '清除四轮敌人 · ' : '分头接入 A / B / C · ') +
          (isTouch ? '点集合标记位置，长按互动救援' : 'G 标记集合，长按 E 救援'),
        5
      );
    else if (classic)
      toast('前往 A / B / C · 靠近信号塔后按住' + (isTouch ? '互动' : ' E ') + '接入', 5.5);
    sound('relay');
    soundtrack();
    updateHUD();
  }
  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    if (squad) link.pause(true);
    forceDraw = true;
    resetInput();
    exitLock();
    soundtrack();
    const m = mission.snapshot();
    $('pauseBrief').textContent =
      m.title +
      ' · ' +
      $('objective').textContent +
      '\n' +
      (m.mode === 'raid'
        ? '背包 ' + m.bag.length + '/4  ' + m.bag.map((i) => window.ZeroOps.loot[i].name).join(' / ')
        : m.mode === 'story'
          ? m.recent
          : '所有信号塔恢复后，回到 H 点。');
    if (squad)
      $('pauseBrief').textContent =
        (squad.night ? '平台守夜' : '三塔协同') +
        ' · ' +
        $('objective').textContent +
        (link.host() ? '\n全队已暂停。点继续行动，队友将同步恢复。' : '\n队友仍在作战，你可能受到伤害。');
    $('restartPause').textContent = m.mode === 'story' ? '从检查点重试' : '重新开始本局';
    $('pauseScreen').classList.remove('hidden');
    $('hud').classList.add('hidden');
  }
  function resume() {
    if (state !== 'paused') return;
    if (squad) link.pause(false);
    unlockAudio();
    state = 'playing';
    soundtrack();
    $('pauseScreen').classList.add('hidden');
    $('helpScreen').classList.add('hidden');
    $('hud').classList.remove('hidden');
    resetInput();
    requestLock();
    canvas.focus({ preventScroll: true });
  }
  function endCredits() {
    endingActive = false;
    ending?.hide();
    field.root.visible = true;
    for (const npc of friendlyNPCs) npc.actor.group.visible = true;
    $('result').classList.remove('epilogue');
  }
  function menu() {
    if (squad) {
      squad.dispose();
      squad = null;
      difficulty = prefs.difficulty;
      showDifficulty();
    }
    link?.setAwake(false);
    if (terminal?.isOpen()) terminal.close();
    endCredits();
    state = 'menu';
    forceDraw = true;
    resetInput();
    exitLock();
    combat.clear();
    clearEffects();
    world.reset();
    field.selectMap(false);
    mission.menu();
    terminal.refresh();
    soundtrack();
    for (const id of ['hud', 'pauseScreen', 'helpScreen', 'result']) $(id).classList.add('hidden');
    $('menu').classList.remove('hidden');
    damageAlpha = flashAlpha = flashTime = 0;
    camera.fov = 72;
    camera.updateProjectionMatrix();
  }
  function retry() {
    begin({ ...spec, resume: spec.mode === 'story' ? prefs.checkpoint : null });
  }
  function finishTeam(won, worldState) {
    if (!squad || !['playing', 'paused'].includes(state)) return;
    squad.sync(worldState);
    if (terminal.isOpen()) terminal.close();
    state = won ? 'won' : 'lost';
    forceDraw = true;
    resetInput();
    exitLock();
    soundtrack();
    for (const id of ['hud', 'pauseScreen', 'helpScreen']) $(id).classList.add('hidden');
    $('result').classList.remove('hidden');
    $('resultMenu').classList.remove('hidden');
    $('resultTag').textContent = squad.night ? 'CO-OP  /  NIGHT WATCH' : 'CO-OP  /  SIGNAL RELAY';
    $('resultTitle').textContent = won ? '全员撤离' : '小队失联';
    $('resultTime').textContent = timeLabel(elapsed);
    $('resultKills').textContent = combat.stats.kills;
    $('resultAccuracy').textContent =
      (combat.stats.shots ? Math.round((combat.stats.hits / combat.stats.shots) * 100) : 0) + '%';
    const reward = squad.night ? 140 : 110;
    if (won) {
      prefs.credits = Math.min(1e8, prefs.credits + reward);
      profile.save();
    }
    $('resultCopy').textContent = squad.members
      .map(
        (p) =>
          p.name +
          '  ' +
          p.kills +
          ' 击倒  ' +
          p.saves +
          ' 救援' +
          (squad.night ? '' : '  ' + p.radio + ' 接入')
      )
      .join('　/　');
    $('resultRating').textContent = won ? '个人补给点 +' + reward : '全员倒地 · 靠近队友长按互动可以救援';
    $('again').textContent = link.host() ? '带队返回房间  ↗' : '等待队长返回房间';
    $('again').disabled = !link.host();
    $('again').onclick = () => link.again();
    $('resultMenu').textContent = link.host() ? '解散小队' : '离开小队';
    sound(won ? 'win' : 'hurt');
  }
  function finish(won, reason) {
    $('again').disabled = false;
    $('resultMenu').textContent = '返回主菜单';
    if (state !== 'playing') return;
    state = won ? 'won' : 'lost';
    forceDraw = true;
    resetInput();
    exitLock();
    soundtrack();
    $('hud').classList.add('hidden');
    $('result').classList.remove('hidden');
    const m = mission.snapshot(),
      story = spec.mode === 'story',
      raid = spec.mode === 'raid',
      final = story && spec.chapter === 2;
    const accuracy = combat.stats.shots ? Math.round((combat.stats.hits / combat.stats.shots) * 100) : 0;
    $('resultTag').textContent = won
      ? final
        ? 'END OF TRANSMISSION'
        : 'MISSION COMPLETE'
      : 'SIGNAL LOST';
    $('resultTitle').textContent = won
      ? final
        ? '白鹭号已靠岸'
        : story
          ? '第' + ['一', '二'][spec.chapter] + '章完成'
          : raid
            ? '物资已入库'
            : '信号已恢复'
      : reason === 'timeout'
        ? '错过撤离窗口'
        : '行动中断';
    $('resultCopy').textContent = won
      ? story
        ? episodes[spec.chapter].end
        : raid
          ? '你带回了' + m.bag.map((i) => window.ZeroOps.loot[i].name).join('、') + '。'
          : '你的坐标，已被世界听见。撤离成功。'
      : raid
        ? '本次携带的 ' + m.cargo + ' 点物资遗失。装备和仓库已保留。'
        : story
          ? '目标 · ' + m.objective + '。可从上一个检查点重新出发。'
          : '利用掩体与闪避，再试一次。';
    $('resultTime').textContent = timeLabel(elapsed);
    $('resultKills').textContent = combat.stats.kills;
    $('resultAccuracy').textContent = accuracy + '%';
    const payout = won
      ? profile.award(spec.mode, spec.chapter, m.relaxed ? 'relaxed' : difficulty, elapsed, m.cargo)
      : null;
    $('resultRating').textContent = won
      ? '补给点 +' +
        payout.credits +
        (payout.record ? '  /  新纪录' : '') +
        (final ? '  /  战役完成  ·  档案 ' + [1, 2, 4].filter((i) => prefs.logs & i).length + '/3' : '')
      : story
        ? '检查点 · ' + m.title
        : raid
          ? '本次回收 0 点'
          : '已恢复 ' + captured + ' / 3 座信号塔';
    $('again').textContent = won
      ? story && !final
        ? '下一章  ↗'
        : final
          ? '返回基地  ↗'
          : '再来一局  ↗'
      : story
        ? '从检查点重试  ↗'
        : '重新挑战  ↗';
    $('again').onclick =
      won && story ? (final ? menu : () => begin({ mode: 'story', chapter: spec.chapter + 1 })) : retry;
    $('resultMenu').classList.toggle('hidden', won && final);
    if (won && final) {
      endingActive = true;
      endingTime = 0;
      world.weather('shore', softwareMode);
      ending ??= window.createEpilogue(THREE, scene, world.surfaceKit);
      world.root.visible = false;
      field.root.visible = false;
      combat.clear();
      clearEffects();
      for (const npc of friendlyNPCs) npc.actor.group.visible = false;
      $('result').classList.add('epilogue');
      soundtrack();
    }
    sound(won ? 'win' : 'hurt');
    if (won && !story && !raid) {
      try {
        const last = Number(localStorage.getItem('zero-best') || Infinity);
        if (elapsed < last) localStorage.setItem('zero-best', String(Math.round(elapsed)));
      } catch (_) {}
    }
  }
  function help() {
    helpReturn = state === 'menu' ? 'menu' : 'paused';
    if (state === 'playing') pause();
    $('helpScreen').classList.remove('hidden');
    $('pauseScreen').classList.add('hidden');
  }
  function closeHelp() {
    $('helpScreen').classList.add('hidden');
    if (helpReturn === 'paused') $('pauseScreen').classList.remove('hidden');
  }

  function buildMarkers() {
    for (let i = 0; i < 4; i++) {
      const el = document.createElement('div');
      el.className = 'marker task-marker';
      el.innerHTML = '<b></b><span></span>';
      $('worldMarkers').append(el);
      missionMarkers.push(el);
    }
    for (let i = 0; i < 4; i++) {
      const el = document.createElement('div');
      el.className = 'marker';
      el.innerHTML = '<b>' + (i === 3 ? '↗' : world.relays[i].name) + '</b><span></span>';
      $('worldMarkers').append(el);
      markers.push(el);
    }
  }
  function missionHUD() {
    const m = mission.snapshot();
    const targets = mission.targets(),
      primary = targets[0];
    if (squad) {
      m.pulseDelay = squad.me.emp;
      squad.hud(camera);
    }
    $('taskName').textContent = squad ? (squad.night ? '小队 / 平台守夜' : '小队 / 三塔协同') : m.title;
    $('ability').textContent =
      (isTouch ? '' : 'F  ') + (m.pulseDelay > 0 ? '脉冲 ' + Math.ceil(m.pulseDelay) + 's' : '脉冲就绪');
    $('touchEMP').textContent = m.pulseDelay > 0 ? Math.ceil(m.pulseDelay) + 's' : '脉冲';
    $('touchZoom').classList.toggle('on', input.ads);
    $('weaponName').textContent = gunData().name;
    $('bossHUD').classList.toggle('hidden', !m.boss);
    if (m.boss) {
      $('bossLabel').textContent = m.boss.stun
        ? '潮汐  /  电磁瘫痪'
        : '潮汐  /  ' + Math.ceil((m.boss.hp / m.boss.max) * 100) + '%';
      $('bossHealth').style.width = (100 * m.boss.hp) / m.boss.max + '%';
    }
    const danger = m.attack > 0 ? '离开红圈  ' + m.attack.toFixed(1) + 's' : '';
    $('timerLabel').textContent = m.remaining == null ? '行动时间' : '撤离倒计时';
    ui.timer.textContent = timeLabel(m.remaining ?? elapsed);
    ui.timer.classList.toggle('urgent', m.remaining != null && m.remaining <= 20);
    ui.timer.classList.toggle('deadline', m.remaining != null);
    $('danger').classList.toggle('hidden', !danger);
    $('danger').textContent = danger;
    $('bearing').classList.add('hidden');
    if (m.mode === 'classic') {
      updateMarkers();
      return;
    }
    $('objective').textContent = m.objective;
    $('subtask').textContent =
      m.mode === 'raid'
        ? '背包 ' + m.bag.length + ' / 4   ·   ' + m.cargo + ' 补给点'
        : m.boss
          ? '橙色核心 ×2  ·  脉冲打断'
          : !profile.writable
            ? '仅会话存档'
            : prefs.logs & (1 << m.chapter)
              ? '本章档案已收集'
              : '支线  /  寻找金色档案箱';
    camera.getWorldDirection(cameraForward);
    for (let i = 0; i < missionMarkers.length; i++) {
      const el = missionMarkers[i],
        target = targets[i];
      el.style.display = 'none';
      if (!target) continue;
      const { position: p, label, color } = target;
      const d = Math.round(p.distanceTo(playerPos));
      scratch.copy(p);
      scratch.y += label === '潮汐' ? 2.3 : label === '击毁' ? 1.9 : label === '箱' ? 1.15 : 2.65;
      const front = scratch.clone().sub(camera.position).dot(cameraForward) > 0;
      scratch.project(camera);
      if (!front || Math.abs(scratch.x) > 0.91 || Math.abs(scratch.y) > 0.8) {
        if (i === 0 && d > 3) {
          const delta = Math.atan2(playerPos.x - p.x, playerPos.z - p.z) - yaw;
          const arrow =
            Math.abs(Math.sin(delta)) < 0.16 && front
              ? scratch.y > 0
                ? '↑'
                : '↓'
              : Math.sin(delta) > 0
                ? '←'
                : '→';
          $('bearing').classList.remove('hidden');
          $('bearing').textContent = arrow + '   ' + primary.label + '   ' + d + ' m';
        }
        continue;
      }
      if (d < 3 && label !== '潮汐') continue;
      el.style.display = 'flex';
      el.dataset.tone = color;
      placeMarker(el, scratch);
      el.querySelector('b').textContent = label;
      el.querySelector('span').textContent = d + ' m';
    }
  }
  function placeMarker(el, projected) {
    let dx = projected.x * width * 0.5;
    let dy = -projected.y * height * 0.5;
    if (Math.abs(dx) < 43 && Math.abs(dy) < 49) {
      // Short displays already have the briefing above the reticle.
      if (height < 560) {
        dx = dx < 0 ? -58 : 58;
        dy = -9;
      } else dy = -55;
    }
    el.style.left = clamp(width * 0.5 + dx, 32, width - 32) + 'px';
    el.style.top = clamp(height * 0.5 + dy, 54, height - 76) + 'px';
  }
  function updateMarkers() {
    camera.getWorldDirection(cameraForward);
    for (let i = 0; i < 4; i++) {
      const el = markers[i];
      if ((i === 3 && captured < 3) || (squad?.night && i < 3)) {
        el.style.display = 'none';
        continue;
      }
      const position = i === 3 ? world.extraction.position : world.relays[i].position;
      scratch.copy(position);
      scratch.y += i === 3 ? 2 : 4.3;
      const distance = playerPos.distanceTo(position);
      const front = scratch.clone().sub(camera.position).dot(cameraForward) > 0;
      scratch.project(camera);
      if (!front || scratch.z > 1 || scratch.y > 1.2 || scratch.y < -0.85) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = 'flex';
      placeMarker(el, scratch);
      el.classList.toggle('active', i === 3 || capture[i] >= 1);
      el.querySelector('span').textContent =
        (i === 3 ? '撤离 ' : capture[i] >= 1 ? '在线 ' : '') + Math.round(distance) + 'm';
    }
  }
  const mapCtx = $('minimap').getContext('2d');
  function drawMap() {
    const c = mapCtx,
      s = 270,
      k = 2.65;
    c.clearRect(0, 0, s, s);
    c.save();
    c.beginPath();
    c.arc(135, 135, 132, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = '#0b202b';
    c.fillRect(0, 0, s, s);
    c.strokeStyle = '#335358';
    c.lineWidth = 1;
    for (let v = 30; v < 270; v += 35) {
      c.beginPath();
      c.moveTo(v, 0);
      c.lineTo(v, 270);
      c.moveTo(0, v);
      c.lineTo(270, v);
      c.stroke();
    }
    const px = (x) => 135 + x * k,
      pz = (z) => 135 + (z + 1) * k;
    c.fillStyle = '#33555a';
    for (const b of world.colliders)
      c.fillRect(px(b.minX), pz(b.minZ), (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k);
    const targets = mission.targets();
    let waypoint;
    if (spec.mode === 'classic') {
      const offline = world.relays.filter((_, i) => capture[i] < 1);
      const nearest = offline.sort(
        (a, b) => a.position.distanceToSquared(playerPos) - b.position.distanceToSquared(playerPos)
      )[0];
      waypoint = squad?.night
        ? squad.exit
          ? world.extraction.position
          : squad.waypoint()
        : (nearest?.position ?? world.extraction.position);
    } else if (targets[0]?.color !== 'red') waypoint = targets[0]?.position;
    if (waypoint && playerPos.distanceTo(waypoint) > 3.5) {
      const path = world.nav.trail(playerPos, waypoint);
      c.save();
      c.beginPath();
      c.moveTo(px(playerPos.x), pz(playerPos.z));
      for (const p of path) c.lineTo(px(p.x), pz(p.z));
      c.strokeStyle = targets[0]?.color === 'blue' ? '#8eefff' : '#d4fa8f';
      c.lineWidth = 3;
      c.lineJoin = 'round';
      c.setLineDash([6, 4]);
      c.stroke();
      c.restore();
    }
    if (spec.mode !== 'classic') {
      const dot = (p, color, label) => {
        c.fillStyle = color;
        c.font = 'bold 17px sans-serif';
        c.textAlign = 'center';
        c.fillText(label, px(p.x), pz(p.z) + 5);
      };
      for (const med of field.meds) if (med.group.visible) dot(med.position, '#a8fdb9', '+');
      for (const log of field.logs) if (log.group.visible) dot(log.position, '#ffcd68', '▪');
      for (const o of targets)
        dot(
          o.position,
          { red: '#ff865b', blue: '#64d9ed', lime: '#d6fc94' }[o.color],
          o.label === '箱' ? '▪' : o.label.length === 1 ? o.label : '◆'
        );
    } else {
      c.fillStyle = captured === 3 ? '#d2f59b' : '#5d8073';
      c.strokeStyle = c.fillStyle;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(px(world.extraction.position.x), pz(world.extraction.position.z), 9, 0, Math.PI * 2);
      c.stroke();
      if (!squad?.night)
        world.relays.forEach((r, i) => {
          c.fillStyle = capture[i] >= 1 ? '#d2f59b' : '#7de0d0';
          c.beginPath();
          c.arc(px(r.position.x), pz(r.position.z), 6, 0, Math.PI * 2);
          c.fill();
          c.font = 'bold 13px sans-serif';
          c.fillText(r.name, px(r.position.x) + 10, pz(r.position.z) + 4);
        });
    }
    for (const e of combat.getEnemies()) {
      if (e.position.distanceTo(playerPos) > 27) continue;
      c.fillStyle = '#ffa874';
      c.beginPath();
      c.arc(px(e.position.x), pz(e.position.z), 3.2, 0, Math.PI * 2);
      c.fill();
    }
    squad?.draw(c, px, pz);
    c.save();
    c.translate(px(playerPos.x), pz(playerPos.z));
    c.rotate(-yaw);
    c.fillStyle = '#efffdd';
    c.beginPath();
    c.moveTo(0, -9);
    c.lineTo(6, 7);
    c.lineTo(0, 4);
    c.lineTo(-6, 7);
    c.closePath();
    c.fill();
    c.restore();
    c.fillStyle = '#cedbd0';
    c.font = '13px sans-serif';
    c.textAlign = 'center';
    c.fillText('N', 135, 20);
    c.restore();
  }
  function updateHUD() {
    ui.health.textContent = Math.ceil(hp);
    ui.healthFill.style.width = hp + '%';
    ui.healthFill.style.background = hp < 30 ? '#ffa874' : '#d2f59b';
    ui.shieldLabel.textContent = '护盾 ' + Math.ceil(shield);
    ui.shieldFill.style.width = (shield / maxShield) * 100 + '%';
    ui.ammo.textContent = String(ammo).padStart(2, '0');
    ui.ammo.style.color = ammo <= 5 ? '#ffa874' : '';
    ui.kills.textContent = String(combat.stats.kills).padStart(2, '0');
    ui.weaponStatus.textContent =
      reloadLeft > 0
        ? '换弹中 ' + reloadLeft.toFixed(1) + 's'
        : isTouch
          ? '按住开火 · 点击换弹'
          : 'R 换弹 · 右键瞄准';
    $('dashFill').style.width = (1 - dashCooldown / 3.8) * 100 + '%';
    const heading = ((Math.round(-yaw / (Math.PI / 4)) % 8) + 8) % 8;
    $('heading').textContent = compassNames[heading];
    $('compassLeft').textContent = compassNames[(heading + 7) % 8];
    $('compassRight').textContent = compassNames[(heading + 1) % 8];
    $('touchDash').style.opacity = dashCooldown > 0 ? '.45' : '1';
    $('touchInteract').style.background = captureIndex >= 0 ? '#d2f59b55' : '#14313999';
    missionHUD();
    drawMap();
    if (new URLSearchParams(location.search).has('qa'))
      canvas.dataset.snapshot = JSON.stringify({
        state,
        hp,
        shield,
        ammo,
        reloading: reloadLeft > 0,
        elapsed,
        captured,
        position: { x: playerPos.x, z: playerPos.z },
        yaw,
        pitch,
        enemies: combat.getEnemies().length,
        npcs: friendlyNPCs.length,
        assets: window.ZERO_ASSET_REPORT
          ? {
              surfaces: window.ZERO_ASSET_REPORT.loaded.length,
              failed: window.ZERO_ASSET_REPORT.failed.length,
              sky: window.ZERO_ASSET_REPORT.environment.loaded,
            }
          : null,
        stats: { ...combat.stats },
        renderer: softwareMode ? 'compatibility' : 'webgl',
        graphics: graphics ? graphics.stats() : null,
        graphicsErrors: graphics ? [...graphics.errors] : [],
        errors: [...errors],
      });
  }
  function applyQuality() {
    if (!renderer) return;
    const dpr = window.devicePixelRatio || 1;
    const ratio =
      quality === 'high'
        ? Math.min(dpr, 1.8)
        : quality === 'low'
          ? Math.min(dpr, 0.9)
          : Math.min(dpr, isTouch ? 1.15 : 1.5);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = !softwareMode;
    if (graphics) {
      graphics.setQuality(quality);
      graphics.resize(width, height);
    }
    $('quality').textContent =
      '画质 ' + (softwareMode ? '兼容' : { auto: '自动', high: '精细', low: '流畅' }[quality]);
    adapted = false;
  }
  function resize() {
    forceDraw = true;
    width = innerWidth;
    height = innerHeight;
    if (!renderer) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    weaponCamera.aspect = width / height;
    weaponCamera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    if (graphics) graphics.resize(width, height);
  }
  function updateWeapon(dt) {
    const scoped = slot === 2 && ads > 0.74 && reloadLeft === 0;
    gun.visible = !scoped;
    $('optic').classList.toggle('hidden', !scoped);
    $('crosshair').style.transform =
      'translate(-50%,-50%) scale(' + (scoped ? 0.61 : slot === 1 ? 1.7 : 1 + kick * 4) + ')';
    drift *= Math.exp(-dt * 8);
    const moving = prefs.reduced ? 0 : Math.sin(elapsed * 10) * movingAmount,
      wide = Math.min(1, (width / height) * 1.1),
      reloadCycle = reloadLeft > 0 ? 1 - reloadLeft / reloadTime() : 0,
      reloadProgress = reloadLeft > 0 ? Math.sin(reloadCycle * Math.PI) : 0;
    const framing = weaponModel?.framing || {
      hip: [0.285, -0.245, -0.56],
      ads: [0, -0.16, -0.48],
      scale: 0.92,
    };
    const mix = (a, b) => a + (b - a) * ads;
    gun.position.set(
      mix(framing.hip[0], framing.ads[0]) * wide + moving * 0.004 + (prefs.reduced ? 0 : drift * 0.65),
      mix(framing.hip[1], framing.ads[1]) -
        Math.abs(moving) * 0.004 -
        reloadProgress * 0.12 -
        Math.sin((swapping / 0.28) * Math.PI) * 0.3 +
        (prefs.reduced ? 0 : Math.sin(elapsed * 2.15) * 0.0027) * (1 - ads),
      mix(framing.hip[2], framing.ads[2]) + kick * 0.6
    );
    gun.rotation.set(
      kick * 0.45 + reloadProgress * 0.25,
      0,
      -0.018 * (1 - ads) + Math.cos(elapsed * 5) * movingAmount * 0.006 - reloadProgress * 0.24
    );
    gun.scale.setScalar(framing.scale || 0.92);
    muzzle.visible = muzzleTime > 0 && !prefs.reduced;
    muzzle.rotation.z = Math.random() * Math.PI;
    muzzleLight.intensity = muzzle.visible ? 2.5 : 0;
    if (weaponModel.update)
      weaponModel.update(dt, {
        time: elapsed,
        ads,
        kick,
        reloading: reloadLeft > 0,
        reloadProgress: reloadCycle,
        reloadLeft,
        shotLeft,
        moving: movingAmount,
      });
    kick *= Math.exp(-dt * 15);
    shake *= Math.exp(-dt * 10);
  }
  function loop(now) {
    requestAnimationFrame(loop);
    if (state !== 'playing' && !forceDraw) {
      if (state === 'paused' || state === 'lost' || (state === 'won' && !endingActive) || document.hidden)
        return;
      if (now - idleDraw < 32) return;
    }
    idleDraw = now;
    forceDraw = false;
    const rawDt = (now - lastFrame) / 1000;
    lastFrame = now;
    const dt = Math.min(0.045, Math.max(0.001, rawDt));
    time += dt;
    if (state === 'playing' && rawDt < 0.2) frameAverage = frameAverage * 0.96 + rawDt * 0.04;
    if (state === 'loading') return;
    if (!squad && (state === 'playing' || state === 'menu')) updateFriendlyNPCs(dt, time);
    if (state === 'playing') {
      if (!squad) elapsed += dt;
      updatePlayer(dt);
      if (squad) squad.tick(dt);
      else if (state === 'playing') combat.update(dt, elapsed);
      world.update(dt, time, camera);
      updateEffects(dt);
      updateWeapon(dt);
      if (elapsed - toastUntil > 0) $('toast').classList.remove('visible');
      if (elapsed > 12) $('tutorial').style.opacity = '0';
      if (time - hudAt > 0.075) {
        hudAt = time;
        updateHUD();
      }
    } else if (state === 'menu') {
      const shot = world.titleCamera || { position: [20, 9, 36], target: [-12, 6, -16] };
      camera.position.set(
        shot.position[0] + Math.sin(time * 0.07) * 0.28,
        shot.position[1] + Math.sin(time * 0.09) * 0.06,
        shot.position[2]
      );
      camera.lookAt(...shot.target);
      world.update(dt, time, camera);
    } else if (state === 'won' || state === 'lost') world.update(dt * 0.3, time);
    if (endingActive) {
      endingTime += dt;
      ending.update(endingTime, camera, width / height < 1.18, prefs.reduced);
    }
    if (squad) field.animate(time, false, squad.exit, squad.pulseFx);
    else if (state === 'playing' || state === 'menu') mission.render(time, state === 'menu');
    if (state === 'paused' || state === 'lost') {
      flashAlpha = damageAlpha = 0;
    }
    indicator = Math.max(0, indicator - dt);
    flashTime = Math.max(0, flashTime - dt);
    blastLight.intensity = prefs.reduced ? 0 : flashTime * 720;
    $('threat').style.opacity = indicator > 0 ? '1' : '0';
    $('threat').style.transform = 'rotate(' + (threatAngle + yaw) + 'rad)';
    $('confirmHit').style.opacity = markerFlash > 0 ? '1' : '0';
    markerFlash = Math.max(0, markerFlash - dt);
    $('hitmarker').style.opacity = markerFlash > 0 ? '1' : '0';
    damageAlpha *= Math.exp(-dt * 4);
    flashAlpha *= Math.exp(-dt * 4);
    $('damage').style.opacity = String(damageAlpha * (prefs.reduced ? 0.38 : 1));
    $('flash').style.opacity = String(prefs.reduced ? 0 : flashAlpha);
    if (graphics) graphics.render(camera, time);
    else {
      renderer.autoClear = true;
      renderer.render(scene, camera);
    }
    if (state === 'playing') {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(weaponScene, weaponCamera);
    }
    if (audio.weather && state === 'playing') {
      const craft = field.boss.group.visible
        ? field.boss.position
        : field.heli.visible
          ? field.heli.position
          : null;
      audio.weather.aircraft(craft, playerPos, yaw, field.boss.group.visible && field.boss.stun > 0);
    }
    if (quality === 'auto' && !adapted && time > 8 && frameAverage > 0.045) {
      adapted = true;
      renderer.setPixelRatio(isTouch ? 0.85 : 1);
      renderer.setSize(width, height, false);
      if (graphics) graphics.resize(width, height);
    }
  }
  function showDifficulty() {
    for (const b of document.querySelectorAll('[data-difficulty]')) {
      const on = b.dataset.difficulty === difficulty;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }
  function setupInput() {
    $('start').onclick = () => begin();
    $('restartPause').onclick = retry;
    $('touchSwitch').onclick = () => switchWeapon((slot + 1) % weapons.length);
    $('touchZoom').onclick = () => {
      if (state === 'playing') input.ads = !input.ads;
    };
    $('touchEMP').onclick = () => {
      if (state === 'playing') squad ? squad.action('pulse') : mission.pulse();
    };
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (state === 'playing') {
          e.preventDefault();
          switchWeapon((slot + (e.deltaY > 0 ? 1 : 2)) % 3);
        }
      },
      { passive: false }
    );
    $('pause').onclick = pause;
    $('resume').onclick = resume;
    $('exitMenu').onclick = $('resultMenu').onclick = () => (squad ? link.leave() : menu());
    $('help').onclick = help;
    $('pauseHelp').onclick = help;
    $('closeHelp').onclick = closeHelp;
    $('menuSound').onclick = $('pauseSound').onclick = () => {
      unlockAudio();
      setMuted(!muted);
    };
    $('quality').onclick = () => {
      quality = { auto: 'high', high: 'low', low: 'auto' }[quality];
      prefs.quality = quality;
      profile.save();
      applyQuality();
    };
    const difficulties = document.querySelectorAll('[data-difficulty]');
    showDifficulty();
    for (const b of difficulties)
      b.addEventListener('click', () => {
        difficulty = prefs.difficulty = b.dataset.difficulty;
        profile.save();
        showDifficulty();
      });
    document.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (link?.visible()) {
        if (e.code === 'Escape') link.back();
        return;
      }
      if (terminal.isOpen()) {
        if (e.code === 'Escape') terminal.close();
        return;
      }
      if (e.code === 'Enter' && document.activeElement?.tagName === 'BUTTON') return;
      if (
        [
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'Space',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'Escape',
        ].includes(e.code)
      )
        e.preventDefault();
      if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
        if (!$('helpScreen').classList.contains('hidden')) closeHelp();
        else if (state === 'playing') pause();
        else if (state === 'paused' && e.code === 'KeyP') resume();
        return;
      }
      if (
        state === 'menu' &&
        e.code === 'Enter' &&
        !e.repeat &&
        $('helpScreen').classList.contains('hidden')
      ) {
        $('campaign').onclick();
        return;
      }
      if (state !== 'playing') return;
      keys[e.code] = true;
      if (!e.repeat && ['Digit1', 'Digit2', 'Digit3'].includes(e.code))
        switchWeapon(Number(e.code.slice(-1)) - 1);
      if (e.code === 'KeyF' && !e.repeat) squad ? squad.action('pulse') : mission.pulse();
      if (e.code === 'KeyG' && !e.repeat) squad?.action('mark');
      if (e.code === 'KeyJ' && !e.repeat) shoot();
      if (e.code === 'KeyZ' && !e.repeat) input.ads = !input.ads;
      if (e.code === 'KeyR' && !e.repeat) reload();
      if ((e.code === 'KeyQ' || e.code === 'Space') && !e.repeat) dash();
    });
    document.addEventListener('keyup', (e) => {
      keys[e.code] = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (state !== 'playing') return;
      e.preventDefault();
      unlockAudio();
      if (e.pointerType === 'touch') {
        if (!touchLook) {
          touchLook = { id: e.pointerId, x: e.clientX, y: e.clientY };
          canvas.setPointerCapture(e.pointerId);
        }
        return;
      }
      if (e.button === 0) {
        input.fire = true;
        shoot();
        if (document.pointerLockElement !== canvas) {
          dragLook = { id: e.pointerId, x: e.clientX, y: e.clientY };
          canvas.setPointerCapture(e.pointerId);
        }
      }
      if (e.button === 2) {
        input.ads = true;
        if (document.pointerLockElement !== canvas) {
          dragLook = { id: e.pointerId, x: e.clientX, y: e.clientY };
          canvas.setPointerCapture(e.pointerId);
        }
      }
    });
    document.addEventListener('pointermove', (e) => {
      if (state !== 'playing') return;
      if (touchLook && e.pointerId === touchLook.id) {
        look(e.clientX - touchLook.x, e.clientY - touchLook.y, true);
        touchLook.x = e.clientX;
        touchLook.y = e.clientY;
      } else if (document.pointerLockElement === canvas && e.pointerType !== 'touch')
        look(e.movementX, e.movementY);
      else if (dragLook && e.pointerId === dragLook.id) {
        look(e.clientX - dragLook.x, e.clientY - dragLook.y);
        dragLook.x = e.clientX;
        dragLook.y = e.clientY;
      }
    });
    const release = (e) => {
      if (touchLook && e.pointerId === touchLook.id) touchLook = null;
      if (dragLook && e.pointerId === dragLook.id) dragLook = null;
      if (e.pointerType !== 'touch') {
        if (e.button === 0) input.fire = false;
        if (e.button === 2) input.ads = false;
      }
    };
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', release);
    let wasLocked = false;
    document.addEventListener('pointerlockchange', () => {
      lockNotice();
      const locked = document.pointerLockElement === canvas;
      if (wasLocked && !locked && state === 'playing' && !squad) pause();
      wasLocked = locked;
    });
    const joy = $('joystick');
    let joyId = null;
    const joyMove = (e) => {
      const r = joy.getBoundingClientRect(),
        max = r.width * 0.33;
      let x = e.clientX - r.left - r.width / 2,
        y = e.clientY - r.top - r.height / 2;
      const len = Math.hypot(x, y);
      if (len > max) {
        x *= max / len;
        y *= max / len;
      }
      input.joyX = x / max;
      input.joyY = y / max;
      $('joyKnob').style.transform = `translate(${x}px,${y}px)`;
    };
    joy.addEventListener('pointerdown', (e) => {
      if (state !== 'playing') return;
      e.preventDefault();
      joyId = e.pointerId;
      joy.setPointerCapture(e.pointerId);
      joyMove(e);
    });
    joy.addEventListener('pointermove', (e) => {
      if (e.pointerId === joyId) {
        e.preventDefault();
        joyMove(e);
      }
    });
    const releaseJoy = (e) => {
      if (e.pointerId === joyId) {
        joyId = null;
        input.joyX = input.joyY = 0;
        $('joyKnob').style.transform = '';
      }
    };
    joy.addEventListener('pointerup', releaseJoy);
    joy.addEventListener('pointercancel', releaseJoy);
    joy.addEventListener('lostpointercapture', releaseJoy);
    function holdButton(id, prop) {
      const el = $(id);
      el.addEventListener('pointerdown', (e) => {
        if (state !== 'playing') return;
        e.preventDefault();
        unlockAudio();
        input[prop] = true;
        if (prop === 'fire') shoot();
        el.setPointerCapture(e.pointerId);
      });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
        el.addEventListener(ev, (e) => {
          e.preventDefault();
          input[prop] = false;
        });
    }
    const fireButton = $('touchFire');
    fireButton.addEventListener('pointerdown', (e) => {
      if (state === 'playing' && !touchLook) touchLook = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    fireButton.addEventListener('lostpointercapture', release);
    holdButton('touchFire', 'fire');
    holdButton('touchInteract', 'interact');
    $('touchReload').onclick = reload;
    $('touchDash').onclick = dash;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (!squad || link.host())) pause();
      if (document.hidden) resetInput();
      soundtrack();
    });
    window.addEventListener('blur', () => {
      if (!squad && state === 'playing') pause();
      resetInput();
    });
    window.addEventListener('resize', resize);
  }
  function fatal(error) {
    $('loading').classList.add('hidden');
    $('fatal').classList.remove('hidden');
    $('fatalMessage').textContent =
      '画面未能启动。请尝试用 Safari、Chrome 或 Edge 打开，并启用图形加速。' +
      (error?.message ? '（' + error.message + '）' : '');
  }
  async function init() {
    try {
      if (typeof THREE === 'undefined') throw new Error('渲染组件未加载');
      await Promise.all([
        window.loadSurfaceAssets ? window.loadSurfaceAssets(THREE) : Promise.resolve(),
        window.loadNPCAssets
          ? window.loadNPCAssets(THREE, { url: window.ZERO_ASSETS?.characters?.soldier })
          : Promise.resolve(),
      ]);
      try {
        const context = canvas.getContext('webgl2', {
          antialias: true,
          powerPreference: 'high-performance',
          alpha: false,
        });
        if (!context) throw new Error('WebGL unavailable');
        renderer = new THREE.WebGLRenderer({
          canvas,
          context,
          antialias: true,
          powerPreference: 'high-performance',
          alpha: false,
        });
      } catch (webglError) {
        if (typeof window.createSoftwareRenderer !== 'function') throw webglError;
        const fresh = canvas.cloneNode(false);
        canvas.replaceWith(fresh);
        canvas = fresh;
        renderer = window.createSoftwareRenderer(THREE, { canvas });
        softwareMode = true;
      }
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.04;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(72, width / height, 0.06, 900);
      camera.rotation.order = 'YXZ';
      playerPos = vec(0, 1.68, 30);
      dashDirection = vec();
      cameraForward = vec();
      scratch = vec();
      shotOrigin = vec();
      shotDirection = vec();
      world = window.createWorld(THREE, scene);
      world.nav = window.createNavigation(world);
      if (!softwareMode) batchSavings = window.batchScenery(THREE, world.root);
      field = window.createField(THREE, scene, world, softwareMode);
      blastLight = new THREE.PointLight(0xff963b, 0, 11, 2);
      scene.add(blastLight);
      createFriendlyNPCs();
      if (!softwareMode && renderer.isWebGLRenderer && typeof window.createGraphics === 'function')
        graphics = window.createGraphics(THREE, renderer, scene, world);
      document.body.dataset.renderer = softwareMode ? 'compatibility' : 'webgl';
      if ($('renderMode'))
        $('renderMode').textContent = softwareMode
          ? '兼容画面 · 部分光影受限'
          : '人物 · 实景材质 · 完整光影';
      particleGeo = new THREE.IcosahedronGeometry(1, 0);
      combat = window.createCombat(THREE, scene, world, {
        getPlayer: () => ({ position: playerPos, hp, alive: state === 'playing' }),
        hurt,
        effect,
        sound,
        fieldHit: (...args) => mission.hit(...args),
        hit: (hit) => {
          if (!squad) confirmHit(hit);
        },
        getTeam: () => squad?.members,
      });
      mission = window.createMission(THREE, world, field, combat, profile, {
        toast,
        refill,
        prompt,
        sound,
        finish,
        explode,
        effect,
        hurt,
        collision,
        playing: () => state === 'playing',
      });
      mission.menu();
      quality = prefs.quality;
      document.body.classList.toggle('reduced', prefs.reduced);
      createWeapon();
      buildMarkers();
      setupInput();
      setMuted(muted);
      applyQuality();
      terminal = window.createTerminal(world, profile, {
        launch: begin,
        apply: applySettings,
        clock: timeLabel,
        difficulty: () => difficulty,
        inMenu: () => state === 'menu',
        restored() {
          difficulty = prefs.difficulty;
          showDifficulty();
          applySettings();
          terminal.refresh();
        },
      });
      scene.updateMatrixWorld(true);
      state = 'menu';
      $('loading').classList.add('hidden');
      $('menu').classList.remove('hidden');
      link = window.createSquadLink({
        menu,
        unlock: unlockAudio,
        release: resetInput,
        level: () => prefs.difficulty,
        begin(room) {
          begin({ mode: 'classic', squad: room });
        },
        update(room) {
          squad?.changed(room);
          if (room.paused) resetInput();
        },
        pad: (id, pad) => squad?.pad(id, pad),
        frame: (frame) => squad?.sync(frame),
        over: finishTeam,
      });
      link.openInvite();
      // Read-only diagnostics are useful for local smoke checks; gameplay is controlled by the UI.
      window.zeroStation = {
        snapshot: () => ({
          state,
          difficulty,
          hp,
          shield,
          ammo,
          weapon: slot,
          audio: audio.weather?.status() || null,
          batchSavings,
          team: link.describe(),
          cooperation: squad?.summary() || null,
          mission: mission.snapshot(),
          credits: prefs.credits,
          logs: prefs.logs,
          mod: prefs.mod,
          reloading: reloadLeft > 0,
          elapsed,
          captured,
          position: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
          yaw,
          pitch,
          enemies: combat.getEnemies().length,
          npcs: friendlyNPCs.length,
          assets: window.ZERO_ASSET_REPORT
            ? {
                surfaces: window.ZERO_ASSET_REPORT.loaded.length,
                failed: window.ZERO_ASSET_REPORT.failed.length,
                sky: window.ZERO_ASSET_REPORT.environment.loaded,
              }
            : null,
          stats: { ...combat.stats },
          errors: [...errors],
          drawCalls: renderer.info.render.calls,
          graphics: graphics ? graphics.stats() : null,
          graphicsErrors: graphics ? [...graphics.errors] : [],
        }),
      };
      lastFrame = performance.now();
      requestAnimationFrame(loop);
    } catch (error) {
      console.error(error);
      fatal(error);
    }
  }
  requestAnimationFrame(() => setTimeout(init, 25));
})();
