/* Original hard-surface rescue and interceptor aircraft. Local forward is +Z. */
window.createAircraft = function (T, root, kit) {
  const V = T.Vector3;
  const hull = (color, roughness = 0.55, metalness = 0.55) =>
    new T.MeshStandardMaterial({ color, roughness, metalness });
  const lamp = (color) => new T.MeshBasicMaterial({ color, toneMapped: false });
  const charcoal = hull(0x253237),
    ivory = hull(0xe7e2cf),
    orange = hull(0xe45c20),
    steel = hull(0x566165, 0.38, 0.78);
  const glass = hull(0x153342, 0.12, 0.72),
    black = hull(0x101b23),
    light = lamp(0xfff9d1),
    danger = lamp(0xff481a);
  const boxGeo = new T.BoxGeometry(),
    ballGeo = new T.SphereGeometry(1, 18, 12);
  function part(parent, g, m, x, y, z, w = 1, h = 1, d = 1) {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.castShadow = !m.transparent;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  }
  const box = (p, m, ...args) => part(p, boxGeo, m, ...args);
  const ball = (p, m, ...args) => part(p, ballGeo, m, ...args);
  function rod(parent, m, a, b, r, end = r, n = 10) {
    const start = new V(...a),
      delta = new V(...b).sub(start),
      mid = start.addScaledVector(delta, 0.5);
    const o = part(parent, new T.CylinderGeometry(end, r, delta.length(), n), m, ...mid.toArray());
    o.quaternion.setFromUnitVectors(new V(0, 1, 0), delta.normalize());
    return o;
  }
  function group(p, x = 0, y = 0, z = 0) {
    const g = new T.Group();
    g.position.set(x, y, z);
    p.add(g);
    return g;
  }
  function flare(p, x, y, z, color, size) {
    const glow = new T.Sprite(
      new T.SpriteMaterial({
        map: kit.decal('glow'),
        color,
        blending: T.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      })
    );
    glow.position.set(x, y, z);
    glow.scale.set(size, size, 1);
    p.add(glow);
    return glow;
  }
  const heli = group(root),
    drone = group(root);
  const rotors = [];
  function rotor(parent, x, y, z, r, n, accent) {
    const hub = group(parent, x, y, z);
    rod(hub, steel, [0, -0.1, 0], [0, 0.1, 0], r * 0.055);
    for (let i = 0; i < n; i++) {
      const blade = group(hub);
      blade.rotation.y = (i * Math.PI * 2) / n;
      box(blade, charcoal, r * 0.5, 0, 0, r * 0.91, 0.036, 0.055 * r).rotation.x = 0.12;
      box(blade, accent, r * 0.954, 0, 0, r * 0.09, 0.038, 0.055 * r).rotation.x = 0.12;
    }
    const blur = part(
      hub,
      new T.RingGeometry(r * 0.26, r, 40),
      new T.MeshBasicMaterial({
        color: 0x12222b,
        side: T.DoubleSide,
        transparent: true,
        opacity: 0.095,
        depthWrite: false,
      }),
      0,
      0,
      0
    );
    blur.rotation.x = Math.PI / 2;
    rotors.push(hub);
    return hub;
  }
  // Rescue 07, divided cockpit glazing and high-visibility belly.
  ball(heli, ivory, 0, 0.12, -0.26, 1.19, 1.18, 2.68);
  ball(heli, orange, 0, -0.43, 0.02, 1.14, 0.76, 2.48);
  ball(heli, charcoal, 0, -0.84, 0.02, 0.93, 0.41, 2.02);
  ball(heli, glass, 0, 0.29, 1.12, 1.114, 0.97, 1.53);
  rod(heli, charcoal, [0, 0.55, 2.59], [0, 1.22, 1.61], 0.036);
  ball(heli, orange, 0, -0.36, 1.59, 0.88, 0.45, 0.89);
  rod(heli, ivory, [0, 1.21, 1.1], [0, 0.35, 2.66], 0.055);
  rod(heli, ivory, [0, 0.35, 2.66], [0, -0.25, 2.48], 0.06);
  rod(heli, orange, [0, 0.15, -1.5], [0, 0.74, -6.55], 0.68, 0.155, 14);
  for (const z of [-4.7, -5.05])
    rod(
      heli,
      ivory,
      [0, 0.53 + (z + 4.7) * -0.115, z],
      [0, 0.55 + (z + 4.7) * -0.115, z - 0.19],
      0.36 + (z + 4.7) * 0.103,
      0.34 + (z + 4.7) * 0.103,
      14
    );
  box(heli, orange, 0, 1.24, -6.34, 0.16, 2.12, 0.68).rotation.x = -0.38;
  box(heli, ivory, 0, 0.71, -5.55, 2.78, 0.12, 0.53);
  box(heli, orange, 0, 2.18, -6.73, 0.2, 0.22, 0.71);
  const beacon = flare(heli, 0, 2.34, -6.74, 0xff5522, 1.6);
  ball(heli, danger, 0, 2.34, -6.74, 0.08, 0.08, 0.08);
  const tail = rotor(heli, 0.29, 1.18, -6.41, 1.01, 4, ivory);
  tail.rotation.order = 'ZYX';
  tail.rotation.z = Math.PI / 2;
  rod(heli, steel, [0, 1, 0], [0, 1.85, 0], 0.11);
  rotor(heli, 0, 1.8, 0, 5.84, 4, orange);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f4ede0';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#1c3338';
  ctx.font = '900 81px Arial';
  ctx.fillText('RESCUE', 14, 93);
  ctx.fillStyle = '#dc5327';
  ctx.fillRect(387, 0, 125, 128);
  ctx.fillStyle = 'white';
  ctx.fillText('07', 400, 93);
  const tx = new T.CanvasTexture(canvas);
  tx.colorSpace = T.SRGBColorSpace;
  const badge = new T.MeshStandardMaterial({ map: tx });
  for (const s of [-1, 1]) {
    ball(heli, ivory, 0.48 * s, 1.03, -0.52, 0.47, 0.43, 1.55);
    rod(heli, steel, [s * 0.5, 1.05, -1.19], [s * 0.5, 1.18, -2.15], 0.25, 0.21);
    rod(heli, black, [s * 0.5, 1.18, -2.15], [s * 0.5, 1.182, -2.16], 0.167);
    box(heli, ivory, s * 1.109, 0.03, -0.34, 0.16, 1.48, 1.91);
    box(heli, glass, s * 1.196, 0.4, -0.36, 0.036, 0.62, 1.58);
    box(heli, ivory, s * 1.22, 0.42, -0.32, 0.033, 0.69, 0.057);
    box(heli, orange, s * 1.21, -0.55, -0.34, 0.035, 0.32, 1.99);
    box(heli, black, s * 1.23, 0.011, 0.26, 0.05, 0.054, 0.28);
    part(heli, new T.PlaneGeometry(1.43, 0.36), badge, s * 1.225, -0.18, -0.36).rotation.y =
      (s * Math.PI) / 2;
    rod(heli, ivory, [s * 1.04, 0.04, 0.79], [s * 0.83, 1.03, 0.78], 0.055);
    rod(heli, ivory, [s * 1.03, 0.01, 1.5], [s * 0.75, 1.04, 1.27], 0.046);
    for (const z of [-1.2, 1.18]) rod(heli, charcoal, [s * 0.54, -0.78, z], [s * 1.2, -1.58, z], 0.058);
    rod(heli, charcoal, [s * 1.2, -1.58, -2.25], [s * 1.2, -1.58, 1.9], 0.079);
    rod(heli, charcoal, [s * 1.2, -1.58, 1.9], [s * 1.2, -1.38, 2.35], 0.079);
    ball(heli, light, s * 1.37, 0.76, -5.5, 0.08, 0.08, 0.08);
    flare(heli, s * 1.38, 0.76, -5.5, s < 0 ? 0xff3b14 : 0x56ffc3, 1.35);
  }
  ball(heli, charcoal, 0.48, -0.88, 1.55, 0.26, 0.26, 0.26);
  ball(heli, light, 0.48, -1.02, 1.73, 0.17, 0.125, 0.12);
  flare(heli, 0.48, -1.03, 1.8, 0xffe8ae, 2.75);
  const beam = part(
    heli,
    new T.ConeGeometry(1.6, 6, 24, 1, true),
    new T.MeshBasicMaterial({
      color: 0xffefcf,
      transparent: true,
      opacity: 0.047,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
    0.48,
    -3.73,
    2.8
  );
  beam.rotation.x = -0.36;
  const downwash = part(
    root,
    new T.PlaneGeometry(8, 8),
    new T.MeshBasicMaterial({
      map: kit.decal('glow'),
      color: 0xffe8b5,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
    0,
    0.06,
    0
  );
  downwash.rotation.x = -Math.PI / 2;
  // Interceptor: central heat exchanger and four independent vectored fans.
  const core = lamp(0xff5329);
  ball(drone, black, 0, 0, 0, 1.8, 0.83, 1.95);
  box(drone, steel, 0, 0.37, -0.25, 2.6, 0.78, 2.84).rotation.x = 0.09;
  ball(drone, core, 0, -0.17, 1.38, 0.72, 0.57, 0.65);
  const eye = flare(drone, 0, -0.22, 2.15, 0xff5926, 4);
  rod(drone, black, [0, 0.55, -1], [0, 1.4, -1.3], 0.05);
  for (const s of [-1, 1]) {
    box(drone, charcoal, s * 1.08, 0.03, 0.58, 0.67, 1.34, 2.59).rotation.z = -s * 0.32;
    box(drone, danger, s * 1.06, 0.21, 1.9, 0.48, 0.097, 0.052);
    for (let i = 0; i < 6; i++)
      box(drone, black, s * 0.68, 0.85, -1.1 + i * 0.27, 0.89, 0.22, 0.09).rotation.x = -0.22;
    rod(drone, steel, [s * 1.17, -0.69, 0.5], [s * 1.17, -0.69, 2.18], 0.22, 0.17);
    for (const z of [-1.59, 1.59]) {
      rod(drone, charcoal, [s * 0.9, 0.13, 0], [s * 2.89, 0.26, z], 0.24);
      part(drone, new T.TorusGeometry(1.09, 0.146, 8, 24), steel, s * 2.89, 0.26, z).rotation.x = Math.PI / 2;
      rotor(drone, s * 2.89, 0.23, z, 1, 3, danger);
      box(drone, danger, s * 2.89, 0.24, z + 1.1, 0.48, 0.081, 0.09);
      flare(drone, s * 2.89, 0.2, z + 1.24, 0xff451a, 1.16);
    }
  }
  function update(t, hit, stun) {
    for (let i = 0; i < rotors.length; i++)
      rotors[i].rotation.y = t * (i === 0 ? 45 : i === 1 ? 22 : i % 2 ? 32 : -32);
    beacon.material.opacity = Math.sin(t * 5) > 0.5 ? 1 : 0.08;
    eye.material.opacity = 0.7 + 0.3 * Math.sin(t * 6);
    core.color.setHex(stun ? 0x65eeff : hit ? 0xffffff : 0xff5329);
    downwash.visible = heli.visible;
    if (heli.visible) {
      const d = 1.75 + heli.position.y * 0.4;
      downwash.position.set(
        heli.position.x + Math.sin(heli.rotation.y) * d,
        0.065,
        heli.position.z + Math.cos(heli.rotation.y) * d
      );
    }
  }
  return { heli, drone, update };
};
