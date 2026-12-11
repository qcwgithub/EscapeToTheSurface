import { containsFootprint, hasSight, movePlayer, sightFraction } from './spatial-geometry.ts';
import { SpatialNavigation } from './spatial-navigation.ts';
import type { MovementSettings, PointXZ, Position3, Solid } from './spatial-geometry.ts';
import type { GuardConfig } from './guard-config';

export type SpatialGuardMode = 'patrol' | 'react' | 'chase' | 'investigate' | 'search';

export function guardVisionBoundary(
  solids: readonly Solid[], origin: Position3, facing: PointXZ,
  angleDegrees: number, distance: number, guardEyeHeight: number, playerEyeHeight: number,
  bounds: MovementSettings['bounds']
): PointXZ[] {
  const halfAngle = angleDegrees * Math.PI / 360;
  const heading = Math.atan2(facing.z, facing.x);
  const segments = Math.ceil(angleDegrees / 2);
  const offsets = Array.from({ length: segments + 1 }, (_, index) =>
    -halfAngle + 2 * halfAngle * index / segments);
  offsets.push(0);
  const addCorner = (corner: PointXZ): void => {
    const direction = Math.atan2(corner.z - origin.z, corner.x - origin.x) - heading;
    const offset = Math.atan2(Math.sin(direction), Math.cos(direction));
    for (const adjustment of [-0.0001, 0, 0.0001]) {
      let candidate = offset + adjustment;
      if (angleDegrees === 360) candidate = Math.atan2(Math.sin(candidate), Math.cos(candidate));
      if (candidate > -halfAngle && candidate < halfAngle) offsets.push(candidate);
    }
  };
  for (const x of [bounds.minX, bounds.maxX]) {
    for (const z of [bounds.minZ, bounds.maxZ]) addCorner({ x, z });
  }
  for (const solid of solids) {
    const corners = solid.footprint ? [...solid.footprint] : [
      { x: solid.min.x, z: solid.min.z }, { x: solid.min.x, z: solid.max.z },
      { x: solid.max.x, z: solid.min.z }, { x: solid.max.x, z: solid.max.z }
    ];
    if (solid.ramp && solid.ramp.heightAtMinX !== solid.ramp.heightAtMaxX &&
        guardEyeHeight === playerEyeHeight) {
      const { heightAtMinX, heightAtMaxX } = solid.ramp;
      const fraction = (origin.y + guardEyeHeight - heightAtMinX) / (heightAtMaxX - heightAtMinX);
      if (fraction > 0 && fraction < 1) {
        const x = solid.min.x + (solid.max.x - solid.min.x) * fraction;
        corners.push({ x, z: solid.min.z }, { x, z: solid.max.z });
      }
    }
    corners.forEach(addCorner);
  }
  offsets.sort((a, b) => a - b);
  return offsets.map(offset => {
    const direction = heading + offset;
    const dx = Math.cos(direction), dz = Math.sin(direction);
    let limit = distance;
    if (dx > 1e-12) limit = Math.min(limit, (bounds.maxX - origin.x) / dx);
    if (dx < -1e-12) limit = Math.min(limit, (bounds.minX - origin.x) / dx);
    if (dz > 1e-12) limit = Math.min(limit, (bounds.maxZ - origin.z) / dz);
    if (dz < -1e-12) limit = Math.min(limit, (bounds.minZ - origin.z) / dz);
    limit = Math.max(0, limit);
    const end = {
      x: origin.x + dx * limit,
      y: origin.y,
      z: origin.z + dz * limit
    };
    const fraction = sightFraction(solids, origin, end, guardEyeHeight, playerEyeHeight);
    return { x: origin.x + (end.x - origin.x) * fraction, z: origin.z + (end.z - origin.z) * fraction };
  });
}

export class SpatialGuard {
  position: Position3;
  facing: PointXZ;
  mode: SpatialGuardMode = 'patrol';
  status = '守卫巡逻中';
  private readonly config: GuardConfig;
  private readonly solids: readonly Solid[];
  private readonly moving: readonly Solid[];
  private readonly settings: MovementSettings;
  private readonly playerEyeHeight: number;
  private readonly navigation: SpatialNavigation;
  private patrolIndex = 0;
  private previousMode: SpatialGuardMode = 'patrol';
  private reactionLeft = 0;
  private reactionDuration = 0;
  private memoryElapsed = 0;
  private lastSeen: Position3 | null = null;
  private target: Position3 | null = null;
  private path: Position3[] | null = null;
  private replan = 0;
  private searchIndex = 0;

