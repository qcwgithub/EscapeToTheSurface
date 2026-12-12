import assert from 'node:assert/strict';
import test from 'node:test';
import spatialMap from '../config/spatial-demo-map.json' with { type: 'json' };
import firstLevel from '../config/first-level-map.json' with { type: 'json' };
import playerConfig from '../config/player1.json' with { type: 'json' };
import { createMovementSettings, createSpatialWorld, isInsideArea } from '../src/spatial-demo-geometry.ts';
import { containsFootprint, hasSight, movePlatform, movePlayer } from '../src/spatial-geometry.ts';
import { GameMap } from '../src/map.ts';
import { Player } from '../src/player.ts';
import { Joystick, joystickVector } from '../src/joystick.ts';

const movementSettings = createMovementSettings(playerConfig, spatialMap.bounds);
const solids = createSpatialWorld(spatialMap, playerConfig);
const move = (position, dx, dz) => movePlayer(solids, position, dx, dz, movementSettings);
const sight = (from, to) => hasSight(solids, from, to, 1.45, 1.45);

test('joystick has a dead zone and clamps movement to its radius', () => {
  assert.deepEqual(joystickVector(0, 0, 50), { x: 0, z: 0 });
  assert.deepEqual(joystickVector(5, 0, 50), { x: 0, z: 0 });
  const half = joystickVector(25, 0, 50);
  assert.ok(half.x > 0 && half.x < 1);
  assert.equal(half.z, 0);
  assert.deepEqual(joystickVector(100, 0, 50), { x: 1, z: 0 });
  const diagonal = joystickVector(100, -100, 50);
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.z) - 1) < 1e-10);
  assert.ok(diagonal.x > 0 && diagonal.z < 0);
});

test('joystick handles captured drags, secondary touches and cancellation', () => {
  class Surface extends EventTarget {
    dataset = {};
    hidden = false;
    captured = new Set();
    getBoundingClientRect() { return { left: 10, top: 20, width: 100, height: 100 }; }
    setPointerCapture(id) { this.captured.add(id); }
    hasPointerCapture(id) { return this.captured.has(id); }
    releasePointerCapture(id) { this.captured.delete(id); }
  }
  const surface = new Surface();
  const knob = { style: {}, getBoundingClientRect: () => ({ width: 40 }) };
  const joystick = new Joystick(surface, knob);
  const send = (type, pointerId, x, y, button = 0) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { pointerId, clientX: x, clientY: y, button });
    surface.dispatchEvent(event);
  };
  send('pointerdown', 1, 60, 70);
  assert.equal(surface.dataset.active, 'true');
  send('pointermove', 1, 160, 70);
  assert.deepEqual(joystick.direction, { x: 1, z: 0 });
  send('pointerdown', 2, 60, 0);
  send('pointerup', 2, 60, 0);
  assert.deepEqual(joystick.direction, { x: 1, z: 0 });
  send('pointercancel', 1, 160, 70);
  assert.deepEqual(joystick.direction, { x: 0, z: 0 });
  assert.equal(surface.dataset.active, undefined);
  assert.equal(knob.style.transform, 'translate(-50%, -50%)');
  send('pointerdown', 3, 60, 70);
  send('pointermove', 3, 60, 40);
  assert.deepEqual(joystick.direction, { x: 0, z: -1 });
  joystick.setEnabled(false);
  assert.deepEqual(joystick.direction, { x: 0, z: 0 });
  assert.equal(surface.hidden, true);
  assert.equal(surface.captured.size, 0);
});

test('runtime player uses map collision and can reset after moving', () => {
  const map = new GameMap(firstLevel, playerConfig);
  const start = firstLevel.presets.find(preset => preset.id === firstLevel.initialPreset).position;
  const player = new Player(map, start);
  player.move(1, 1, 1);
  assert.ok(Math.abs(Math.hypot(player.position.x - start.x, player.position.z - start.z) -
    playerConfig.speed) < 1e-6);
  player.reset(start);
  player.move(1, 0, 100);
  assert.ok(player.position.x <= firstLevel.bounds.maxX - playerConfig.radius + 1e-6);
  assert.ok(player.position.x > firstLevel.bounds.maxX - playerConfig.radius - 0.1);
  player.reset(start);
  assert.deepEqual(player.position, start);
});

