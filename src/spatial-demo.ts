import * as THREE from 'three';
import playerConfig from '../config/player1.json';
import { isInsideArea } from './spatial-demo-geometry';
import type { DemoSolid } from './spatial-demo-geometry';
import { collectNearbyItems, isAtExit, isCollectionComplete, nearestExitPosition } from './spatial-collect';
import { guardVisionBoundary, Guard, updateGuards } from './guard';
import { GuardTutorial } from './guard-tutorial';
import type { GuardTutorialHint } from './guard-tutorial';
import { Joystick } from './joystick';
import { GameMap } from './map';
import { Player } from './player';
import { spatialMaps } from './spatial-map-catalog';
import { containsFootprint, hasSight } from './spatial-geometry';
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
const debugTools = requireElement<HTMLDetailsElement>('#debug-tools');
const joystick = new Joystick(requireElement<HTMLElement>('#joystick'), requireElement<HTMLElement>('#joystick-knob'));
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
const hudTutorial = requireElement<HTMLElement>('#hud-tutorial');
const mapSelect = requireElement<HTMLSelectElement>('#map-select');
const startButton = requireElement<HTMLButtonElement>('#start');
const exploreButton = requireElement<HTMLButtonElement>('#explore');
const endExploreButton = requireElement<HTMLButtonElement>('#end-explore');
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
const { map: spatialMap, filename: selectedMapFilename } = selectedMap;
const { visual } = spatialMap;
const escape = spatialMap.game.exit;
const collection = spatialMap.game.collect;
const timed = spatialMap.game.timeLimit !== undefined;
const gameMap = new GameMap(spatialMap, playerConfig);
const movementSettings = gameMap.movement;
const solids = gameMap.solids;
timerStatus.hidden = !timed;
hudTimerRow.hidden = !timed;
hudCollection.hidden = !collection;
hudExit.hidden = !collection || !escape;
sightStatus.hidden = !spatialMap.guards.length;
guardNote.hidden = !spatialMap.guards.length;
collectNote.hidden = !collection;
if (spatialMap.guards.length) {
  const directional = spatialMap.guards.some(guard => guard.sightAngle < 360);
  const omnidirectional = spatialMap.guards.some(guard => guard.sightAngle === 360);
  const visionDescription = directional && omnidirectional ? '地面光束和色块示意守卫视野' :
    directional ? '地面手电筒光束示意守卫视野' : '地面色块示意守卫视野';
  guardNote.textContent = `${visionDescription}，实际发现按三维视线判定；墙后守卫以淡色提示，墙仍会遮挡视线。` +
    (spatialMap.movingPlatforms.length ?
      '守卫可以沿平地和楼梯追逐，暂不主动乘坐电梯或轨道；电梯和轨道台自动往返。' :
      '守卫发现你后会追逐，被抓住则失败。');
}
for (const item of spatialMaps) {
  const option = document.createElement('option');
  option.value = item.filename;
  option.textContent = item.map.name;
  mapSelect.append(option);
}
mapSelect.value = selectedMap.filename;
function requireSolid(id: string): DemoSolid {
  return gameMap.requireSolid(id);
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
const backgroundGroundMaterial = materialFor(gridSurface.kind).clone();
backgroundGroundMaterial.color.multiplyScalar(0.55);
const backgroundGround = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), backgroundGroundMaterial);
backgroundGround.rotation.x = -Math.PI / 2;
backgroundGround.position.y = gridSurface.min.y - 0.01;
backgroundGround.receiveShadow = true;
scene.add(backgroundGround);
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

const playerVisual = new THREE.Group();
const characterGeometry = new THREE.CylinderGeometry(
  movementSettings.radius, movementSettings.radius, movementSettings.height, 16
);
const playerBody = new THREE.Mesh(characterGeometry, materialFor('player'));
playerBody.position.y = movementSettings.height / 2;
playerBody.castShadow = true;
playerVisual.add(playerBody);
const playerShadow = new THREE.Mesh(
  new THREE.CircleGeometry(0.35, 20),
  new THREE.MeshBasicMaterial({ color: 0x253c32, transparent: true, opacity: 0.35, depthWrite: false })
);
playerShadow.rotation.x = -Math.PI / 2;
playerShadow.scale.y = 0.7;
playerShadow.position.y = 0.012;
playerVisual.add(playerShadow);
scene.add(playerVisual);

