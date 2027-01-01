/* Original, redistributable coastal rescue operator.
 * Only numeric profiles, seed-stable fabric patterns and authored poses below.
 * The mesh, skeleton and three clips are authored here in metres, facing -Z.
 * Run npm run character to regenerate the uncompressed source GLB.
 */
'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { createCanvas } = require('@napi-rs/canvas');
require('../dist/assets/three.min.js');
const T = globalThis.THREE;
const V = T.Vector3,
  Q = T.Quaternion;
const TAU = 2 * Math.PI;
const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const quat = (x, y, z) => new Q().setFromEuler(new T.Euler(x, y, z, 'XYZ'));

// Independent square swatches of ballistic nylon, shell, webbing and glass.
// UVs stay inset to protect the seams of adjacent swatches in the mip chain.
const paint = {
  suit: 0,
  rubber: 1,
  shell: 2,
  web: 3,
  tape: 4,
  iron: 5,
  pouch: 6,
  lining: 7,
  glass: 8,
  grip: 9,
  sole: 10,
  stripe: 11,
  pad: 12,
  signal: 13,
  seam: 14,
  pack: 15,
};
function atlas() {
  const size = 1024,
    color = createCanvas(size, size),
    normal = createCanvas(size, size);
  const c = color.getContext('2d'),
    n = normal.getContext('2d');
  const rgba = c.createImageData(size, size),
    surf = n.createImageData(size, size);
  const palette = [
    '617273',
    '222e36',
    '88968e',
    '344748',
    'd9e9d6',
    '526266',
    '54665f',
    '25373c',
    '497687',
    '323c42',
    '182529',
    'e5893e',
    '404f4a',
    'aff4de',
    '9bac9e',
    '425350',
  ].map((s) => s.match(/../g).map((x) => parseInt(x, 16)));
  let seed = 321923;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const field = Array.from({ length: 32 * 32 }, () => random());
  const at = (x, y) => field[(Math.floor(x) & 31) + 32 * (Math.floor(y) & 31)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4,
        u = x % 256,
        v = y % 256,
        k = (x >> 8) + (y >> 8) * 4;
      const weave = (u + v) % 5 === 0 ? 1 : (u - v) % 4 === 0 ? -0.6 : 0;
      let shade = 1 + (random() - 0.5) * 0.095;
      let grain = weave;
      if (k === 0 || k === 6 || k === 15) {
        const mottled = at(u / 43, v / 27) + 0.57 * at(u / 17, v / 12) + 0.18 * at(u / 7, v / 5);
        shade *= mottled > 1.16 ? 1.16 : mottled < 0.53 ? 0.79 : 1;
        shade += weave * 0.039 + (u % 31 === 0 || v % 31 === 0 ? 0.038 : 0);
      } else if (k === 3 || k === 7 || k === 9 || k === 10) {
        shade += (v % 6 < 2 ? -0.095 : 0.025) + weave * 0.039;
        if (k === 9 && ((u + v) % 14 < 2 || (u - v + 280) % 14 < 2)) shade -= 0.12;
      } else if (k === 8) {
        const t = (v + 0.16 * u) / 256;
        shade = 0.36 + 0.88 * Math.exp(-(((t - 0.45) / 0.17) ** 2)) + 0.32 * (1 - t);
        if (t > 0.405 && t < 0.45) shade += 0.62;
        if (t > 0.54) shade *= 0.69 + 0.17 * at(u / 14, 3);
        grain = 0;
      } else if (k === 2 || k === 12) {
        shade += 0.06 * Math.sin(u * 0.04 + Math.cos(v * 0.05)) + 0.09 * at(u / 24, v / 42);
        if ((u + v * 7) % 129 < 2 && at(u / 68, v / 43) > 0.6) shade += 0.22;
        grain = 0.28 * weave;
      } else if (k === 4 || k === 11 || k === 13) {
        shade += 0.08 * Math.sin((u - v) * 0.12);
        grain = 0.1;
      }
      const edge = Math.min(u, v, 255 - u, 255 - v);
      shade *= 0.8 + 0.2 * clamp(edge / 18);
      if ((k === 3 || k === 6 || k === 15) && (edge === 11 || edge === 12) && (u + v) % 8 < 6)
        shade *= 1.42;
      for (let z = 0; z < 3; z++) rgba.data[i + z] = palette[k][z] * shade;
      rgba.data[i + 3] = 255;
      surf.data[i] = 128 + grain * 8;
      surf.data[i + 1] = 128 + grain * (v % 2 === 0 ? -7 : 7);
      surf.data[i + 2] = 255;
      surf.data[i + 3] = 255;
    }
  c.putImageData(rgba, 0, 0);
  n.putImageData(surf, 0, 0);
  // Two diagonal bars identify the rescue team, independent of text or fonts.
  c.fillStyle = '#c6ece1';
  for (const x of [804, 906]) {
    c.beginPath();
    c.moveTo(x, 785);
    c.lineTo(x + 49, 785);
    c.lineTo(x + 3, 862);
    c.lineTo(x - 20, 862);
    c.closePath();
    c.fill();
  }
  return [normal.toBuffer('image/png'), color.toBuffer('image/png')];
}