test('runtime map advances and resets platforms while carrying multiple characters', () => {
  const map = new GameMap(spatialMap, playerConfig);
  const elevator = map.movingPlatforms.find(motion => motion.solid.id === 'elevator');
  const independentMap = new GameMap(spatialMap, playerConfig);
  const initialMin = { ...elevator.solid.min };
  const characters = [
    { x: -11.5, y: 0.2, z: 6 },
    { x: -10.5, y: 0.2, z: 6 }
  ];
  let positions = map.updateMovingPlatforms(elevator.dwell, characters);
  assert.deepEqual(positions, characters);
  assert.equal(elevator.status, 'start');
  positions = map.updateMovingPlatforms(0.5, positions);
  assert.equal(elevator.status, 'forward');
  for (const [index, position] of positions.entries()) {
    assert.ok(Math.abs(position.y - characters[index].y - elevator.speed * 0.5) < 1e-6);
  }
  positions = map.updateMovingPlatforms(5, positions);
  assert.equal(elevator.status, 'end');
  positions = map.updateMovingPlatforms(elevator.dwell, positions);
  assert.equal(elevator.status, 'end');
  positions = map.updateMovingPlatforms(0.5, positions);
  assert.equal(elevator.status, 'backward');
  assert.ok(positions.every(position => position.y < 3));
  map.reset();
  assert.deepEqual(elevator.solid.min, initialMin);
  assert.equal(elevator.status, 'start');
  assert.equal(elevator.wait, elevator.dwell);
  assert.deepEqual(independentMap.requireSolid('elevator').min, initialMin);
});

test('elevator carries a player up, permits walking off, then descends independently', () => {
  const world = createSpatialWorld(spatialMap, playerConfig);
  const elevator = world.find(s => s.id === 'elevator');
  assert.ok(elevator);
  let player = movePlayer(world, { x: -12.8, y: 0, z: 6.3 }, 1, 0, movementSettings);
  assert.equal(player.y, 0.2);
  let moved = movePlatform(world, elevator, player, { x: 0, y: 1.4, z: 0 }, movementSettings);
  assert.ok(Math.abs(moved.position.y - 1.6) < 1e-6);
  player = movePlayer(world, moved.position, 0.8, 0, movementSettings);
  moved = movePlatform(world, elevator, player, { x: 0, y: 1.4, z: 0 }, movementSettings);
  assert.ok(Math.abs(moved.position.y - 3) < 1e-6);
  player = movePlayer(world, moved.position, 2.4, 0, movementSettings);
  assert.ok(player.x > -9);
  assert.ok(Math.abs(player.y - 3) < 1e-6);
  moved = movePlatform(world, elevator, player, { x: 0, y: -2.8, z: 0 }, movementSettings);
  assert.ok(Math.abs(elevator.max.y - 0.2) < 1e-6);
  assert.deepEqual(moved.position, player);
});

test('rail carries the player horizontally and permits boarding and disembarking', () => {
  const world = createSpatialWorld(spatialMap, playerConfig);
  const rail = world.find(s => s.id === 'rail-platform');
  assert.ok(rail);
  let player = movePlayer(world, { x: -7.5, y: 3, z: 9.1 }, 2, 0, movementSettings);
  assert.ok(player.x > rail.min.x);
  let moved = movePlatform(world, rail, player, { x: 4.5, y: 0, z: 0 }, movementSettings);
  assert.ok(Math.abs(moved.position.x - (player.x + 4.5)) < 1e-6);
  assert.equal(moved.position.y, 3);
  player = movePlayer(world, moved.position, 3, 0, movementSettings);
  assert.ok(player.x > 1);
  assert.equal(player.y, 3);
  moved = movePlatform(world, rail, player, { x: -4.5, y: 0, z: 0 }, movementSettings);
  assert.deepEqual(moved.position, player);
});

function testBox(minX, minY, minZ, maxX, maxY, maxZ, walkable = false) {
  return { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ }, walkable };
}

