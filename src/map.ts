import { createMovementSettings, createSpatialWorld } from './spatial-demo-geometry.ts';
import { movePlatformWithCharacters, movePlayer } from './spatial-geometry.ts';
import type { DemoSolid } from './spatial-demo-geometry.ts';
import type { MapConfig } from './map-config';
import type { PlayerConfig } from './player-config';
import type { Position3 } from './spatial-geometry.ts';

type PlatformStatus = 'start' | 'end' | 'forward' | 'backward' | 'blocked';

interface MovingPlatform {
  solid: DemoSolid;
  axis: 'x' | 'y';
  start: number;
  end: number;
  direction: 1 | -1;
  speed: number;
  wait: number;
  dwell: number;
  status: PlatformStatus;
  initialMin: Position3;
  initialMax: Position3;
}

export class GameMap {
  readonly movement;
  readonly solids: DemoSolid[];
  readonly movingPlatforms: MovingPlatform[];

  constructor(config: MapConfig, player: PlayerConfig) {
    this.movement = createMovementSettings(player, config.bounds);
    this.solids = createSpatialWorld(config, player);
    this.movingPlatforms = config.movingPlatforms.map(motion => {
      const solid = this.requireSolid(motion.solid);
      return {
        solid, axis: motion.axis, start: solid.min[motion.axis], end: motion.end,
        direction: 1, speed: motion.speed, wait: motion.wait, dwell: motion.wait, status: 'start',
        initialMin: { ...solid.min }, initialMax: { ...solid.max }
      };
    });
  }

  requireSolid(id: string): DemoSolid {
    const solid = this.solids.find(item => item.id === id);
    if (!solid) throw new Error(`Missing solid: ${id}`);
    return solid;
  }

  move(position: Position3, dx: number, dz: number): Position3 {
    return movePlayer(this.solids, position, dx, dz, this.movement);
  }

  updateMovingPlatforms(dt: number, characters: readonly Position3[]): Position3[] {
    let positions = [...characters];
    for (const motion of this.movingPlatforms) {
      const station = motion.direction === 1 ? 0 : 1;
      if (motion.wait > 0) {
        motion.wait = Math.max(0, motion.wait - dt);
        motion.status = station === 0 ? 'start' : 'end';
        continue;
      }
      const target = motion.direction === 1 ? motion.end : motion.start;
      const remaining = Math.abs(target - motion.solid.min[motion.axis]);
      const distance = Math.min(motion.speed * dt, remaining);
      const delta: Position3 = { x: 0, y: 0, z: 0 };
      delta[motion.axis] = Math.sign(target - motion.solid.min[motion.axis]) * distance;
      const moved = movePlatformWithCharacters(this.solids, motion.solid, positions, delta, this.movement);
      positions = moved.positions;
      const actual = Math.abs(moved.displacement[motion.axis]);
      if (actual < distance - 1e-6) {
        motion.status = 'blocked';
      } else if (remaining - actual <= 1e-6) {
        motion.direction = motion.direction === 1 ? -1 : 1;
        motion.wait = motion.dwell;
        motion.status = station === 0 ? 'end' : 'start';
      } else {
        motion.status = station === 0 ? 'forward' : 'backward';
      }
    }
    return positions;
  }

  reset(): void {
    for (const motion of this.movingPlatforms) {
      motion.solid.min = { ...motion.initialMin };
      motion.solid.max = { ...motion.initialMax };
      motion.direction = 1;
      motion.wait = motion.dwell;
      motion.status = 'start';
    }
  }
}