const nodes = [],
  joints = [],
  positions = {},
  ids = {},
  parentOf = {};
function bone(name, parent, x, y, z = 0) {
  const pos = new V(x, y, z);
  const node = {
    name,
    translation: pos
      .clone()
      .sub(positions[parent] || new V())
      .toArray(),
  };
  ids[name] = nodes.length;
  positions[name] = pos;
  parentOf[name] = parent;
  if (parent) (nodes[ids[parent]].children ??= []).push(nodes.length);
  joints.push(nodes.length);
  nodes.push(node);
}
bone('Hips', null, 0, 0.967);
bone('Spine', 'Hips', 0, 1.076);
bone('Spine1', 'Spine', 0, 1.2);
bone('Spine2', 'Spine1', 0, 1.35);
bone('Neck', 'Spine2', 0, 1.507, -0.01);
bone('Head', 'Neck', 0, 1.555, -0.018);
bone('HeadTop_End', 'Head', 0, 1.811, -0.021);
for (const side of ['Right', 'Left']) {
  const s = side === 'Right' ? 1 : -1;
  bone(side + 'Shoulder', 'Spine2', s * 0.105, 1.438);
  bone(side + 'Arm', side + 'Shoulder', s * 0.211, 1.432);
  bone(side + 'ForeArm', side + 'Arm', s * 0.275, 1.121, 0.027);
  bone(side + 'Hand', side + 'ForeArm', s * 0.268, 0.851, -0.058);
  bone(side + 'UpLeg', 'Hips', s * 0.099, 0.969);
  bone(side + 'Leg', side + 'UpLeg', s * 0.107, 0.522, -0.02);
  bone(side + 'Foot', side + 'Leg', s * 0.115, 0.095, 0.003);
  bone(side + 'Toe', side + 'Foot', s * 0.115, 0.054, -0.15);
}
const primitive = () => ({ position: [], normal: [], uv: [], indices: [], bones: [], weights: [] });
const solids = primitive(),
  visor = primitive();
function add(name, material, g, xyz, rotate = [0, 0, 0], skin = null) {
  const group = material === 'glass' ? visor : solids;
  const offset = group.position.length / 3;
  const q = quat(...rotate);
  const p = new V(),
    v = new V();
  const data = g.attributes;
  const tile = paint[material];
  if (tile === undefined || ids[name] === undefined) throw Error('Missing surface or joint');
  for (let i = 0; i < data.position.count; i++) {
    p.fromBufferAttribute(data.position, i).applyQuaternion(q);
    p.x += xyz[0];
    p.y += xyz[1];
    p.z += xyz[2];
    v.fromBufferAttribute(data.normal, i).applyQuaternion(q).normalize();
    group.position.push(...p.toArray());
    group.normal.push(...v.toArray());
    const u = ((tile % 4) + 0.034 + 0.932 * data.uv.getX(i)) * 0.25;
    const w = (Math.floor(tile / 4) + 0.034 + 0.932 * (1 - data.uv.getY(i))) * 0.25;
    group.uv.push(u, w);
    const second = skin ? clamp((p.y - skin[1]) / (skin[2] - skin[1])) * 0.46 : 0;
    group.bones.push(ids[name], skin ? ids[skin[0]] : 0, 0, 0);
    group.weights.push(1 - second, second, 0, 0);
  }
  if (g.index) for (const i of g.index.array) group.indices.push(offset + i);
  else for (let i = 0; i < data.position.count; i++) group.indices.push(offset + i);
  g.dispose();
}
// Cross sections run bottom to top. The two end caps are separate rings, so
// smooth fabric normal interpolation does not spill onto the flat ends.
function panel(name, mat, xyz, sections, power = 0.82, steps = 16, rot, skin) {
  const g = new T.BufferGeometry(),
    pts = [],
    uv = [],
    ix = [];
  const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), power);
  const first = sections[0],
    last = sections.at(-1);
  for (let j = 0; j < sections.length; j++) {
    const [y, w, d, x = 0, z = 0] = sections[j];
    for (let i = 0; i <= steps; i++) {
      const angle = TAU * (i / steps - 0.5);
      pts.push(x + w * curve(Math.sin(angle)), y, z - d * curve(Math.cos(angle)));
      uv.push(i / steps, clamp((y - first[0]) / (last[0] - first[0])));
      if (!j || !i) continue;
      const b = pts.length / 3 - 1,
        a = b - steps - 1;
      ix.push(a - 1, b - 1, a, a, b - 1, b);
    }
  }
  for (const cap of [first, last]) {
    const [y, w, d, x = 0, z = 0] = cap;
    const base = pts.length / 3;
    pts.push(x, y, z);
    uv.push(0.5, 0.5);
    for (let i = 0; i < steps; i++) {
      const a = TAU * (i / steps - 0.5),
        dx = curve(Math.sin(a)),
        dz = -curve(Math.cos(a));
      pts.push(x + dx * w, y, z + dz * d);
      uv.push(0.5 + dx * 0.5, 0.5 + dz * 0.5);
      const k = base + i + 1,
        next = base + 1 + ((i + 1) % steps);
      if (cap === last) ix.push(base, next, k);
      else ix.push(base, k, next);
    }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  for (let j = 0; j < sections.length; j++) {
    const i = j * (steps + 1),
      attr = g.attributes.normal;
    const n = new V()
      .fromBufferAttribute(attr, i)
      .add(new V().fromBufferAttribute(attr, i + steps))
      .normalize();
    attr.setXYZ(i, n.x, n.y, n.z);
    attr.setXYZ(i + steps, n.x, n.y, n.z);
  }
  add(name, mat, g, xyz, rot, skin);
}
function pack(name, mat, at, size, rot = [0, 0, 0], bevel = 0.12) {
  const [w, h, d] = size.map((x) => x / 2),
    b = Math.min(w, h, d) * bevel;
  if (!b) return add(name, mat, new T.BoxGeometry(...size), at, rot);
  panel(
    name,
    mat,
    at,
    [
      [-h, w - b, d - b],
      [-h + b, w, d],
      [h - b, w, d],
      [h, w - b, d - b],
    ],
    0.31,
    8,
    rot
  );
}
function oval(name, mat, at, size, rot = [0, 0, 0], steps = 12) {
  const g = new T.SphereGeometry(1, steps, Math.max(5, steps / 2));
  g.scale(...size);
  add(name, mat, g, at, rot);
}
function ring(name, mat, at, r, h, rot = [0, 0, 0], n = 12) {
  add(name, mat, new T.CylinderGeometry(r, r, h, n), at, rot);
}

