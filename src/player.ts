import type { GameMap } from './map.ts';
import type { Position3 } from './spatial-geometry.ts';

export class Player {
  position: Position3;
  private readonly map: GameMap;

  constructor(map: GameMap, initialPosition: Position3) {
    this.map = map;
    this.position = { ...initialPosition };
  }

  reset(position: Position3): void {
    this.position = { ...position };
  }

  move(directionX: number, directionZ: number, dt: number): void {
    const length = Math.hypot(directionX, directionZ);
    if (!length) return;
    const distance = this.map.movement.speed * dt;
    this.position = this.map.move(this.position, directionX / length * distance, directionZ / length * distance);
  }
}
