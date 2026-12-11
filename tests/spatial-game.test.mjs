import assert from 'node:assert/strict';
import test from 'node:test';
import spatialMap from '../config/spatial-demo-map.json' with { type: 'json' };
import firstLevel from '../config/first-level-map.json' with { type: 'json' };
import secondLevel from '../config/second-level-map.json' with { type: 'json' };
import playerConfig from '../config/player1.json' with { type: 'json' };
import { createMovementSettings, createSpatialWorld } from '../src/spatial-demo-geometry.ts';
import { collectNearbyItems, isCollectionComplete, nearestExitPosition } from '../src/spatial-collect.ts';
import { guardVisionBoundary, Guard, updateGuards } from '../src/guard.ts';
import { GuardTutorial } from '../src/guard-tutorial.ts';
import { SpatialNavigation } from '../src/spatial-navigation.ts';
import { hasSight, movePlatformWithCharacters, movePlayer } from '../src/spatial-geometry.ts';

const settings = createMovementSettings(playerConfig, spatialMap.bounds);
const firstLevelSettings = createMovementSettings(playerConfig, firstLevel.bounds);
const secondLevelSettings = createMovementSettings(playerConfig, secondLevel.bounds);
const staticWorld = () => createSpatialWorld(spatialMap, playerConfig)
  .filter(solid => !spatialMap.movingPlatforms.some(motion => motion.solid === solid.id));

test('all maps use the shared player dimensions with their own boundaries', () => {
  const player = { ...playerConfig, radius: playerConfig.radius + 0.1 };
  for (const map of [firstLevel, secondLevel, spatialMap]) {
    const world = createSpatialWorld(map, player);
    const movement = createMovementSettings(player, map.bounds);
    const start = map.presets.find(preset => preset.id === map.initialPreset).position;
    const moved = movePlayer(world, start, 100, 0, movement);
    assert.ok(moved.x <= map.bounds.maxX - player.radius + 1e-6);
    if (map === firstLevel) assert.ok(moved.x > map.bounds.maxX - player.radius - 0.1);
    assert.deepEqual(movement.bounds, map.bounds);
    assert.notEqual(movement.bounds, map.bounds);
  }
});

test('invalid shared player parameters, map bounds and embedded visuals are rejected', () => {
  for (const field of ['radius', 'height', 'maxStep', 'speed', 'eyeHeight']) {
    const player = { ...playerConfig, [field]: 0 };
    assert.throws(() => createSpatialWorld(firstLevel, player), /Invalid character movement/);
  }
  const map = structuredClone(firstLevel);
  map.bounds.maxX = map.bounds.minX;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid character movement/);
  map.bounds = firstLevel.bounds;
  map.visual = 'first-level-visual.json';
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid map name or visual configuration/);
});

test('exit vehicle requires a valid visual position and an exit', () => {
  const map = structuredClone(secondLevel);
  assert.doesNotThrow(() => createSpatialWorld(map, playerConfig));
  map.visual.exitVehicle.position.x = Infinity;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid exit vehicle configuration/);
  map.visual.exitVehicle.position.x = 0;
  delete map.game.exit;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid exit vehicle configuration/);
});

test('guard tutorial shows each hint once and resets for a new game', () => {
  const tutorial = new GuardTutorial();
  assert.equal(tutorial.update(0, 0, false), null);
  assert.equal(tutorial.update(100, 1, false), 'patrol');
  assert.equal(tutorial.update(1000, 2, false), 'patrol');
  assert.equal(tutorial.update(2000, 2, true), 'discovered');
  assert.equal(tutorial.update(7999, 2, true), 'discovered');
  assert.equal(tutorial.update(8000, 2, true), null);
  assert.equal(tutorial.update(9000, 3, true), null);
  tutorial.reset();
  assert.equal(tutorial.update(10000, 1, false), 'patrol');
});

test('guard discovery takes priority when the first pickup happens during its hint', () => {
  const tutorial = new GuardTutorial();
  assert.equal(tutorial.update(0, 1, true), 'discovered');
  assert.equal(tutorial.update(5999, 1, true), 'discovered');
  assert.equal(tutorial.update(6000, 1, false), 'patrol');
  assert.equal(tutorial.update(12000, 1, false), null);
  tutorial.reset();
  assert.equal(tutorial.update(0, 0, true), 'discovered');
  assert.equal(tutorial.update(1000, 1, true), 'discovered');
  assert.equal(tutorial.update(6000, 1, false), 'patrol');
});

test('guard tutorial configuration requires a collection and directional guard', () => {
  const map = structuredClone(secondLevel);
  map.visual.guardTutorial = 'true';
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid guard tutorial configuration/);
  map.visual.guardTutorial = true;
  map.guards[0].sightAngle = 360;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid guard tutorial configuration/);
  map.guards[0].sightAngle = 40;
  delete map.game.collect;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid guard tutorial configuration/);
});