// Padded dry suit, buoyancy vest and rescue harness.
const zero = [0, 0, 0];
panel(
  'Hips',
  'suit',
  zero,
  [
    [0.883, 0.129, 0.084],
    [0.927, 0.175, 0.117],
    [0.981, 0.176, 0.12],
    [1.065, 0.155, 0.1],
  ],
  0.71
);
panel(
  'Spine1',
  'suit',
  zero,
  [
    [1, 0.155, 0.116],
    [1.08, 0.163, 0.118],
    [1.165, 0.17, 0.111],
    [1.315, 0.207, 0.124],
    [1.39, 0.218, 0.114],
    [1.459, 0.172, 0.092],
    [1.482, 0.1, 0.084],
  ],
  0.84,
  20,
  zero,
  ['Spine', 1.22, 1.04]
);
panel(
  'Spine1',
  'web',
  zero,
  [
    [1.101, 0.17, 0.124],
    [1.125, 0.19, 0.136],
    [1.34, 0.212, 0.15],
    [1.404, 0.179, 0.134],
    [1.427, 0.135, 0.123],
  ],
  0.6
);
panel(
  'Spine2',
  'lining',
  zero,
  [
    [1.415, 0.113, 0.095],
    [1.491, 0.129, 0.128],
    [1.524, 0.114, 0.114],
  ],
  0.79
);
panel(
  'Neck',
  'suit',
  zero,
  [
    [1.478, 0.079, 0.079],
    [1.552, 0.074, 0.076],
    [1.621, 0.07, 0.068],
  ],
  0.9
);
panel(
  'Hips',
  'rubber',
  zero,
  [
    [1.002, 0.177, 0.123],
    [1.016, 0.183, 0.127],
    [1.064, 0.181, 0.125],
    [1.071, 0.175, 0.12],
  ],
  0.64
);
pack('Hips', 'iron', [0, 1.036, -0.13], [0.091, 0.053, 0.026]);
pack('Hips', 'lining', [0, 1.036, -0.147], [0.056, 0.034, 0.009]);
pack('Spine2', 'pouch', [0, 1.318, -0.14], [0.267, 0.162, 0.059]);
for (const y of [1.305, 1.334, 1.365]) {
  pack('Spine2', 'web', [0, y, -0.174], [0.241, 0.017, 0.012]);
  for (const x of [-0.087, -0.03, 0.03, 0.087])
    pack('Spine2', 'seam', [x, y, -0.181], [0.003, 0.014, 0.003], zero, 0);
}
pack('Spine2', 'lining', [0.027, 1.359, -0.187], [0.112, 0.048, 0.013]);
for (const x of [-0.008, 0.013, 0.034])
  pack('Spine2', 'tape', [x, 1.36, -0.196], [0.011, 0.031, 0.006], [0, 0, -0.36], 0);
