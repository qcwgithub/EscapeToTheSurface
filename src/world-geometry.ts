import type { PlatformConfig, Point, WallSegment } from './world-types';

interface ObstacleArea {
  positions: Point[];
  width: number;
  depth: number;
}

export interface WorldGeometryOptions {
  rows: string[];
  tileSize: number;
  walls: WallSegment[];
  wallThickness: number;
  collisionObstacles: ObstacleArea[];
  houses: Point[];
  houseWidth: number;
  houseDepth: number;
  platform: PlatformConfig;
}

export class WorldGeometry {
  private readonly radius = 0.30;
  private readonly pathStep = 0.5;
  private readonly stepRise: number;
  private readonly sightBlockers: Array<{ a: Point; b: Point }>;

  constructor(private readonly options: WorldGeometryOptions) {
    this.stepRise = options.platform.height / options.platform.southStairs.steps;
    this.sightBlockers = this.createSightBlockers();
  }

  centerOfCell(x: number, z: number): Point {
    return {
      x: (x + 0.5) * this.options.tileSize,
      z: (z + 0.5) * this.options.tileSize
    };
  }

  cellAt(x: number, z: number): Point {
    return {
      x: Math.floor(x / this.options.tileSize),
      z: Math.floor(z / this.options.tileSize)
    };
  }

  isWalkable(x: number, z: number): boolean {
    const { rows } = this.options;
    return z >= 0 && z < rows.length && x >= 0 && x < rows[z].length && rows[z][x] !== '#';
  }

  canOccupy(x: number, z: number): boolean {
    const { rows, tileSize, collisionObstacles, walls, wallThickness } = this.options;
    if (x < tileSize || z < tileSize ||
        x > (rows[0].length - 1) * tileSize || z > (rows.length - 1) * tileSize) return false;
    for (const { positions, width, depth } of collisionObstacles) {
      for (const position of positions) {
        const closestX = Math.max(position.x - width / 2, Math.min(x, position.x + width / 2));
        const closestZ = Math.max(position.z - depth / 2, Math.min(z, position.z + depth / 2));
        if ((x - closestX) ** 2 + (z - closestZ) ** 2 < this.radius ** 2) return false;
      }
    }
    for (const wall of walls) {
      const point = this.wallLocal({ x, z }, wall);
      const along = Math.max(0, Math.min(point.along, point.length));
      const across = Math.max(-wallThickness / 2, Math.min(point.across, wallThickness / 2));
      if ((point.along - along) ** 2 + (point.across - across) ** 2 < this.radius ** 2) return false;
    }
    return true;
  }

  groundHeight(x: number, z: number): number {
    const { position, width, depth, height, southStairs } = this.options.platform;
    const southEdge = position.z + depth / 2;
    const distanceFromSouthEdge = southEdge - z;
    if (Math.abs(x - position.x) <= southStairs.width / 2 &&
        distanceFromSouthEdge >= 0 &&
        distanceFromSouthEdge < southStairs.steps * southStairs.stepDepth) {
      const step = Math.floor(distanceFromSouthEdge / southStairs.stepDepth);
      return height * (step + 1) / southStairs.steps;
    }

    if (Math.abs(x - position.x) <= width / 2 &&
        Math.abs(z - position.z) <= depth / 2) return height;

    return 0;
  }

  canTraverse(from: Point, to: Point): boolean {
    return this.canOccupy(to.x, to.z) &&
      Math.abs(this.groundHeight(to.x, to.z) - this.groundHeight(from.x, from.z)) <= this.stepRise + 1e-6;
  }

