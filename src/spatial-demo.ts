import * as THREE from 'three';
import minerUrl from '../assets/miner.svg';
import { createSpatialWorld, isInsideArea } from './spatial-demo-geometry';
import type { DemoSolid } from './spatial-demo-geometry';
import { SpatialGuard } from './spatial-guard';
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
const guardMarker = requireElement<HTMLElement>('#guard-marker');
const guardAlert = requireElement<HTMLElement>('#guard-alert');
const mapSelect = requireElement<HTMLSelectElement>('#map-select');
const startButton = requireElement<HTMLButtonElement>('#start');
const exploreButton = requireElement<HTMLButtonElement>('#explore');
const timer = requireElement<HTMLElement>('#timer');
const objective = requireElement<HTMLElement>('#objective');
const gameStatus = requireElement<HTMLElement>('#game-status');
const message = requireElement<HTMLElement>('#message');
const messageText = requireElement<HTMLElement>('#message p');
const error = requireElement<HTMLElement>('#error');
const parameters = new URLSearchParams(location.search);
const requestedMap = parameters.get('map');
const selectedMap = requestedMap ? spatialMaps.find(item => item.filename === requestedMap) : spatialMaps[0];
if (!selectedMap) throw new Error(`Unknown map: ${requestedMap ?? '(none available)'}`);
const { map: spatialMap, visual } = selectedMap;
objective.textContent = spatialMap.game.exit.label;
const movementSettings = spatialMap.movement;
for (const item of spatialMaps) {
  const option = document.createElement('option');
  option.value = item.filename;
  option.textContent = item.map.name;
  mapSelect.append(option);
}
mapSelect.value = selectedMap.filename;
const solids = createSpatialWorld(spatialMap);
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

const texture = new THREE.TextureLoader().load(minerUrl, undefined, undefined, () => {
  error.textContent = '玩家贴图加载失败，请检查 assets 目录并刷新页面。';
  error.hidden = false;
});
texture.colorSpace = THREE.SRGBColorSpace;
texture.magFilter = THREE.NearestFilter;
texture.minFilter = THREE.NearestFilter;
const player = new THREE.Group();
const sprite = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.8), new THREE.MeshBasicMaterial({
  map: texture, transparent: true, alphaTest: 0.2, depthWrite: true, side: THREE.DoubleSide
}));
sprite.position.y = 0.9;
player.add(sprite);
const playerShadow = new THREE.Mesh(
  new THREE.CircleGeometry(0.35, 20),
  new THREE.MeshBasicMaterial({ color: 0x253c32, transparent: true, opacity: 0.35, depthWrite: false })
);
playerShadow.rotation.x = -Math.PI / 2;
playerShadow.scale.y = 0.7;
playerShadow.position.y = 0.012;
player.add(playerShadow);
scene.add(player);

const guard = new THREE.Group();
const guardMaterial = new THREE.MeshStandardMaterial({ color: requireColor('guard'), roughness: 0.9 });
const guardBody = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 1, 10), guardMaterial);
guardBody.position.y = 0.6;
const guardHead = new THREE.Mesh(
  new THREE.SphereGeometry(0.3, 12, 10),
  new THREE.MeshStandardMaterial({ color: validateColor(visual.guardHeadColor, 'guardHeadColor') })
);
guardHead.position.y = 1.5;
guard.add(guardBody, guardHead);
guard.position.set(spatialMap.guard.position.x, spatialMap.guard.position.y, spatialMap.guard.position.z);
scene.add(guard);

const exit = new THREE.Mesh(
  new THREE.RingGeometry(spatialMap.game.exit.radius * 0.6, spatialMap.game.exit.radius, 32),
  new THREE.MeshBasicMaterial({ color: requireColor('exit'), side: THREE.DoubleSide })
);
exit.rotation.x = -Math.PI / 2;
exit.position.set(spatialMap.game.exit.position.x, spatialMap.game.exit.position.y + 0.02,
  spatialMap.game.exit.position.z);
scene.add(exit);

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
let timeLeft = spatialMap.game.timeLimit;
let lastFrame = 0;
const cameraTarget = new THREE.Vector3(position.x, position.y + visual.camera.targetHeight, position.z);
const target = new THREE.Vector3();
const keys = new Set<string>();
const ray = new THREE.Raycaster();
const rayDirection = new THREE.Vector3();
const rayOrigin = new THREE.Vector3();
const guardScreen = new THREE.Vector3();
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
const guardAI = new SpatialGuard(solids, movingPlatforms.map(motion => motion.solid),
  movementSettings, spatialMap.guard, spatialMap.movement.eyeHeight);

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
    const moved = movePlatformWithCharacters(solids, motion.solid, [position, guardAI.position], delta, movementSettings);
    [position, guardAI.position] = moved.positions;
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