pack('Spine2', 'stripe', [0.064, 1.36, -0.196], [0.018, 0.03, 0.006], zero, 0);
for (let i = -1; i <= 1; i++) {
  const x = i * 0.087;
  pack('Spine1', 'lining', [x, 1.191, -0.147], [0.084, 0.149, 0.069]);
  pack('Spine1', 'pouch', [x, 1.188, -0.157], [0.079, 0.125, 0.069]);
  pack('Spine1', 'suit', [x, 1.232, -0.188], [0.077, 0.047, 0.015]);
  pack('Spine1', 'web', [x, 1.192, -0.197], [0.017, 0.071, 0.008], zero, 0);
  pack('Spine1', 'iron', [x, 1.19, -0.205], [0.031, 0.026, 0.006], zero, 0);
}
pack('Spine1', 'pack', [0, 1.284, 0.176], [0.287, 0.388, 0.13]);
pack('Spine1', 'pouch', [0, 1.312, 0.238], [0.25, 0.252, 0.078]);
pack('Spine2', 'tape', [0, 1.403, 0.279], [0.204, 0.018, 0.012], zero, 0);
pack('Spine2', 'rubber', [0, 1.352, 0.278], [0.177, 0.058, 0.015]);
for (const x of [-0.054, -0.015, 0.024])
  pack('Spine2', 'stripe', [x, 1.355, 0.289], [0.017, 0.037, 0.008], [0, 0, -0.4], 0);
for (const y of [1.18, 1.226, 1.27]) pack('Spine1', 'web', [0, y, 0.277], [0.242, 0.018, 0.014]);
ring('Spine2', 'rubber', [0.173, 1.489, 0.175], 0.006, 0.29, [0, 0, -0.055], 8);
ring('Spine2', 'iron', [0.179, 1.606, 0.175], 0.009, 0.024, zero, 8);
for (const s of [-1, 1]) {
  pack('Spine2', 'web', [s * 0.143, 1.405, -0.079], [0.071, 0.152, 0.089], [0.61, 0, s * 0.04]);
  pack('Spine2', 'pouch', [s * 0.144, 1.473, 0.019], [0.081, 0.062, 0.201]);
  pack('Spine2', 'iron', [s * 0.146, 1.403, -0.146], [0.069, 0.036, 0.025]);
  pack('Spine2', 'tape', [s * 0.146, 1.424, -0.134], [0.055, 0.011, 0.022]);
  pack('Hips', 'pouch', [s * 0.178, 1.033, -0.052], [0.056, 0.106, 0.099]);
  pack('Hips', 'web', [s * 0.186, 1.061, -0.055], [0.055, 0.037, 0.105]);
  pack('Spine1', 'web', [s * 0.116, 1.282, 0.227], [0.031, 0.369, 0.044]);
}

// Storm hood, visor, respirator, comms cups, helmet crown and headlamp.
panel(
  'Head',
  'rubber',
  zero,
  [
    [1.535, 0.061, 0.068, 0, -0.041],
    [1.591, 0.088, 0.101, 0, -0.027],
    [1.659, 0.095, 0.111, 0, -0.019],
    [1.747, 0.096, 0.1],
    [1.787, 0.069, 0.073],
  ],
  0.85,
  20
);
panel(
  'Head',
  'iron',
  zero,
  [
    [1.619, 0.089, 0.103, 0, -0.026],
    [1.64, 0.103, 0.119, 0, -0.025],
    [1.705, 0.108, 0.121, 0, -0.022],
    [1.724, 0.09, 0.108, 0, -0.019],
  ],
  0.73,
  24
);
oval('Head', 'glass', [0, 1.667, -0.083], [0.108, 0.056, 0.085], [-0.12, 0, 0], 20);
panel(
  'Head',
  'shell',
  zero,
  [
    [1.693, 0.11, 0.123, 0, -0.013],
    [1.716, 0.121, 0.141, 0, -0.018],
    [1.758, 0.114, 0.128, 0, -0.012],
    [1.808, 0.077, 0.088],
    [1.824, 0.04, 0.06],
  ],
  0.86,
  24
);
panel(
  'Head',
  'rubber',
  zero,
  [
    [1.695, 0.114, 0.137, 0, -0.02],
    [1.704, 0.126, 0.151, 0, -0.017],
    [1.716, 0.124, 0.142, 0, -0.015],
  ],
  0.8,
  24
);
pack('Head', 'iron', [0, 1.752, -0.149], [0.076, 0.065, 0.036], [0.3, 0, 0]);
pack('Head', 'rubber', [0, 1.75, -0.165], [0.059, 0.033, 0.024], [0.13, 0, 0]);
for (const x of [-0.012, 0.012])
  ring('Head', 'signal', [x, 1.75, -0.18], 0.009, 0.012, [Math.PI / 2, 0, 0], 10);
panel(
  'Head',
  'pad',
  [0, 0, -0.13],
  [
    [1.535, 0.04, 0.034],
    [1.568, 0.076, 0.056],
    [1.609, 0.061, 0.044],
    [1.637, 0.025, 0.04],
  ],
  0.63,
  12
);
for (let i = 0; i < 3; i++)
  pack(
    'Head',
    'lining',
    [0, 1.561 + i * 0.014, -0.189 + i * 0.002],
    [0.052 - i * 0.004, 0.007, 0.005],
    zero,
    0
  );