  isSegmentClear(from: Point, to: Point): boolean {
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.ceil(distance / 0.1));
    let previous = from;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const current = { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
      if (!this.canTraverse(previous, current)) return false;
      previous = current;
    }
    return true;
  }

  hasLineOfSight(from: Point, to: Point, maxDistance: number): boolean {
    const { walls, houses, houseWidth, houseDepth } = this.options;
    const distance = Math.hypot(from.x - to.x, from.z - to.z);
    if (distance > maxDistance) return false;
    if (walls.some(wall => this.wallBlocksSight(from, to, wall))) return false;
    const steps = Math.max(1, Math.ceil(distance / 0.1));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t;
      if (houses.some(position =>
        Math.abs(x - position.x) <= houseWidth / 2 && Math.abs(z - position.z) <= houseDepth / 2)) return false;
    }
    return true;
  }

  visibilityPolygon(origin: Point, maxDistance: number): Point[] {
    const angles: number[] = [];
    const sampleCount = 128;
    for (let i = 0; i < sampleCount; i++) angles.push(i * Math.PI * 2 / sampleCount);
    for (const { a, b } of this.sightBlockers) {
      for (const point of [a, b]) {
        const angle = Math.atan2(point.z - origin.z, point.x - origin.x);
        angles.push(angle - 0.0001, angle, angle + 0.0001);
      }
    }
    angles.sort((a, b) => a - b);
    return angles.map(angle => this.castSightRay(origin, angle, maxDistance));
  }

  findPath(from: Point, target: Point): Point[] {
    const { rows, tileSize } = this.options;
    const width = rows[0].length * tileSize / this.pathStep;
    const height = rows.length * tileSize / this.pathStep;
    const key = (x: number, z: number): string => `${x},${z}`;
    const point = (x: number, z: number): Point => ({
      x: (x + 0.5) * this.pathStep,
      z: (z + 0.5) * this.pathStep
    });
    const anchor = (position: Point): { x: number; z: number; distance: number } | undefined => {
      const baseX = Math.floor(position.x / this.pathStep);
      const baseZ = Math.floor(position.z / this.pathStep);
      const candidates: Array<{ x: number; z: number; distance: number }> = [];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = baseX + dx, z = baseZ + dz;
          if (x < 0 || z < 0 || x >= width || z >= height) continue;
          const candidate = point(x, z);
          if (this.canOccupy(candidate.x, candidate.z) && this.isSegmentClear(position, candidate)) {
            candidates.push({ x, z, distance: Math.hypot(candidate.x - position.x, candidate.z - position.z) });
          }
        }
      }
      candidates.sort((a, b) => a.distance - b.distance);
      return candidates[0];
    };
    const start = anchor(from), end = anchor(target);
    if (!start || !end) return [];
    const queue: Array<{ x: number; z: number }> = [start];
    const previous = new Map<string, { x: number; z: number } | null>([[key(start.x, start.z), null]]);
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      if (current.x === end.x && current.z === end.z) break;
      for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const x = current.x + dx, z = current.z + dz, currentKey = key(x, z);
        const candidate = point(x, z);
        if (x >= 0 && z >= 0 && x < width && z < height && !previous.has(currentKey) &&
            this.canOccupy(candidate.x, candidate.z) &&
            this.isSegmentClear(point(current.x, current.z), candidate)) {
          previous.set(currentKey, current);
          queue.push({ x, z });
        }
      }
    }
    if (!previous.has(key(end.x, end.z))) return [];
    const result: Point[] = [];
    let current: { x: number; z: number } | null = end;
    while (current) {
      result.push(point(current.x, current.z));
      current = previous.get(key(current.x, current.z)) ?? null;
    }
    result.reverse();
    result.push({ x: target.x, z: target.z });
    return result;
  }

  private wallLocal(point: Point, wall: WallSegment): { along: number; across: number; length: number } {
    const dx = wall.b.x - wall.a.x, dz = wall.b.z - wall.a.z;
    const length = Math.hypot(dx, dz);
    const x = point.x - wall.a.x, z = point.z - wall.a.z;
    return { along: (x * dx + z * dz) / length, across: (z * dx - x * dz) / length, length };
  }

  private wallBlocksSight(from: Point, to: Point, wall: WallSegment): boolean {
    const a = this.wallLocal(from, wall), b = this.wallLocal(to, wall);
    let minT = 0, maxT = 1;
    for (const [start, end, min, max] of [
      [a.along, b.along, 0, a.length],
      [a.across, b.across, -this.options.wallThickness / 2, this.options.wallThickness / 2]
    ]) {
      const delta = end - start;
      if (Math.abs(delta) < 1e-9) {
        if (start < min || start > max) return false;
      } else {
        const t1 = (min - start) / delta, t2 = (max - start) / delta;
        minT = Math.max(minT, Math.min(t1, t2));
        maxT = Math.min(maxT, Math.max(t1, t2));
        if (minT > maxT) return false;
      }
    }
    return true;
  }

  private createSightBlockers(): Array<{ a: Point; b: Point }> {
    const blockers: Array<{ a: Point; b: Point }> = [];
    for (const wall of this.options.walls) {
      const dx = wall.b.x - wall.a.x, dz = wall.b.z - wall.a.z;
      const halfThickness = this.options.wallThickness / 2;
      const normalX = -dz / Math.hypot(dx, dz) * halfThickness;
      const normalZ = dx / Math.hypot(dx, dz) * halfThickness;
      const corners = [
        { x: wall.a.x + normalX, z: wall.a.z + normalZ },
        { x: wall.b.x + normalX, z: wall.b.z + normalZ },
        { x: wall.b.x - normalX, z: wall.b.z - normalZ },
        { x: wall.a.x - normalX, z: wall.a.z - normalZ }
      ];
      for (let i = 0; i < corners.length; i++) {
        blockers.push({ a: corners[i], b: corners[(i + 1) % corners.length] });
      }
    }
    for (const house of this.options.houses) {
      const halfWidth = this.options.houseWidth / 2, halfDepth = this.options.houseDepth / 2;
      const corners = [
        { x: house.x - halfWidth, z: house.z - halfDepth },
        { x: house.x + halfWidth, z: house.z - halfDepth },
        { x: house.x + halfWidth, z: house.z + halfDepth },
        { x: house.x - halfWidth, z: house.z + halfDepth }
      ];
      for (let i = 0; i < corners.length; i++) {
        blockers.push({ a: corners[i], b: corners[(i + 1) % corners.length] });
      }
    }
    return blockers;
  }

  private castSightRay(
    origin: Point,
    angle: number,
    maxDistance: number
  ): Point {
    const rayX = Math.cos(angle), rayZ = Math.sin(angle);
    let nearest = maxDistance;
    for (const { a, b } of this.sightBlockers) {
      const segmentX = b.x - a.x, segmentZ = b.z - a.z;
      const offsetX = a.x - origin.x, offsetZ = a.z - origin.z;
      const denominator = rayX * segmentZ - rayZ * segmentX;
      if (Math.abs(denominator) < 1e-9) continue;
      const distance = (offsetX * segmentZ - offsetZ * segmentX) / denominator;
      const position = (offsetX * rayZ - offsetZ * rayX) / denominator;
      if (distance >= 0 && distance < nearest && position >= 0 && position <= 1) nearest = distance;
    }
    return { x: origin.x + rayX * nearest, z: origin.z + rayZ * nearest };
  }
}
