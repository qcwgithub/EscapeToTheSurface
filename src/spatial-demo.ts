import * as THREE from 'three';
import playerConfig from '../config/player1.json';
import { createMovementSettings, createSpatialWorld, isInsideArea } from './spatial-demo-geometry';
import type { DemoSolid } from './spatial-demo-geometry';
import { collectNearbyItems, isAtExit, isCollectionComplete } from './spatial-collect';
import { guardVisionBoundary, SpatialGuard, updateGuards } from './spatial-guard';
import { spatialMaps } from './spatial-map-catalog';
import { containsFootprint, hasSight, movePlatformWithCharacters, movePlayer } from './spatial-geometry';
import type { Position3 } from './spatial-geometry';

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

const view = requireElement<HTMLDivElement>('#view');
const coordinates = requireElement<HTMLElement>('#coordinates');
const level = requireElement<HTMLElement>('#level');
const sight = requireElement<HTMLElement>('#sight');
const occlusion = requireElement<HTMLElement>('#occlusion');
const status = requireElement<HTMLElement>('#status');
const legend = requireElement<HTMLElement>('#legend');
const controls = requireElement<HTMLElement>('#controls');
const gameHud = requireElement<HTMLElement>('#game-hud');
const hudStep = requireElement<HTMLElement>('#hud-step');
const hudTitle = requireElement<HTMLElement>('#hud-title');
const hudCollection = requireElement<HTMLElement>('#hud-collection');
const hudCount = requireElement<HTMLElement>('#hud-count');
const hudProgress = requireElement<HTMLProgressElement>('#hud-progress');
const hudTimerRow = requireElement<HTMLElement>('#hud-timer-row');
const hudTimer = requireElement<HTMLElement>('#hud-timer');
const hudExit = requireElement<HTMLElement>('#hud-exit');
const hudNavigation = requireElement<HTMLElement>('#hud-navigation');
const hudArrow = requireElement<HTMLElement>('#hud-arrow');
const hudDistance = requireElement<HTMLElement>('#hud-distance');
const hudHint = requireElement<HTMLElement>('#hud-hint');
const mapSelect = requireElement<HTMLSelectElement>('#map-select');
const startButton = requireElement<HTMLButtonElement>('#start');
const exploreButton = requireElement<HTMLButtonElement>('#explore');
const endGameButton = requireElement<HTMLButtonElement>('#end-game');
const timer = requireElement<HTMLElement>('#timer');
const timerStatus = requireElement<HTMLElement>('#timer-status');
const objective = requireElement<HTMLElement>('#objective');
const sightStatus = requireElement<HTMLElement>('#sight-status');
const guardNote = requireElement<HTMLElement>('#guard-note');
const collectNote = requireElement<HTMLElement>('#collect-note');
const gameStatus = requireElement<HTMLElement>('#game-status');
const message = requireElement<HTMLElement>('#message');
const messageText = requireElement<HTMLElement>('#menu-message');
const parameters = new URLSearchParams(location.search);
const requestedMap = parameters.get('map') ??
  (parameters.get('mode') === 'explore' ? 'spatial-demo-map.json' : null);
