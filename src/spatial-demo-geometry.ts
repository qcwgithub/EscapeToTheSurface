import { standableHeights } from './spatial-geometry.ts';
import type { MapConfig, DemoArea, SolidDefinition } from './map-config';
import type { PlayerConfig } from './player-config';
import type { MovementSettings, Position3, Solid } from './spatial-geometry';

export interface DemoSolid extends Solid {
  id: string;
  kind: string;
}

const isPosition = (point: Position3 | undefined): point is Position3 =>
  !!point && [point.x, point.y, point.z].every(Number.isFinite);

function createSolid(definition: SolidDefinition): DemoSolid {
  const { id, kind, walkable, footprint, ramp } = definition;
  if (!id || !kind || typeof walkable !== 'boolean') {
    throw new Error('Every solid needs an id, kind and walkable flag');
  }
  if (footprint) {
    const { minY, maxY } = definition;
    if (definition.min || definition.max || ramp || minY === undefined || maxY === undefined ||
        !Number.isFinite(minY) || !Number.isFinite(maxY) || minY >= maxY ||
        footprint.length < 3 || !footprint.every(point => Number.isFinite(point.x) && Number.isFinite(point.z))) {
      throw new Error(`Invalid polygon solid: ${id}`);
    }
    let winding = 0;
    for (let i = 0; i < footprint.length; i++) {
      const a = footprint[i], b = footprint[(i + 1) % footprint.length];
      if (a.x === b.x && a.z === b.z) throw new Error(`Duplicate polygon vertices: ${id}`);
      for (const point of footprint) {
        const cross = (b.x - a.x) * (point.z - a.z) - (b.z - a.z) * (point.x - a.x);
        if (Math.abs(cross) < 1e-9) continue;
        if (winding && Math.sign(cross) !== winding) throw new Error(`Polygon must be convex: ${id}`);
        winding = Math.sign(cross);
      }
    }
    if (!winding) throw new Error(`Polygon must have an area: ${id}`);
    const xs = footprint.map(point => point.x), zs = footprint.map(point => point.z);
    return {
      id, kind, walkable,
      min: { x: Math.min(...xs), y: minY, z: Math.min(...zs) },
      max: { x: Math.max(...xs), y: maxY, z: Math.max(...zs) },
      footprint: footprint.map(point => ({ ...point }))
    };
  }
  const { min, max } = definition;
  if (!isPosition(min) || !isPosition(max) ||
      min.x >= max.x || min.y >= max.y || min.z >= max.z ||
      definition.minY !== undefined || definition.maxY !== undefined) {
    throw new Error(`Invalid box solid: ${id}`);
  }
  if (ramp && (![ramp.heightAtMinX, ramp.heightAtMaxX].every(Number.isFinite) ||
      Math.min(ramp.heightAtMinX, ramp.heightAtMaxX) < min.y ||
      Math.max(ramp.heightAtMinX, ramp.heightAtMaxX) > max.y)) {
    throw new Error(`Invalid ramp heights: ${id}`);
  }
  return { id, kind, walkable, min: { ...min }, max: { ...max }, ...(ramp && { ramp: { ...ramp } }) };
}

export function createMovementSettings(
  player: PlayerConfig, bounds: MapConfig['bounds']
): MovementSettings & Pick<PlayerConfig, 'speed' | 'eyeHeight'> {
  if (!player || ![player.radius, player.height, player.maxStep, player.speed, player.eyeHeight]
      .every(value => Number.isFinite(value) && value > 0) || !bounds ||
    ![bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ].every(Number.isFinite) ||
    bounds.minX >= bounds.maxX || bounds.minZ >= bounds.maxZ) {
    throw new Error('Invalid character movement or bounds configuration');
  }
  return {
    radius: player.radius, height: player.height, maxStep: player.maxStep,
    speed: player.speed, eyeHeight: player.eyeHeight, bounds: { ...bounds }
  };
}