test('guard arrays validate each guard and its patrol positions', () => {
  const map = structuredClone(secondLevel);
  map.guards.push(structuredClone(map.guards[0]));
  assert.doesNotThrow(() => createSpatialWorld(map, playerConfig));
  map.guards[1].sightAngle = 0;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid guard configuration: 2/);
  map.guards[1].sightAngle = 90;
  map.guards[1].patrol[0].y = 100;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Position is not on a walkable surface: guard 2 patrol 1/);
  map.guards = null;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid guards configuration/);
  delete map.guards;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid guards configuration/);
  map.guards = [];
  assert.doesNotThrow(() => createSpatialWorld(map, playerConfig));
});

test('multiple guards update independently and any guard can catch the player', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const catcherStart = { x: 0, y: 0, z: 0 };
  const walkerStart = { x: -3, y: 0, z: 0 };
  const common = { ...secondLevel.guards[0], sightAngle: 360, sightDistance: 1, reactionTime: 0, speed: 1 };
  const catcher = new Guard([ground], [], settings,
    { ...common, position: catcherStart, patrol: [catcherStart] }, settings.eyeHeight);
  const walker = new Guard([ground], [], settings,
    { ...common, position: walkerStart, patrol: [walkerStart, { x: -2, y: 0, z: 0 }] }, settings.eyeHeight);
  const player = { x: 0.4, y: 0, z: 0 };
  assert.equal(updateGuards([], 0.1, 0.1, player), false);
  assert.equal(updateGuards([walker], 0.1, 0.1, player), false);
  const beforeCatch = walker.position.x;
  assert.equal(updateGuards([catcher, walker], 0.1, 0.1, player), true);
  assert.equal(catcher.mode, 'chase');
  assert.ok(walker.position.x > beforeCatch);
  catcher.reset();
  walker.reset();
  assert.deepEqual(catcher.position, catcherStart);
  assert.deepEqual(walker.position, walkerStart);
});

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
  const world = createSpatialWorld(spatialMap, playerConfig);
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
  assert.throws(() => createSpatialWorld(map, playerConfig), /Position is not on a walkable surface: exit/);
});

test('first level items are reachable and can only be collected once at the same height', () => {
  const world = createSpatialWorld(firstLevel, playerConfig);
  const { collect } = firstLevel.game;
  const collected = new Set();
  let position = firstLevel.presets.find(preset => preset.id === firstLevel.initialPreset).position;
  assert.deepEqual(collectNearbyItems(position, collect.positions, collect.radius, firstLevelSettings.maxStep,
    collected, collect.target), []);
  const first = collect.positions[0];
  assert.deepEqual(collectNearbyItems({ ...first, y: 1 }, collect.positions, collect.radius,
    firstLevelSettings.maxStep, collected, collect.target), []);
  for (const [index, item] of collect.positions.entries()) {
    position = movePlayer(world, position, item.x - position.x, item.z - position.z, firstLevelSettings);
    assert.deepEqual(collectNearbyItems(position, collect.positions, collect.radius,
      firstLevelSettings.maxStep, collected, collect.target), [index]);
    assert.deepEqual(collectNearbyItems(position, collect.positions, collect.radius,
      firstLevelSettings.maxStep, collected, collect.target), []);
    assert.equal(collected.size, index + 1);
  }
  assert.equal(collected.size, collect.target);
  collected.clear();
  assert.deepEqual(collectNearbyItems(position, collect.positions, collect.radius,
    firstLevelSettings.maxStep, collected, collect.target), [collect.positions.length - 1]);
  collected.clear();
  assert.deepEqual(collectNearbyItems(position, [position, position], collect.radius,
    firstLevelSettings.maxStep, collected, 1), [0]);
});

test('collection objectives reject unreachable items and impossible targets', () => {
  const map = structuredClone(firstLevel);
  map.game.collect.positions[0].y = 100;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Position is not on a walkable surface: collectible 1/);
  map.game.collect.positions[0].y = 0;
  map.game.collect.target = map.game.collect.positions.length + 1;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid collection objective/);
});

test('first level requires the items and then a reachable exit on the same level', () => {
  const world = createSpatialWorld(firstLevel, playerConfig);
  const { collect, exit } = firstLevel.game;
  const tolerance = firstLevelSettings.maxStep;
  assert.equal(isCollectionComplete(exit.position, 0, collect.target, exit, tolerance), false);
  let position = collect.positions[collect.positions.length - 1];
  assert.equal(isCollectionComplete(position, collect.target, collect.target, exit, tolerance), false);
  assert.equal(isCollectionComplete({ ...exit.position, y: 1 }, collect.target, collect.target, exit, tolerance), false);
  position = movePlayer(world, position, exit.position.x - position.x, exit.position.z - position.z,
    firstLevelSettings);
  assert.equal(isCollectionComplete(position, collect.target, collect.target, exit, tolerance), true);
  assert.equal(isCollectionComplete(collect.positions[0], collect.target, collect.target, undefined, tolerance), true);

  const map = structuredClone(firstLevel);
  map.game.exit.position.y = 100;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Position is not on a walkable surface: exit/);
});