const selectedMap = requestedMap ? spatialMaps.find(item => item.filename === requestedMap) : spatialMaps[0];
if (!selectedMap) throw new Error(`Unknown map: ${requestedMap ?? '(none available)'}`);
const { map: spatialMap } = selectedMap;
const { visual } = spatialMap;
const escape = spatialMap.game.exit;
const collection = spatialMap.game.collect;
const timed = spatialMap.game.timeLimit !== undefined;
const movementSettings = createMovementSettings(playerConfig, spatialMap.bounds);
const solids = createSpatialWorld(spatialMap, playerConfig);
timerStatus.hidden = !timed;
hudTimerRow.hidden = !timed;
hudCollection.hidden = !collection;
hudExit.hidden = !collection || !escape;
sightStatus.hidden = !spatialMap.guards.length;
guardNote.hidden = !spatialMap.guards.length;
collectNote.hidden = !collection;
if (spatialMap.guards.length && !spatialMap.movingPlatforms.length) {
  guardNote.textContent = '地面色块表示守卫视野；墙后守卫以淡色提示，墙仍会遮挡视线。守卫发现你后会追逐，被抓住则失败。';
}
for (const item of spatialMaps) {
  const option = document.createElement('option');
  option.value = item.filename;
  option.textContent = item.map.name;
  mapSelect.append(option);
}
mapSelect.value = selectedMap.filename;
function requireSolid(id: string): DemoSolid {
  const solid = solids.find(item => item.id === id);
  if (!solid) throw new Error(`Missing solid: ${id}`);
  return solid;
}
const colors: Record<string, string> = visual.colors;
function validateColor(color: string, name: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`Invalid color: ${name}`);
  return color;
}
function requireColor(kind: string): string {
  const color = colors[kind];
  if (!color) throw new Error(`Missing color: ${kind}`);
  return validateColor(color, kind);
}
if (!Number.isFinite(visual.stairsStepsPerUnit) || visual.stairsStepsPerUnit <= 0 ||
    !Number.isFinite(visual.grid.spacing) || visual.grid.spacing <= 0 ||
    !Number.isFinite(visual.grid.offsetY) || !Number.isFinite(visual.grid.opacity) ||
    visual.grid.opacity < 0 || visual.grid.opacity > 1 ||
    ![visual.camera.verticalSpan, visual.camera.smooth].every(value => Number.isFinite(value) && value > 0) ||
    ![visual.camera.targetHeight, visual.camera.elevation, visual.camera.distance,
      visual.lighting.sunPosition.x, visual.lighting.sunPosition.y, visual.lighting.sunPosition.z]
      .every(Number.isFinite) ||
    ![visual.lighting.ambientIntensity, visual.lighting.sunIntensity]
      .every(value => Number.isFinite(value) && value >= 0)) {
  throw new Error('Invalid stairs, grid, camera or lighting visual configuration');
}
const scene = new THREE.Scene();
scene.background = new THREE.Color(validateColor(visual.background, 'background'));

scene.add(new THREE.HemisphereLight(validateColor(visual.lighting.sky, 'lighting.sky'),
  validateColor(visual.lighting.ground, 'lighting.ground'), visual.lighting.ambientIntensity));
const sun = new THREE.DirectionalLight(validateColor(visual.lighting.sun, 'lighting.sun'), visual.lighting.sunIntensity);
sun.position.set(visual.lighting.sunPosition.x, visual.lighting.sunPosition.y, visual.lighting.sunPosition.z);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -18;
sun.shadow.camera.right = 18;
sun.shadow.camera.top = 18;
sun.shadow.camera.bottom = -18;
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far = 55;
sun.shadow.bias = -0.0005;
scene.add(sun);

const camera = new THREE.OrthographicCamera(-12, 12, 7, -7, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
view.prepend(renderer.domElement);

const materials = new Map<string, THREE.MeshStandardMaterial>();
function materialFor(kind: string): THREE.MeshStandardMaterial {
  let material = materials.get(kind);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color: requireColor(kind), roughness: 1 });
    materials.set(kind, material);
  }
  return material;
}
interface VisualSolid {
  solid: DemoSolid;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  faded: THREE.MeshStandardMaterial;
  opacity: number;
}

const visualSolids: VisualSolid[] = solids.map(solid => {
  const width = solid.max.x - solid.min.x;
  const height = solid.max.y - solid.min.y;
  const depth = solid.max.z - solid.min.z;
  let geometry: THREE.BufferGeometry;
  if (solid.ramp) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(width, 0);
    // Center each visible tread on the underlying collision slope.
    const steps = Math.max(1, Math.round(width * visual.stairsStepsPerUnit));
    for (let i = steps - 1; i >= 0; i--) {
      const fraction = (i + 0.5) / steps;
      const y = solid.ramp.heightAtMinX +
        fraction * (solid.ramp.heightAtMaxX - solid.ramp.heightAtMinX) - solid.min.y;
      shape.lineTo(width * (i + 1) / steps, y);
      shape.lineTo(width * i / steps, y);
    }
    shape.closePath();
    geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  } else if (solid.footprint) {
    const shape = new THREE.Shape();
    solid.footprint.forEach((point, i) => {
      if (i === 0) shape.moveTo(point.x, -point.z);
      else shape.lineTo(point.x, -point.z);
    });
    shape.closePath();
    geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
  } else {
    geometry = new THREE.BoxGeometry(width, height, depth);
  }
  const material = materialFor(solid.kind);
  const mesh = new THREE.Mesh(geometry, material);
  if (solid.ramp) {
    mesh.position.set(solid.min.x, solid.min.y, solid.min.z);
  } else if (solid.footprint) {
    mesh.position.set(0, solid.min.y, 0);
  } else {
    mesh.position.set(
      (solid.min.x + solid.max.x) / 2,
      (solid.min.y + solid.max.y) / 2,
      (solid.min.z + solid.max.z) / 2
    );
  }
  mesh.castShadow = solid.kind !== 'ground';
  mesh.receiveShadow = true;
  scene.add(mesh);
  mesh.updateMatrixWorld();
  const faded = material.clone();
  faded.transparent = true;
  faded.depthWrite = false;
  return { solid, mesh, faded, opacity: 1 };
});