const movingSolids = gameMap.movingPlatforms.map(motion => motion.solid);
const guards = spatialMap.guards.map(config => {
  const ai = new Guard(solids, movingSolids, movementSettings, config, movementSettings.eyeHeight);
  const object = new THREE.Group();
  const avatar = new THREE.Group();
  avatar.scale.set(movementSettings.radius / 0.28, movementSettings.height / 1.8,
    movementSettings.radius / 0.28);
  object.add(avatar);
  const parts: { mesh: THREE.Mesh; material: THREE.Material }[] = [];
  function addPart(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number):
    THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.renderOrder = 1;
    avatar.add(mesh);
    parts.push({ mesh, material });
    return mesh;
  }
  const uniform = materialFor('guard');
  const dark = new THREE.MeshStandardMaterial({ color: 0x473d39, roughness: 1 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xe3b48e, roughness: 1 });
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff1b1 });
  addPart(new THREE.BoxGeometry(0.23, 0.58, 0.20), dark, 0, 0.30, -0.13);
  addPart(new THREE.BoxGeometry(0.23, 0.58, 0.20), dark, 0, 0.30, 0.13);
  addPart(new THREE.CylinderGeometry(0.27, 0.23, 0.66, 12), uniform, 0, 0.88, 0);
  addPart(new THREE.BoxGeometry(0.22, 0.48, 0.15), uniform, 0, 0.91, -0.32);
  addPart(new THREE.BoxGeometry(0.22, 0.48, 0.15), uniform, 0, 0.91, 0.32);
  addPart(new THREE.SphereGeometry(0.21, 12, 8), skin, 0, 1.43, 0);
  addPart(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12), dark, 0, 1.63, 0);
  addPart(new THREE.CylinderGeometry(0.17, 0.21, 0.13, 12), dark, 0, 1.72, 0);
  let lampMesh: THREE.Mesh | null = null;
  if (config.sightAngle < 360) {
    addPart(new THREE.SphereGeometry(0.09, 10, 8), skin, 0.12, 0.90, 0.32);
    const torch = addPart(new THREE.CylinderGeometry(0.08, 0.09, 0.46, 12), dark, 0.34, 0.90, 0.32);
    torch.rotation.z = -Math.PI / 2;
    lampMesh = addPart(new THREE.SphereGeometry(0.12, 10, 8), lamp, 0.58, 0.90, 0.32);
  }
  const occludedMaterial = new THREE.MeshBasicMaterial({
    color: requireColor('guard'), transparent: true, opacity: 0.45, depthTest: false, depthWrite: false
  });
  const maximumPoints = Math.ceil(config.sightAngle / 2) + 2 + 12 +
    solids.reduce((count, solid) => count + ((solid.footprint?.length ?? 4) + (solid.ramp ? 2 : 0)) * 3, 0);
  const vision = new THREE.BufferGeometry();
  const visionVertices = new THREE.BufferAttribute(new Float32Array(maximumPoints * 9), 3)
    .setUsage(THREE.DynamicDrawUsage);
  vision.setAttribute('position', visionVertices);
  vision.setDrawRange(0, 0);
  const visionMesh = new THREE.Mesh(vision, new THREE.MeshBasicMaterial({
    color: config.sightAngle < 360 ? 0xffefb5 : requireColor('guard'),
    transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false
  }));
  visionMesh.position.y = 0.03;
  visionMesh.frustumCulled = false;
  object.add(visionMesh);
  const outline = config.sightAngle < 360 ? new THREE.BufferGeometry() : null;
  const outlineVertices = outline ?
    new THREE.BufferAttribute(new Float32Array((maximumPoints + 2) * 3), 3).setUsage(THREE.DynamicDrawUsage) : null;
  if (outline && outlineVertices) {
    outline.setAttribute('position', outlineVertices);
    outline.setDrawRange(0, 0);
    const outlineMesh = new THREE.Line(outline, new THREE.LineBasicMaterial({
      color: 0xfff5ce, transparent: true, opacity: 0.7, depthWrite: false
    }));
    outlineMesh.position.y = 0.035;
    outlineMesh.frustumCulled = false;
    object.add(outlineMesh);
  }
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
  return { config, ai, object, avatar, parts, occludedMaterial, lampMesh, vision, visionVertices,
    outline, outlineVertices, marker, alert };
});
const guardAIs = guards.map(guard => guard.ai);