function updateGuard(): void {
  const guardPosition = guardAI.position;
  guard.position.set(guardPosition.x, guardPosition.y, guardPosition.z);
  const visible = hasSight(solids, position, guardPosition, spatialMap.movement.eyeHeight, spatialMap.guard.eyeHeight);
  guard.visible = visible;
  sight.textContent = state === 'playing' && guardAI.canSee(position) ? '守卫看见你' : visible ? '能看见守卫' : '被遮挡';
  guardMarker.hidden = true;
  guardAlert.hidden = true;
  if (!visible) return;
  if (state === 'playing' && ['react', 'chase', 'investigate', 'search'].includes(guardAI.mode)) {
    guardScreen.set(guardPosition.x, guardPosition.y + 2.1, guardPosition.z).project(camera);
    if (Math.abs(guardScreen.x) <= 1 && Math.abs(guardScreen.y) <= 1 && Math.abs(guardScreen.z) <= 1) {
      guardAlert.style.left = `${(guardScreen.x + 1) * view.clientWidth / 2}px`;
      guardAlert.style.top = `${(1 - guardScreen.y) * view.clientHeight / 2}px`;
      guardAlert.style.opacity = `${0.35 + guardAI.alertProgress * 0.65}`;
      guardAlert.hidden = false;
    }
  }
  const covered = castTowardCamera(guardPosition.x, guardPosition.y + 0.9, guardPosition.z)
    .some(hit => {
      const item = lookup.get(hit.object);
      return item !== undefined && item.opacity > 0.3;
    });
  if (!covered) return;
  guardScreen.set(guardPosition.x, guardPosition.y + 0.9, guardPosition.z).project(camera);
  if (Math.abs(guardScreen.x) > 1 || Math.abs(guardScreen.y) > 1 || Math.abs(guardScreen.z) > 1) return;
  guardMarker.style.left = `${(guardScreen.x + 1) * view.clientWidth / 2}px`;
  guardMarker.style.top = `${(1 - guardScreen.y) * view.clientHeight / 2}px`;
  guardMarker.hidden = false;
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
  guardAI.reset();
  resetTo(initialPosition);
  timeLeft = spatialMap.game.timeLimit;
  updateTimer();
  lastFrame = performance.now();
}

function startGame(): void {
  resetWorld();
  state = 'playing';
  mapSelect.disabled = true;
  controls.hidden = true;
  message.hidden = true;
  startButton.textContent = '重新开始';
  gameStatus.textContent = '守卫巡逻中';
}

function exploreMap(): void {
  resetWorld();
  state = 'explore';
  mapSelect.disabled = false;
  controls.hidden = false;
  message.hidden = true;
  startButton.textContent = '开始';
  gameStatus.textContent = '自由观察';
}

function finish(text: string): void {
  state = 'finished';
  mapSelect.disabled = false;
  gameStatus.textContent = text;
  messageText.textContent = `${text}。按回车或点击“重玩”再试一次。`;
  message.hidden = false;
  startButton.textContent = '重玩';
  guardAlert.hidden = true;
  keys.clear();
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
  if (state === 'playing') {
    timeLeft = Math.max(0, timeLeft - elapsed);
    updateTimer();
    if (timeLeft <= 0) finish('时间到了，未能逃出');
  }
  if (state === 'playing' || state === 'explore') {
    const dx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
    const dz = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
    const length = Math.hypot(dx, dz);
    updateMovingPlatforms(dt);
    if (length) position = movePlayer(solids, position, dx / length * spatialMap.movement.speed * dt,
      dz / length * spatialMap.movement.speed * dt, movementSettings);
    if (state === 'playing') {
      const caught = guardAI.update(dt, elapsed, position);
      if (caught) {
        finish('被守卫抓住了');
      } else {
        const destination = spatialMap.game.exit.position;
        if (Math.abs(position.y - destination.y) < movementSettings.maxStep &&
            Math.hypot(position.x - destination.x, position.z - destination.z) < spatialMap.game.exit.radius) {
          finish('成功抵达逃生点');
        } else {
          gameStatus.textContent = guardAI.status;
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
  updateOcclusion(dt);
  updateGuard();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

resize();
updateTimer();
if (parameters.get('mode') === 'explore') exploreMap();
requestAnimationFrame(frame);