const gridPoints: number[] = [];
const gridSurface = requireSolid(visual.grid.solid);
const gridY = gridSurface.max.y + visual.grid.offsetY;
for (let x = gridSurface.min.x; x <= gridSurface.max.x; x += visual.grid.spacing) {
  gridPoints.push(x, gridY, gridSurface.min.z, x, gridY, gridSurface.max.z);
}
for (let z = gridSurface.min.z; z <= gridSurface.max.z; z += visual.grid.spacing) {
  gridPoints.push(gridSurface.min.x, gridY, z, gridSurface.max.x, gridY, z);
}
const gridGeometry = new THREE.BufferGeometry();
gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
scene.add(new THREE.LineSegments(gridGeometry, new THREE.LineBasicMaterial({
  color: validateColor(visual.grid.color, 'grid.color'), transparent: true, opacity: visual.grid.opacity
})));

for (const item of visual.legend) {
  const entry = document.createElement('span');
  const dot = document.createElement('i');
  dot.className = 'dot';
  dot.style.backgroundColor = requireColor(item.kind);
  const height = item.heightOf ? ` · Y=${requireSolid(item.heightOf).max.y}` : '';
  entry.append(dot, document.createTextNode(item.label + height));
  legend.append(entry);
}

const player = new THREE.Group();
const characterGeometry = new THREE.CylinderGeometry(
  movementSettings.radius, movementSettings.radius, movementSettings.height, 16
);
const playerBody = new THREE.Mesh(characterGeometry, materialFor('player'));
playerBody.position.y = movementSettings.height / 2;
playerBody.castShadow = true;
player.add(playerBody);
const playerShadow = new THREE.Mesh(
  new THREE.CircleGeometry(0.35, 20),
  new THREE.MeshBasicMaterial({ color: 0x253c32, transparent: true, opacity: 0.35, depthWrite: false })
);
playerShadow.rotation.x = -Math.PI / 2;
playerShadow.scale.y = 0.7;
playerShadow.position.y = 0.012;
player.add(playerShadow);
scene.add(player);

const movingSolids = spatialMap.movingPlatforms.map(motion => requireSolid(motion.solid));
const guards = spatialMap.guards.map(config => {
  const ai = new SpatialGuard(solids, movingSolids, movementSettings, config, movementSettings.eyeHeight);
  const object = new THREE.Group();
  const body = new THREE.Mesh<THREE.CylinderGeometry, THREE.Material>(characterGeometry, materialFor('guard'));
  const occludedMaterial = new THREE.MeshBasicMaterial({
    color: requireColor('guard'), transparent: true, opacity: 0.45, depthTest: false, depthWrite: false
  });
  body.position.y = movementSettings.height / 2;
  body.castShadow = true;
  body.renderOrder = 1;
  object.add(body);
  const maximumPoints = Math.ceil(config.sightAngle / 2) + 2 + 12 +
    solids.reduce((count, solid) => count + ((solid.footprint?.length ?? 4) + (solid.ramp ? 2 : 0)) * 3, 0);
  const vision = new THREE.BufferGeometry();
  const visionVertices = new THREE.BufferAttribute(new Float32Array(maximumPoints * 9), 3)
    .setUsage(THREE.DynamicDrawUsage);
  vision.setAttribute('position', visionVertices);
  vision.setDrawRange(0, 0);
  const visionMesh = new THREE.Mesh(vision, new THREE.MeshBasicMaterial({
    color: requireColor('guard'), transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false
  }));
  visionMesh.position.y = 0.03;
  visionMesh.frustumCulled = false;
  object.add(visionMesh);
  object.position.set(config.position.x, config.position.y, config.position.z);
  scene.add(object);
  const marker = document.createElement('div');
  marker.className = 'guard-marker';
  marker.textContent = '守卫在镜头遮挡后';
  marker.hidden = true;
  const alert = document.createElement('div');
  alert.className = 'guard-alert';
  alert.textContent = '!';
  alert.hidden = true;
  view.append(marker, alert);
  return { config, ai, object, body, occludedMaterial, vision, visionVertices, marker, alert };
});
const guardAIs = guards.map(guard => guard.ai);