test('platform stops when a rider would hit a wall, then resumes when it is clear', () => {
  const platform = testBox(0, 0, 0, 1, 0.2, 1, true);
  const wall = testBox(2, 0, 0, 2.1, 3, 1);
  const world = [platform, wall];
  const moved = movePlatform(world, platform, { x: 0.8, y: 0.2, z: 0.5 },
    { x: 2, y: 0, z: 0 }, movementSettings);
  assert.ok(moved.displacement.x > 0.5 && moved.displacement.x < 1);
  assert.ok(moved.position.x + movementSettings.radius <= wall.min.x + 1e-6);
  world.pop();
  const resumed = movePlatform(world, platform, moved.position, { x: 1, y: 0, z: 0 }, movementSettings);
  assert.ok(Math.abs(resumed.displacement.x - 1) < 1e-6);
});

test('elevator stops before crushing its passenger against a ceiling', () => {
  const platform = testBox(0, 0, 0, 1, 0.2, 1, true);
  const ceiling = testBox(0, 2.6, 0, 1, 2.7, 1);
  const moved = movePlatform([platform, ceiling], platform, { x: 0.5, y: 0.2, z: 0.5 },
    { x: 0, y: 2, z: 0 }, movementSettings);
  assert.ok(moved.displacement.y > 0.5 && moved.displacement.y < 0.7);
  assert.ok(moved.position.y + movementSettings.height <= ceiling.min.y + 1e-6);
});

test('moving platforms stop at obstacles and do not push non-riders', () => {
  const rail = testBox(0, 0, 0, 1, 0.2, 1, true);
  const wall = testBox(2, 0, 0, 2.01, 2, 1);
  const stopped = movePlatform([rail, wall], rail, { x: -5, y: 0, z: -5 },
    { x: 3, y: 0, z: 0 }, movementSettings);
  assert.ok(stopped.displacement.x > 0.9 && stopped.displacement.x <= 1 + 1e-6);
  assert.ok(rail.max.x <= wall.min.x + 1e-6);

  const platform = testBox(0, 0, 0, 1, 0.2, 1, true);
  const player = { x: 2, y: 0, z: 0.5 };
  const moved = movePlatform([platform], platform, player, { x: 3, y: 0, z: 0 }, movementSettings);
  assert.ok(moved.displacement.x > 0 && moved.displacement.x < 1);
  assert.ok(platform.max.x <= player.x - movementSettings.radius + 1e-6);
  assert.deepEqual(moved.position, player);

  const elevator = testBox(0, 1, 0, 1, 1.2, 1, true);
  const underneath = { x: 0.5, y: 0, z: 0.5 };
  const blocked = movePlatform([elevator], elevator, underneath, { x: 0, y: -1, z: 0 }, movementSettings);
  assert.equal(blocked.displacement.y, 0);
});

test('moving platforms respect polygon edges and update line of sight', () => {
  const platform = testBox(2.1, 0, -0.9, 2.3, 1, -0.7, true);
  const diamond = {
    ...testBox(2, 0, -1, 4, 2, 1),
    footprint: [{ x: 2, z: 0 }, { x: 3, z: -1 }, { x: 4, z: 0 }, { x: 3, z: 1 }]
  };
  const moved = movePlatform([platform, diamond], platform, { x: -5, y: 0, z: -5 },
    { x: 0.2, y: 0, z: 0 }, movementSettings);
  assert.ok(Math.abs(moved.displacement.x - 0.2) < 1e-6);

  const blocker = testBox(0, 0, 2, 1, 2.5, 3, true);
  const from = { x: -1, y: 1, z: 0 }, to = { x: 2, y: 1, z: 0 };
  assert.equal(hasSight([blocker], from, to, 0, 0), true);
  movePlatform([blocker], blocker, { x: -5, y: 0, z: -5 }, { x: 0, y: 0, z: -2.5 }, movementSettings);
  assert.equal(hasSight([blocker], from, to, 0, 0), false);
});

test('both hexagonal platforms project their four diagonal edges at 45 degrees', () => {
  for (const id of ['hex-platform', 'hex-upper']) {
    const hex = solids.find(s => s.id === id);
    assert.ok(hex?.footprint);
    assert.equal(hex.footprint.length, 6);
    let diagonalCount = 0;
    for (let i = 0; i < hex.footprint.length; i++) {
      const a = hex.footprint[i], b = hex.footprint[(i + 1) % hex.footprint.length];
      const dx = Math.abs(b.x - a.x), dz = Math.abs(b.z - a.z);
      if (dx > 1e-6 && dz > 1e-6) {
        diagonalCount++;
        assert.ok(Math.abs(dx - dz * Math.SQRT1_2) < 1e-6);
      }
    }
    assert.equal(diagonalCount, 4);
  }
});