let exitVehicleLight: THREE.MeshBasicMaterial | undefined;
if (visual.exitVehicle) {
  const vehicle = new THREE.Group();
  const { position } = visual.exitVehicle;
  vehicle.position.set(position.x, position.y, position.z);
  vehicle.rotation.y = -0.18;
  vehicle.scale.setScalar(0.88);
  const body = new THREE.MeshStandardMaterial({ color: 0x648484, roughness: 1 });
  const roof = new THREE.MeshStandardMaterial({ color: 0xd9d8bd, roughness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x344c4c, roughness: 1 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x547078, roughness: 0.8 });
  exitVehicleLight = new THREE.MeshBasicMaterial({ color: collection ? 0x526962 : 0x91f5cd });
  function addVehiclePart(
    geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    vehicle.add(mesh);
    return mesh;
  }
  addVehiclePart(new THREE.BoxGeometry(1.7, 0.85, 3.5), body, 0, 0.78, 0);
  addVehiclePart(new THREE.BoxGeometry(1.6, 0.68, 2.15), body, 0, 1.49, -0.55);
  addVehiclePart(new THREE.BoxGeometry(1.68, 0.12, 2.25), roof, 0, 1.88, -0.55);
  const windshield = addVehiclePart(new THREE.BoxGeometry(1.35, 0.035, 0.95), glass, 0, 1.56, 0.9);
  windshield.rotation.x = 0.65;
  addVehiclePart(new THREE.BoxGeometry(1.75, 0.15, 0.12), dark, 0, 0.46, 1.79);
  addVehiclePart(new THREE.BoxGeometry(0.7, 0.2, 0.04), dark, 0, 0.78, 1.77);
  addVehiclePart(new THREE.BoxGeometry(0.55, 0.1, 0.16), exitVehicleLight, 0, 2.0, 0.4);
  addVehiclePart(new THREE.BoxGeometry(0.4, 0.12, 1.1), roof, 1.03, 0.18, 0.1);
  addVehiclePart(new THREE.BoxGeometry(0.04, 0.85, 1.05), dark, 0.86, 1.04, 0.1);
  addVehiclePart(new THREE.BoxGeometry(0.05, 0.32, 0.65), glass, 0.89, 1.43, 0.1);
  for (const x of [-1, 1]) {
    for (const z of [-1.12, 1.12]) {
      const wheel = addVehiclePart(new THREE.CylinderGeometry(0.3, 0.3, 0.3, 16), dark, x, 0.3, z);
      wheel.rotation.z = Math.PI / 2;
    }
    addVehiclePart(new THREE.BoxGeometry(0.32, 0.22, 0.025), dark, x * 0.62, 0.85, 1.77);
    addVehiclePart(new THREE.BoxGeometry(0.23, 0.13, 0.04), exitVehicleLight, x * 0.62, 0.85, 1.79);
  }
  scene.add(vehicle);

  const parking = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 4.4),
    new THREE.MeshStandardMaterial({ color: 0x788f77, roughness: 1 })
  );
  parking.rotation.x = -Math.PI / 2;
  parking.position.set(position.x, position.y + 0.005, position.z);
  parking.receiveShadow = true;
  scene.add(parking);
}