let exitMarker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> | undefined;
if (escape) {
  if (collection) {
    const outline = new THREE.Mesh(
      new THREE.RingGeometry(escape.radius * 0.5, escape.radius * 1.1, 32),
      new THREE.MeshBasicMaterial({ color: '#30463b', side: THREE.DoubleSide })
    );
    outline.rotation.x = -Math.PI / 2;
    outline.position.set(escape.position.x, escape.position.y + 0.015, escape.position.z);
    scene.add(outline);
  }
  exitMarker = new THREE.Mesh(
    new THREE.RingGeometry(escape.radius * 0.6, escape.radius, 32),
    new THREE.MeshBasicMaterial({ color: requireColor('exit'), side: THREE.DoubleSide })
  );
  exitMarker.rotation.x = -Math.PI / 2;
  exitMarker.position.set(escape.position.x, escape.position.y + 0.02, escape.position.z);
  scene.add(exitMarker);
}

const collected = new Set<number>();
const collectibleRadius = 0.42;
const collectibleHeightScale = 2.2;
const collectibleGeometry = new THREE.OctahedronGeometry(collectibleRadius);
const collectibleMeshes = collection?.positions.map(item => {
  const mesh = new THREE.Mesh(collectibleGeometry, materialFor('collectible'));
  mesh.scale.y = collectibleHeightScale;
  mesh.position.set(item.x, item.y + collectibleRadius * collectibleHeightScale, item.z);
  mesh.castShadow = true;
  scene.add(mesh);
  return mesh;
}) ?? [];

function platformCenter(platform: DemoSolid): Position3 {
  return {
    x: (platform.min.x + platform.max.x) / 2,
    y: platform.max.y,
    z: (platform.min.z + platform.max.z) / 2
  };
}

const initialPreset = spatialMap.presets.find(preset => preset.id === spatialMap.initialPreset)?.position;
if (!initialPreset) throw new Error('The starting position must be fixed');
const initialPosition: Position3 = initialPreset;
let position: Position3 = { ...initialPosition };
let state: 'ready' | 'playing' | 'finished' | 'explore' = 'ready';
let timeLeft = spatialMap.game.timeLimit ?? 0;
let lastFrame = 0;
const cameraTarget = new THREE.Vector3(position.x, position.y + visual.camera.targetHeight, position.z);
const target = new THREE.Vector3();
const keys = new Set<string>();
const ray = new THREE.Raycaster();
const rayDirection = new THREE.Vector3();
const rayOrigin = new THREE.Vector3();
const guardScreen = new THREE.Vector3();
const exitScreen = new THREE.Vector3();
const playerScreen = new THREE.Vector3();
const fadeMeshes = visualSolids.filter(item => item.solid.kind !== 'ground');
const meshes = fadeMeshes.map(item => item.mesh);
const lookup = new Map<THREE.Object3D, VisualSolid>(fadeMeshes.map(item => [item.mesh, item]));

interface MovingDemoPlatform {
  solid: DemoSolid;
  visual: VisualSolid;
  axis: 'x' | 'y';
  start: number;
  end: number;
  direction: 1 | -1;
  speed: number;
  wait: number;
  dwell: number;
  status: HTMLElement;
  stations: [string, string];
  directions: [string, string];
  initialMin: Position3;
  initialMax: Position3;
  initialVisualPosition: THREE.Vector3;
}