test('second level evacuation works along the accessible side of the vehicle', () => {
  const { collect, exit } = secondLevel.game;
  const tolerance = secondLevelSettings.maxStep;
  for (const z of [2.8, 4.5, 6.2]) {
    const besideVehicle = { x: -8.2, y: 0, z };
    assert.equal(isCollectionComplete(besideVehicle, collect.target - 1, collect.target, exit, tolerance), false);
    assert.equal(isCollectionComplete(besideVehicle, collect.target, collect.target, exit, tolerance), true);
  }
  for (const point of [{ x: -8, y: 0, z: 4.5 }, { x: -8.2, y: 0, z: 2.7 },
    { x: -8.2, y: 0, z: 6.3 }, { x: -8.2, y: 1, z: 4.5 }]) {
    assert.equal(isCollectionComplete(point, collect.target, collect.target, exit, tolerance), false);
  }
  assert.deepEqual(nearestExitPosition({ x: -7, y: 0, z: 3 }, exit), { x: -8.15, y: 0, z: 3 });
});

test('exit approach areas must be valid and contain the exit position', () => {
  const map = structuredClone(secondLevel);
  map.game.exit.approachArea.maxX = Infinity;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid exit approach area/);
  map.game.exit.approachArea.maxX = map.game.exit.approachArea.minX;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid exit approach area/);
  map.game.exit.approachArea.maxX = -8.7;
  assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid exit approach area/);
});

test('collection levels accept a positive countdown and can still be untimed', () => {
  for (const map of [firstLevel, secondLevel]) {
    assert.equal(map.game.timeLimit, 300);
    assert.doesNotThrow(() => createSpatialWorld(map, playerConfig));
  }
  const map = structuredClone(firstLevel);
  for (const invalid of [0, -1, Infinity]) {
    map.game.timeLimit = invalid;
    assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid time limit/);
  }
  delete map.game.timeLimit;
  assert.doesNotThrow(() => createSpatialWorld(map, playerConfig));
});

test('second level connects its items and exit and the guard can catch the player', () => {
  const world = createSpatialWorld(secondLevel, playerConfig);
  const navigation = new SpatialNavigation(world, secondLevelSettings);
  const start = secondLevel.presets.find(preset => preset.id === secondLevel.initialPreset).position;
  const destinations = [...secondLevel.game.collect.positions, secondLevel.game.exit.position];
  let position = start;
  for (const destination of destinations) {
    const path = navigation.findPath(position, destination);
    assert.ok(path);
    for (const point of path) {
      position = movePlayer(world, position, point.x - position.x, point.z - position.z, secondLevelSettings);
      assert.ok(Math.hypot(position.x - point.x, position.y - point.y, position.z - point.z) < 1e-5);
    }
    assert.ok(Math.hypot(position.x - destination.x, position.z - destination.z) < 1e-5);
  }

  const guard = new Guard(world, [], secondLevelSettings, secondLevel.guards[0],
    secondLevelSettings.eyeHeight);
  assert.equal(guard.canSee(start), false);
  assert.equal(guard.canSee({ x: -4, y: 0, z: 2.5 }), false);
  let caught = false;
  for (let i = 0; i < 80 && !caught; i++) {
    caught = guard.update(0.05, 0.05, secondLevel.guards[0].position);
  }
  assert.equal(caught, true);
});

test('second level guard patrols near the second item without seeing the first', () => {
  const world = createSpatialWorld(secondLevel, playerConfig);
  const config = secondLevel.guards[0];
  const guard = new Guard(world, [], secondLevelSettings, config, secondLevelSettings.eyeHeight);
  const [first, second] = secondLevel.game.collect.positions;
  const visited = new Set();
  let closest = Infinity;
  let furthest = 0;
  let seesSecond = false;

  for (let i = 0; i < 240; i++) {
    guard.update(0.05, 0.05, first);
    assert.equal(guard.mode, 'patrol');
    const distance = Math.hypot(guard.position.x - second.x, guard.position.z - second.z);
    closest = Math.min(closest, distance);
    furthest = Math.max(furthest, distance);
    seesSecond ||= guard.canSee(second);
    config.patrol.forEach((point, index) => {
      if (Math.hypot(guard.position.x - point.x, guard.position.z - point.z) < 0.1) visited.add(index);
    });
  }

  assert.equal(visited.size, config.patrol.length);
  assert.ok(closest < 1);
  assert.ok(furthest < 3);
  assert.equal(seesSecond, true);
});