for (const s of [-1, 1]) {
  oval('Head', 'rubber', [s * 0.106, 1.64, 0.001], [0.029, 0.069, 0.055]);
  pack('Head', 'pad', [s * 0.122, 1.64, 0.002], [0.03, 0.101, 0.077]);
  pack('Head', 'iron', [s * 0.118, 1.715, 0.014], [0.022, 0.04, 0.142]);
  pack('Head', 'stripe', [s * 0.128, 1.719, 0.015], [0.008, 0.017, 0.079]);
  ring('Head', 'rubber', [s * 0.066, 1.573, -0.127], 0.034, 0.047, [Math.PI / 2, 0, s * 0.83]);
  ring('Head', 'iron', [s * 0.081, 1.573, -0.145], 0.025, 0.026, [Math.PI / 2, 0, s * 0.83]);
  ring('Head', 'lining', [s * 0.091, 1.573, -0.155], 0.018, 0.01, [Math.PI / 2, 0, s * 0.83]);
  pack('Head', 'tape', [s * 0.063, 1.783, -0.03], [0.018, 0.017, 0.148], [0, 0, -s * 0.38]);
}

// Articulated sleeves, hard shells, gloves, cargo trousers and deck boots.
for (const side of ['Right', 'Left']) {
  const s = side === 'Right' ? 1 : -1;
  const arm = side + 'Arm',
    lower = side + 'ForeArm',
    palm = side + 'Hand';
  const thigh = side + 'UpLeg',
    shin = side + 'Leg',
    boot = side + 'Foot';
  panel(
    arm,
    'suit',
    zero,
    [
      [1.097, 0.056, 0.061, s * 0.276, 0.023],
      [1.135, 0.068, 0.064, s * 0.273, 0.021],
      [1.18, 0.064, 0.069, s * 0.264, 0.014],
      [1.212, 0.074, 0.075, s * 0.26, 0.01],
      [1.23, 0.071, 0.07, s * 0.251, 0.007],
      [1.29, 0.078, 0.084, s * 0.243, 0.003],
      [1.363, 0.091, 0.087, s * 0.223, 0],
      [1.409, 0.093, 0.092, s * 0.213, 0],
      [1.46, 0.074, 0.071, s * 0.201, 0],
      [1.487, 0.047, 0.041, s * 0.202, 0],
    ],
    0.94,
    12,
    zero,
    [lower, 1.19, 1.11]
  );
  // A contrasting shoulder panel wraps around the outside of each arm.
  panel(
    arm,
    'shell',
    [s * 0.238, 1.4, 0],
    [
      [-0.094, 0.062, 0.093, s * 0.024],
      [-0.045, 0.079, 0.104, s * 0.012],
      [0.009, 0.083, 0.106],
      [0.062, 0.069, 0.089, -s * 0.018],
      [0.086, 0.058, 0.06, -s * 0.027],
    ],
    0.79,
    12
  );
  pack(arm, 'pack', [s * 0.313, 1.404, 0], [0.017, 0.084, 0.099], [0.04, 0, -s * 0.11]);
  ring(arm, 'stripe', [s * 0.25, 1.286, 0], 0.086, 0.031, [0, 0, s * 0.147]);
  ring(arm, 'tape', [s * 0.253, 1.257, 0.003], 0.083, 0.013, [0, 0, s * 0.147]);
  oval(lower, 'rubber', [s * 0.275, 1.123, 0.026], [0.065, 0.07, 0.069]);
  pack(lower, 'pad', [s * 0.274, 1.12, 0.085], [0.092, 0.108, 0.046], [-0.14, 0, 0]);
  panel(
    lower,
    'suit',
    zero,
    [
      [0.841, 0.038, 0.04, s * 0.267, -0.06],
      [0.868, 0.044, 0.043, s * 0.269, -0.054],
      [0.91, 0.057, 0.053, s * 0.269, -0.041],
      [0.949, 0.05, 0.056, s * 0.27, -0.035],
      [0.98, 0.058, 0.061, s * 0.27, -0.024],
      [1.047, 0.073, 0.07, s * 0.274, 0.002],
      [1.09, 0.065, 0.066, s * 0.275, 0.013],
      [1.14, 0.047, 0.053, s * 0.275, 0.024],
    ],
    0.93,
    12,
    zero,
    [arm, 1.054, 1.126]
  );
  for (const [y, z, r, mat, h] of [
    [0.868, -0.054, 0.053, 'grip', 0.055],
    [0.954, -0.03, 0.063, 'web', 0.028],
    [1.035, -0.001, 0.074, 'web', 0.027],
  ]) {
    ring(lower, mat, [s * 0.27, y, z], r, h, [0.32, 0, 0]);
  }
  pack(lower, 'pad', [s * 0.326, 0.994, -0.019], [0.034, 0.149, 0.097], [0.322, 0, -s * 0.02]);
  pack(
    lower,
    s < 0 ? 'glass' : 'seam',
    [s * 0.344, 0.995, -0.019],
    [0.008, 0.096, 0.062],
    [0.322, 0, -s * 0.02]
  );
  if (s < 0) pack(lower, 'signal', [s * 0.349, 1.021, -0.009], [0.004, 0.008, 0.048], [0.322, 0, 0], 0);
  oval(palm, 'grip', [s * 0.268, 0.816, -0.064], [0.041, 0.068, 0.052]);
  pack(palm, 'pad', [s * 0.294, 0.814, -0.066], [0.025, 0.066, 0.08]);
  for (let i = 0; i < 4; i++) {
    const y = 0.776 + [0.002, -0.007, -0.005, 0.004][i],
      z = -0.095 + 0.021 * i;
    oval(palm, 'rubber', [s * 0.267, y, z], [0.028, 0.028, 0.015], [0, 0, s * 0.27], 8);
  }
  oval(palm, 'grip', [s * 0.24, 0.822, -0.092], [0.022, 0.035, 0.024], [0.41, 0, -s * 0.23], 10);
  panel(
    thigh,
    'suit',
    [s * 0.1, 0, 0],
    [
      [0.512, 0.065, 0.072, 0.007 * s, -0.02],
      [0.566, 0.073, 0.081, 0.006 * s, -0.019],
      [0.605, 0.08, 0.083, 0.005 * s, -0.016],
      [0.634, 0.076, 0.086, 0.004 * s, -0.015],
      [0.69, 0.09, 0.103, 0.004 * s, -0.002],
      [0.774, 0.094, 0.111, 0.004 * s, 0.004],
      [0.85, 0.099, 0.121, 0, 0.01],
      [0.922, 0.097, 0.118, 0, 0.01],
      [0.978, 0.092, 0.097],
    ],
    0.86,
    14,
    zero,
    ['Hips', 0.877, 0.972]
  );
  panel(
    thigh,
    'web',
    [s * 0.103, 0, 0],
    [
      [0.72, 0.097, 0.112],
      [0.756, 0.099, 0.114],
    ],
    0.82,
    12
  );
  pack(thigh, 'pouch', [s * 0.2, 0.747, -0.014], [0.061, 0.16, 0.138], [0.06, 0.19 * s, -0.012 * s]);
  pack(thigh, 'web', [s * 0.224, 0.804, -0.02], [0.034, 0.061, 0.151], [0.06, 0.19 * s, -0.012 * s]);
  pack(thigh, 'seam', [s * 0.242, 0.778, -0.023], [0.012, 0.038, 0.03]);
  oval(shin, 'rubber', [s * 0.107, 0.523, -0.021], [0.076, 0.083, 0.081]);
  panel(
    shin,
    'suit',
    [s * 0.112, 0, 0],
    [
      [0.117, 0.049, 0.051, 0.003 * s, 0.004],
      [0.175, 0.054, 0.057, 0.003 * s, 0.005],
      [0.2, 0.067, 0.068, 0.003 * s, 0.006],
      [0.23, 0.06, 0.071, 0.003 * s, 0.008],
      [0.255, 0.069, 0.074, 0.002 * s, 0.01],
      [0.351, 0.077, 0.086, 0, 0.012],
      [0.405, 0.081, 0.081, 0, 0.005],
      [0.473, 0.069, 0.07, -0.004 * s, -0.012],
      [0.525, 0.066, 0.066, -0.005 * s, -0.019],
    ],
    0.88,
    12,
    zero,
    [thigh, 0.46, 0.526]
  );
  for (const [y, x, z, r] of [
    [0.57, 0.106, -0.018, 0.083],
    [0.458, 0.108, -0.01, 0.079],
  ]) {
    ring(y > 0.51 ? thigh : shin, 'web', [s * x, y, z], r, 0.034);
  }
  pack(shin, 'rubber', [s * 0.107, 0.515, -0.092], [0.141, 0.172, 0.06], [0.11, 0, 0]);
  panel(
    shin,
    'pad',
    [s * 0.107, 0.516, -0.12],
    [
      [-0.077, 0.041, 0.016],
      [-0.036, 0.064, 0.023],
      [0.035, 0.063, 0.024],
      [0.074, 0.047, 0.011],
    ],
    0.6,
    10
  );
  pack(shin, 'iron', [s * 0.107, 0.517, -0.144], [0.072, 0.015, 0.004], zero, 0);
  ring(shin, 'stripe', [s * 0.114, 0.275, 0.006], 0.078, 0.035);
  ring(shin, 'tape', [s * 0.114, 0.31, 0.006], 0.082, 0.012);
  panel(
    boot,
    'rubber',
    [s * 0.115, 0, 0],
    [
      [0.026, 0.069, 0.142, 0, -0.061],
      [0.061, 0.069, 0.142, 0, -0.061],
      [0.098, 0.066, 0.126, 0, -0.045],
      [0.142, 0.063, 0.089, 0, -0.006],
      [0.184, 0.064, 0.074, 0, 0.004],
      [0.21, 0.071, 0.075, 0, 0.005],
      [0.223, 0.068, 0.071, 0, 0.005],
    ],
    0.61,
    14,
    zero,
    [shin, 0.13, 0.216]
  );
  panel(
    boot,
    'sole',
    [s * 0.115, 0, -0.06],
    [
      [0.005, 0.071, 0.144],
      [0.015, 0.075, 0.151],
      [0.041, 0.073, 0.149],
      [0.046, 0.071, 0.145],
    ],
    0.54,
    14
  );
  pack(boot, 'grip', [s * 0.115, 0.071, -0.156], [0.129, 0.065, 0.105], [0.05, 0, 0]);
  // Keep the webbing on the instep as the ankle flexes.
  for (const [y, depth, slope] of [
    [0.12, -0.128, 1.01],
    [0.14, -0.098, 0.72],
    [0.16, -0.084, 0.51],
    [0.18, -0.071, 0.43],
  ]) {
    panel(
      boot,
      'web',
      [s * 0.115, y, depth],
      [
        [-0.006, 0.049, 0.014],
        [0.006, 0.049, 0.014],
      ],
      0.36,
      8,
      [slope, 0, 0],
      [shin, 0.13, 0.216]
    );
  }
}

