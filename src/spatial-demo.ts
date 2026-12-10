import * as THREE from 'three';
import minerUrl from '../assets/miner.svg';
import { createSpatialWorld, isInsideHouse, movementSettings } from './spatial-demo-geometry';
import type { DemoSolid, SolidKind } from './spatial-demo-geometry';
import { containsFootprint, hasSight, movePlatform, movePlayer } from './spatial-geometry';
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
const elevatorStatus = requireElement<HTMLElement>('#elevator-status');
const railStatus = requireElement<HTMLElement>('#rail-status');
const guardMarker = requireElement<HTMLElement>('#guard-marker');
const error = requireElement<HTMLElement>('#error');
const solids = createSpatialWorld();
function requireSolid(id: string): DemoSolid {
  const solid = solids.find(item => item.id === id);
  if (!solid) throw new Error(`Missing solid: ${id}`);
  return solid;
}
const hexPlatform = requireSolid('hex-platform');
const hexUpper = requireSolid('hex-upper');
const elevator = requireSolid('elevator');
const elevatorLanding = requireSolid('elevator-landing');
const railPlatform = requireSolid('rail-platform');
const railDestination = requireSolid('rail-destination');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x263b32);

scene.add(new THREE.HemisphereLight(0xe4f0e2, 0x57644e, 2));
const sun = new THREE.DirectionalLight(0xffedc9, 1.5);
sun.position.set(-8, 24, 14);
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

const colors: Record<SolidKind, number> = {
  ground: 0x91b28a,
  bridge: 0xb88f66,
  upper: 0xe5b866,
  hex: 0x7d9bb2,
  'hex-upper': 0xb7c9d4,
  elevator: 0x718dc9,
  rail: 0x60b5aa,
  dock: 0x8b9b84,
  stairs: 0xd4c19b,
  support: 0x786f5b,
  wall: 0x98a797,
  roof: 0xa75e50
};
const makeMaterial = (kind: SolidKind): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color: colors[kind], roughness: 1 });
const materials: Record<SolidKind, THREE.MeshStandardMaterial> = {
  ground: makeMaterial('ground'),
  bridge: makeMaterial('bridge'),
  upper: makeMaterial('upper'),
  hex: makeMaterial('hex'),
  'hex-upper': makeMaterial('hex-upper'),
  elevator: makeMaterial('elevator'),
  rail: makeMaterial('rail'),
  dock: makeMaterial('dock'),
  stairs: makeMaterial('stairs'),
  support: makeMaterial('support'),
  wall: makeMaterial('wall'),
  roof: makeMaterial('roof')
};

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
    const steps = Math.max(1, Math.round(width * 3));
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
  const mesh = new THREE.Mesh(geometry, materials[solid.kind]);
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
  const faded = materials[solid.kind].clone();
  faded.transparent = true;
  faded.depthWrite = false;
  return { solid, mesh, faded, opacity: 1 };
});

const gridPoints: number[] = [];
for (let x = -14; x <= 14; x += 2) gridPoints.push(x, 0.01, -10, x, 0.01, 15);
for (let z = -10; z <= 15; z += 2) gridPoints.push(-14, 0.01, z, 14, 0.01, z);
const gridGeometry = new THREE.BufferGeometry();
gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
scene.add(new THREE.LineSegments(gridGeometry, new THREE.LineBasicMaterial({
  color: 0x547658, transparent: true, opacity: 0.35
})));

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

const guardPosition: Position3 = { x: 3.5, y: 3, z: 2 };
const guard = new THREE.Group();
const guardMaterial = new THREE.MeshStandardMaterial({ color: 0xb96657, roughness: 0.9 });
const guardBody = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 1, 10), guardMaterial);
guardBody.position.y = 0.6;
const guardHead = new THREE.Mesh(
  new THREE.SphereGeometry(0.3, 12, 10),
  new THREE.MeshStandardMaterial({ color: 0xe4b28e })
);
guardHead.position.y = 1.5;
guard.add(guardBody, guardHead);
guard.position.set(guardPosition.x, guardPosition.y, guardPosition.z);
scene.add(guard);

function platformCenter(platform: DemoSolid): Position3 {
  return {
    x: (platform.min.x + platform.max.x) / 2,
    y: platform.max.y,
    z: (platform.min.z + platform.max.z) / 2
  };
}

const presets: Record<string, Position3 | (() => Position3)> = {
  start: { x: -12, y: 0, z: 0 },
  ground: { x: 0, y: 0, z: 0 },
  bridge: { x: -5, y: 3, z: 2 },
  upper: { x: 0, y: 6, z: 0 },
  hexStairs: { x: -0.8, y: 0, z: 7.65 },
  hex: { x: 4.7, y: 1.5, z: 7.65 },
  hexUpperStairs: { x: 4.7, y: 1.5, z: 8.85 },
  hexUpper: { x: 7.5, y: 2.5, z: 8.4 },
  elevator: { x: -12.8, y: 0, z: 6.3 },
  elevatorOn: () => platformCenter(elevator),
  railStart: { x: -7.5, y: 3, z: 9.1 },
  railOn: () => platformCenter(railPlatform),
  house: { x: 9.9, y: 0, z: -6.2 }
};
const initialPosition = presets.start;
if (typeof initialPosition === 'function') throw new Error('The starting position must be fixed');
let position: Position3 = { ...initialPosition };
const cameraTarget = new THREE.Vector3(position.x, position.y + 0.7, position.z);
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
  status: HTMLElement;
  stations: [string, string];
  directions: [string, string];
}

