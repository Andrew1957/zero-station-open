/* One flood from the target serves every squad member, including the escort. */
window.createNavigation = function (world) {
  const { minX, minZ, maxX, maxZ } = world.bounds;
  const width = maxX - minX + 1,
    size = width * (maxZ - minZ + 1);
  const open = new Uint8Array(size),
    cost = new Int16Array(size),
    queue = new Int32Array(size);
  const neighbors = [-width, -1, 1, width];
  const cell = (x, z) => Math.round(x) - minX + (Math.round(z) - minZ) * width;
  const xOf = (i) => minX + (i % width),
    zOf = (i) => minZ + Math.floor(i / width);
  let target = -1;
  function rebuild() {
    target = -1;
    open.fill(0);
    cost.fill(-1);
    for (let z = minZ + 1; z < maxZ; z++)
      for (let x = minX + 1; x < maxX; x++) {
        if (
          !world.colliders.some(
            (b) =>
              b.height >= 0.45 &&
              x > b.minX - 0.52 &&
              x < b.maxX + 0.52 &&
              z > b.minZ - 0.52 &&
              z < b.maxZ + 0.52
          )
        )
          open[cell(x, z)] = 1;
      }
  }
  function closest(p, reachable = false) {
    const c = cell(p.x, p.z);
    if (open[c] && (!reachable || cost[c] >= 0)) return c;
    let best = -1,
      dist = Infinity;
    for (let dz = -3; dz <= 3; dz++)
      for (let dx = -3; dx <= 3; dx++) {
        const i = c + dz * width + dx;
        if (!open[i] || (reachable && cost[i] < 0)) continue;
        const d = (xOf(i) - p.x) ** 2 + (zOf(i) - p.z) ** 2;
        if (d < dist) {
          best = i;
          dist = d;
        }
      }
    return best;
  }
  function routeTo(p) {
    const next = closest(p);
    if (target === next) return;
    target = next;
    cost.fill(-1);
    if (next < 0) return;
    queue[0] = next;
    cost[next] = 0;
    for (let head = 0, tail = 1; head < tail; head++) {
      const c = queue[head];
      for (const offset of neighbors) {
        const i = c + offset;
        if (!open[i] || cost[i] >= 0) continue;
        queue[tail++] = i;
        cost[i] = cost[c] + 1;
      }
    }
  }
  function step(p, goal) {
    routeTo(goal);
    const c = closest(p, true);
    if (c < 0 || cost[c] <= 1) return goal;
    let best = c;
    for (const d of neighbors) if (cost[c + d] >= 0 && cost[c + d] < cost[best]) best = c + d;
    // Do not clip diagonally through an inside corner.
    const x = xOf(best),
      z = zOf(best);
    if (!open[cell(x, p.z)] || !open[cell(p.x, z)]) return { x: xOf(c), z: zOf(c) };
    return { x, z };
  }
  // Trace the same walkable cells used by the escort. Keep straight runs as one segment.
  function trail(from, goal) {
    routeTo(goal);
    let i = closest(from, true);
    if (i < 0 || target < 0 || cost[i] < 0) return [];
    const points = [{ x: xOf(i), z: zOf(i) }];
    let last = 0;
    while (i !== target) {
      const direction = neighbors.find((d) => cost[i + d] === cost[i] - 1);
      if (!direction) return [];
      if (last && last !== direction) points.push({ x: xOf(i), z: zOf(i) });
      i += direction;
      last = direction;
    }
    if (last) points.push({ x: xOf(i), z: zOf(i) });
    return points;
  }
  rebuild();
  return {
    rebuild,
    step,
    trail,
    reachable: (p, goal) => {
      routeTo(goal);
      return cost[cell(p.x, p.z)] >= 0;
    },
  };
};
