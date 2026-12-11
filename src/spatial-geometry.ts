export interface Position3 {
  /** X 轴坐标，单位：米。 */
  x: number;
  /** Y 轴高度，单位：米。 */
  y: number;
  /** Three.js 场景的 Z 轴坐标，单位：米。 */
  z: number;
}

export interface PointXZ {
  /** X 轴坐标，单位：米。 */
  x: number;
  /** Three.js 场景的 Z 轴坐标，单位：米。 */
  z: number;
}

export interface Solid {
  min: Position3;
  max: Position3;
  walkable: boolean;
  footprint?: readonly PointXZ[];
  ramp?: {
    heightAtMinX: number;
    heightAtMaxX: number;
  };
}

export interface MovementSettings {
  /** 角色碰撞半径，单位：米。 */
  radius: number;
  /** 角色碰撞高度，单位：米。 */
  height: number;
  /** 允许跨越的最大高度差，单位：米。 */
  maxStep: number;
  /** 地图在 X/Z 平面的移动边界。 */
  bounds: {
    /** X 轴移动边界下限，单位：米。 */
    minX: number;
    /** X 轴移动边界上限，单位：米。 */
    maxX: number;
    /** Z 轴移动边界下限，单位：米。 */
    minZ: number;
    /** Z 轴移动边界上限，单位：米。 */
    maxZ: number;
  };
}

const epsilon = 1e-6;

function polygonArea(points: readonly PointXZ[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    area += a.x * b.z - b.x * a.z;
  }
  return area;
}

export function containsFootprint(solid: Solid, x: number, z: number): boolean {
  if (x < solid.min.x - epsilon || x > solid.max.x + epsilon ||
      z < solid.min.z - epsilon || z > solid.max.z + epsilon) return false;
  if (!solid.footprint) return true;
  const winding = Math.sign(polygonArea(solid.footprint));
  return solid.footprint.every((a, i, points) => {
    const b = points[(i + 1) % points.length];
    return winding * ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) >= -epsilon;
  });
}

function overlapsFootprint(solid: Solid, x: number, z: number, radius: number): boolean {
  const closestX = Math.max(solid.min.x, Math.min(x, solid.max.x));
  const closestZ = Math.max(solid.min.z, Math.min(z, solid.max.z));
  if ((x - closestX) ** 2 + (z - closestZ) ** 2 >= radius ** 2) return false;
  if (!solid.footprint || containsFootprint(solid, x, z)) return true;
  return solid.footprint.some((a, i, points) => {
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    return (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2 < radius ** 2;
  });
}

function surfaceHeight(solid: Solid, x: number): number {
  if (!solid.ramp) return solid.max.y;
  const fraction = Math.max(0, Math.min(1, (x - solid.min.x) / (solid.max.x - solid.min.x)));
  return solid.ramp.heightAtMinX + fraction * (solid.ramp.heightAtMaxX - solid.ramp.heightAtMinX);
}

function canStand(solids: readonly Solid[], x: number, y: number, z: number, settings: MovementSettings): boolean {
  const { radius, height, maxStep, bounds } = settings;
  if (x < bounds.minX + radius || x > bounds.maxX - radius ||
      z < bounds.minZ + radius || z > bounds.maxZ - radius) return false;
  return !solids.some(solid => {
    if (solid.min.y >= y + height - epsilon) return false;
    if (!overlapsFootprint(solid, x, z, radius)) return false;
    const closestZ = Math.max(solid.min.z, Math.min(z, solid.max.z));
    const distanceZ = z - closestZ;
    let top = solid.max.y;
    if (solid.ramp) {
      const reachX = Math.sqrt(Math.max(0, radius ** 2 - distanceZ ** 2));
      const uphillX = solid.ramp.heightAtMaxX >= solid.ramp.heightAtMinX ? x + reachX : x - reachX;
      top = surfaceHeight(solid, uphillX);
    }
    return top > y + maxStep + epsilon;
  });
}

export function standableHeights(
  solids: readonly Solid[], x: number, z: number, settings: MovementSettings
): number[] {
  const heights = solids.filter(solid => solid.walkable && containsFootprint(solid, x, z))
    .map(solid => surfaceHeight(solid, x))
    .filter(y => canStand(solids, x, y, z, settings));
  return heights.filter((height, index) => heights.findIndex(other => Math.abs(other - height) < epsilon) === index);
}

function moveAxis(
  solids: readonly Solid[], position: Position3, x: number, z: number, settings: MovementSettings
): Position3 {
  const surfaces = solids
    .filter(solid => solid.walkable && containsFootprint(solid, x, z))
    .map(solid => surfaceHeight(solid, x))
    .filter(y => Math.abs(y - position.y) <= settings.maxStep + epsilon)
    .sort((a, b) => b - a);
  for (const y of surfaces) {
    if (canStand(solids, x, y, z, settings)) return { x, y, z };
  }
  return position;
}

export function movePlayer(
  solids: readonly Solid[], start: Position3, dx: number, dz: number, settings: MovementSettings
): Position3 {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08));
  let position = start;
  for (let i = 0; i < steps; i++) {
    position = moveAxis(solids, position, position.x + dx / steps, position.z, settings);
    position = moveAxis(solids, position, position.x, position.z + dz / steps, settings);
  }
  return position;
}