function movingDemoPlatform(
  solid: DemoSolid, axis: 'x' | 'y', end: number, speed: number, status: HTMLElement,
  stations: [string, string], directions: [string, string]
): MovingDemoPlatform {
  const visual = visualSolids.find(item => item.solid === solid);
  if (!visual) throw new Error(`Missing moving platform visual: ${solid.id}`);
  return { solid, visual, axis, start: solid.min[axis], end, direction: 1, speed, wait: 2.5,
    status, stations, directions };
}

const movingPlatforms = [
  movingDemoPlatform(elevator, 'y', 2.8, 0.8, elevatorStatus, ['底站停靠', '顶站停靠'], ['上行', '下行']),
  movingDemoPlatform(railPlatform, 'x', -1.5, 1.1, railStatus, ['左站停靠', '右站停靠'], ['向右', '向左'])
];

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
    delta[motion.axis] = motion.direction * distance;
    const moved = movePlatform(solids, motion.solid, position, delta, movementSettings);
    position = moved.position;
    motion.visual.mesh.position[motion.axis] += moved.displacement[motion.axis];
    motion.visual.mesh.updateMatrixWorld();
    const actual = Math.abs(moved.displacement[motion.axis]);
    if (actual < distance - 1e-6) {
      motion.status.textContent = '受阻';
    } else if (remaining - actual <= 1e-6) {
      motion.direction = motion.direction === 1 ? -1 : 1;
      motion.wait = 2.5;
      motion.status.textContent = motion.stations[1 - station];
    } else {
      motion.status.textContent = motion.directions[station];
    }
  }
}

function resetTo(preset: Position3): void {
  position = { ...preset };
  cameraTarget.set(position.x, position.y + 0.7, position.z);
  keys.clear();
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-position]')) {
  button.addEventListener('click', () => {
    const preset = button.dataset.position && presets[button.dataset.position];
    if (!preset) throw new Error(`Unknown demonstration position: ${button.dataset.position}`);
    resetTo(typeof preset === 'function' ? preset() : preset);
  });
}

function updateCamera(dt: number): void {
  target.set(position.x, position.y + 0.7, position.z);
  cameraTarget.lerp(target, 1 - Math.exp(-10 * dt));
  camera.position.set(cameraTarget.x, cameraTarget.y + 16, cameraTarget.z + 16);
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
  if (isInsideHouse(position)) {
    const roof = fadeMeshes.find(item => item.solid.id === 'house-roof');
    if (roof) obscuring.add(roof);
  }
  for (const item of fadeMeshes) {
    const wanted = obscuring.has(item) ? 0.18 : 1;
    item.opacity += (wanted - item.opacity) * Math.min(1, dt * 10);
    if (item.opacity > 0.99 && wanted === 1) {
      item.opacity = 1;
      item.mesh.material = materials[item.solid.kind];
    } else {
      item.faded.opacity = item.opacity;
      item.mesh.material = item.faded;
    }
  }
  const bridgeHidden = [...obscuring].some(item =>
    item.solid.kind === 'bridge' || item.solid.kind === 'upper' ||
    item.solid.kind === 'hex' || item.solid.kind === 'hex-upper' ||
    item.solid.kind === 'elevator' || item.solid.kind === 'rail' || item.solid.kind === 'dock');
  const houseHidden = [...obscuring].some(item => item.solid.kind === 'wall' || item.solid.kind === 'roof');
  occlusion.textContent = [bridgeHidden && '平台淡出', houseHidden && '墙 / 房顶淡出'].filter(Boolean).join('、') || '无';
}

function updateGuard(): void {
  const visible = hasSight(solids, position, guardPosition, 1.45, 1.45);
  guard.visible = visible;
  sight.textContent = visible ? '可互相看见' : '被遮挡';
  guardMarker.hidden = true;
  if (!visible) return;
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
  const vertical = 15;
  const horizontal = vertical * width / height;
  camera.left = -horizontal / 2;
  camera.right = horizontal / 2;
  camera.top = vertical / 2;
  camera.bottom = -vertical / 2;
  camera.updateProjectionMatrix();
}

const movementKeys = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright']);
window.addEventListener('keydown', event => {
  const key = event.key.toLowerCase();
  if (movementKeys.has(key)) {
    event.preventDefault();
    keys.add(key);
  }
});
window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
window.addEventListener('resize', resize);

let lastFrame = 0;
function frame(now: number): void {
  const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.05) : 0;
  lastFrame = now;
  const dx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
  const dz = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
  const length = Math.hypot(dx, dz);
  updateMovingPlatforms(dt);
  if (length) position = movePlayer(solids, position, dx / length * 2.9 * dt, dz / length * 2.9 * dt, movementSettings);
  player.position.set(position.x, position.y, position.z);
  coordinates.textContent = `X ${position.x.toFixed(1)}  Y ${position.y.toFixed(2)}  Z ${(-position.z).toFixed(1)} 米`;
  level.textContent = position.y === 0 ? '地面' :
    Math.abs(position.y - elevator.max.y) < 1e-6 && containsFootprint(elevator, position.x, position.z) ? '电梯' :
    Math.abs(position.y - railPlatform.max.y) < 1e-6 && containsFootprint(railPlatform, position.x, position.z) ? '轨道平台' :
    position.y === elevatorLanding.max.y && containsFootprint(elevatorLanding, position.x, position.z) ? '电梯顶站' :
    position.y === railDestination.max.y && containsFootprint(railDestination, position.x, position.z) ? '轨道右站' :
    position.y === 3 ? '桥面 A' :
    position.y === 6 ? '上层 B' :
    position.y === hexPlatform.max.y && containsFootprint(hexPlatform, position.x, position.z) ? '六角台下层' :
    position.y === hexUpper.max.y && containsFootprint(hexUpper, position.x, position.z) ? '六角台上层' : '楼梯';
  updateCamera(dt);
  updateOcclusion(dt);
  updateGuard();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

resize();
requestAnimationFrame(frame);