  constructor(
    solids: readonly Solid[], moving: readonly Solid[], settings: MovementSettings,
    config: GuardConfig, playerEyeHeight: number
  ) {
    this.solids = solids;
    this.moving = moving;
    this.settings = settings;
    this.config = config;
    this.playerEyeHeight = playerEyeHeight;
    this.position = { ...config.position };
    this.facing = this.initialFacing();
    this.navigation = new SpatialNavigation(solids.filter(solid => !moving.includes(solid)), settings);
  }

  private initialFacing(): PointXZ {
    const next = this.config.patrol.find(point =>
      Math.hypot(point.x - this.config.position.x, point.z - this.config.position.z) > 1e-6);
    if (!next) return { x: 1, z: 0 };
    const dx = next.x - this.config.position.x, dz = next.z - this.config.position.z;
    const length = Math.hypot(dx, dz);
    return { x: dx / length, z: dz / length };
  }

  get alertProgress(): number {
    if (this.mode === 'react') {
      return this.reactionDuration > 0 ? 1 - this.reactionLeft / this.reactionDuration : 1;
    }
    if (this.mode === 'chase') return 1;
    return this.config.memoryDuration > 0 ? Math.max(0, 1 - this.memoryElapsed / this.config.memoryDuration) : 0;
  }

  reset(): void {
    this.position = { ...this.config.position };
    this.facing = this.initialFacing();
    this.mode = 'patrol';
    this.status = '守卫巡逻中';
    this.patrolIndex = 0;
    this.previousMode = 'patrol';
    this.reactionLeft = 0;
    this.reactionDuration = 0;
    this.memoryElapsed = 0;
    this.lastSeen = null;
    this.target = null;
    this.path = null;
    this.replan = 0;
    this.searchIndex = 0;
  }

  canSee(player: Position3): boolean {
    const dx = player.x - this.position.x, dz = player.z - this.position.z;
    const horizontalDistance = Math.hypot(dx, dz);
    if (Math.hypot(dx, player.y - this.position.y, dz) > this.config.sightDistance) return false;
    if (horizontalDistance > 1e-6 && this.config.sightAngle < 360 &&
        dx * this.facing.x + dz * this.facing.z <
          horizontalDistance * Math.cos(this.config.sightAngle * Math.PI / 360) - 1e-9) return false;
    return hasSight(this.solids, this.position, player, this.config.eyeHeight, this.playerEyeHeight);
  }

  private plan(target: Position3): void {
    this.target = { ...target };
    this.path = this.navigation.findPath(this.position, target);
    this.replan = 0.7;
  }

  private reached(target: Position3): boolean {
    return Math.hypot(this.position.x - target.x, this.position.z - target.z) < 0.05 &&
      Math.abs(this.position.y - target.y) < 0.05;
  }

  private observePlayer(player: Position3, elapsed: number): void {
    if (this.mode !== 'chase') {
      if (this.mode !== 'react') {
        this.previousMode = this.mode;
        this.reactionDuration = this.config.reactionTime;
        this.reactionLeft = this.reactionDuration;
        this.mode = 'react';
        this.status = '守卫正在反应';
      } else {
        this.reactionLeft = Math.max(0, this.reactionLeft - elapsed);
      }
      if (this.reactionLeft > 0) return;
      this.mode = 'chase';
      this.replan = 0;
    }
    this.memoryElapsed = 0;
    this.lastSeen = { ...player };
    this.status = '守卫发现了你！';
    if (!this.replan) this.plan(player);
  }

  private walk(dt: number, player: Position3): boolean {
    while (this.path?.length && this.reached(this.path[0])) this.path.shift();
    const next = this.path?.[0];
    if (!next) return false;
    const dx = next.x - this.position.x, dz = next.z - this.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-8) return false;
    const heading = Math.atan2(this.facing.z, this.facing.x);
    const targetHeading = Math.atan2(dz, dx);
    const difference = Math.atan2(Math.sin(targetHeading - heading), Math.cos(targetHeading - heading));
    const turnRate = this.config.turnSpeed * Math.PI / 180;
    const turn = Math.min(Math.abs(difference), turnRate * dt);
    const direction = Math.sign(difference);