function platformOverlapsSolid(platform: Solid, other: Solid): boolean {
  if (platform.max.y <= other.min.y + epsilon || platform.min.y >= other.max.y - epsilon ||
      platform.max.x <= other.min.x + epsilon || platform.min.x >= other.max.x - epsilon ||
      platform.max.z <= other.min.z + epsilon || platform.min.z >= other.max.z - epsilon) return false;
  if (other.footprint) {
    for (let i = 0; i < other.footprint.length; i++) {
      const a = other.footprint[i], b = other.footprint[(i + 1) % other.footprint.length];
      const nx = b.z - a.z, nz = a.x - b.x;
      const platformMin = Math.min(platform.min.x * nx, platform.max.x * nx) +
        Math.min(platform.min.z * nz, platform.max.z * nz);
      const platformMax = Math.max(platform.min.x * nx, platform.max.x * nx) +
        Math.max(platform.min.z * nz, platform.max.z * nz);
      const projections = other.footprint.map(point => point.x * nx + point.z * nz);
      if (platformMax <= Math.min(...projections) + epsilon ||
          Math.max(...projections) <= platformMin + epsilon) return false;
    }
  }
  if (other.ramp) {
    const uphillX = other.ramp.heightAtMaxX >= other.ramp.heightAtMinX ?
      Math.min(platform.max.x, other.max.x) : Math.max(platform.min.x, other.min.x);
    if (surfaceHeight(other, uphillX) <= platform.min.y + epsilon) return false;
  }
  return true;
}

function platformOverlapsCharacter(solid: Solid, position: Position3, settings: MovementSettings): boolean {
  if (solid.min.y >= position.y + settings.height - epsilon || solid.max.y <= position.y + epsilon ||
      !overlapsFootprint(solid, position.x, position.z, settings.radius)) return false;
  if (solid.ramp) {
    const closestZ = Math.max(solid.min.z, Math.min(position.z, solid.max.z));
    const reachX = Math.sqrt(Math.max(0, settings.radius ** 2 - (position.z - closestZ) ** 2));
    const uphillX = solid.ramp.heightAtMaxX >= solid.ramp.heightAtMinX ?
      position.x + reachX : position.x - reachX;
    return surfaceHeight(solid, uphillX) > position.y + epsilon;
  }
  return true;
}

export function movePlatform(
  solids: readonly Solid[], platform: Solid, character: Position3,
  delta: Position3, settings: MovementSettings
): { position: Position3; displacement: Position3 } {
  const moved = movePlatformWithCharacters(solids, platform, [character], delta, settings);
  return { position: moved.positions[0], displacement: moved.displacement };
}