const movingPlatforms: MovingDemoPlatform[] = spatialMap.movingPlatforms.map(motion => {
  const solid = requireSolid(motion.solid);
  const visual = visualSolids.find(item => item.solid === solid);
  if (!visual) throw new Error(`Missing moving platform visual: ${solid.id}`);
  if (motion.axis !== 'x' && motion.axis !== 'y') throw new Error(`Invalid platform axis: ${motion.solid}`);
  const labels = visualConfigPlatformStatus(motion.solid);
  const entry = document.createElement('span');
  const value = document.createElement('strong');
  value.textContent = labels.stations[0];
  value.id = motion.solid === 'elevator' ? 'elevator-status' :
    motion.solid === 'rail-platform' ? 'rail-status' : `${motion.solid}-status`;
  entry.append(document.createTextNode(`${labels.label} `), value);
  status.append(entry);
  return {
    solid, visual, axis: motion.axis, start: solid.min[motion.axis], end: motion.end,
    direction: 1, speed: motion.speed, wait: motion.wait, dwell: motion.wait, status: value,
    stations: [labels.stations[0], labels.stations[1]], directions: [labels.directions[0], labels.directions[1]],
    initialMin: { ...solid.min }, initialMax: { ...solid.max }, initialVisualPosition: visual.mesh.position.clone()
  };
});
function visualConfigPlatformStatus(id: string): (typeof visual.platformStatuses)[number] {
  const labels = visual.platformStatuses.find(item => item.solid === id);
  if (!labels || !labels.label || labels.stations.length !== 2 || labels.directions.length !== 2) {
    throw new Error(`Missing platform status labels: ${id}`);
  }
  return labels;
}

const levels = visual.levels.map(item => ({ solid: requireSolid(item.solid), label: item.label }));
const fadeAreas = visual.fadeAreas.map(item => {
  const area = spatialMap.areas.find(candidate => candidate.id === item.area);
  if (!area) throw new Error(`Missing fade area: ${item.area}`);
  const areaSolids = item.solids.map(id => {
    const solid = fadeMeshes.find(candidate => candidate.solid.id === id);
    if (!solid) throw new Error(`Missing fade solid: ${id}`);
    return solid;
  });
  return { area, solids: areaSolids };
});

function updateMovingPlatforms(dt: number): void {
  for (const motion of movingPlatforms) {
    const station = motion.direction === 1 ? 0 : 1;
    if (motion.wait > 0) {
      motion.wait = Math.max(0, motion.wait - dt);
      motion.status.textContent = motion.stations[station];
      continue;
    }
    const targetValue = motion.direction === 1 ? motion.end : motion.start;
    const remaining = Math.abs(targetValue - motion.solid.min[motion.axis]);
    const distance = Math.min(motion.speed * dt, remaining);
    const delta: Position3 = { x: 0, y: 0, z: 0 };
    delta[motion.axis] = Math.sign(targetValue - motion.solid.min[motion.axis]) * distance;
    const characters = [position, ...guardAIs.map(guard => guard.position)];
    const moved = movePlatformWithCharacters(solids, motion.solid, characters, delta, movementSettings);
    position = moved.positions[0];
    guardAIs.forEach((guard, index) => { guard.position = moved.positions[index + 1]; });
    motion.visual.mesh.position[motion.axis] += moved.displacement[motion.axis];
    motion.visual.mesh.updateMatrixWorld();
    const actual = Math.abs(moved.displacement[motion.axis]);
    if (actual < distance - 1e-6) {
      motion.status.textContent = '受阻';
    } else if (remaining - actual <= 1e-6) {
      motion.direction = motion.direction === 1 ? -1 : 1;
      motion.wait = motion.dwell;
      motion.status.textContent = motion.stations[1 - station];
    } else {
      motion.status.textContent = motion.directions[station];
    }
  }
}

function resetTo(preset: Position3): void {
  position = { ...preset };
  cameraTarget.set(position.x, position.y + visual.camera.targetHeight, position.z);
  keys.clear();
}

for (const preset of spatialMap.presets) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.position = preset.id;
  button.textContent = preset.label;
  button.addEventListener('click', () => {
    if (state !== 'explore') return;
    const destination = preset.platform ? platformCenter(requireSolid(preset.platform)) : preset.position;
    if (!destination) throw new Error(`Invalid demonstration position: ${preset.id}`);
    resetTo(destination);
  });
  controls.append(button);
}

function updateCamera(dt: number): void {
  target.set(position.x, position.y + visual.camera.targetHeight, position.z);
  cameraTarget.lerp(target, 1 - Math.exp(-visual.camera.smooth * dt));
  camera.position.set(cameraTarget.x, cameraTarget.y + visual.camera.elevation, cameraTarget.z + visual.camera.distance);
  camera.lookAt(cameraTarget);
  camera.updateMatrixWorld();
}