    // Detect a player swept by the view even if both frame endpoints miss them.
    if (this.mode !== 'chase' && turn > 0) {
      const bearing = Math.atan2(player.z - this.position.z, player.x - this.position.x);
      const relative = ((direction * (bearing - heading)) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      const entry = relative - this.config.sightAngle * Math.PI / 360;
      if (entry >= 0 && entry <= turn) {
        const angle = heading + direction * entry;
        this.facing = { x: Math.cos(angle), z: Math.sin(angle) };
        if (this.canSee(player)) return true;
      }
    }

    const angle = heading + direction * turn;
    this.facing = { x: Math.cos(angle), z: Math.sin(angle) };
    if (this.mode === 'patrol') {
      const turnTime = Math.abs(difference) / turnRate;
      if (turnTime >= dt) return false;
      dt -= turnTime;
    }
    const step = Math.min(distance, this.config.speed * dt);
    const moved = movePlayer(this.solids, this.position, dx / distance * step, dz / distance * step, this.settings);
    const boarding = this.moving.some(platform =>
      Math.abs(moved.y - platform.max.y) < 1e-6 && containsFootprint(platform, moved.x, moved.z) &&
      !(Math.abs(this.position.y - platform.max.y) < 1e-6 &&
        containsFootprint(platform, this.position.x, this.position.z)));
    if (!boarding) this.position = moved;
    return false;
  }

  update(dt: number, elapsed: number, player: Position3): boolean {
    const seen = this.canSee(player);
    this.replan = Math.max(0, this.replan - dt);
    if (seen) {
      this.observePlayer(player, elapsed);
      if (this.mode === 'react') return false;
    } else if (!seen && this.mode === 'react') {
      this.mode = this.previousMode;
      this.reactionLeft = 0;
      this.reactionDuration = 0;
      this.status = this.mode === 'patrol' ? '守卫巡逻中' : '守卫正在搜索';
    }

    if (!seen && this.mode === 'chase') {
      if (!this.lastSeen) throw new Error('Guard has no last-seen position');
      this.mode = 'investigate';
      this.memoryElapsed = 0;
      this.status = '脱离视线，守卫正在搜索';
      this.plan(this.lastSeen);
    }

    if (!seen && (this.mode === 'investigate' || this.mode === 'search')) {
      this.memoryElapsed += elapsed;
      if (this.memoryElapsed >= this.config.memoryDuration) {
        this.mode = 'patrol';
        this.target = null;
        this.path = null;
        this.status = '守卫巡逻中';
      }
    }

    if (this.mode === 'patrol') {
      if (!this.target) this.plan(this.config.patrol[this.patrolIndex]);
      if (this.target && this.reached(this.target)) {
        this.patrolIndex = (this.patrolIndex + 1) % this.config.patrol.length;
        this.plan(this.config.patrol[this.patrolIndex]);
      }
    } else if (this.mode === 'investigate' && this.target && this.reached(this.target)) {
      this.mode = 'search';
      this.target = null;
      this.path = null;
      this.searchIndex = 0;
    } else if (this.mode === 'search' &&
        (!this.target || this.reached(this.target) || (!this.path && !this.replan))) {
      if (!this.lastSeen) throw new Error('Guard has no search position');
      const offsets = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      const [dx, dz] = offsets[this.searchIndex % offsets.length];
      this.searchIndex++;
      this.plan({ x: this.lastSeen.x + dx, y: this.lastSeen.y, z: this.lastSeen.z + dz });
    }
    if (this.target && !this.path && !this.replan) this.plan(this.target);
    const seenDuringTurn = this.walk(dt, player);
    if (!seen && (seenDuringTurn || this.canSee(player))) this.observePlayer(player, 0);

    return this.mode === 'chase' && this.canSee(player) &&
      Math.abs(player.y - this.position.y) < this.settings.maxStep &&
      Math.hypot(player.x - this.position.x, player.z - this.position.z) < this.config.catchDistance;
  }
}

export function updateGuards(
  guards: readonly SpatialGuard[], dt: number, elapsed: number, player: Position3
): boolean {
  let caught = false;
  for (const guard of guards) {
    if (guard.update(dt, elapsed, player)) caught = true;
  }
  return caught;
}
