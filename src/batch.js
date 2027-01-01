/* Collapse immobile opaque objects by material. Keep original matrices for raycasts.
   Only use on immutable geometry, before moving vehicles and objective props are added. */
window.batchScenery = function (THREE, root, exclude = new Set()) {
  const groups = new Map(),
    inverse = new THREE.Matrix4();
  root.updateWorldMatrix(true, true);
  inverse.copy(root.matrixWorld).invert();
  root.traverseVisible((mesh) => {
    if (
      !mesh.isMesh ||
      mesh.isInstancedMesh ||
      mesh.isSkinnedMesh ||
      mesh.children.length ||
      mesh.material.transparent ||
      Array.isArray(mesh.material) ||
      mesh.material.isShaderMaterial ||
      mesh.userData.environmentWater ||
      mesh.renderOrder ||
      !mesh.geometry.attributes.normal ||
      !mesh.geometry.attributes.uv ||
      mesh.geometry.attributes.color
    )
      return;
    for (let p = mesh; p !== root; p = p.parent) if (exclude.has(p)) return;
    const key = [mesh.material.uuid, +mesh.castShadow, +mesh.receiveShadow].join('/');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(mesh);
  });
  const local = new THREE.Matrix4(),
    normal = new THREE.Matrix3(),
    v = new THREE.Vector3();
  let savings = 0;
  for (const items of groups.values()) {
    if (items.length < 3) continue;
    const first = items[0],
      geometry = new THREE.BufferGeometry();
    const xyz = [],
      normals = [],
      uv = [],
      indices = [];
    for (const m of items) {
      const g = m.geometry,
        a = g.attributes,
        base = xyz.length / 3;
      local.multiplyMatrices(inverse, m.matrixWorld);
      normal.getNormalMatrix(local);
      for (let i = 0; i < a.position.count; i++) {
        v.fromBufferAttribute(a.position, i).applyMatrix4(local);
        xyz.push(v.x, v.y, v.z);
        v.fromBufferAttribute(a.normal, i).applyNormalMatrix(normal);
        normals.push(v.x, v.y, v.z);
        uv.push(a.uv.getX(i), a.uv.getY(i));
      }
      const count = g.index ? g.index.count : a.position.count;
      for (let i = 0; i < count; i++) indices.push(base + (g.index ? g.index.getX(i) : i));
      m.visible = false;
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    const combined = new THREE.Mesh(geometry, first.material);
    combined.castShadow = first.castShadow;
    combined.receiveShadow = first.receiveShadow;
    root.add(combined);
    savings += items.length - 1;
  }
  return savings;
};
