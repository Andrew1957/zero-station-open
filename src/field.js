/* Scene dressing is built once. A retry only changes transforms and visibility. */
window.createField = function (T, scene, world, software) {
  const V = T.Vector3,
    root = new T.Group();
  scene.add(root);
  root.userData.dynamicNPC = true;
  const kit = world.surfaceKit;
  const aircraft = window.createAircraft(T, root, kit);
  const { heli, drone } = aircraft;
  const basic = (color) => new T.MeshBasicMaterial({ color, toneMapped: false });
  const black = kit.material('painted', '#273039'),
    yellow = kit.material('painted', '#d69938');
  const red = kit.material('painted', '#b63d28'),
    alloy = kit.material('metal', '#747e7d'),
    cream = kit.material('painted', '#cac6ac');
  const lime = basic(0xd0ff8f),
    warning = basic(0xff6132),
    blue = basic(0x77eeff),
    gold = basic(0xffcd68);
  const cube = new T.BoxGeometry(),
    cyl = new T.CylinderGeometry(1, 1, 1, 16);
  function part(p, m, x, y, z, w, h, d, g = cube) {
    const o = new T.Mesh(g, m);
    o.scale.set(w, h, d);
    o.position.set(x, y, z);
    p.add(o);
    o.castShadow = true;
    o.receiveShadow = true;
    return o;
  }
  function ring(parent, radius, color, y = 0.08, thickness = 0.09) {
    const o = new T.Mesh(
      new T.RingGeometry(radius - thickness, radius, 64),
      new T.MeshBasicMaterial({
        color,
        side: T.DoubleSide,
        transparent: true,
        opacity: 0.84,
        depthWrite: false,
      })
    );
    o.rotation.x = -Math.PI / 2;
    o.position.y = y;
    parent.add(o);
    return o;
  }
  function item(kind, x, z, y, label) {
    const group = new T.Group();
    group.position.set(x, y, z);
    root.add(group);
    return { kind, group, position: group.position, label };
  }
  function chest(kind, x, z, label) {
    const obj = item(kind, x, z, 0.35, label),
      g = obj.group;
    const body = kind === 'log' ? yellow : kind === 'med' ? cream : black;
    const accent = kind === 'log' ? gold : kind === 'med' ? lime : blue;
    part(g, body, 0, 0, 0, 1.15, 0.55, 0.71);
    part(g, alloy, 0, 0.31, 0, 1.19, 0.1, 0.76);
    for (const s of [-1, 1]) {
      part(g, black, s * 0.42, 0.03, 0, 0.12, 0.71, 0.793);
      part(g, accent, 0, 0.12, s * 0.363, 0.58, 0.073, 0.015);
      if (kind === 'med') part(g, lime, 0, 0.12, s * 0.367, 0.085, 0.31, 0.024);
    }
    part(g, accent, 0, 0.378, 0, 0.56, 0.034, 0.09);
    ring(g, 0.94, accent.color, -0.27, 0.047);
    return obj;
  }
  const logs = [chest('log', -14, 20, '档案'), chest('log', 31, -15, '档案'), chest('log', -10, -34, '档案')];
  const meds = [chest('med', -7, -13, '医疗'), chest('med', 16, 5, '医疗'), chest('med', -27, 11, '医疗')];
  const caches = [
    [-26, 10],
    [-16, -15],
    [17, -31],
    [31, -5],
    [-8, -25],
    [17, 20],
    [-22, -35],
    [8, 4],
  ].map(([x, z]) => chest('loot', x, z, '物资'));
  const barrels = [
    [-9, 11],
    [11, 9],
    [-18, -6],
    [17, -12],
    [5, -22],
    [-6, -30],
    [26, 1],
    [-1, 16],
  ].map(([x, z]) => {
    const b = item('barrel', x, z, 0.72, '油桶'),
      g = b.group;
    part(g, red, 0, 0, 0, 0.45, 1.36, 0.45, cyl);
    for (const y of [-0.67, -0.31, 0.31, 0.67]) part(g, black, 0, y, 0, 0.464, 0.064, 0.464, cyl);
    for (const y of [-0.42, 0.42]) part(g, yellow, 0, y, 0, 0.455, 0.112, 0.455, cyl);
    part(g, warning, 0, 0, 0, 0.452, 0.043, 0.452, cyl);
    return b;
  });
  const jammers = [
    [-16, 14],
    [21, 11],
    [8.3, -26],
  ].map(([x, z], i) => {
    const h = [3.2, 3, 1.8][i] + 0.87;
    const b = item('jammer', x, z, h, '干扰 ' + (i + 1)),
      g = b.group;
    part(g, black, 0, -0.63, 0, 1.56, 0.39, 1.28);
    part(g, yellow, 0, -0.03, 0, 1.36, 1.09, 0.85);
    for (const s of [-1, 1]) {
      part(g, black, s * 0.58, 0.12, 0, 0.18, 1.29, 1.04);
      part(g, alloy, s * 0.58, 1.1, 0, 0.056, 1.48, 0.056);
      part(g, warning, s * 0.58, 1.84, 0, 0.12, 0.21, 0.12);
      for (let y = -0.24; y <= 0.27; y += 0.24) part(g, warning, 0, y, 0.44 * s, 0.84, 0.12, 0.07);
    }
    b.beacon = ring(g, 0.87, 0xff6c31, 0.72, 0.058);
    return b;
  });
  const shock = ring(root, 1, 0x78f4fc, 0.14, 0.04);
  const target = ring(root, 3.9, 0xff582f, 0.13, 0.18),
    countdown = ring(root, 3.86, 0xffb357, 0.14, 0.09);
  const laser = part(
    root,
    new T.MeshBasicMaterial({ color: 0xff5522, opacity: 0.65, transparent: true, depthWrite: false }),
    0,
    0,
    0,
    0.033,
    1,
    0.033,
    cyl
  );
  laser.castShadow = false;
  const perimeter = ring(root, 8, 0x8cffdd);
  perimeter.position.set(23, 0.075, -10);
  const exit = ring(root, 3.56, 0xc5ff7e);
  exit.position.set(0, 0.085, 31);
  const escort = window.createHumanNPC(T, { friendly: true, name: '林遥', height: 1.71 });
  root.add(escort.group);
  const wreck = item('beacon', -19, 7, 0.64, '求救信标');
  part(wreck.group, black, 0, -0.2, 0, 1.43, 0.75, 1.24);
  part(wreck.group, yellow, 0, 0.22, 0, 1.47, 0.16, 1.28);
  part(wreck.group, alloy, 0, 0.69, 0, 0.085, 1.1, 0.085, cyl);
  part(wreck.group, blue, 0, 1.27, 0, 0.18, 0.27, 0.18, cyl);
  ring(wreck.group, 1.3, 0x67ecfc, -0.55);
  const ray = new T.Raycaster(),
    up = new V(0, 1, 0),
    delta = new V();
  const boss = { kind: 'boss', group: drone, position: drone.position, label: '潮汐' };
  const shootable = [...barrels, ...jammers, boss];
  // Sprites face the render camera and must never receive weapon rays.
  for (const obj of shootable) {
    obj.hitMeshes = [];
    obj.group.traverse((part) => {
      if (part.isMesh && !part.material.transparent) obj.hitMeshes.push(part);
    });
  }
  const ships = [];
  for (let i = 0; i < 3; i++) {
    const s = new T.Group();
    root.add(s);
    ships.push(s);
    s.scale.setScalar(i === 0 ? 1.35 : 0.9);
    part(s, black, 0, 0, 0, 22, 2.9, 6);
    part(s, cream, -2, 2.4, 0, 15, 2.2, 5.5);
    part(s, black, -2, 2.75, 0, 15.1, 0.93, 5.56);
    part(s, cream, -3, 4.02, 0, 8, 1.3, 4.8);
    part(s, red, -5, 5.5, 0, 1.45, 2.3, 2.02);
    part(s, alloy, 0, 6, 0, 0.12, 5, 0.12);
    part(s, lime, 0, 8.5, 0, 0.2, 0.23, 0.2);
  }
  function cast(origin, direction, max) {
    ray.set(origin, direction);
    ray.near = 0.01;
    ray.far = max;
    let chosen = null,
      point;
    for (const obj of shootable) {
      if (!obj.group.visible) continue;
      obj.group.updateWorldMatrix(true, true);
      const hit = ray.intersectObjects(obj.hitMeshes, false)[0];
      if (hit && hit.distance < ray.far) {
        chosen = obj;
        point = hit.point;
        ray.far = hit.distance;
      }
    }
    if (!chosen) return null;
    const critical =
      chosen === boss && drone.worldToLocal(point.clone()).distanceTo(new V(0, -0.17, 1.38)) < 0.81;
    return { obj: chosen, point, critical };
  }
  function aim(point, fraction = 1) {
    laser.visible = target.visible = countdown.visible = !!point;
    if (!point) return;
    target.position.set(point.x, 0.13, point.z);
    countdown.position.copy(target.position);
    countdown.scale.setScalar(fraction);
    delta.subVectors(target.position, drone.position);
    laser.scale.y = delta.length();
    laser.position.copy(drone.position).addScaledVector(delta, 0.5);
    laser.quaternion.setFromUnitVectors(up, delta.normalize());
  }
  const port = {
    colliders: world.colliders,
    raycastMeshes: world.raycastMeshes,
    spawnPoints: world.spawnPoints,
  };
  const portable = [...caches, ...meds, ...barrels];
  const locations = portable.map((o) => [o.position.x, o.position.z]);
  const rigLocations = [
    [-20, 22],
    [17, 19],
    [-28, 2],
    [-15, -11],
    [22, -14],
    [1, 0],
    [-9, -35],
    [30, -35],
    [-22, 7],
    [16, -8],
    [3, -28],
    [-10, 14],
    [10, 8],
    [-29, -9],
    [18, -16],
    [-1, 17],
    [7, -14],
    [25, 22],
    [-6, -28],
  ];
  let rig;
  function selectMap(platform) {
    if (platform && !rig) rig = window.createPlatform(T, scene, world, software);
    if (rig) rig.root.visible = platform;
    world.root.visible = !platform;
    scene.userData.platform = platform;
    const map = platform ? rig : port;
    for (const key of ['colliders', 'raycastMeshes', 'spawnPoints']) world[key] = map[key];
    const positions = platform ? rigLocations : locations;
    portable.forEach((o, i) => o.position.set(positions[i][0], o.position.y, positions[i][1]));
    world.nav.rebuild();
  }
  function reset(mode, chapter, mask = 0) {
    const story = mode === 'story',
      raid = mode === 'raid',
      active = story || raid;
    world.weather(
      mode === 'menu'
        ? 'title'
        : raid
          ? chapter === 1
            ? 'rig'
            : 'rain'
          : story
            ? ['mist', 'rain', 'dawn'][chapter]
            : 'day',
      software
    );
    heli.visible = mode === 'menu';
    drone.visible = false;
    shock.visible = false;
    escort.group.visible = story && chapter === 0;
    escort.group.position.set(-16, 0, -23);
    escort.group.rotation.y = 0.25;
    wreck.group.visible = story && chapter === 0;
    for (const o of barrels) o.group.visible = active;
    for (const o of meds) o.group.visible = active;
    logs.forEach((o, i) => (o.group.visible = story && chapter === i));
    caches.forEach((o) => (o.group.visible = raid));
    jammers.forEach((o, i) => {
      o.hp = 74;
      o.group.visible = story && chapter === 1 && !(mask & (1 << i));
    });
    perimeter.visible = exit.visible = false;
    aim(null);
  }
  function animate(t, menu, extracting, pulseLeft) {
    if (rig?.root.visible) rig.animate(t);
    if (menu) {
      heli.position.set(
        5.8 + Math.sin(t * 0.16) * 1.3,
        6.45 + Math.sin(t * 0.61) * 0.21,
        14.25 + Math.cos(t * 0.19) * 0.55
      );
      heli.rotation.set(0.045, -1.04 + Math.sin(t * 0.17) * 0.12, Math.sin(t * 0.62) * 0.035, 'YXZ');
    } else if (extracting) {
      heli.visible = true;
      const a = Math.min(1, extracting / 9),
        approach = (1 - a) ** 2;
      heli.position.set(5 + approach * 26, 2.12 + approach * 14 + Math.sin(t * 2) * 0.12, 33 + approach * 16);
      heli.rotation.set(0.05 * approach, -1.78, 0);
    }
    exit.visible = !!extracting;
    exit.material.opacity = 0.65 + 0.25 * Math.sin(t * 4);
    for (const j of jammers) {
      j.beacon.position.y = 0.8 + (t % 1.6) * 0.68;
      j.beacon.material.opacity = 1 - (t % 1.6) / 1.6;
      j.beacon.scale.setScalar(1 + (t % 1.6) * 0.6);
    }
    shock.visible = pulseLeft > 0;
    if (shock.visible) {
      shock.scale.setScalar(19 * (1 - pulseLeft));
      shock.material.opacity = pulseLeft;
    }
    aircraft.update(t, boss.flash > 0, boss.stun > 0);
    for (let i = 0; i < ships.length; i++) {
      ships[i].position.set(((t * 0.78 + i * 58) % 205) - 108, -0.7 + Math.sin(t + i) * 0.22, -61 - i * 8);
      ships[i].rotation.z = Math.sin(t * 0.7 + i) * 0.024;
    }
  }
  return {
    root,
    heli,
    selectMap,
    reset,
    animate,
    cast,
    aim,
    logs,
    meds,
    caches,
    barrels,
    jammers,
    perimeter,
    escort,
    wreck,
    boss,
    shock,
  };
};