test('second level guard makes a direct approach risky but allows a timed approach', () => {
  const world = createSpatialWorld(secondLevel, playerConfig);
  const navigation = new SpatialNavigation(world, secondLevelSettings);
  const start = secondLevel.presets.find(preset => preset.id === secondLevel.initialPreset).position;
  const { collect } = secondLevel.game;
  const [first, second] = collect.positions;
  const paths = [navigation.findPath(start, first), navigation.findPath(first, second)];
  assert.ok(paths.every(path => path));

  const approach = pause => {
    const guard = new Guard(world, [], secondLevelSettings, secondLevel.guards[0],
      secondLevelSettings.eyeHeight);
    const collected = new Set();
    let position = start;
    let leg = 0;
    let pointIndex = 0;
    let waited = 0;
    let detected = false;

    for (let i = 0; i < 300; i++) {
      const dt = 0.05;
      if (leg === 1 && waited < pause) {
        waited += dt;
      } else if (leg < paths.length) {
        const path = paths[leg];
        while (pointIndex < path.length &&
          Math.hypot(path[pointIndex].x - position.x, path[pointIndex].z - position.z) < 1e-5) pointIndex++;
        if (pointIndex === path.length) {
          leg++;
          pointIndex = 0;
        } else {
          const point = path[pointIndex];
          const dx = point.x - position.x, dz = point.z - position.z;
          const distance = Math.hypot(dx, dz);
          const step = Math.min(distance, playerConfig.speed * dt);
          position = movePlayer(world, position, dx / distance * step, dz / distance * step,
            secondLevelSettings);
        }
      }

      const caught = guard.update(dt, dt, position);
      detected ||= guard.mode !== 'patrol';
      if (caught) return { caught, detected, collected };
      collectNearbyItems(position, collect.positions, collect.radius, secondLevelSettings.maxStep,
        collected, collect.target);
      if (collected.has(1)) return { caught, detected, collected };
    }
    assert.fail('Player did not reach the second item');
  };

  const direct = approach(0);
  assert.equal(direct.collected.has(0), true);
  assert.equal(direct.caught, true);
  assert.equal(direct.collected.has(1), false);

  const timed = approach(1);
  assert.equal(timed.caught, false);
  assert.equal(timed.detected, false);
  assert.deepEqual([...timed.collected], [0, 1]);
});

test('guard detects, descends the stairs and catches a visible player', () => {
  const world = staticWorld();
  const config = { ...spatialMap.guards[0], position: { x: -6.8, y: 3, z: 0 }, reactionTime: 0, speed: 2 };
  const guard = new Guard(world, [], settings, config, settings.eyeHeight);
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
    ...spatialMap.guards[0], position: { x: -2, y: 0, z: 0 }, patrol: [{ x: -2, y: 0, z: 0 }],
    reactionTime: 2, memoryDuration: 1
  };
  const guard = new Guard(world, [], settings, config, settings.eyeHeight);
  const visible = { x: -1, y: 0, z: 0 }, hidden = { x: 2, y: 0, z: 0 };
  guard.update(0.05, 0.05, visible);
  assert.equal(guard.mode, 'react');
  guard.update(0.05, 1, visible);
  guard.update(0.05, 0.05, hidden);
  assert.equal(guard.mode, 'patrol');
  guard.update(0.05, 0.05, visible);
  guard.update(0.05, 1.99, visible);
  assert.equal(guard.mode, 'react');
  guard.update(0.05, 0.02, visible);
  assert.equal(guard.mode, 'chase');
  guard.update(0.05, 0.05, hidden);
  assert.equal(guard.mode, 'investigate');
  guard.update(0.05, 1, hidden);
  assert.equal(guard.mode, 'patrol');
});

test('guard resumes the interrupted patrol after searching behind a wall', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const wall = { min: { x: 1.9, y: 0, z: -2 }, max: { x: 2.1, y: 3, z: 2 }, walkable: false };
  const origin = { x: 0, y: 0, z: 0 };
  const config = {
    ...secondLevel.guards[0], position: origin, patrol: [origin, { x: 4, y: 0, z: 0 }],
    sightAngle: 360, reactionTime: 0, memoryDuration: 2
  };
  const guard = new Guard([ground, wall], [], settings, config, settings.eyeHeight);
  const far = { x: -8, y: 0, z: -8 };
  const visible = { x: 1, y: 0, z: 0 };
  const hidden = { x: 3, y: 0, z: 0 };
  guard.update(0, 0, far);
  guard.update(0.05, 0.05, visible);
  assert.equal(guard.mode, 'chase');
  assert.equal(guard.canSee(hidden), false);
  let searched = false;
  for (let i = 0; i < 40; i++) {
    guard.update(0.05, 0.05, hidden);
    if (guard.mode === 'search') searched = true;
  }
  assert.equal(searched, true);
  assert.equal(guard.mode, 'patrol');
  assert.equal(guard.status, '守卫巡逻中');

  let reachedPatrolPoint = false;
  let returned = false;
  for (let i = 0; i < 500 && !returned; i++) {
    guard.update(0.05, 0.05, far);
    if (Math.hypot(guard.position.x - 4, guard.position.z) < 0.1) reachedPatrolPoint = true;
    if (reachedPatrolPoint && guard.position.x < 1) returned = true;
  }
  assert.equal(reachedPatrolPoint, true);
  assert.equal(returned, true);

  const rediscovered = { x: guard.position.x, y: guard.position.y, z: guard.position.z };
  guard.update(0, 0, rediscovered);
  assert.equal(guard.mode, 'chase');
});