function castTowardCamera(x: number, y: number, z: number): THREE.Intersection[] {
  rayOrigin.set(x, y, z);
  ray.set(rayOrigin, rayDirection);
  ray.far = Math.max(0, target.subVectors(camera.position, rayOrigin).dot(rayDirection));
  return ray.intersectObjects(meshes, false);
}

function updateOcclusion(dt: number): void {
  camera.getWorldDirection(rayDirection).negate();
  const obscuring = new Set<VisualSolid>();
  for (const x of [-0.3, 0, 0.3]) {
    for (const y of [0.3, 0.9, 1.5]) {
      for (const hit of castTowardCamera(position.x + x, position.y + y, position.z)) {
        const item = lookup.get(hit.object);
        if (item) obscuring.add(item);
      }
    }
  }
  for (const { area, solids: areaSolids } of fadeAreas) {
    if (isInsideArea(position, area)) {
      for (const solid of areaSolids) obscuring.add(solid);
    }
  }
  for (const item of fadeMeshes) {
    const wanted = obscuring.has(item) ? 0.18 : 1;
    item.opacity += (wanted - item.opacity) * Math.min(1, dt * 10);
    if (item.opacity > 0.99 && wanted === 1) {
      item.opacity = 1;
      item.mesh.material = materialFor(item.solid.kind);
    } else {
      item.faded.opacity = item.opacity;
      item.mesh.material = item.faded;
    }
  }
  occlusion.textContent = visual.occlusionGroups
    .filter(group => [...obscuring].some(item => group.kinds.includes(item.solid.kind)))
    .map(group => group.label).join('、') || '无';
}

function updateGuardsVisuals(): void {
  let anyVisible = false;
  let anySeeingPlayer = false;
  for (const { config, ai, object, body, occludedMaterial, vision, visionVertices, marker, alert } of guards) {
    const guardPosition = ai.position;
    object.position.set(guardPosition.x, guardPosition.y, guardPosition.z);
    const visible = hasSight(solids, position, guardPosition, movementSettings.eyeHeight, config.eyeHeight);
    anyVisible ||= visible;
    anySeeingPlayer ||= state === 'playing' && ai.canSee(position);
    body.material = visible ? materialFor('guard') : occludedMaterial;
    body.castShadow = visible;
    marker.hidden = true;
    alert.hidden = true;
    const boundary = guardVisionBoundary(solids, guardPosition, ai.facing,
      config.sightAngle, config.sightDistance, config.eyeHeight, movementSettings.eyeHeight, movementSettings.bounds);
    let vertex = 0;
    for (let i = 1; i < boundary.length; i++) {
      visionVertices.setXYZ(vertex++, 0, 0, 0);
      visionVertices.setXYZ(vertex++, boundary[i - 1].x - guardPosition.x, 0, boundary[i - 1].z - guardPosition.z);
      visionVertices.setXYZ(vertex++, boundary[i].x - guardPosition.x, 0, boundary[i].z - guardPosition.z);
    }
    visionVertices.needsUpdate = true;
    vision.setDrawRange(0, vertex);
    if (!visible) continue;
    if (state === 'playing' && ['react', 'chase', 'investigate', 'search'].includes(ai.mode)) {
      guardScreen.set(guardPosition.x, guardPosition.y + 2.1, guardPosition.z).project(camera);
      if (Math.abs(guardScreen.x) <= 1 && Math.abs(guardScreen.y) <= 1 && Math.abs(guardScreen.z) <= 1) {
        alert.style.left = `${(guardScreen.x + 1) * view.clientWidth / 2}px`;
        alert.style.top = `${(1 - guardScreen.y) * view.clientHeight / 2}px`;
        alert.style.opacity = `${0.35 + ai.alertProgress * 0.65}`;
        alert.hidden = false;
      }
    }
    const covered = castTowardCamera(guardPosition.x, guardPosition.y + 0.9, guardPosition.z)
      .some(hit => {
        const item = lookup.get(hit.object);
        return item !== undefined && item.opacity > 0.3;
      });
    if (!covered) continue;
    guardScreen.set(guardPosition.x, guardPosition.y + 0.9, guardPosition.z).project(camera);
    if (Math.abs(guardScreen.x) > 1 || Math.abs(guardScreen.y) > 1 || Math.abs(guardScreen.z) > 1) continue;
    marker.style.left = `${(guardScreen.x + 1) * view.clientWidth / 2}px`;
    marker.style.top = `${(1 - guardScreen.y) * view.clientHeight / 2}px`;
    marker.hidden = false;
  }
  if (guards.length) {
    sight.textContent = anySeeingPlayer ? '守卫看见你' :
      anyVisible ? '能看见守卫' : '视线被遮挡（淡色提示）';
  }
}

