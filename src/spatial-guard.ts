import { containsFootprint, hasSight, movePlayer } from './spatial-geometry.ts';
import { SpatialNavigation } from './spatial-navigation.ts';
import type { MovementSettings, Position3, Solid } from './spatial-geometry.ts';
import type { SpatialDemoMap } from './spatial-demo-geometry.ts';

export type SpatialGuardMode = 'patrol' | 'react' | 'chase' | 'investigate' | 'search' | 'idle';

export class SpatialGuard {
  position: Position3;
  mode: SpatialGuardMode = 'patrol';
  status = '守卫巡逻中';
  private readonly config: NonNullable<SpatialDemoMap['guard']>;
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
    config: NonNullable<SpatialDemoMap['guard']>, playerEyeHeight: number
  ) {
    this.solids = solids;
    this.moving = moving;
    this.settings = settings;
    this.config = config;
    this.playerEyeHeight = playerEyeHeight;
    this.position = { ...config.position };
    this.navigation = new SpatialNavigation(solids.filter(solid => !moving.includes(solid)), settings);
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
    return Math.hypot(player.x - this.position.x, player.y - this.position.y, player.z - this.position.z) <=
      this.config.sightDistance &&
      hasSight(this.solids, this.position, player, this.config.eyeHeight, this.playerEyeHeight);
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

  private walk(dt: number): void {
    while (this.path?.length && this.reached(this.path[0])) this.path.shift();
    const next = this.path?.[0];
    if (!next) return;
    const dx = next.x - this.position.x, dz = next.z - this.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-8) return;
    const step = Math.min(distance, this.config.speed * dt);
    const moved = movePlayer(this.solids, this.position, dx / distance * step, dz / distance * step, this.settings);
    const boarding = this.moving.some(platform =>
      Math.abs(moved.y - platform.max.y) < 1e-6 && containsFootprint(platform, moved.x, moved.z) &&
      !(Math.abs(this.position.y - platform.max.y) < 1e-6 &&
        containsFootprint(platform, this.position.x, this.position.z)));
    if (!boarding) this.position = moved;
  }

  update(dt: number, elapsed: number, player: Position3): boolean {
    const seen = this.canSee(player);
    this.replan = Math.max(0, this.replan - dt);
    if (seen && this.config.alertness > 0 && this.mode !== 'chase') {
      if (this.mode !== 'react') {
        this.previousMode = this.mode;
        this.reactionDuration = 5 * (10 - this.config.alertness) / 9;
        this.reactionLeft = this.reactionDuration;
        this.mode = 'react';
        this.status = '守卫正在反应';
      } else {
        this.reactionLeft = Math.max(0, this.reactionLeft - elapsed);
      }
      if (this.reactionLeft > 0) return false;
      this.mode = 'chase';
      this.replan = 0;
    } else if (!seen && this.mode === 'react') {
      this.mode = this.previousMode;
      this.reactionLeft = 0;
      this.reactionDuration = 0;
      this.status = this.mode === 'patrol' ? '守卫巡逻中' :
        this.mode === 'idle' ? '守卫忘记了你，正在发呆' : '守卫正在搜索';
    }

    if (seen && this.mode === 'chase') {
      this.memoryElapsed = 0;
      this.lastSeen = { ...player };
      this.status = '守卫发现了你！';
      if (!this.replan) this.plan(player);
    } else if (!seen && this.mode === 'chase') {
      if (!this.lastSeen) throw new Error('Guard has no last-seen position');
      this.mode = 'investigate';
      this.memoryElapsed = 0;
      this.status = '脱离视线，守卫正在搜索';
      this.plan(this.lastSeen);
    }

    if (!seen && (this.mode === 'investigate' || this.mode === 'search')) {
      this.memoryElapsed += elapsed;
      if (this.memoryElapsed >= this.config.memoryDuration) {
        this.mode = 'idle';
        this.target = null;
        this.path = null;
        this.status = '守卫忘记了你，正在发呆';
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
    } else if (this.mode === 'search' && (!this.target || this.reached(this.target))) {
      if (!this.lastSeen) throw new Error('Guard has no search position');
      const offsets = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      const [dx, dz] = offsets[this.searchIndex % offsets.length];
      this.searchIndex++;
      this.plan({ x: this.lastSeen.x + dx, y: this.lastSeen.y, z: this.lastSeen.z + dz });
    }
    if (this.target && !this.path && !this.replan && this.mode !== 'idle') this.plan(this.target);
    this.walk(dt);

    return this.mode === 'chase' && this.canSee(player) &&
      Math.abs(player.y - this.position.y) < this.settings.maxStep &&
      Math.hypot(player.x - this.position.x, player.z - this.position.z) < this.config.catchDistance;
  }
}
