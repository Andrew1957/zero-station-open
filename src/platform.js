/* RIG 19: an isolated offshore drilling deck with a covered central lane. */
window.createPlatform = function (T, scene, world, software) {
  const kit = world.surfaceKit,
    root = new T.Group(),
    colliders = [],
    raycastMeshes = [];
  root.name = 'RIG 19';
  scene.add(root);
  const paint = (color, roughness = 0.63) => kit.material('painted', color, { roughness, metalness: 0.35 });
  const white = paint('#ebe4ce'),
    dark = paint('#263842'),
    amber = paint('#f2a43d'),
    orange = paint('#da582c'),
    turquoise = paint('#37798b');
  const zinc = kit.material('metal', '#8e9b9d'),
    rust = kit.material('rust', '#cab4a1');
  const basic = (c) => new T.MeshBasicMaterial({ color: c, toneMapped: false });
  const warm = basic('#ffdb87'),
    cold = basic('#9bedfb'),
    red = basic('#ff4938');
  function box(mat, x, y, z, w, h, d, solid = false) {
    const g = kit.boxGeometry(w, h, d, mat.userData.textureTileMeters || 2);
    const m = new T.Mesh(g, mat);
    m.position.set(x, y, z);
    root.add(m);
    m.receiveShadow = true;
    m.castShadow = y > 0 && h > 0.08;
    if (solid) {
      raycastMeshes.push(m);
      if (y - h / 2 < 0.42)
        colliders.push({
          minX: x - w / 2,
          maxX: x + w / 2,
          minZ: z - d / 2,
          maxZ: z + d / 2,
          height: y + h / 2,
        });
    }
    return m;
  }
  function beam(m, a, b, r = 0.23) {
    const p = new T.Vector3(...a),
      d = new T.Vector3(...b).sub(p);
    const o = box(m, ...p.addScaledVector(d, 0.5).toArray(), r, d.length(), r);
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return o;
  }
  function label(text, x, y, z, w, h, color, flat = false) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const a = c.getContext('2d');
    a.fillStyle = color;
    a.font = '900 95px Arial';
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    a.fillText(text, 256, 65, 496);
    const tx = new T.CanvasTexture(c);
    tx.colorSpace = T.SRGBColorSpace;
    const o = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false })
    );
    o.position.set(x, y, z);
    if (flat) o.rotation.x = -Math.PI / 2;
    root.add(o);
  }
  function glow(x, y, z, color, size) {
    const xray = new T.Sprite(
      new T.SpriteMaterial({
        map: kit.decal('glow'),
        color,
        opacity: 0.65,
        blending: T.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      })
    );
    xray.position.set(x, y, z);
    xray.scale.set(size, size, 1);
    root.add(xray);
    return xray;
  }
  function lamp(x, y, z, color) {
    box(color, x, y, z, 2, 0.14, 0.17);
    glow(x, y, z + 0.12, color.color, 3);
    const point = new T.PointLight(color.color, 30, 11, 2);
    point.position.set(x, y - 0.3, z + 0.18);
    root.add(point);
  }
  const sea = kit.material('water', '#234560', { roughness: 0.24, metalness: 0.53 });
  box(sea, 0, -4, 0, 540, 0.3, 540);
  box(kit.material('asphalt', '#839594', { roughness: 0.56, metalness: 0.34 }), 0, -0.7, -1.5, 81, 1.4, 84);
  for (let x = -36; x <= 36; x += 9) {
    box(dark, x, 0.009, -1.5, 0.068, 0.016, 84);
    for (let z = -40; z < 39; z += 8) box(z % 3 ? amber : white, x + 0.18, 0.023, z, 0.11, 0.01, 3);
  }
  for (let z = -40; z < 39; z += 8) box(zinc, 0, 0.014, z, 80, 0.014, 0.081);
  for (const side of [-1, 1]) {
    for (const y of [0.22, 0.69, 1.14]) {
      box(amber, side * 39.5, y, -1.5, 0.12, 0.09, 82);
      box(amber, 0, y, side * 41 - 1.5, 79, 0.09, 0.12);
    }
    for (let i = -39; i <= 39; i += 3) {
      box(dark, side * 39.5, 0.6, i - 1.5, 0.12, 1.2, 0.12);
      box(dark, i, 0.6, side * 41 - 1.5, 0.12, 1.2, 0.12);
      if (i % 12 === 0) {
        box(warm, side * 39.5, 1.32, i - 1.5, 0.24, 0.22, 0.24);
        glow(side * 39.5, 1.32, i - 1.5, 0xffab48, 1.7);
      }
    }
    for (const x of [4, 11, 24, 36]) box(white, side * x, 0.026, -1.5, 0.085, 0.02, 81);
  }
  const pad = new T.Mesh(new T.RingGeometry(3.45, 3.64, 64), warm);
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(0, 0.06, 31);
  root.add(pad);
  label('H', 0, 0.063, 31, 8, 4, '#fff5d3', true);
  label('RIG 19', 0, 0.06, 21, 6, 2.3, '#ffd182', true);
  function cargo(x, z, w, d, m, levels = 1) {
    const height = 2.8 * levels;
    box(m, x, height / 2, z, w, height, d, true);
    for (const s of [-1, 1]) {
      for (const y of [0.09, height - 0.09]) box(zinc, x, y, z + (s * d) / 2, w + 0.14, 0.17, 0.15);
      for (let j = -w / 2 + 0.16; j < w / 2; j += 0.56)
        box(m, x + j, height / 2, z + (s * d) / 2, 0.09, height, 0.12);
      for (let j = -d / 2 + 0.16; j < d / 2; j += 0.57)
        box(m, x + (s * w) / 2, height / 2, z + j, 0.12, height, 0.09);
      for (const b of [-1, 1]) box(dark, x + (s * w) / 2, height / 2, z + (b * d) / 2, 0.13, height, 0.13);
      box(amber, x + s * 0.25 * w, height - 0.27, z + d / 2 + 0.07, 0.52, 0.13, 0.02);
    }
    label('S / ' + Math.abs(x), x, 1.52, z + d / 2 + 0.091, Math.min(w * 0.66, 3), 0.91, '#eee8cf');
  }
  cargo(-16, 13, 8, 3, orange, 2);
  cargo(14, 14, 4, 8, turquoise);
  cargo(26, 6, 13, 3, rust);
  cargo(-25, -5, 4, 11, turquoise);
  cargo(-16, -24, 11, 4, orange);
  cargo(13, -20, 4, 10, rust, 2);
  cargo(25, -30, 6, 4, turquoise);
  cargo(-8, 4, 3, 4, white);
  // Offshore processing towers and striped service pipes.
  for (const s of [-1, 1]) {
    for (const z of [-23, 17]) {
      const x = 31 * s;
      box(dark, x, 0.35, z, 6, 0.7, 6, true);
      for (const dx of [-1.38, 1.38]) {
        const vessel = new T.Mesh(new T.CylinderGeometry(1.28, 1.28, 7.7, 20), white);
        vessel.position.set(x + dx, 4.5, z);
        vessel.castShadow = true;
        root.add(vessel);
        raycastMeshes.push(vessel);
        for (const y of [1.5, 4.6, 7.6]) {
          const hoop = new T.Mesh(new T.TorusGeometry(1.3, 0.12, 6, 24), orange);
          hoop.position.set(x + dx, y, z);
          hoop.rotation.x = Math.PI / 2;
          root.add(hoop);
        }
      }
      box(zinc, x, 8.52, z, 5, 0.32, 0.48);
      box(red, x, 8.82, z, 0.26, 0.27, 0.26);
      glow(x, 8.82, z, 0xff3425, 2);
    }
    for (const z of [-11, 10]) {
      box(orange, s * 6, 4.5, z, 0.83, 9, 0.88, true);
      box(dark, s * 6, 1, z, 1.6, 2, 1.6, true);
      box(amber, s * 6, 1.8, z, 1.7, 0.29, 1.7);
      beam(orange, [s * 6, 5, z], [s * 3, 8, z], 0.33);
    }
    for (let y = 9; y < 30; y += 5) {
      const span = (v) => 6 - (v - 9) * 0.175;
      for (const flip of [-1, 1]) {
        const a = span(y),
          b = span(y + 5);
        beam(orange, [s * a, y, flip * a], [s * b, y + 5, flip * b], 0.37);
        beam(amber, [s * a, y, flip * a], [-s * b, y + 5, flip * b]);
        beam(white, [s * a, y, flip * a], [s * b, y + 5, -flip * b]);
        box(zinc, s * a, y, 0, 0.34, 0.28, a * 2);
        box(zinc, 0, y, flip * a, a * 2, 0.28, 0.34);
      }
    }
  }
  box(dark, 0, 8.57, -0.5, 14, 1, 23, true);
  box(orange, 0, 8.2, 10.99, 14.1, 1.72, 0.38);
  label('RIG 19  /  CORE', 0, 8.19, 11.21, 8.5, 1.5, '#fff7cd');
  box(dark, 0, 34, 0, 4, 0.7, 4);
  box(red, 0, 34.8, 0, 0.48, 0.6, 0.48);
  glow(0, 35, 0, 0xff4830, 4);
  lamp(0, 7.2, 11.1, warm);
  lamp(0, 7.2, -11.4, cold);
  lamp(-6, 4, 10.5, cold);
  lamp(6, 4, -10.5, warm);
  for (const z of [-32, 27])
    for (const x of [-21, 22]) {
      box(dark, x, 3.1, z, 0.32, 6.2, 0.32, true);
      box(zinc, x, 6, z, 3, 0.28, 0.65);
      lamp(x, 5.8, z + 0.36, x > 0 ? cold : warm);
    }
  for (const [x, z] of [
    [8, 18],
    [-13, 22],
    [-4, -19],
    [28, -13],
    [-21, 3],
    [5, -33],
    [-26, 27],
  ]) {
    box(zinc, x, 0.62, z, 3.3, 1.24, 1.13, true);
    for (let dx = -1.32; dx < 1.5; dx += 0.43)
      box(amber, x + dx, 0.74, z + 0.58, 0.2, 0.67, 0.045).rotation.z = -0.35;
  }
  const fans = [];
  for (let i = 0; i < 14; i++) {
    const a = (i * Math.PI) / 7,
      x = 83 * Math.sin(a),
      z = 88 * Math.cos(a);
    const shaft = new T.Mesh(new T.CylinderGeometry(0.48, 1.38, 32, 12), white);
    shaft.position.set(x, 12, z);
    root.add(shaft);
    const g = new T.Group();
    g.position.set(x, 28, z);
    g.rotation.y = a + Math.PI;
    root.add(g);
    fans.push(g);
    const hub = new T.Mesh(new T.SphereGeometry(1, 8, 6), orange);
    hub.position.z = 1;
    g.add(hub);
    for (let b = 0; b < 3; b++) {
      const blade = new T.Mesh(new T.CylinderGeometry(0.095, 0.66, 14, 5), white);
      blade.rotation.z = (b * 2 * Math.PI) / 3;
      blade.position.set(-7 * Math.sin(blade.rotation.z), 7 * Math.cos(blade.rotation.z), 1);
      g.add(blade);
    }
  }
  root.updateMatrixWorld(true);
  if (!software) window.batchScenery(T, root, new Set(fans));
  root.visible = false;
  const spawnPoints = [
    [-15, 2],
    [4, -24],
    [18, 7],
    [-18, -16],
    [26, 23],
    [-23, 23],
    [25, -7],
    [-4, 10],
  ].map(([x, z]) => new T.Vector3(x, 0, z));
  return {
    root,
    colliders,
    raycastMeshes,
    spawnPoints,
    animate(time) {
      sea.map.offset.y = time * 0.015;
      fans.forEach((fan, i) => (fan.rotation.z = time * (0.26 + i * 0.016)));
    },
  };
};