function resize(): void {
  const width = view.clientWidth, height = view.clientHeight;
  renderer.setSize(width, height, false);
  const vertical = visual.camera.verticalSpan;
  const horizontal = vertical * width / height;
  camera.left = -horizontal / 2;
  camera.right = horizontal / 2;
  camera.top = vertical / 2;
  camera.bottom = -vertical / 2;
  camera.updateProjectionMatrix();
}

function updateTimer(): void {
  const seconds = Math.max(0, Math.ceil(timeLeft));
  timer.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  hudTimer.textContent = timer.textContent;
}

function updateObjective(): void {
  if (collection) {
    const readyToLeave = !!escape && collected.size >= collection.target;
    objective.textContent = `收集物品 ${collected.size}/${collection.target}` +
      (escape ? readyToLeave ? ' · 前往撤离点' : ' · 然后撤离' : '');
    hudStep.textContent = escape ? readyToLeave ? '步骤 2 / 2' : '步骤 1 / 2' : '拾取任务';
    hudTitle.textContent = readyToLeave ? '前往撤离点' : '寻找物品';
    hudCount.textContent = `${collected.size} / ${collection.target}`;
    hudProgress.max = collection.target;
    hudProgress.value = collected.size;
    hudHint.textContent = readyToLeave ? '抵达亮起的圆环完成撤离。' :
      escape ? '靠近菱形物品自动拾取，集齐后前往圆环撤离点。' : '靠近菱形物品自动拾取。';
    if (escape && exitMarker) {
      hudExit.textContent = readyToLeave ? '撤离点已开启' : '撤离点尚未开启';
      hudExit.classList.toggle('ready', readyToLeave);
      hudNavigation.hidden = !readyToLeave;
      exitMarker.material.color.set(readyToLeave ? requireColor('exit') : '#9aaba0');
    }
  } else if (escape) {
    objective.textContent = escape.label;
    hudStep.textContent = '撤离任务';
    hudTitle.textContent = `前往${escape.label}`;
    hudHint.textContent = guards.length ? '避开守卫，在倒计时结束前抵达目标。' : '在倒计时结束前抵达目标。';
  } else {
    throw new Error('Missing game objective');
  }
}

function resetWorld(): void {
  for (const motion of movingPlatforms) {
    motion.solid.min = { ...motion.initialMin };
    motion.solid.max = { ...motion.initialMax };
    motion.visual.mesh.position.copy(motion.initialVisualPosition);
    motion.visual.mesh.updateMatrixWorld();
    motion.direction = 1;
    motion.wait = motion.dwell;
    motion.status.textContent = motion.stations[0];
  }
  guardAIs.forEach(guard => guard.reset());
  resetTo(initialPosition);
  collected.clear();
  collectibleMeshes.forEach(mesh => { mesh.visible = true; });
  timeLeft = spatialMap.game.timeLimit ?? 0;
  updateTimer();
  updateObjective();
  lastFrame = performance.now();
}

function updateExitDirection(): void {
  if (!escape || !collection || collected.size < collection.target || state !== 'playing') return;
  exitScreen.set(escape.position.x, escape.position.y, escape.position.z).project(camera);
  playerScreen.set(position.x, position.y, position.z).project(camera);
  const dx = (exitScreen.x - playerScreen.x) * view.clientWidth;
  const dy = (exitScreen.y - playerScreen.y) * view.clientHeight;
  hudArrow.style.transform = `rotate(${Math.atan2(dx, dy)}rad)`;
  hudDistance.textContent = `${Math.hypot(
    escape.position.x - position.x, escape.position.y - position.y, escape.position.z - position.z
  ).toFixed(1)} 米`;
}

function startGame(): void {
  resetWorld();
  state = 'playing';
  mapSelect.disabled = true;
  controls.hidden = true;
  message.hidden = true;
  gameHud.hidden = false;
  endGameButton.textContent = '结束游戏';
  endGameButton.hidden = false;
  gameStatus.textContent = guards.length ? '守卫巡逻中' : '收集物品';
}