test('guard skips an unreachable search point instead of repeatedly walking into a wall', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const wall = { min: { x: 1.9, y: 0, z: -2 }, max: { x: 2.1, y: 3, z: 2 }, walkable: false };
  const origin = { x: 0, y: 0, z: 0 };
  const config = {
    ...secondLevel.guards[0], position: origin, patrol: [origin],
    sightAngle: 360, reactionTime: 0, memoryDuration: 6
  };
  const guard = new Guard([ground, wall], [], settings, config, settings.eyeHeight);
  const hidden = { x: 3, y: 0, z: 0 };
  guard.update(0, 0, { x: 1, y: 0, z: 0 });
  let movedToNextPoint = false;
  for (let i = 0; i < 80; i++) {
    guard.update(0.05, 0.05, hidden);
    if (guard.mode === 'search' && guard.position.z > 0.3) {
      movedToNextPoint = true;
      break;
    }
  }
  assert.equal(movedToNextPoint, true);
});

test('second-level guard resumes patrol after its configured search time', () => {
  const world = createSpatialWorld(secondLevel, playerConfig);
  const guard = new Guard(world, [], secondLevelSettings, secondLevel.guards[0],
    secondLevelSettings.eyeHeight);
  const far = { x: -7, y: 0, z: 2 };
  for (let i = 0; i < 10; i++) guard.update(0.05, 0.05, far);
  const visible = { x: 4, y: 0, z: 2.5 };
  const hidden = { x: -3, y: 0, z: 2 };
  guard.update(0.05, 0.05, visible);
  assert.equal(guard.mode, 'chase');
  assert.equal(guard.canSee(hidden), false);
  for (let i = 0; i < 239; i++) guard.update(0.05, 0.05, hidden);
  assert.ok(guard.mode === 'investigate' || guard.mode === 'search');
  guard.update(0.05, 0.05, hidden);
  assert.equal(guard.mode, 'patrol');
  const position = { ...guard.position };
  for (let i = 0; i < 40; i++) guard.update(0.05, 0.05, far);
  assert.ok(Math.hypot(guard.position.x - position.x, guard.position.z - position.z) > 0.1);
});

test('zero guard memory resumes patrol immediately after losing sight', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const wall = { min: { x: 1.9, y: 0, z: -2 }, max: { x: 2.1, y: 3, z: 2 }, walkable: false };
  const origin = { x: 0, y: 0, z: 0 };
  const config = { ...secondLevel.guards[0], position: origin, patrol: [origin], reactionTime: 0, memoryDuration: 0 };
  const guard = new Guard([ground, wall], [], settings, config, settings.eyeHeight);
  guard.update(0, 0, { x: 1, y: 0, z: 0 });
  assert.equal(guard.mode, 'chase');
  guard.update(0, 0, { x: 3, y: 0, z: 0 });
  assert.equal(guard.mode, 'patrol');
});

test('a floor blocks detection and capture between overlapping levels', () => {
  const world = staticWorld();
  const config = { ...spatialMap.guards[0], position: { x: 0, y: 3, z: 2 }, reactionTime: 0 };
  const guard = new Guard(world, [], settings, config, settings.eyeHeight);
  const player = { x: 0, y: 0, z: 2 };
  assert.equal(guard.canSee(player), false);
  assert.equal(guard.update(0.05, 0.05, player), false);
  assert.equal(guard.mode, 'patrol');
});

test('guard does not board a moving platform while following a route', () => {
  const ground = { min: { x: -5, y: -1, z: -5 }, max: { x: 5, y: 0, z: 5 }, walkable: true };
  const platform = { min: { x: 0, y: 0, z: -1 }, max: { x: 1, y: 0.2, z: 1 }, walkable: true };
  const config = {
    ...spatialMap.guards[0], position: { x: -1, y: 0, z: 0 }, patrol: [{ x: 2, y: 0, z: 0 }],
    sightDistance: 1
  };
  const guard = new Guard([ground, platform], [platform], settings, config, settings.eyeHeight);
  for (let i = 0; i < 80; i++) guard.update(0.05, 0.05, { x: -4, y: 0, z: -4 });
  assert.equal(guard.position.y, 0);
  assert.ok(guard.position.x < 0);
});

