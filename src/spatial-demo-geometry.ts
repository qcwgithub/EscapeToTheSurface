import type { MovementSettings, Position3, Solid } from './spatial-geometry';

export type SolidKind = 'ground' | 'bridge' | 'upper' | 'hex' | 'hex-upper' |
  'elevator' | 'rail' | 'dock' | 'stairs' | 'support' | 'wall' | 'roof';

export interface DemoSolid extends Solid {
  id: string;
  kind: SolidKind;
}

export const movementSettings: MovementSettings = {
  radius: 0.28,
  height: 1.8,
  maxStep: 0.26,
  bounds: { minX: -14, maxX: 14, minZ: -10, maxZ: 15 }
};

function box(
  id: string, kind: SolidKind,
  minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number,
  walkable = false
): DemoSolid {
  return {
    id, kind, min: { x: minX, y: minY, z: minZ },
    max: { x: maxX, y: maxY, z: maxZ }, walkable
  };
}

export function createSpatialWorld(): DemoSolid[] {
  const solids: DemoSolid[] = [
    box('ground', 'ground', -14, -0.15, -10, 14, 0, 15, true),
    box('bridge', 'bridge', -7, 2.75, -2.8, 7, 3, 2.8, true),
    box('upper', 'upper', -2.5, 5.75, -1.4, 2.5, 6, 1.4, true),
    box('house-west', 'wall', 7.4, 0, -8.3, 7.7, 2.9, -4.5),
    box('house-east', 'wall', 12.1, 0, -8.3, 12.4, 2.9, -4.5),
    box('house-north', 'wall', 7.4, 0, -8.3, 12.4, 2.9, -8),
    box('house-front-left', 'wall', 7.4, 0, -4.8, 9, 2.9, -4.5),
    box('house-front-right', 'wall', 10.8, 0, -4.8, 12.4, 2.9, -4.5),
    box('house-roof', 'roof', 7.2, 2.9, -8.5, 12.6, 3.15, -4.3),
    box('test-wall', 'wall', -4.5, 0, 5.5, -0.5, 2.5, 5.8),
    box('elevator', 'elevator', -12, 0, 5.1, -9, 0.2, 7.5, true),
    box('elevator-landing', 'dock', -9, 2.75, 5.1, -6, 3, 10.1, true),
    box('rail-platform', 'rail', -6, 2.75, 8.1, -3.5, 3, 10.1, true),
    box('rail-destination', 'dock', 1, 2.75, 8.1, 3, 3, 10.1, true)
  ];

  for (const x of [-5.8, 5.8]) {
    for (const z of [-2.4, 2.4]) {
      solids.push(box(`support-${x}-${z}`, 'support',
        x - 0.18, 0, z - 0.18, x + 0.18, 2.75, z + 0.18));
    }
  }

  const addHex = (
    id: string, kind: 'hex' | 'hex-upper', centerX: number, centerZ: number,
    halfWidth: number, halfSide: number, minY: number, maxY: number
  ): void => {
    const halfDepth = halfSide + halfWidth * Math.SQRT2;
    const hex = box(id, kind, centerX - halfWidth, minY, centerZ - halfDepth,
      centerX + halfWidth, maxY, centerZ + halfDepth, true);
    hex.footprint = [
      { x: centerX, z: centerZ - halfDepth },
      { x: centerX + halfWidth, z: centerZ - halfSide },
      { x: centerX + halfWidth, z: centerZ + halfSide },
      { x: centerX, z: centerZ + halfDepth },
      { x: centerX - halfWidth, z: centerZ + halfSide },
      { x: centerX - halfWidth, z: centerZ - halfSide }
    ];
    solids.push(hex);
  };
  addHex('hex-platform', 'hex', 7, 8.4, 2.6, 1.2, 0, 1.5);
  addHex('hex-upper', 'hex-upper', 7.5, 8.4, 1, 0.7, 1.5, 2.5);

  const addRamp = (
    id: string, startX: number, baseY: number, risingRight: boolean,
    centerZ = 0, halfDepth = 1, rise = 3, length = 4
  ): void => {
    const ramp = box(id, 'stairs', startX, baseY, centerZ - halfDepth,
      startX + length, baseY + rise, centerZ + halfDepth, true);
    ramp.ramp = {
      heightAtMinX: baseY + (risingRight ? 0 : rise),
      heightAtMaxX: baseY + (risingRight ? rise : 0)
    };
    solids.push(ramp);
  };
  addRamp('ground-west', -11, 0, true);
  addRamp('ground-east', 7, 0, false);
  addRamp('upper-west', -6.5, 3, true);
  addRamp('upper-east', 2.5, 3, false);
  addRamp('hex-stairs', 0.4, 0, true, 7.65, 0.55, 1.5);
  addRamp('hex-upper-stairs', 5, 1.5, true, 8.85, 0.55, 1, 1.5);
  return solids;
}

export function isInsideHouse(position: Position3): boolean {
  return position.x > 7.7 && position.x < 12.1 &&
    position.z > -8 && position.z < -4.5 && position.y < 2.9;
}
