import type { Position3 } from './spatial-geometry.ts';
import type { DemoExit } from './map-config';

export function nearestExitPosition(position: Position3, exit: DemoExit): Position3 {
  const area = exit.approachArea;
  if (!area) return exit.position;
  return {
    x: Math.max(area.minX, Math.min(area.maxX, position.x)),
    y: exit.position.y,
    z: Math.max(area.minZ, Math.min(area.maxZ, position.z))
  };
}

export function isAtExit(position: Position3, exit: DemoExit, maxHeightDifference: number): boolean {
  if (!(Math.abs(position.y - exit.position.y) < maxHeightDifference)) return false;
  const area = exit.approachArea;
  if (area) {
    return position.x >= area.minX && position.x <= area.maxX &&
      position.z >= area.minZ && position.z <= area.maxZ;
  }
  return Math.hypot(position.x - exit.position.x, position.z - exit.position.z) < exit.radius;
}

export function isCollectionComplete(
  position: Position3, count: number, target: number, exit: DemoExit | undefined, maxHeightDifference: number
): boolean {
  return count >= target && (!exit || isAtExit(position, exit, maxHeightDifference));
}

export function collectNearbyItems(
  position: Position3, items: readonly Position3[], radius: number, maxHeightDifference: number,
  collected: Set<number>, target: number
): number[] {
  const added: number[] = [];
  for (const [index, item] of items.entries()) {
    if (collected.size >= target) break;
    if (!collected.has(index) && Math.abs(position.y - item.y) < maxHeightDifference &&
        Math.hypot(position.x - item.x, position.z - item.z) < radius) {
      collected.add(index);
      added.push(index);
    }
  }
  return added;
}