function exploreMap(): void {
  resetWorld();
  state = 'explore';
  mapSelect.disabled = false;
  controls.hidden = false;
  message.hidden = true;
  gameHud.hidden = true;
  endGameButton.textContent = '结束观察';
  endGameButton.hidden = false;
  gameStatus.textContent = '自由观察';
}

function finish(text: string): void {
  state = 'finished';
  mapSelect.disabled = false;
  gameStatus.textContent = text;
  messageText.textContent = text;
  message.hidden = false;
  gameHud.hidden = true;
  endGameButton.hidden = true;
  controls.hidden = true;
  guards.forEach(guard => { guard.alert.hidden = true; });
  keys.clear();
  startButton.focus();
}

const movementKeys = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright']);
window.addEventListener('keydown', event => {
  const key = event.key.toLowerCase();
  if (event.target === mapSelect && key.startsWith('arrow')) return;
  if (key === 'enter' && (state === 'ready' || state === 'finished') && !event.repeat &&
      (!(event.target instanceof Element) || !event.target.closest('a, button, select, input, textarea'))) {
    event.preventDefault();
    startGame();
  }
  if (movementKeys.has(key) && (state === 'playing' || state === 'explore')) {
    event.preventDefault();
    keys.add(key);
  }
});
window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
window.addEventListener('resize', resize);
startButton.addEventListener('click', startGame);
exploreButton.addEventListener('click', exploreMap);
endGameButton.addEventListener('click', () =>
  finish(state === 'explore' ? '已结束观察。' : '本次游戏已结束。'));
mapSelect.addEventListener('change', () => {
  const url = new URL(location.href);
  url.searchParams.set('map', mapSelect.value);
  url.searchParams.delete('mode');
  location.assign(url);
});

function frame(now: number): void {
  const elapsed = lastFrame ? Math.max(0, (now - lastFrame) / 1000) : 0;
  const dt = Math.min(elapsed, 0.05);
  lastFrame = now;
  if (state === 'playing' && timed) {
    timeLeft = Math.max(0, timeLeft - elapsed);
    updateTimer();
    if (timeLeft <= 0) finish('时间到了，未能逃出');
  }
  if (state === 'playing' || state === 'explore') {
    const dx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
    const dz = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
    const length = Math.hypot(dx, dz);
    updateMovingPlatforms(dt);
    if (length) position = movePlayer(solids, position, dx / length * movementSettings.speed * dt,
      dz / length * movementSettings.speed * dt, movementSettings);
    if (state === 'playing') {
      const caught = updateGuards(guardAIs, dt, elapsed, position);
      const activeGuard = guardAIs.find(guard => guard.mode === 'chase') ??
        guardAIs.find(guard => guard.mode === 'react') ??
        guardAIs.find(guard => guard.mode === 'investigate' || guard.mode === 'search') ?? guardAIs[0];
      if (caught) {
        finish('被守卫抓住了');
      } else if (collection) {
        const newItems = collectNearbyItems(position, collection.positions, collection.radius,
          movementSettings.maxStep, collected, collection.target);
        for (const index of newItems) {
          collectibleMeshes[index].visible = false;
        }
        if (newItems.length) updateObjective();
        if (isCollectionComplete(position, collected.size, collection.target, escape, movementSettings.maxStep)) {
          finish(escape ? '成功撤离' : '收集完成，过关');
        } else {
          gameStatus.textContent = activeGuard ? activeGuard.status :
            escape && collected.size >= collection.target ? '前往撤离点' : '收集物品';
        }
      } else if (escape) {
        if (isAtExit(position, escape, movementSettings.maxStep)) {
          finish('成功抵达逃生点');
        } else if (activeGuard) {
          gameStatus.textContent = activeGuard.status;
        }
      }
    }
  }
  player.position.set(position.x, position.y, position.z);
  coordinates.textContent = `X ${position.x.toFixed(1)}  Y ${position.y.toFixed(2)}  Z ${(-position.z).toFixed(1)} 米`;
  level.textContent = levels.find(item =>
    Math.abs(position.y - item.solid.max.y) < 1e-6 &&
    containsFootprint(item.solid, position.x, position.z))?.label || '楼梯';
  updateCamera(dt);
  updateExitDirection();
  updateOcclusion(dt);
  updateGuardsVisuals();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

resize();
updateTimer();
updateObjective();
if (parameters.get('mode') === 'explore') exploreMap();
requestAnimationFrame(frame);