export function movePlatformWithCharacters(
  solids: readonly Solid[], platform: Solid, characters: readonly Position3[],
  delta: Position3, settings: MovementSettings
): { positions: Position3[]; displacement: Position3 } {
  if (!solids.includes(platform)) throw new Error('Moving platform must belong to the world');
  if (platform.ramp || platform.footprint) throw new Error('Moving platforms must be axis-aligned boxes');
  if (![delta.x, delta.y, delta.z].every(Number.isFinite)) throw new Error('Invalid platform movement');
  const stepSize = Math.min(0.04, settings.radius, (platform.max.x - platform.min.x) / 2,
    (platform.max.y - platform.min.y) / 2, (platform.max.z - platform.min.z) / 2);
  if (stepSize <= 0) throw new Error('Moving platform and character dimensions must be positive');
  const steps = Math.max(1, Math.ceil(Math.hypot(delta.x, delta.y, delta.z) / stepSize));
  const step = { x: delta.x / steps, y: delta.y / steps, z: delta.z / steps };
  const displacement = { x: 0, y: 0, z: 0 };
  let positions = [...characters];
  for (let i = 0; i < steps; i++) {
    const next: Solid = {
      ...platform,
      min: { x: platform.min.x + step.x, y: platform.min.y + step.y, z: platform.min.z + step.z },
      max: { x: platform.max.x + step.x, y: platform.max.y + step.y, z: platform.max.z + step.z }
    };
    const riders = positions.map(position => Math.abs(position.y - platform.max.y) <= epsilon &&
      containsFootprint(platform, position.x, position.z));
    const nextPositions = positions.map((position, index) => riders[index] ?
      { x: position.x + step.x, y: position.y + step.y, z: position.z + step.z } : position);
    if (solids.some(other => other !== platform && platformOverlapsSolid(next, other)) ||
        positions.some((position, index) => {
          if (!riders[index]) return platformOverlapsCharacter(next, position, settings);
          const nextPosition = nextPositions[index];
          return nextPosition.x < settings.bounds.minX + settings.radius ||
            nextPosition.x > settings.bounds.maxX - settings.radius ||
            nextPosition.z < settings.bounds.minZ + settings.radius ||
            nextPosition.z > settings.bounds.maxZ - settings.radius ||
            solids.some(other => other !== platform && platformOverlapsCharacter(other, nextPosition, settings));
        })) {
      break;
    }
    platform.min = next.min;
    platform.max = next.max;
    positions = nextPositions;
    displacement.x += step.x;
    displacement.y += step.y;
    displacement.z += step.z;
  }
  return { positions, displacement };
}

function segmentEntry(solid: Solid, from: Position3, to: Position3): number | null {
  let near = 0, far = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const delta = to[axis] - from[axis];
    if (Math.abs(delta) < epsilon) {
      if (from[axis] < solid.min[axis] || from[axis] > solid.max[axis]) return null;
      continue;
    }
    const a = (solid.min[axis] - from[axis]) / delta;
    const b = (solid.max[axis] - from[axis]) / delta;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far + epsilon) return null;
  }
  if (solid.footprint) {
    const winding = Math.sign(polygonArea(solid.footprint));
    for (let i = 0; i < solid.footprint.length; i++) {
      const a = solid.footprint[i], b = solid.footprint[(i + 1) % solid.footprint.length];
      const dx = b.x - a.x, dz = b.z - a.z;
      const side = winding * (dx * (from.z - a.z) - dz * (from.x - a.x));
      const delta = winding * (dx * (to.z - from.z) - dz * (to.x - from.x));
      if (Math.abs(delta) < epsilon) {
        if (side < -epsilon) return null;
      } else if (delta > 0) {
        near = Math.max(near, -side / delta);
      } else {
        far = Math.min(far, -side / delta);
      }
      if (near > far + epsilon) return null;
    }
  }
  if (solid.ramp) {
    const slope = (solid.ramp.heightAtMaxX - solid.ramp.heightAtMinX) / (solid.max.x - solid.min.x);
    const fromPlane = from.y - solid.ramp.heightAtMinX - slope * (from.x - solid.min.x);
    const deltaPlane = to.y - from.y - slope * (to.x - from.x);
    if (Math.abs(deltaPlane) < epsilon) {
      if (fromPlane > 0) return null;
    } else if (deltaPlane > 0) {
      far = Math.min(far, -fromPlane / deltaPlane);
    } else {
      near = Math.max(near, -fromPlane / deltaPlane);
    }
  }
  return near <= far + epsilon && far > epsilon && near < 1 - epsilon ? Math.max(0, near) : null;
}

export function hasSight(
  solids: readonly Solid[], from: Position3, to: Position3, fromEyeHeight: number, toEyeHeight: number
): boolean {
  const fromEye = { ...from, y: from.y + fromEyeHeight };
  const toEye = { ...to, y: to.y + toEyeHeight };
  return !solids.some(solid => segmentEntry(solid, fromEye, toEye) !== null);
}

export function sightFraction(
  solids: readonly Solid[], from: Position3, to: Position3, fromEyeHeight: number, toEyeHeight: number
): number {
  const fromEye = { ...from, y: from.y + fromEyeHeight };
  const toEye = { ...to, y: to.y + toEyeHeight };
  let fraction = 1;
  for (const solid of solids) {
    const entry = segmentEntry(solid, fromEye, toEye);
    if (entry !== null) fraction = Math.min(fraction, entry);
  }
  return fraction;
}