test('guard vision uses facing, the full angle, distance and three-dimensional occlusion', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const wall = { min: { x: 2, y: 0, z: -0.5 }, max: { x: 2.2, y: 3, z: 0.5 }, walkable: false };
  const origin = { x: 0, y: 0, z: 0 };
  const config = {
    ...spatialMap.guards[0], position: origin, patrol: [origin, { x: 1, y: 0, z: 0 }],
    sightAngle: 90, sightDistance: 5, reactionTime: 0
  };
  const guard = new Guard([ground, wall], [], settings, config, settings.eyeHeight);
  assert.equal(guard.canSee({ x: 1, y: 0, z: 0 }), true);
  assert.equal(guard.canSee({ x: 1, y: 0, z: 1 }), true);
  assert.equal(guard.canSee({ x: 1, y: 0, z: 1.01 }), false);
  assert.equal(guard.canSee({ x: -1, y: 0, z: 0 }), false);
  assert.equal(guard.canSee({ x: 4, y: 0, z: 0 }), false);
  assert.equal(guard.canSee({ x: 4, y: 0, z: 4 }), false);
  assert.equal(guard.canSee({ x: 1, y: 5, z: 0 }), false);
  assert.equal(guard.canSee(origin), true);
  const allAround = new Guard([ground, wall], [], settings, { ...config, sightAngle: 360 }, settings.eyeHeight);
  assert.equal(allAround.canSee({ x: -1, y: 0, z: 0 }), true);
  assert.equal(allAround.canSee({ x: 4, y: 0, z: 0 }), false);
  guard.update(0, 0, { x: 1, y: 0, z: 0 });
  assert.equal(guard.mode, 'chase');
  const immediate = new Guard([ground], [], settings, config, settings.eyeHeight);
  assert.equal(immediate.update(0, 0, origin), true);
});

test('a guard behind a wall cannot detect the player until the line of sight clears', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const wall = { min: { x: 1, y: 0, z: -0.7 }, max: { x: 1.3, y: 3, z: 0.7 }, walkable: false };
  const origin = { x: 0, y: 0, z: 0 };
  const config = { ...secondLevel.guards[0], position: origin, patrol: [origin], reactionTime: 0 };
  const guard = new Guard([ground, wall], [], settings, config, settings.eyeHeight);
  const hidden = { x: 3, y: 0, z: 0 };
  assert.equal(guard.canSee(hidden), false);
  assert.equal(guard.update(0, 0.1, hidden), false);
  assert.equal(guard.mode, 'patrol');
  const visible = { x: 3, y: 0, z: 2.5 };
  assert.equal(guard.canSee(visible), true);
  guard.update(0, 0.1, visible);
  assert.equal(guard.mode, 'chase');
});

test('guard follows its patrol and restores its initial facing on reset', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const origin = { x: 0, y: 0, z: 0 };
  const config = {
    ...secondLevel.guards[0], position: origin, patrol: [origin, { x: 0, y: 0, z: 2 }], sightDistance: 1
  };
  const guard = new Guard([ground], [], settings, config, settings.eyeHeight);
  assert.ok(guard.facing.z > 0.999);
  assert.equal(guard.canSee({ x: 0, y: 0, z: 0.5 }), true);
  for (let i = 0; i < 60; i++) guard.update(0.05, 0.05, { x: -8, y: 0, z: -8 });
  assert.ok(guard.facing.z < -0.999);
  assert.equal(guard.canSee({ x: guard.position.x, y: 0, z: guard.position.z - 0.5 }), true);
  guard.reset();
  assert.deepEqual(guard.facing, { x: 0, z: 1 });
});

test('patrolling guard turns at the configured speed before walking and its vision follows', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const origin = { x: 0, y: 0, z: 0 };
  const config = {
    ...secondLevel.guards[0], position: origin, speed: 1, turnSpeed: 180, sightDistance: 1,
    patrol: [origin, { x: 1, y: 0, z: 0 }, { x: 1, y: 0, z: 1 }]
  };
  const guard = new Guard([ground], [], settings, config, settings.eyeHeight);
  const far = { x: -8, y: 0, z: -8 };
  guard.update(1, 1, far);
  const corner = { ...guard.position };
  const target = { x: 1.4, y: 0, z: 0.4 * Math.sqrt(3) };
  assert.equal(guard.canSee(target), false);
  guard.update(0.25, 0.25, far);
  assert.ok(Math.abs(Math.atan2(guard.facing.z, guard.facing.x) - Math.PI / 4) < 1e-8);
  assert.ok(Math.hypot(guard.position.x - corner.x, guard.position.z - corner.z) < 1e-8);
  assert.equal(guard.canSee(target), true);
  guard.update(0.25, 0.25, far);
  assert.ok(Math.abs(Math.atan2(guard.facing.z, guard.facing.x) - Math.PI / 2) < 1e-8);
  assert.ok(Math.hypot(guard.position.x - corner.x, guard.position.z - corner.z) < 1e-8);
  guard.update(0.25, 0.25, far);
  assert.ok(Math.abs(guard.position.z - 0.25) < 1e-8);
});