test('hexagonal platform can be climbed and descended smoothly by its stairs', () => {
  let player = move({ x: -0.8, y: 0, z: 7.65 }, 3.2, 0);
  assert.ok(Math.abs(player.y - 0.75) < 1e-6);
  player = move(player, 2.3, 0);
  assert.ok(Math.abs(player.x - 4.7) < 1e-6);
  assert.equal(player.y, 1.5);
  player = move(player, -5.5, 0);
  assert.ok(Math.abs(player.x + 0.8) < 1e-6);
  assert.equal(player.y, 0);
});

test('hexagonal platform collision follows its diagonal edges, not its bounding box', () => {
  const emptyCorner = move({ x: 4.6, y: 0, z: 3.8 }, 0.6, 0);
  assert.ok(Math.abs(emptyCorner.x - 5.2) < 1e-6);
  const blocked = move({ x: 7.8, y: 0, z: 3.2 }, 0, 2);
  assert.ok(blocked.z > 3.2 && blocked.z < 4.65);
  assert.equal(blocked.y, 0);
});

test('hexagonal sight follows diagonal edges for either polygon winding', () => {
  const hex = solids.find(s => s.id === 'hex-platform');
  assert.ok(hex?.footprint);
  const reverse = { ...hex, footprint: [...hex.footprint].reverse() };
  for (const platform of [hex, reverse]) {
    assert.equal(containsFootprint(platform, 7, 8.4), true);
    assert.equal(containsFootprint(platform, 4.6, 3.8), false);
    assert.equal(hasSight([platform], { x: 4.6, y: 1, z: 3.8 }, { x: 5.2, y: 1, z: 3.8 }, 0, 0), true);
    assert.equal(hasSight([platform], { x: 7.8, y: 1, z: 3.2 }, { x: 7.8, y: 1, z: 5 }, 0, 0), false);
    assert.equal(hasSight([platform], { x: 7.8, y: 2, z: 3.2 }, { x: 7.8, y: 2, z: 5 }, 0, 0), true);
  }
});

test('smaller upper hexagon rests entirely on the lower hexagon', () => {
  const lower = solids.find(s => s.id === 'hex-platform');
  const upper = solids.find(s => s.id === 'hex-upper');
  assert.ok(lower?.footprint && upper?.footprint);
  assert.equal(upper.min.y, lower.max.y);
  assert.ok(upper.footprint.every(point => containsFootprint(lower, point.x, point.z)));
  assert.ok(upper.max.x - upper.min.x < lower.max.x - lower.min.x);
  assert.ok(upper.max.z - upper.min.z < lower.max.z - lower.min.z);
});

test('both hexagonal levels are reachable and their stairs descend smoothly', () => {
  let player = move({ x: -0.8, y: 0, z: 7.65 }, 5.5, 0);
  assert.ok(Math.abs(player.x - 4.7) < 1e-6);
  assert.equal(player.y, 1.5);
  player = move(player, 0, 1.2);
  assert.ok(Math.abs(player.z - 8.85) < 1e-6);
  player = move(player, 1.05, 0);
  assert.ok(Math.abs(player.x - 5.75) < 1e-6);
  assert.ok(Math.abs(player.y - 2) < 1e-6);
  player = move(player, 1.75, 0);
  assert.ok(Math.abs(player.x - 7.5) < 1e-6);
  assert.equal(player.y, 2.5);
  player = move(player, -2.8, 0);
  assert.ok(Math.abs(player.x - 4.7) < 1e-6);
  assert.equal(player.y, 1.5);
  player = move(player, 0, -1.2);
  player = move(player, -5.5, 0);
  assert.ok(Math.abs(player.x + 0.8) < 1e-6);
  assert.equal(player.y, 0);
});

test('upper hexagon blocks movement and sight along its actual sides', () => {
  const blocked = move({ x: 7.5, y: 1.5, z: 6 }, 0, 2);
  assert.ok(blocked.z < 6.1);
  assert.equal(blocked.y, 1.5);
  const from = { x: 7.5, y: 2, z: 5.6 };
  const to = { x: 7.5, y: 2, z: 8 };
  assert.equal(hasSight(solids, from, to, 0, 0), false);
  assert.equal(hasSight(solids, { ...from, y: 2.7 }, { ...to, y: 2.7 }, 0, 0), true);
});