let exitMarker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> | undefined;
if (escape && !escape.approachArea) {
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
const guardTutorial = visual.guardTutorial ? new GuardTutorial() : null;
let displayedTutorial: GuardTutorialHint | null = null;
const tutorialMessages: Record<GuardTutorialHint, string> = {
  patrol: '留意守卫手电的方向，可以利用墙遮挡视线。',
  discovered: '被发现了！利用墙壁遮挡并尽快离开。'
};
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
const pickupFlights: { element: HTMLElement; x: number; y: number; started: number }[] = [];
const pickupScreen = new THREE.Vector3();

function startPickupFlight(mesh: THREE.Mesh, now: number): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  mesh.getWorldPosition(pickupScreen).project(camera);
  const element = document.createElement('div');
  element.className = 'pickup-flight';
  element.setAttribute('aria-hidden', 'true');
  element.style.setProperty('--pickup-color', requireColor('collectible'));
  view.append(element);
  pickupFlights.push({
    element,
    x: (pickupScreen.x + 1) * view.clientWidth / 2,
    y: (1 - pickupScreen.y) * view.clientHeight / 2,
    started: now
  });
}

function clearPickupFlights(): void {
  for (const flight of pickupFlights) flight.element.remove();
  pickupFlights.length = 0;
}

function updatePickupFlights(now: number): void {
  if (!pickupFlights.length) return;
  const viewRect = view.getBoundingClientRect();
  const targetRect = hudProgress.getBoundingClientRect();
  const targetX = targetRect.left - viewRect.left - view.clientLeft + targetRect.width / 2;
  const targetY = targetRect.top - viewRect.top - view.clientTop + targetRect.height / 2;
  for (let i = pickupFlights.length - 1; i >= 0; i--) {
    const flight = pickupFlights[i];
    const progress = Math.min(1, Math.max(0, (now - flight.started) / 550));
    if (progress === 1) {
      flight.element.remove();
      pickupFlights.splice(i, 1);
      continue;
    }
    const eased = 1 - (1 - progress) ** 3;
    const x = flight.x + (targetX - flight.x) * eased;
    const y = flight.y + (targetY - flight.y) * eased - Math.sin(progress * Math.PI) * 24;
    const scale = 1 - eased * 0.5;
    flight.element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
    flight.element.style.opacity = String(1 - progress * 0.3);
  }
}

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
const player = new Player(gameMap, initialPosition);
let state: 'ready' | 'playing' | 'finished' | 'explore' = 'ready';
let timeLeft = spatialMap.game.timeLimit ?? 0;
let lastFrame = 0;
const cameraTarget = new THREE.Vector3(player.position.x, player.position.y + visual.camera.targetHeight,
  player.position.z);
const target = new THREE.Vector3();
const keys = new Set<string>();
const ray = new THREE.Raycaster();
const rayDirection = new THREE.Vector3();
const rayOrigin = new THREE.Vector3();
const guardScreen = new THREE.Vector3();
const lampPosition = new THREE.Vector3();
const lampProjectionDirection = new THREE.Vector3();
const exitScreen = new THREE.Vector3();
const playerScreen = new THREE.Vector3();
const fadeMeshes = visualSolids.filter(item => item.solid.kind !== 'ground');
const meshes = fadeMeshes.map(item => item.mesh);
const lookup = new Map<THREE.Object3D, VisualSolid>(fadeMeshes.map(item => [item.mesh, item]));