// Pack one shared skin, two draw calls, and linear pose keys as standard glTF.
const bufferViews = [],
  accessors = [],
  pieces = [];
let size = 0;
function align() {
  const gap = (4 - (size % 4)) % 4;
  if (gap) pieces.push(Buffer.alloc(gap));
  size += gap;
}
function view(bytes, target) {
  align();
  const block = { buffer: 0, byteOffset: size, byteLength: bytes.length };
  if (target) block.target = target;
  bufferViews.push(block);
  pieces.push(bytes);
  size += bytes.length;
  return bufferViews.length - 1;
}
function accessor(values, type, componentType = 5126, range = false, target = 0) {
  const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
  if (!values.length || values.length % width || !values.every(Number.isFinite))
    throw Error('Invalid ' + type + ' buffer');
  if (
    componentType === 5123 &&
    values.some((value) => value < 0 || value > 65534 || !Number.isInteger(value))
  )
    throw Error('Index overflow');
  const array = componentType === 5126 ? new Float32Array(values) : new Uint16Array(values);
  const obj = {
    bufferView: view(Buffer.from(array.buffer), target),
    componentType,
    count: array.length / width,
    type,
  };
  if (range) {
    obj.min = Array(width).fill(Infinity);
    obj.max = Array(width).fill(-Infinity);
    for (let i = 0; i < array.length; i++) {
      const j = i % width;
      obj.min[j] = Math.min(obj.min[j], array[i]);
      obj.max[j] = Math.max(obj.max[j], array[i]);
    }
  }
  accessors.push(obj);
  return accessors.length - 1;
}
const primitives = [solids, visor].map((p, material) => ({
  attributes: {
    POSITION: accessor(p.position, 'VEC3', 5126, true, 34962),
    NORMAL: accessor(p.normal, 'VEC3', 5126, false, 34962),
    TEXCOORD_0: accessor(p.uv, 'VEC2', 5126, false, 34962),
    JOINTS_0: accessor(p.bones, 'VEC4', 5123, false, 34962),
    WEIGHTS_0: accessor(p.weights, 'VEC4', 5126, false, 34962),
  },
  indices: accessor(p.indices, 'SCALAR', 5123, false, 34963),
  material,
}));
const inverseBindMatrices = accessor(
  joints.flatMap((j) => {
    const p = positions[nodes[j].name];
    return new T.Matrix4().makeTranslation(-p.x, -p.y, -p.z).toArray();
  }),
  'MAT4'
);
const meshNode = nodes.length;
nodes.push({ name: 'Breakwater', mesh: 0, skin: 0 });

