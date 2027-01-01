/* White Egret. Real-time closing shot with a moving hull, wake and a harbor light. */
window.createEpilogue = function (T, scene, kit) {
  const root = new T.Group(),
    f = new T.Group(),
    flock = new T.Group();
  root.add(f, flock);
  scene.add(root);
  root.visible = false;
  const c = (color, metalness = 0.28) => new T.MeshStandardMaterial({ color, roughness: 0.53, metalness });
  const red = c(0xbc4426),
    navy = c(0x172c42),
    warm = c(0xe4dfcd),
    paint = c(0xf9a138),
    steel = c(0x536469, 0.6),
    windowMat = c(0x233e4e, 0.6);
  const light = new T.MeshBasicMaterial({ color: 0xffd199 });
  const box = new T.BoxGeometry(),
    sphere = new T.SphereGeometry(1, 12, 8);
  function mesh(g, m, x, y, z, w = 1, h = 1, d = 1, parent = f) {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.castShadow = true;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  }
  // Cross sections taper at the bow. Each level shares the sheer line.
  const sections = [
    [-12, 2.92, 0.18],
    [-9, 3.26, 0],
    [4, 3.26, 0],
    [8, 2.86, 0.13],
    [11, 1.86, 0.49],
    [13, 0.12, 0.96],
  ];
  function band(bottom, top, lo, hi, m) {
    const p = [],
      idx = [];
    for (const [i, [x, w, rise]] of sections.entries()) {
      for (const s of [-1, 1]) p.push(x, bottom + rise, w * lo * s, x, top + rise, w * hi * s);
      if (i) {
        const a = 4 * (i - 1);
        for (const [j, k] of [
          [0, 1],
          [1, 3],
          [3, 2],
        ])
          idx.push(a + j, a + k, a + k + 4, a + j, a + k + 4, a + j + 4);
      }
    }
    for (const a of [0, 4 * (sections.length - 1)]) idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mat = m.clone();
    mat.side = T.DoubleSide;
    mesh(g, mat, 0, 0, 0);
  }
  band(-1, 0.33, 0.82, 0.89, red);
  band(0.33, 2.3, 0.89, 1, navy);
  band(2.3, 2.49, 1, 1, warm);
  function block(m, ...args) {
    return mesh(box, m, ...args);
  }
  block(warm, -1, 3.5, 0, 17.8, 2.16, 5.85);
  block(navy, -1, 3.94, 0, 17.92, 1.04, 5.93);
  block(warm, -1, 4.59, 0, 18.26, 0.19, 6.31);
  block(red, -1, 4.73, 0, 18.26, 0.12, 6.33);
  block(warm, 1.6, 5.68, 0, 10.7, 1.9, 5.19);
  block(windowMat, 1.6, 6.13, 0, 10.83, 0.87, 5.24);
  block(warm, 1.6, 6.65, 0, 11.14, 0.16, 5.57);
  block(red, -5.4, 5.85, 0, 1.56, 2.32, 1.6).rotation.z = 0.19;
  block(navy, -5.62, 7.12, 0, 1.64, 0.47, 1.72).rotation.z = 0.19;
  for (const s of [-1, 1]) {
    block(red, -1, 2.76, s * 2.944, 17.67, 0.26, 0.038);
    for (let i = -9; i < 8; i++) {
      block(warm, i, 3.94, s * 2.99, 0.11, 1, 0.088);
      block(i % 3 ? windowMat : light, i + 0.46, 3.91, s * 2.98, 0.78, 0.72, 0.042);
      if (i >= -3 && i <= 6) block(warm, i, 6.13, s * 2.66, 0.084, 0.92, 0.12);
    }
    for (const x of [-8, -4.2, 5]) {
      const life = new T.Mesh(new T.TorusGeometry(0.294, 0.09, 8, 18), paint);
      life.position.set(x, 3.15, s * 3.14);
      f.add(life);
      mesh(sphere, navy, x, 1.92, s * 3.23, 0.32, 0.65, 0.28);
    }
    for (const x of [-7, -4.5]) mesh(sphere, paint, x, 5.23, s * 2.45, 1.19, 0.53, 0.56);
    for (let i = -12; i <= 8; i += 1) block(steel, i, 2.97, s * 3.02, 0.045, 0.94, 0.045);
    for (const y of [2.86, 3.38]) block(steel, -2, y, s * 3.02, 20, 0.05, 0.05);
    block(light, 6.88, 6.8, s * 2.32, 0.18, 0.16, 0.18);
    block(steel, 7.08, 6.1, s * 1.05, 0.08, 0.96, 0.14);
    block(steel, 7.12, 4, s * 1.05, 0.08, 1.1, 0.14);
  }
  block(warm, 1, 8.61, 0, 0.15, 4.04, 0.15);
  block(steel, 1, 9.29, 0, 0.088, 0.12, 4.2);
  block(steel, 1, 10.1, 0, 0.088, 0.12, 2.3);
  mesh(sphere, light, 1, 10.69, 0, 0.18, 0.18, 0.18);
  const radar = block(warm, 3.9, 7.52, 0, 0.22, 0.27, 2.93);
  block(steel, 3.9, 7.11, 0, 0.14, 0.88, 0.14);
  mesh(sphere, warm, -2.25, 7.23, 0, 0.68, 0.62, 0.68);
  const board = document.createElement('canvas');
  board.width = 768;
  board.height = 144;
  const ctx = board.getContext('2d');
  ctx.fillStyle = '#f2ebd7';
  ctx.font = 'bold 93px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('白 鹭   /   EGRET', 384, 110, 730);
  const tx = new T.CanvasTexture(board);
  tx.colorSpace = T.SRGBColorSpace;
  mesh(
    new T.PlaneGeometry(6.1, 1.18),
    new T.MeshBasicMaterial({ map: tx, transparent: true }),
    -0.21,
    1.55,
    3.24
  );
  const foam = [];
  for (let i = 0; i < 54; i++) {
    const material = new T.SpriteMaterial({
      map: kit.decal('steam'),
      color: 0xd4f7ff,
      opacity: 0.74,
      transparent: true,
      depthWrite: false,
    });
    const s = new T.Sprite(material);
    root.add(s);
    foam.push(s);
  }
  const birds = [];
  for (let i = 0; i < 7; i++) {
    const bird = new T.Group();
    flock.add(bird);
    bird.position.set((i % 4) * 3, 8 + ((i * 7) % 5), -3 - i * 2);
    birds.push(
      [-1, 1].map((side) => {
        const wing = new T.Group();
        bird.add(wing);
        const feathers = new T.BufferGeometry();
        feathers.setAttribute(
          'position',
          new T.Float32BufferAttribute(
            [
              -0.22,
              0,
              0,
              0.26,
              0,
              0,
              0.16,
              0.11,
              side * 0.52,
              -0.18,
              0.14,
              side * 0.53,
              -0.25,
              0.04,
              side * 1.02,
            ],
            3
          )
        );
        feathers.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4]);
        feathers.computeVertexNormals();
        const ink = navy.clone();
        ink.side = T.DoubleSide;
        mesh(feathers, ink, 0, 0, 0, 1, 1, 1, wing);
        if (side === 1) mesh(sphere, navy, 0, 0, 0, 0.43, 0.072, 0.084, bird);
        return wing;
      })
    );
  }
  // The camera travels with the hull. Swell and shore parallax give it a heading.
  const sea = kit.material('water', '#5794a3', { metalness: 0.31, roughness: 0.24, bumpScale: 0.17 });
  const ocean = new T.PlaneGeometry(460, 360, 144, 130);
  const surface = ocean.attributes.position,
    uv = ocean.attributes.uv;
  for (let i = 0; i < surface.count; i++) {
    // Concentrate geometry near the boat rather than the horizon.
    const x = surface.getX(i),
      y = surface.getY(i);
    const px = x * (0.15 + (0.85 * Math.abs(x)) / 230),
      py = y * (0.14 + (0.86 * Math.abs(y)) / 180);
    surface.setXY(i, px, py);
    uv.setXY(i, px * 0.071, py * 0.094);
  }
  const water = mesh(ocean, sea, 0, -1.49, -63, 1, 1, 1, root);
  water.rotation.x = -Math.PI / 2;
  water.castShadow = false;
  water.receiveShadow = false;
  water.userData.environmentWater = true;
  function waves(t) {
    sea.map.offset.x = t * 0.093;
    if (sea.bumpMap) sea.bumpMap.offset.x = t * 0.093;
    for (let i = 0; i < surface.count; i++) {
      const x = surface.getX(i) + t * 1.7,
        z = surface.getY(i);
      surface.setZ(
        i,
        0.105 * Math.sin(0.68 * x + 0.89 * z + t * 0.36) +
          0.045 * Math.sin(-0.9 * x + 2.1 * z + t) +
          0.03 * Math.sin(x * 3.07 - z * 4.45 - t * 1.4)
      );
    }
    surface.needsUpdate = true;
    ocean.computeVertexNormals();
  }
  // Layers of broken coastal ridgelines instead of repeating silhouettes.
  const shore = new T.Group();
  root.add(shore);
  for (let layer = 0; layer < 3; layer++) {
    const points = [],
      indices = [],
      width = 420;
    for (let i = 0; i < width; i++) {
      const x = (i - width / 2) * 1.39,
        n = x + 91 * layer;
      const h = Math.max(
        0.6,
        (1.25 +
          Math.sin(n * 0.043) * 0.62 +
          Math.sin(n * 0.12) * 0.21 +
          Math.sin(n * 0.35) * 0.11 +
          Math.sin(n * 2.27) * 0.025) *
          (13 - 4.8 * layer)
      );
      const z = -203 + layer * 43 + Math.sin(n * 0.17) * 2.32;
      points.push(x, -3, z + 11, x, h * 0.43, z + 6, x, h, z);
      if (i)
        for (let j = 0; j < 2; j++) {
          const a = i * 3 + j;
          indices.push(a - 3, a, a + 1, a - 3, a + 1, a - 2);
        }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    const m = c([0x917479, 0x49495c, 0x20383c][layer], 0.05);
    m.side = T.DoubleSide;
    mesh(g, m, 0, 0, 0, 1, 1, 1, shore).castShadow = false;
  }
  const glow = (x, y, z, scale, color, parent = root) => {
    const sprite = new T.Sprite(
      new T.SpriteMaterial({
        map: kit.decal('glow'),
        color,
        fog: false,
        depthWrite: false,
        blending: T.AdditiveBlending,
        transparent: true,
      })
    );
    sprite.position.set(x, y, z);
    sprite.scale.set(scale, scale, 1);
    parent.add(sprite);
    return sprite;
  };
  const sunlight = new T.MeshBasicMaterial({ color: 0xffefbc, fog: false, toneMapped: false });
  mesh(new T.SphereGeometry(5.8, 48, 24), sunlight, -37, 28, -219, 1, 1, 1, root).castShadow = false;
  glow(-32.5, 26.4, -204, 134, 0xffb16a);
  glow(-32.5, 26.4, -204, 42, 0xff8f52);
  const jetty = new T.Group();
  shore.add(jetty);
  jetty.position.set(-68, 0, -99);
  const rock = new T.DodecahedronGeometry(1, 1);
  for (let i = 0; i < 21; i++) {
    const x = (i - 10) * 1.75;
    mesh(rock, navy, x, -1 + Math.cos(i * 4.62) * 0.44, Math.sin(i) * 1.67, 2.5, 1.41, 2.8, jetty);
  }
  for (let i = 0; i < 4; i++)
    mesh(
      new T.CylinderGeometry(1.41 - i * 0.13, 1.54 - i * 0.13, 3, 16),
      i % 2 ? red : warm,
      0,
      1.5 + i * 3,
      0,
      1,
      1,
      1,
      jetty
    );
  mesh(new T.CylinderGeometry(1.54, 1.19, 0.66, 20), navy, 0, 12, 0, 1, 1, 1, jetty);
  mesh(new T.CylinderGeometry(0.91, 0.91, 1.8, 16), light, 0, 13.2, 0, 1, 1, 1, jetty);
  mesh(new T.ConeGeometry(1.37, 1.2, 16), red, 0, 14.67, 0, 1, 1, 1, jetty);
  const beacon = glow(0, 13.2, 1, 9, 0xffae6b, jetty);
  let waveTime = -5;
  function update(t, camera, narrow, reduced) {
    const phase = reduced ? 0 : t;
    if (Math.abs(phase - waveTime) > 0.046) {
      waves(phase);
      waveTime = phase;
    }
    shore.position.x = -8 * Math.sin(phase * 0.064);
    beacon.material.opacity = 0.24 + Math.max(0, Math.sin(phase * 1.95)) ** 8;
    root.visible = true;
    f.position.set(0, -1.41 + 0.1 * Math.sin(phase * 1.8), -63);
    f.rotation.x = 0.016 * Math.sin(phase * 1.35);
    f.rotation.z = 0.014 * Math.cos(phase * 0.86);
    radar.rotation.y = phase * 2;
    for (let i = 0; i < foam.length; i++) {
      const a = (i * 0.618 + phase * 0.21) % 1,
        s = i % 2 ? -1 : 1;
      const o = foam[i];
      o.position.set(
        f.position.x + 11 - 38 * a,
        -1.28 + Math.sin(i + phase) * 0.122,
        -63 + s * (2.24 + 6 * a + Math.sin(i * 3.62) * 0.67)
      );
      o.scale.set(7 + 6 * a, 1.26 - a, 1);
      o.material.opacity = (1 - a) * 1.9;
    }
    flock.position.set(f.position.x + 9 + 5 * Math.sin(phase * 0.34), 0, -62);
    birds.forEach((wings, i) =>
      wings.forEach((wing, k) => (wing.rotation.x = (k ? 1 : -1) * (0.12 + 0.52 * Math.sin(phase * 4 + i))))
    );
    camera.position.set(
      f.position.x + 17 + 4 * Math.cos(phase * 0.13),
      7.5 + Math.sin(phase * 0.13) * 1.2,
      -28 + 1.4 * Math.cos(phase * 0.13)
    );
    camera.fov = narrow ? 65 : Math.max(42, 68 / camera.aspect);
    camera.updateProjectionMatrix();
    camera.lookAt(f.position.x - (narrow ? 0 : 10), narrow ? 0 : 1.93, -63);
  }
  return {
    update,
    hide() {
      root.visible = false;
    },
  };
};