export function createSpatialWorld(map: MapConfig, player: PlayerConfig): DemoSolid[] {
  if (!map.name || !map.visual || typeof map.visual !== 'object' || Array.isArray(map.visual)) {
    throw new Error('Invalid map name or visual configuration');
  }
  const movement = createMovementSettings(player, map.bounds);
  if (!Array.isArray(map.guards)) throw new Error('Invalid guards configuration: expected an array');
  for (const [index, guard] of map.guards.entries()) {
    if (!guard ||
      ![guard.eyeHeight, guard.speed, guard.turnSpeed, guard.sightDistance, guard.catchDistance]
        .every(value => Number.isFinite(value) && value > 0) ||
      !isPosition(guard.position) || !Number.isFinite(guard.sightAngle) ||
      guard.sightAngle <= 0 || guard.sightAngle > 360 ||
      !Number.isFinite(guard.reactionTime) || guard.reactionTime < 0 ||
      !Number.isFinite(guard.memoryDuration) || guard.memoryDuration < 0 ||
      !Array.isArray(guard.patrol) || guard.patrol.length === 0 || !guard.patrol.every(isPosition)) {
      throw new Error(`Invalid guard configuration: ${index + 1}`);
    }
  }
  const { exit, collect, timeLimit } = map.game;
  if (map.visual.guardTutorial !== undefined &&
      (typeof map.visual.guardTutorial !== 'boolean' ||
        (map.visual.guardTutorial && (!collect || !map.guards.some(guard => guard.sightAngle < 360))))) {
    throw new Error('Invalid guard tutorial configuration');
  }
  if (map.visual.exitVehicle !== undefined &&
      (!exit || !map.visual.exitVehicle || !isPosition(map.visual.exitVehicle.position))) {
    throw new Error('Invalid exit vehicle configuration');
  }
  if (exit !== undefined && (!exit || !exit.label || !isPosition(exit.position) ||
      !Number.isFinite(exit.radius) || exit.radius <= 0)) {
    throw new Error('Invalid escape objective');
  }
  if (exit?.approachArea !== undefined) {
    const area = exit.approachArea;
    if (!area || ![area.minX, area.maxX, area.minZ, area.maxZ].every(Number.isFinite) ||
        area.minX >= area.maxX || area.minZ >= area.maxZ ||
        exit.position.x < area.minX || exit.position.x > area.maxX ||
        exit.position.z < area.minZ || exit.position.z > area.maxZ) {
      throw new Error('Invalid exit approach area');
    }
  }
  if (timeLimit !== undefined && (!Number.isFinite(timeLimit) || timeLimit <= 0)) {
    throw new Error('Invalid time limit');
  }
  if (collect !== undefined) {
    if (!collect || !Number.isFinite(collect.radius) || collect.radius <= 0 ||
        !Array.isArray(collect.positions) || !collect.positions.every(isPosition) ||
        !Number.isInteger(collect.target) || collect.target <= 0 || collect.target > collect.positions.length) {
      throw new Error('Invalid collection objective');
    }
  } else if (!exit || timeLimit === undefined) {
    throw new Error('Invalid escape objective');
  }
  const solids = map.solids.map(createSolid);
  const byId = new Map(solids.map(solid => [solid.id, solid]));
  if (byId.size !== solids.length) throw new Error('Solid ids must be unique');
  const movingIds = new Set<string>();
  for (const motion of map.movingPlatforms) {
    const solid = byId.get(motion.solid);
    if (!solid || solid.footprint || solid.ramp || !solid.walkable || movingIds.has(motion.solid) ||
        (motion.axis !== 'x' && motion.axis !== 'y') ||
        !Number.isFinite(motion.end) || motion.end === solid.min[motion.axis] ||
        !Number.isFinite(motion.speed) || motion.speed <= 0 ||
        !Number.isFinite(motion.wait) || motion.wait < 0) {
      throw new Error(`Invalid moving platform: ${motion.solid}`);
    }
    movingIds.add(motion.solid);
  }
  const areaIds = new Set<string>();
  for (const area of map.areas) {
    if (!area.id || areaIds.has(area.id) ||
        ![area.minX, area.maxX, area.minZ, area.maxZ, area.maxY].every(Number.isFinite) ||
        area.minX >= area.maxX || area.minZ >= area.maxZ) {
      throw new Error(`Invalid area: ${area.id}`);
    }
    areaIds.add(area.id);
  }
  const presetIds = new Set<string>();
  for (const preset of map.presets) {
    if (!preset.id || !preset.label || presetIds.has(preset.id) ||
        (!!preset.position === !!preset.platform) ||
        (preset.position && !isPosition(preset.position)) ||
        (preset.platform && !movingIds.has(preset.platform))) {
      throw new Error(`Invalid demonstration position: ${preset.id}`);
    }
    presetIds.add(preset.id);
  }
  const initial = map.presets.find(preset => preset.id === map.initialPreset);
  if (!initial?.position) throw new Error('The initial preset must have a fixed position');
  const requiredPositions: [string, Position3][] = [['player start', initial.position]];
  for (const [index, guard] of map.guards.entries()) {
    requiredPositions.push([`guard ${index + 1} start`, guard.position]);
    guard.patrol.forEach((point, patrolIndex) =>
      requiredPositions.push([`guard ${index + 1} patrol ${patrolIndex + 1}`, point]));
  }
  if (exit) requiredPositions.push(['exit', exit.position]);
  collect?.positions.forEach((point, index) => requiredPositions.push([`collectible ${index + 1}`, point]));
  for (const [label, point] of requiredPositions) {
    if (!standableHeights(solids, point.x, point.z, movement).some(y => Math.abs(y - point.y) < 1e-6)) {
      throw new Error(`Position is not on a walkable surface: ${label}`);
    }
  }
  return solids;
}

export function isInsideArea(position: Position3, area: DemoArea): boolean {
  return position.x > area.minX && position.x < area.maxX &&
    position.z > area.minZ && position.z < area.maxZ && position.y < area.maxY;
}