test('guard takes the shortest turn across the angle wraparound', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const origin = { x: 0, y: 0, z: 0 };
  const radians = Math.PI / 180;
  const target = { x: 2 * Math.cos(-170 * radians), y: 0, z: 2 * Math.sin(-170 * radians) };
  const config = { ...secondLevel.guards[0], position: origin, turnSpeed: 40, patrol: [origin, target] };
  const guard = new Guard([ground], [], settings, config, settings.eyeHeight);
  guard.facing = { x: Math.cos(170 * radians), z: Math.sin(170 * radians) };
  guard.update(0.25, 0.25, { x: 8, y: 0, z: 8 });
  assert.ok(Math.abs(guard.facing.x + 1) < 1e-8);
  assert.ok(Math.abs(guard.facing.z) < 1e-8);
  assert.deepEqual(guard.position, origin);
});

test('turning vision detects a swept player between frames but not through a wall', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const wall = { min: { x: 0.6, y: 0, z: 0.5 }, max: { x: 1.4, y: 3, z: 0.6 }, walkable: false };
  const origin = { x: 0, y: 0, z: 0 };
  const config = {
    ...secondLevel.guards[0], position: origin, speed: 1, turnSpeed: 180, reactionTime: 0,
    patrol: [origin, { x: 1, y: 0, z: 0 }, origin]
  };
  const player = { x: 1, y: 0, z: 1 };
  const guard = new Guard([ground], [], settings, config, settings.eyeHeight);
  guard.update(1, 1, { x: -8, y: 0, z: -8 });
  assert.equal(guard.canSee(player), false);
  guard.update(1, 1, player);
  assert.equal(guard.mode, 'chase');
  assert.ok(Math.abs(Math.atan2(guard.facing.z, guard.facing.x) - Math.PI / 4) < 1e-8);
  assert.equal(guard.canSee(player), true);

  const blocked = new Guard([ground, wall], [], settings, config, settings.eyeHeight);
  blocked.update(1, 1, { x: -8, y: 0, z: -8 });
  blocked.update(1, 1, player);
  assert.equal(blocked.mode, 'patrol');
  assert.ok(blocked.facing.x < -0.999);

  const delayed = new Guard([ground], [], settings, { ...config, reactionTime: 1 }, settings.eyeHeight);
  delayed.update(1, 1, { x: -8, y: 0, z: -8 });
  delayed.update(1, 1, player);
  assert.equal(delayed.mode, 'react');
  delayed.update(0.1, 0.1, player);
  assert.equal(delayed.mode, 'react');
  delayed.update(0, 0.9, player);
  assert.equal(delayed.mode, 'chase');
});

test('chasing guard can move while turning at the configured speed', () => {
  const ground = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, walkable: true };
  const origin = { x: 0, y: 0, z: 0 };
  const config = {
    ...secondLevel.guards[0], position: origin, speed: 1, turnSpeed: 180, reactionTime: 0,
    patrol: [origin, { x: 2, y: 0, z: 0 }]
  };
  const guard = new Guard([ground], [], settings, config, settings.eyeHeight);
  guard.update(0.05, 0.05, { x: 2, y: 0, z: 1 });
  assert.equal(guard.mode, 'chase');
  assert.ok(Math.abs(Math.atan2(guard.facing.z, guard.facing.x) - Math.PI / 20) < 1e-8);
  assert.ok(Math.abs(Math.hypot(guard.position.x, guard.position.z) - 0.05) < 1e-8);
});