test('ground, bridge and upper platform overlap at three heights', () => {
  const heights = solids
    .filter(s => s.walkable && s.min.x <= 0 && s.max.x >= 0 && s.min.z <= 0 && s.max.z >= 0)
    .map(s => s.max.y)
    .sort((a, b) => a - b);
  assert.deepEqual(heights, [0, 3, 6]);
});

test('both staircases connect the ground and upper platform in both directions', () => {
  let player = move({ x: -12, y: 0, z: 0 }, 12, 0);
  assert.ok(Math.abs(player.x) < 0.01);
  assert.equal(player.y, 6);
  player = move(player, -12, 0);
  assert.ok(Math.abs(player.x + 12) < 0.01);
  assert.equal(player.y, 0);
  player = move({ x: 12, y: 0, z: 0 }, -12, 0);
  assert.ok(Math.abs(player.x) < 0.01);
  assert.equal(player.y, 6);
  player = move(player, 12, 0);
  assert.ok(Math.abs(player.x - 12) < 0.01);
  assert.equal(player.y, 0);
});

test('all slopes change height continuously in both directions', () => {
  for (const [startX, baseY, direction] of [[-11, 0, 1], [11, 0, -1], [-6.5, 3, 1], [6.5, 3, -1]]) {
    let player = { x: startX, y: baseY, z: 0 };
    for (let i = 1; i <= 90; i++) {
      player = move(player, direction * 0.04, 0);
      assert.ok(Math.abs(player.x - (startX + direction * i * 0.04)) < 1e-6);
      assert.ok(Math.abs(player.y - (baseY + i * 0.03)) < 1e-6);
    }
    for (let i = 89; i >= 0; i--) {
      player = move(player, -direction * 0.04, 0);
      assert.ok(Math.abs(player.x - (startX + direction * i * 0.04)) < 1e-6);
      assert.ok(Math.abs(player.y - (baseY + i * 0.03)) < 1e-6);
    }
  }
});

test('slopes block entry through their sides but allow travel underneath elevated slopes', () => {
  const blocked = move({ x: -9, y: 0, z: -2 }, 0, 2);
  assert.ok(blocked.z < -1);
  assert.equal(blocked.y, 0);
  const underneath = move({ x: -6, y: 0, z: 0 }, 3, 0);
  assert.ok(Math.abs(underneath.x + 3) < 1e-6);
  assert.equal(underneath.y, 0);
});

test('walking under overlapping platforms stays on the ground', () => {
  const player = move({ x: 0, y: 0, z: 4 }, 0, -8);
  assert.ok(Math.abs(player.z + 4) < 0.01);
  assert.equal(player.y, 0);
});

test('floors block sight between levels but not along the same unobstructed level', () => {
  const ground = { x: 0, y: 0, z: 0 };
  const bridge = { x: 0, y: 3, z: 0 };
  const upper = { x: 0, y: 6, z: 0 };
  assert.equal(sight(ground, bridge), false);
  assert.equal(sight(bridge, upper), false);
  assert.equal(sight({ x: -4, y: 3, z: 2 }, { x: 4, y: 3, z: 2 }), true);
});

test('sight passes above a slope but is blocked by its solid volume', () => {
  assert.equal(hasSight(solids, { x: -10.5, y: 2, z: 0 }, { x: -9.5, y: 2, z: 0 }, 0, 0), true);
  assert.equal(hasSight(solids, { x: -10.5, y: 0.7, z: 0 }, { x: -9.5, y: 0.7, z: 0 }, 0, 0), false);
  assert.equal(hasSight(solids, { x: 9.5, y: 2, z: 0 }, { x: 10.5, y: 2, z: 0 }, 0, 0), true);
  assert.equal(hasSight(solids, { x: 9.5, y: 0.7, z: 0 }, { x: 10.5, y: 0.7, z: 0 }, 0, 0), false);
});

test('house entrance is passable and its front wall blocks sight', () => {
  const player = move({ x: 9.9, y: 0, z: -3.8 }, 0, -2);
  const house = spatialMap.areas.find(area => area.id === 'house');
  assert.ok(house);
  assert.equal(isInsideArea(player, house), true);
  assert.equal(sight({ x: 8, y: 0, z: -6 }, { x: 8, y: 0, z: -3 }), false);
  assert.equal(sight({ x: 9.9, y: 0, z: -6 }, { x: 9.9, y: 0, z: -3 }), true);
});