// One stride is the time between successive contacts of the same boot.
// Use a two-link leg solve to place the boot on deck in the stance phase.
function pose(mode, t) {
  const idle = mode === 'Idle',
    run = mode === 'Run',
    phi = t * TAU;
  const swing = Math.sin(phi),
    turn = Math.cos(phi);
  const hips = idle
    ? 0.946 + Math.sin(phi) * 0.004
    : run
      ? 0.872 - 0.055 * Math.cos(2 * phi - 2.11)
      : 0.909 - 0.026 * Math.cos(2 * phi - 0.27);
  const out = {};
  const rot = (name, x = 0, y = 0, z = 0) => {
    out[name] = quat(x, y, z).toArray();
  };
  out.xyz = [swing * (idle ? 0.007 : run ? 0.012 : 0.028), hips, 0];
  rot('Hips', 0, idle ? 0.014 * swing : 0.075 * turn, 0.022 * swing);
  rot(
    'Spine',
    idle ? -0.021 + 0.012 * turn : run ? -0.16 : -0.047,
    idle ? 0.025 * turn : -0.118 * turn,
    -0.03 * swing
  );
  rot('Spine1', idle ? -0.032 + 0.013 * turn : -0.045, idle ? -0.012 * swing : -0.063 * turn);
  rot('Spine2', 0.015 + 0.01 * turn, -0.017 * turn);
  rot(
    'Head',
    idle ? 0.016 + 0.027 * swing : run ? 0.103 : 0.055,
    idle ? 0.117 * swing : 0.102 * turn,
    0.014 * swing
  );
  for (const side of ['Right', 'Left']) {
    const s = side === 'Right' ? 1 : -1;
    const phase = (t + (s < 0 ? 0.5 : 0)) % 1;
    const ground = run ? 0.356 : 0.541;
    const stride = run ? 0.351 : 0.375;
    const a = phase / ground,
      b = clamp((phase - ground) / (1 - ground));
    const z = idle ? s * 0.052 : phase < ground ? stride * (2 * a - 1) : stride * Math.cos(Math.PI * b);
    const lift = idle
      ? 0
      : (run ? 0.29 : 0.114) * Math.sin(Math.PI * b) * (1 + 0.32 * Math.cos(Math.PI * b));
    const depth = hips + 0.002 - 0.095 - lift;
    const length = clamp(Math.hypot(depth, z), 0.18, 0.8749);
    const angle = Math.atan2(-z, depth);
    const knee = Math.acos(
      clamp((length * length - 0.448 * 0.448 - 0.428 * 0.428) / (2 * 0.448 * 0.428), -1, 1)
    );
    const hip = angle + Math.atan2(0.428 * Math.sin(knee), 0.448 + 0.428 * Math.cos(knee));
    rot(side + 'UpLeg', hip - 0.045, s * -0.045, s * (idle ? 0.026 : 0.002));
    rot(side + 'Leg', -knee + 0.098);
    rot(
      side + 'Foot',
      knee - hip - 0.053 - (run ? 0.79 : 0.4) * Math.sin(TAU * b) * Math.sin(Math.PI * b),
      -0.028 * s
    );
    rot(side + 'Toe', 0.1 * Math.sin(Math.PI * b));
    rot(
      side + 'Arm',
      idle ? 0.07 + 0.045 * swing * s : -s * turn * (run ? 0.54 : 0.34),
      -0.04 * s,
      s * (idle ? 0.035 : 0.062)
    );
    rot(side + 'ForeArm', idle ? 0.105 : run ? 0.77 : 0.337);
  }
  return out;
}
function clip(name, duration, frames) {
  const poses = Array.from({ length: frames + 1 }, (_, i) => pose(name, (i % frames) / frames));
  const time = accessor(
    poses.map((_, i) => (duration * i) / frames),
    'SCALAR',
    5126,
    true
  );
  const channels = [],
    samplers = [];
  for (const key of Object.keys(poses[0])) {
    const trans = key === 'xyz';
    const output = accessor(
      poses.flatMap((frame) => frame[key]),
      trans ? 'VEC3' : 'VEC4'
    );
    const target = { node: ids[trans ? 'Hips' : key], path: trans ? 'translation' : 'rotation' };
    channels.push({ sampler: samplers.length, target });
    samplers.push({ input: time, output, interpolation: 'LINEAR' });
  }
  return { name, channels, samplers };
}
const animations = [clip('Idle', 3.8, 32), clip('Walk', 1.0, 32), clip('Run', 0.66, 32)];
const images = atlas().map((bytes) => ({ bufferView: view(bytes), mimeType: 'image/png' }));
const definition = {
  asset: { version: '2.0', generator: 'Zero Station rescue operator generator' },
  scene: 0,
  scenes: [{ nodes: [0, meshNode] }],
  nodes,
  skins: [{ joints, skeleton: 0, inverseBindMatrices }],
  meshes: [{ name: 'Breakwater', primitives }],
  animations,
  materials: ['Field kit', 'Visor'].map((name, i) => ({
    name,
    pbrMetallicRoughness: {
      metallicFactor: i ? 0.14 : 0.035,
      roughnessFactor: i ? 0.25 : 0.82,
      baseColorTexture: { index: 1 },
    },
    normalTexture: { index: 0, scale: 0.65 },
  })),
  textures: [{ source: 0 }, { source: 1 }],
  images,
  accessors,
  bufferViews,
  buffers: [{ byteLength: size }],
};
align();
const json = Buffer.from(JSON.stringify(definition));
const header = Buffer.alloc(20);
const padding = Buffer.alloc((4 - (json.length % 4)) % 4, 32);
header.write('glTF');
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + json.length + padding.length + size, 8);
header.writeUInt32LE(json.length + padding.length, 12);
header.write('JSON', 16);
const bin = Buffer.alloc(8);
bin.writeUInt32LE(size);
bin.write('BIN\0', 4);
const glb = Buffer.concat([header, json, padding, bin, ...pieces]);
const file = path.join(__dirname, '../assets/characters/responder.glb');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, glb);
console.log(
  JSON.stringify({
    bytes: glb.length,
    joints: joints.length,
    triangles: (solids.indices.length + visor.indices.length) / 3,
    clips: animations.map((a) => a.name),
  })
);
