import assert from 'node:assert/strict';
import test from 'node:test';
import spatialMap from '../config/spatial-demo-map.json' with { type: 'json' };
import firstLevel from '../config/first-level-map.json' with { type: 'json' };
import secondLevel from '../config/second-level-map.json' with { type: 'json' };
import { createSpatialWorld } from '../src/spatial-demo-geometry.ts';
import { collectNearbyItems, isCollectionComplete } from '../src/spatial-collect.ts';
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

test('first level items are reachable and can only be collected once at the same height', () => {
  const world = createSpatialWorld(firstLevel);
  const { collect } = firstLevel.game;
  const collected = new Set();
  let position = firstLevel.presets.find(preset => preset.id === firstLevel.initialPreset).position;
  assert.deepEqual(collectNearbyItems(position, collect.positions, collect.radius, firstLevel.movement.maxStep,
    collected, collect.target), []);
  const first = collect.positions[0];
  assert.deepEqual(collectNearbyItems({ ...first, y: 1 }, collect.positions, collect.radius,
    firstLevel.movement.maxStep, collected, collect.target), []);
  for (const [index, item] of collect.positions.entries()) {
    position = movePlayer(world, position, item.x - position.x, item.z - position.z, firstLevel.movement);
    assert.deepEqual(collectNearbyItems(position, collect.positions, collect.radius,
      firstLevel.movement.maxStep, collected, collect.target), [index]);
    assert.deepEqual(collectNearbyItems(position, collect.positions, collect.radius,
      firstLevel.movement.maxStep, collected, collect.target), []);
    assert.equal(collected.size, index + 1);
  }
  assert.equal(collected.size, collect.target);
  collected.clear();
  assert.deepEqual(collectNearbyItems(position, collect.positions, collect.radius,
    firstLevel.movement.maxStep, collected, collect.target), [collect.positions.length - 1]);
  collected.clear();
  assert.deepEqual(collectNearbyItems(position, [position, position], collect.radius,
    firstLevel.movement.maxStep, collected, 1), [0]);
});

test('collection objectives reject unreachable items and impossible targets', () => {
  const map = structuredClone(firstLevel);
  map.game.collect.positions[0].y = 100;
  assert.throws(() => createSpatialWorld(map), /Position is not on a walkable surface: collectible 1/);
  map.game.collect.positions[0].y = 0;
  map.game.collect.target = map.game.collect.positions.length + 1;
  assert.throws(() => createSpatialWorld(map), /Invalid collection objective/);
});

test('first level requires the items and then a reachable exit on the same level', () => {
  const world = createSpatialWorld(firstLevel);
  const { collect, exit } = firstLevel.game;
  const tolerance = firstLevel.movement.maxStep;
  assert.equal(isCollectionComplete(exit.position, 0, collect.target, exit, tolerance), false);
  let position = collect.positions[collect.positions.length - 1];
  assert.equal(isCollectionComplete(position, collect.target, collect.target, exit, tolerance), false);
  assert.equal(isCollectionComplete({ ...exit.position, y: 1 }, collect.target, collect.target, exit, tolerance), false);
  position = movePlayer(world, position, exit.position.x - position.x, exit.position.z - position.z,
    firstLevel.movement);
  assert.equal(isCollectionComplete(position, collect.target, collect.target, exit, tolerance), true);
  assert.equal(isCollectionComplete(collect.positions[0], collect.target, collect.target, undefined, tolerance), true);

  const map = structuredClone(firstLevel);
  map.game.exit.position.y = 100;
  assert.throws(() => createSpatialWorld(map), /Position is not on a walkable surface: exit/);
});

test('collection levels accept a positive countdown and can still be untimed', () => {
  for (const map of [firstLevel, secondLevel]) {
    assert.equal(map.game.timeLimit, 300);
    assert.doesNotThrow(() => createSpatialWorld(map));
  }
  const map = structuredClone(firstLevel);
  for (const invalid of [0, -1, Infinity]) {
    map.game.timeLimit = invalid;
    assert.throws(() => createSpatialWorld(map), /Invalid time limit/);
  }
  delete map.game.timeLimit;
  assert.doesNotThrow(() => createSpatialWorld(map));
});

test('second level connects its items and exit and the guard can catch the player', () => {
  const world = createSpatialWorld(secondLevel);
  const navigation = new SpatialNavigation(world, secondLevel.movement);
  const start = secondLevel.presets.find(preset => preset.id === secondLevel.initialPreset).position;
  const destinations = [...secondLevel.game.collect.positions, secondLevel.game.exit.position];
  let position = start;
  for (const destination of destinations) {
    const path = navigation.findPath(position, destination);
    assert.ok(path);
    for (const point of path) {
      position = movePlayer(world, position, point.x - position.x, point.z - position.z, secondLevel.movement);
      assert.ok(Math.hypot(position.x - point.x, position.y - point.y, position.z - point.z) < 1e-5);
    }
    assert.ok(Math.hypot(position.x - destination.x, position.z - destination.z) < 1e-5);
  }

  const guard = new SpatialGuard(world, [], secondLevel.movement, secondLevel.guard,
    secondLevel.movement.eyeHeight);
  assert.equal(guard.canSee(start), false);
  assert.equal(guard.canSee({ x: -4, y: 0, z: 2.5 }), false);
  let caught = false;
  for (let i = 0; i < 80 && !caught; i++) {
    caught = guard.update(0.05, 0.05, secondLevel.guard.position);
  }
  assert.equal(caught, true);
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