test('changing map solids changes both movement and sight', () => {
  const map = structuredClone(spatialMap);
  const wall = map.solids.find(solid => solid.id === 'test-wall');
  assert.ok(wall?.min && wall.max);
  const start = { x: -2, y: 0, z: 4 };
  const end = { x: -2, y: 0, z: 7 };
  assert.ok(movePlayer(solids, start, 0, 3, createMovementSettings(playerConfig, map.bounds)).z < 5.5);
  assert.equal(hasSight(solids, start, end, 1.45, 1.45), false);
  wall.min.x = 20;
  wall.max.x = 24;
  const changedWorld = createSpatialWorld(map, playerConfig);
  assert.ok(Math.abs(movePlayer(changedWorld, start, 0, 3, createMovementSettings(playerConfig, map.bounds)).z - 7) < 1e-6);
  assert.equal(hasSight(changedWorld, start, end, 1.45, 1.45), true);
});

test('polygon bounds come from the configured footprint', () => {
  const map = structuredClone(spatialMap);
  const definition = map.solids.find(solid => solid.id === 'hex-platform');
  assert.ok(definition?.footprint);
  for (const point of definition.footprint) point.x += 2;
  const hex = createSpatialWorld(map, playerConfig).find(solid => solid.id === 'hex-platform');
  assert.ok(hex?.footprint);
  assert.equal(hex.min.x, 6.4);
  assert.equal(hex.max.x, 11.6);
  assert.equal(containsFootprint(hex, 9, 8.4), true);
  assert.equal(containsFootprint(hex, 4.5, 8.4), false);
});

test('configured slope heights change the continuous walking surface', () => {
  const map = structuredClone(spatialMap);
  const slope = map.solids.find(solid => solid.id === 'ground-west');
  assert.ok(slope?.max && slope.ramp);
  slope.max.y = 2;
  slope.ramp.heightAtMaxX = 2;
  const start = { x: -11, y: 0, z: 0 };
  const original = movePlayer(solids, start, 2, 0, movementSettings);
  const modified = movePlayer(createSpatialWorld(map, playerConfig), start, 2, 0, createMovementSettings(playerConfig, map.bounds));
  assert.ok(Math.abs(original.y - 1.5) < 1e-6);
  assert.ok(Math.abs(modified.y - 1) < 1e-6);
});

test('world instances do not mutate the map or each other', () => {
  const first = createSpatialWorld(spatialMap, playerConfig);
  const second = createSpatialWorld(spatialMap, playerConfig);
  const elevator = first.find(solid => solid.id === 'elevator');
  const otherElevator = second.find(solid => solid.id === 'elevator');
  const original = spatialMap.solids.find(solid => solid.id === 'elevator');
  assert.ok(elevator && otherElevator && original?.min && original.max);
  movePlatform(first, elevator, { x: -10.5, y: 0.2, z: 6.3 }, { x: 0, y: 1, z: 0 }, movementSettings);
  assert.ok(elevator.min.y > 0);
  assert.equal(otherElevator.min.y, 0);
  assert.equal(original.min.y, 0);
  assert.equal(original.max.y, 0.2);
  first.find(solid => solid.id === 'hex-platform').footprint[0].x += 10;
  assert.notEqual(first.find(solid => solid.id === 'hex-platform').footprint[0].x,
    second.find(solid => solid.id === 'hex-platform').footprint[0].x);
});

test('invalid configured geometry and moving platforms fail explicitly', () => {
  const duplicate = structuredClone(spatialMap);
  duplicate.solids.push(structuredClone(duplicate.solids[0]));
  assert.throws(() => createSpatialWorld(duplicate, playerConfig), /Solid ids must be unique/);
  const invalidPolygon = structuredClone(spatialMap);
  invalidPolygon.solids.find(solid => solid.id === 'hex-platform').footprint[1] = { x: 7, z: 8.4 };
  assert.throws(() => createSpatialWorld(invalidPolygon, playerConfig), /Polygon must be convex/);
  const invalidMotion = structuredClone(spatialMap);
  invalidMotion.movingPlatforms[0].solid = 'missing';
  assert.throws(() => createSpatialWorld(invalidMotion, playerConfig), /Invalid moving platform/);
});