const movingPlatformVisuals = gameMap.movingPlatforms.map(motion => {
  const visual = visualSolids.find(item => item.solid === motion.solid);
  if (!visual) throw new Error(`Missing moving platform visual: ${motion.solid.id}`);
  const labels = visualConfigPlatformStatus(motion.solid.id);
  const entry = document.createElement('span');
  const value = document.createElement('strong');
  value.textContent = labels.stations[0];
  value.id = motion.solid.id === 'elevator' ? 'elevator-status' :
    motion.solid.id === 'rail-platform' ? 'rail-status' : `${motion.solid.id}-status`;
  entry.append(document.createTextNode(`${labels.label} `), value);
  status.append(entry);
  return { motion, visual, labels, status: value, initialVisualPosition: visual.mesh.position.clone() };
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

function syncMovingPlatformVisuals(): void {
  for (const { motion, visual, labels, status, initialVisualPosition } of movingPlatformVisuals) {
    visual.mesh.position.copy(initialVisualPosition);
    visual.mesh.position[motion.axis] += motion.solid.min[motion.axis] - motion.initialMin[motion.axis];
    visual.mesh.updateMatrixWorld();
    status.textContent = motion.status === 'start' ? labels.stations[0] :
      motion.status === 'end' ? labels.stations[1] :
        motion.status === 'forward' ? labels.directions[0] :
          motion.status === 'backward' ? labels.directions[1] : '受阻';
  }
}

function updateMovingPlatforms(dt: number): void {
  const positions = gameMap.updateMovingPlatforms(dt, [player.position, ...guardAIs.map(guard => guard.position)]);
  player.position = positions[0];
  guardAIs.forEach((guard, index) => { guard.position = positions[index + 1]; });
  syncMovingPlatformVisuals();
}

function resetTo(preset: Position3): void {
  player.reset(preset);
  cameraTarget.set(player.position.x, player.position.y + visual.camera.targetHeight, player.position.z);
  keys.clear();
  joystick.reset();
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
  target.set(player.position.x, player.position.y + visual.camera.targetHeight, player.position.z);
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
      for (const hit of castTowardCamera(player.position.x + x, player.position.y + y, player.position.z)) {
        const item = lookup.get(hit.object);
        if (item) obscuring.add(item);
      }
    }
  }
  for (const { area, solids: areaSolids } of fadeAreas) {
    if (isInsideArea(player.position, area)) {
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
  camera.getWorldDirection(lampProjectionDirection);
  for (const { config, ai, object, avatar, parts, occludedMaterial, lampMesh, vision, visionVertices,
    outline, outlineVertices, marker, alert } of guards) {
    const guardPosition = ai.position;
    object.position.set(guardPosition.x, guardPosition.y, guardPosition.z);
    avatar.rotation.y = -Math.atan2(ai.facing.z, ai.facing.x);
    const visible = hasSight(solids, player.position, guardPosition, movementSettings.eyeHeight, config.eyeHeight);
    anyVisible ||= visible;
    anySeeingPlayer ||= state === 'playing' && ai.canSee(player.position);
    for (const { mesh, material } of parts) {
      mesh.material = visible ? material : occludedMaterial;
      mesh.castShadow = visible;
    }
    marker.hidden = true;
    alert.hidden = true;
    const boundary = guardVisionBoundary(solids, guardPosition, ai.facing,
      config.sightAngle, config.sightDistance, config.eyeHeight, movementSettings.eyeHeight, movementSettings.bounds);
    if (lampMesh) {
      lampMesh.getWorldPosition(lampPosition);
      // Project onto the ground along the camera view so the flat fan meets the lamp on screen.
      if (Math.abs(lampProjectionDirection.y) > 1e-6) {
        lampPosition.addScaledVector(lampProjectionDirection,
          (guardPosition.y + 0.03 - lampPosition.y) / lampProjectionDirection.y);
      }
      object.worldToLocal(lampPosition);
    }
    let vertex = 0;
    if (lampMesh) {
      const contour = [new THREE.Vector2(lampPosition.x, lampPosition.z),
        ...boundary.map(point => new THREE.Vector2(point.x - guardPosition.x, point.z - guardPosition.z))];
      for (const triangle of THREE.ShapeUtils.triangulateShape(contour, [])) {
        for (const index of triangle) {
          const point = contour[index];
          visionVertices.setXYZ(vertex++, point.x, 0, point.y);
        }
      }
    } else {
      for (let i = 1; i < boundary.length; i++) {
        const previous = boundary[i - 1], current = boundary[i];
        visionVertices.setXYZ(vertex++, 0, 0, 0);
        visionVertices.setXYZ(vertex++, previous.x - guardPosition.x, 0, previous.z - guardPosition.z);
        visionVertices.setXYZ(vertex++, current.x - guardPosition.x, 0, current.z - guardPosition.z);
      }
    }
    visionVertices.needsUpdate = true;
    vision.setDrawRange(0, vertex);
    if (lampMesh && outline && outlineVertices) {
      outlineVertices.setXYZ(0, lampPosition.x, 0, lampPosition.z);
      boundary.forEach((point, index) =>
        outlineVertices.setXYZ(index + 1, point.x - guardPosition.x, 0, point.z - guardPosition.z));
      outlineVertices.setXYZ(boundary.length + 1, lampPosition.x, 0, lampPosition.z);
      outlineVertices.needsUpdate = true;
      outline.setDrawRange(0, boundary.length + 2);
    }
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
  if (!width || !height) return;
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
      (escape ? readyToLeave ? ` · 前往${escape.label}` : ' · 然后撤离' : '');
    hudStep.textContent = escape ? readyToLeave ? '步骤 2 / 2' : '步骤 1 / 2' : '拾取任务';
    hudTitle.textContent = readyToLeave ? `前往${escape.label}` : '寻找物品';
    hudCount.textContent = `${collected.size} / ${collection.target}`;
    hudProgress.max = collection.target;
    hudProgress.value = collected.size;
    hudHint.textContent = readyToLeave ?
      visual.exitVehicle ? '靠近接应车即可撤离。' :
        escape?.approachArea ? '抵达撤离区域即可撤离。' : '抵达亮起的圆环完成撤离。' :
      escape ? visual.exitVehicle ? '靠近菱形物品自动拾取，集齐后前往接应车撤离。' :
        escape.approachArea ? '靠近菱形物品自动拾取，集齐后前往撤离区域。' :
          '靠近菱形物品自动拾取，集齐后前往圆环撤离点。' : '靠近菱形物品自动拾取。';
    if (escape) {
      hudExit.textContent = visual.exitVehicle ?
        readyToLeave ? '接应车已就绪' : '接应车尚未就绪' : readyToLeave ? '撤离点已开启' : '撤离点尚未开启';
      hudExit.classList.toggle('ready', readyToLeave);
      hudNavigation.hidden = !readyToLeave;
      exitMarker?.material.color.set(readyToLeave ? requireColor('exit') : '#9aaba0');
      exitVehicleLight?.color.set(readyToLeave ? '#91f5cd' : '#526962');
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

function updateTutorial(hint: GuardTutorialHint | null): void {
  if (hint === displayedTutorial) return;
  displayedTutorial = hint;
  hudTutorial.textContent = hint ? tutorialMessages[hint] : '';
  hudTutorial.hidden = !hint;
  hudHint.hidden = !!hint;
}

function resetWorld(): void {
  clearPickupFlights();
  guardTutorial?.reset();
  updateTutorial(null);
  gameMap.reset();
  syncMovingPlatformVisuals();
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
  const destination = nearestExitPosition(player.position, escape);
  exitScreen.set(destination.x, destination.y, destination.z).project(camera);
  playerScreen.set(player.position.x, player.position.y, player.position.z).project(camera);
  const dx = (exitScreen.x - playerScreen.x) * view.clientWidth;
  const dy = (exitScreen.y - playerScreen.y) * view.clientHeight;
  hudArrow.style.transform = `rotate(${Math.atan2(dx, dy)}rad)`;
  hudDistance.textContent = `${Math.hypot(
    destination.x - player.position.x, destination.y - player.position.y, destination.z - player.position.z
  ).toFixed(1)} 米`;
}

function loadSelectedMap(mode: 'play' | 'explore'): boolean {
  if (mapSelect.value === selectedMapFilename) return false;
  const url = new URL(location.href);
  url.searchParams.set('map', mapSelect.value);
  url.searchParams.set('mode', mode);
  location.assign(url);
  return true;
}

function startGame(): void {
  if (loadSelectedMap('play')) return;
  resetWorld();
  state = 'playing';
  joystick.setEnabled(true);
  debugTools.hidden = parameters.get('debug') !== '1';
  debugTools.open = false;
  mapSelect.disabled = true;
  controls.hidden = true;
  message.hidden = true;
  gameHud.hidden = false;
  endExploreButton.hidden = true;
  gameStatus.textContent = guards.length ? '守卫巡逻中' : '收集物品';
}

function exploreMap(): void {
  if (loadSelectedMap('explore')) return;
  resetWorld();
  state = 'explore';
  joystick.setEnabled(true);
  debugTools.hidden = false;
  debugTools.open = false;
  mapSelect.disabled = false;
  controls.hidden = false;
  message.hidden = true;
  gameHud.hidden = true;
  endExploreButton.hidden = false;
  gameStatus.textContent = '自由观察';
}

function finish(text: string): void {
  state = 'finished';
  joystick.setEnabled(false);
  debugTools.hidden = true;
  debugTools.open = false;
  clearPickupFlights();
  updateTutorial(null);
  mapSelect.disabled = false;
  gameStatus.textContent = text;
  messageText.textContent = text;
  message.hidden = false;
  gameHud.hidden = true;
  endExploreButton.hidden = true;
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
function clearInput(): void {
  keys.clear();
  joystick.reset();
}
window.addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearInput();
});
window.addEventListener('resize', () => {
  joystick.reset();
  resize();
});
if ('ResizeObserver' in window) {
  new ResizeObserver(() => {
    joystick.reset();
    resize();
  }).observe(view);
}
window.screen.orientation?.addEventListener('change', () => joystick.reset());
startButton.addEventListener('click', startGame);
exploreButton.addEventListener('click', exploreMap);
endExploreButton.addEventListener('click', () => {
  if (state === 'explore') finish('已结束观察。');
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
    const keyX = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
    const keyZ = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
    const direction = keyX || keyZ ? { x: keyX, z: keyZ } : joystick.direction;
    const strength = Math.min(1, Math.hypot(direction.x, direction.z));
    updateMovingPlatforms(dt);
    player.move(direction.x, direction.z, dt * strength);
    if (state === 'playing') {
      const caught = updateGuards(guardAIs, dt, elapsed, player.position);
      const activeGuard = guardAIs.find(guard => guard.mode === 'chase') ??
        guardAIs.find(guard => guard.mode === 'react') ??
        guardAIs.find(guard => guard.mode === 'investigate' || guard.mode === 'search') ?? guardAIs[0];
      if (caught) {
        finish('被守卫抓住了');
      } else if (collection) {
        const newItems = collectNearbyItems(player.position, collection.positions, collection.radius,
          movementSettings.maxStep, collected, collection.target);
        for (const index of newItems) {
          const mesh = collectibleMeshes[index];
          startPickupFlight(mesh, now);
          mesh.visible = false;
        }
        if (newItems.length) updateObjective();
        if (isCollectionComplete(player.position, collected.size, collection.target, escape, movementSettings.maxStep)) {
          finish(escape ? '成功撤离' : '收集完成，过关');
        } else {
          gameStatus.textContent = activeGuard ? activeGuard.status :
            escape && collected.size >= collection.target ? '前往撤离点' : '收集物品';
        }
      } else if (escape) {
        if (isAtExit(player.position, escape, movementSettings.maxStep)) {
          finish('成功抵达逃生点');
        } else if (activeGuard) {
          gameStatus.textContent = activeGuard.status;
        }
      }
    }
  }
  if (state === 'playing' && guardTutorial) {
    const detected = guardAIs.some(guard => guard.mode === 'react' || guard.mode === 'chase');
    updateTutorial(guardTutorial.update(now, collected.size, detected));
  }
  playerVisual.position.set(player.position.x, player.position.y, player.position.z);
  coordinates.textContent = `X ${player.position.x.toFixed(1)}  Y ${player.position.y.toFixed(2)}  Z ${(-player.position.z).toFixed(1)} 米`;
  level.textContent = levels.find(item =>
    Math.abs(player.position.y - item.solid.max.y) < 1e-6 &&
    containsFootprint(item.solid, player.position.x, player.position.z))?.label || '楼梯';
  updateCamera(dt);
  updatePickupFlights(now);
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
if (parameters.get('mode') === 'play') {
  const url = new URL(location.href);
  url.searchParams.delete('mode');
  history.replaceState(history.state, '', url);
  startGame();
}
requestAnimationFrame(frame);