test('guard vision boundary clips at wall edges and preserves clear directions', () => {
  const wall = { min: { x: 2, y: 0, z: -1 }, max: { x: 2.2, y: 3, z: 1 }, walkable: false };
  const origin = { x: 0, y: 0, z: 0 };
  const boundary = guardVisionBoundary([wall], origin, { x: 1, z: 0 }, 90, 5, 1.45, 1.45, settings.bounds);
  const forward = boundary.find(point => Math.abs(point.z) < 1e-8);
  assert.ok(forward);
  assert.ok(Math.abs(forward.x - 2) < 1e-8);
  assert.ok(boundary.some(point => Math.hypot(point.x, point.z) > 4.99));
  assert.equal(hasSight([wall], origin, { x: 4, y: 0, z: 0 }, 1.45, 1.45), false);
  const circle = guardVisionBoundary([], origin, { x: 1, z: 0 }, 360, 5, 1.45, 1.45, settings.bounds);
  assert.ok(circle.some(point => Math.abs(point.x + 5) < 1e-8 && Math.abs(point.z) < 1e-8));
  assert.ok(circle.some(point => Math.abs(point.x - 5) < 1e-8 && Math.abs(point.z) < 1e-8));
  const behind = { min: { x: -2.2, y: 0, z: -1 }, max: { x: -2, y: 3, z: 1 }, walkable: false };
  const clippedCircle = guardVisionBoundary([behind], origin, { x: 1, z: 0 }, 360, 5, 1.45, 1.45, settings.bounds);
  const seam = clippedCircle.filter(point => point.x < 0 && Math.abs(point.z) < 1e-8);
  assert.ok(seam.length >= 2 && seam.every(point => Math.abs(point.x + 2) < 1e-8));
  const smallBounds = { minX: -3, maxX: 3, minZ: -2, maxZ: 2 };
  const bounded = guardVisionBoundary([], origin, { x: 1, z: 0 }, 360, 5, 1.45, 1.45, smallBounds);
  assert.ok(bounded.every(point => point.x >= -3 - 1e-8 && point.x <= 3 + 1e-8 &&
    point.z >= -2 - 1e-8 && point.z <= 2 + 1e-8));
  assert.ok(bounded.some(point => Math.abs(point.x - 3) < 1e-8 && Math.abs(point.z) < 1e-8));
});

test('guard vision boundary does not fill hidden areas behind walls, polygons or ramps', () => {
  const origin = { x: 0, y: 0, z: 0 };
  const obstacles = [
    { min: { x: 2, y: 0, z: -1 }, max: { x: 2.2, y: 3, z: 1 }, walkable: false },
    {
      min: { x: 2, y: 0, z: -1 }, max: { x: 3, y: 3, z: 1 }, walkable: false,
      footprint: [{ x: 2, z: 0 }, { x: 3, z: -1 }, { x: 3, z: 1 }]
    },
    {
      min: { x: 2, y: 0, z: -1 }, max: { x: 4, y: 3, z: 1 }, walkable: true,
      ramp: { heightAtMinX: 0, heightAtMaxX: 3 }
    }
  ];
  const cross = (a, b, point) => (b.x - a.x) * (point.z - a.z) - (b.z - a.z) * (point.x - a.x);
  for (const obstacle of obstacles) {
    const boundary = guardVisionBoundary([obstacle], origin, { x: 1, z: 0 }, 90, 6, 1.45, 1.45, settings.bounds);
    for (let x = 2.5; x <= 5; x += 0.2) {
      for (let z = -1.5; z <= 1.5; z += 0.2) {
        const point = { x, z };
        if (hasSight([obstacle], origin, { ...point, y: 0 }, 1.45, 1.45)) continue;
        const filled = boundary.slice(1).some((end, index) => {
          const start = boundary[index];
          const area = cross(origin, start, end);
          if (Math.abs(area) < 1e-10) return false;
          return cross(origin, start, point) >= 0 && cross(start, end, point) >= 0 &&
            cross(end, origin, point) >= 0;
        });
        assert.equal(filled, false, `hidden point ${x}, ${z} lies inside the vision polygon`);
      }
    }
  }
});

test('invalid guard sight angles, reaction times and turn speeds are rejected', () => {
  for (const [field, values] of [
    ['sightAngle', [0, -1, 361, Infinity, NaN, undefined]],
    ['reactionTime', [-1, Infinity, NaN, undefined]],
    ['turnSpeed', [0, -1, Infinity, NaN, undefined]]
  ]) {
    for (const value of values) {
      const map = structuredClone(secondLevel);
      map.guards[0][field] = value;
      assert.throws(() => createSpatialWorld(map, playerConfig), /Invalid guard configuration/);
    }
  }
  const map = structuredClone(secondLevel);
  map.guards[0].reactionTime = 0;
  map.guards[0].sightAngle = 360;
  assert.doesNotThrow(() => createSpatialWorld(map, playerConfig));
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

test('moving platforms carry the player and multiple guards together', () => {
  const platform = { min: { x: 0, y: 0, z: 0 }, max: { x: 2, y: 0.2, z: 2 }, walkable: true };
  const characters = [
    { x: 0.4, y: 0.2, z: 0.4 },
    { x: 1, y: 0.2, z: 1 },
    { x: 1.6, y: 0.2, z: 1.6 }
  ];
  const moved = movePlatformWithCharacters([platform], platform, characters, { x: 1, y: 0, z: 0 }, settings);
  assert.equal(moved.positions.length, characters.length);
  for (const [index, position] of moved.positions.entries()) {
    assert.ok(Math.abs(position.x - characters[index].x - 1) < 1e-6);
    assert.equal(position.y, characters[index].y);
    assert.equal(position.z, characters[index].z);
  }
});
