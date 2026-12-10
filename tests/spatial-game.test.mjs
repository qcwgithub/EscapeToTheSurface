import assert from 'node:assert/strict';
import test from 'node:test';
import spatialMap from '../config/spatial-demo-map.json' with { type: 'json' };
import { createSpatialWorld } from '../src/spatial-demo-geometry.ts';
import { SpatialGuard } from '../src/spatial-guard.ts';
import { SpatialNavigation } from '../src/spatial-navigation.ts';
import { movePlatformWithCharacters, movePlayer } from '../src/spatial-geometry.ts';

const settings = spatialMap.movement;
const staticWorld = () => createSpatialWorld(spatialMap)
  .filter(solid => !spatialMap.movingPlatforms.some(motion => motion.solid === solid.id));

test('spatial navigation connects the bridge and the ground through a staircase', () => {
  const world = staticWorld();
  const navigation = new SpatialNavigation(world, settings);
  const start = { x: 3.5, y: 3, z: 2 };
  const goal = { x: -12, y: 0, z: 0 };
  const path = navigation.findPath(start, goal);
  assert.ok(path);
  let position = start;
  for (const point of path) {
    position = movePlayer(world, position, point.x - position.x, point.z - position.z, settings);
    assert.ok(Math.hypot(position.x - point.x, position.z - point.z) < 1e-5);
    assert.ok(Math.abs(position.y - point.y) < 1e-5);
  }
  assert.ok(Math.hypot(position.x - goal.x, position.y - goal.y, position.z - goal.z) < 1e-5);
});

test('default escape point is reachable from the starting point', () => {
  const world = createSpatialWorld(spatialMap);
  const start = spatialMap.presets.find(preset => preset.id === spatialMap.initialPreset).position;
  let position = movePlayer(world, start, 0, -3, settings);
  position = movePlayer(world, position, 21.9, 0, settings);
  position = movePlayer(world, position, 0, -3.2, settings);
  const exit = spatialMap.game.exit;
  assert.ok(Math.hypot(position.x - exit.position.x, position.z - exit.position.z) < exit.radius);
  assert.ok(Math.abs(position.y - exit.position.y) < settings.maxStep);
});

test('invalid game locations are reported before the game starts', () => {
  const map = structuredClone(spatialMap);
  map.game.exit.position.y = 100;
  assert.throws(() => createSpatialWorld(map), /Position is not on a walkable surface: exit/);
});

test('guard detects, descends the stairs and catches a visible player', () => {
  const world = staticWorld();
  const config = { ...spatialMap.guard, position: { x: -6.8, y: 3, z: 0 }, alertness: 10, speed: 2 };
  const guard = new SpatialGuard(world, [], settings, config, settings.eyeHeight);
  const player = { x: -10.8, y: 0.15, z: 0 };
  assert.equal(guard.canSee(player), true);
  let caught = false;
  for (let i = 0; i < 160 && !caught; i++) caught = guard.update(0.05, 0.05, player);
  assert.equal(caught, true);
  assert.ok(guard.position.y < 1);
});

test('guard reaction resets when sight is broken and search uses last seen position', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const wall = { min: { x: -0.1, y: 0, z: -2 }, max: { x: 0.1, y: 3, z: 2 }, walkable: false };
  const world = [ground, wall];
  const config = {
    ...spatialMap.guard, position: { x: -2, y: 0, z: 0 }, patrol: [{ x: -2, y: 0, z: 0 }],
    alertness: 5, memoryDuration: 1
  };
  const guard = new SpatialGuard(world, [], settings, config, settings.eyeHeight);
  const visible = { x: -1, y: 0, z: 0 }, hidden = { x: 2, y: 0, z: 0 };
  guard.update(0.05, 0.05, visible);
  assert.equal(guard.mode, 'react');
  guard.update(0.05, 0.05, hidden);
  assert.equal(guard.mode, 'patrol');
  guard.update(0.05, 0.05, visible);
  guard.update(0.05, 3, visible);
  assert.equal(guard.mode, 'chase');
  guard.update(0.05, 0.05, hidden);
  assert.equal(guard.mode, 'investigate');
  guard.update(0.05, 1, hidden);
  assert.equal(guard.mode, 'idle');
});

test('a floor blocks detection and capture between overlapping levels', () => {
  const world = staticWorld();
  const config = { ...spatialMap.guard, position: { x: 0, y: 3, z: 2 }, alertness: 10 };
  const guard = new SpatialGuard(world, [], settings, config, settings.eyeHeight);
  const player = { x: 0, y: 0, z: 2 };
  assert.equal(guard.canSee(player), false);
  assert.equal(guard.update(0.05, 0.05, player), false);
  assert.equal(guard.mode, 'patrol');
});

test('guard does not board a moving platform while following a route', () => {
  const ground = { min: { x: -5, y: -1, z: -5 }, max: { x: 5, y: 0, z: 5 }, walkable: true };
  const platform = { min: { x: 0, y: 0, z: -1 }, max: { x: 1, y: 0.2, z: 1 }, walkable: true };
  const config = {
    ...spatialMap.guard, position: { x: -1, y: 0, z: 0 }, patrol: [{ x: 2, y: 0, z: 0 }], alertness: 0
  };
  const guard = new SpatialGuard([ground, platform], [platform], settings, config, settings.eyeHeight);
  for (let i = 0; i < 80; i++) guard.update(0.05, 0.05, { x: -4, y: 0, z: -4 });
  assert.equal(guard.position.y, 0);
  assert.ok(guard.position.x < 0);
});

test('moving platforms stop for another character and carry both riders', () => {
  const platform = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 0.2, z: 1 }, walkable: true };
  const player = { x: 0.3, y: 0.2, z: 0.5 }, guard = { x: 0.7, y: 0.2, z: 0.5 };
  const carried = movePlatformWithCharacters([platform], platform, [player, guard], { x: 1, y: 0, z: 0 }, settings);
  assert.ok(Math.abs(carried.positions[0].x - 1.3) < 1e-6);
  assert.ok(Math.abs(carried.positions[1].x - 1.7) < 1e-6);
  const blocked = movePlatformWithCharacters([platform], platform,
    [carried.positions[0], { x: 3, y: 0, z: 0.5 }], { x: 2, y: 0, z: 0 }, settings);
  assert.ok(blocked.displacement.x < 1);
  assert.ok(platform.max.x <= 3 - settings.radius + 1e-6);
});
