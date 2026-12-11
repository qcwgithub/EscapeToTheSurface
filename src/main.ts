import * as THREE from 'three';
import textureMap from '../assets/mine-textures.json';
import floorPrefab from '../config/floor1.json';
import wallPrefab from '../config/wall1.json';
import playerPrefab from '../config/player1.json';
import guardPrefab from '../config/guard1.json';
import cratePrefab from '../config/crate1.json';
import housePrefab from '../config/house1.json';
import mapConfig from '../config/map1.json';
import { LegacyGuard } from './legacy-guard';
import { GuardMode } from './guard-mode';
import { LegacyPlayer } from './legacy-player';
import { WorldGeometry } from './world-geometry';
import type {
  CratePrefab,
  FloorPrefab,
  GuardPrefab,
  HousePrefab,
  MapConfig,
  PlayerPrefab,
  PlatformConfig,
  Point,
  WallPrefab,
  WallSegment
} from './world-types';
(() => {
  function requireElement<T extends HTMLElement>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`Required page element is missing: ${selector}`);
    return element;
  }
  const view = requireElement<HTMLDivElement>('#view');
  const message = requireElement<HTMLDivElement>('#message');
  const messageText = requireElement<HTMLParagraphElement>('#message p');
  const guardMarker = requireElement<HTMLDivElement>('#guard-marker');
  const guardAlert = requireElement<HTMLDivElement>('#guard-alert');
  const guardAlertFill = requireElement<HTMLSpanElement>('#guard-alert .icon-fill');
  const timer = requireElement<HTMLElement>('#timer');
  const status = requireElement<HTMLElement>('#status');
  const coordinates = requireElement<HTMLElement>('#coordinates');
  const levelSelect = requireElement<HTMLSelectElement>('#level-select');
  const restart = requireElement<HTMLButtonElement>('#restart');
  const validPoint = (p: Point | null | undefined): p is Point =>
    !!p && Number.isFinite(p.x) && Number.isFinite(p.z);
  const positive = (n: number): boolean => Number.isFinite(n) && n > 0;
  const map = mapConfig as MapConfig;
  const guardPrefabs: Record<string, GuardPrefab> = { guard1: guardPrefab };
  const guardName = map.patrol.guard;
  const selectedGuard = guardPrefabs[guardName];
  if (!selectedGuard) {
    messageText.textContent = '未知的巡逻守卫配置：' + guardName + '。请检查 config/map1.json。';
    restart.disabled = true;
    return;
  }
  const prefabs: {
    floor: FloorPrefab;
    wall: WallPrefab;
    player: PlayerPrefab;
    guard: GuardPrefab;
    crate: CratePrefab;
    house: HousePrefab;
  } = {
    floor: floorPrefab, wall: wallPrefab,
    player: playerPrefab, guard: selectedGuard, crate: cratePrefab,
    house: housePrefab
  };
  const validConfig = prefabs && prefabs.floor && prefabs.wall && prefabs.player && prefabs.guard &&
    prefabs.crate && prefabs.house && map && positive(map.tileSize) &&
    Array.isArray(map.rows) && map.rows.length >= 3 && map.rows.every(row =>
      typeof row === 'string' && row.length === map.rows[0].length && row.length >= 3 && /^[#.SGE]+$/.test(row)) &&
    map.rows.every((row, i) => i === 0 || i === map.rows.length - 1
      ? /^#+$/.test(row) : /^#[.SGE]+#$/.test(row)) &&
    ['S', 'G', 'E'].every(mark => map.rows.join('').split(mark).length === 2) &&
    Array.isArray(map.walls) && map.walls.every(w => w && validPoint(w.a) && validPoint(w.b) &&
      (w.a.x !== w.b.x || w.a.z !== w.b.z)) &&
    Array.isArray(map.objects) && map.objects.every(o => o && ['house', 'crate'].includes(o.prefab) && validPoint(o.position)) &&
    map.platform && validPoint(map.platform.position) && map.platform.southStairs &&
    [map.platform.width, map.platform.depth, map.platform.height,
      map.platform.southStairs.width, map.platform.southStairs.stepDepth].every(positive) &&
    Number.isInteger(map.platform.southStairs.steps) && map.platform.southStairs.steps > 0 &&
    map.platform.southStairs.width <= map.platform.width &&
    map.platform.southStairs.steps * map.platform.southStairs.stepDepth <= map.platform.depth &&
    map.patrol && Array.isArray(map.patrol.points) && map.patrol.points.length > 0 && map.patrol.points.every(validPoint) &&
    positive(prefabs.wall.height) && positive(prefabs.wall.thickness) && positive(prefabs.player.speed) &&
    positive(prefabs.crate.width) && positive(prefabs.crate.depth) && positive(prefabs.crate.height) &&
    positive(prefabs.guard.speed) && positive(prefabs.guard.sightDistance) &&
    Number.isFinite(prefabs.guard.memoryDuration) && prefabs.guard.memoryDuration >= 0 &&
    Number.isFinite(prefabs.guard.alertness) && prefabs.guard.alertness >= 0 && prefabs.guard.alertness <= 10 &&
    [prefabs.guard.bodyColor, prefabs.guard.headColor].every(color => /^#[0-9a-f]{6}$/i.test(color)) &&
    [prefabs.house.width, prefabs.house.depth, prefabs.house.wallHeight, prefabs.house.roofHeight,
      prefabs.house.frontWidth, prefabs.house.roofOverhang, prefabs.house.roofRepeat].every(positive) &&
    prefabs.house.frontWidth <= prefabs.house.width &&
    [prefabs.house.wallColor, prefabs.house.gableColor].every(color => /^#[0-9a-f]{6}$/i.test(color));
  if (!validConfig) {
    messageText.textContent = '地图或物件配置无效或加载失败，请检查 config 目录中的配置文件。';
    restart.disabled = true;
    return;
  }
  const textures: Record<string, string> = { ...textureMap };
  const requiredTextures = [prefabs.floor.texture, prefabs.player.texture, prefabs.wall.texture,
    prefabs.crate.texture, prefabs.house.frontTexture, prefabs.house.roofTexture];
  if (requiredTextures.some(name => typeof textures[name] !== 'string')) {
    messageText.textContent = '本地贴图包加载失败或缺少配置中指定的贴图，请检查 assets/mine-textures.json 后刷新页面。';
    restart.disabled = true;
    return;
  }
  requireElement<HTMLElement>('#floor-swatch').style.backgroundImage = `url("${textures[prefabs.floor.texture]}")`;
  requireElement<HTMLElement>('#wall-swatch').style.backgroundImage = `url("${textures[prefabs.wall.texture]}")`;
  requireElement<HTMLElement>('#crate-swatch').style.backgroundImage = `url("${textures[prefabs.crate.texture]}")`;
  requireElement<HTMLElement>('#house-swatch').style.backgroundImage = `url("${textures[prefabs.house.frontTexture]}")`;
  requireElement<HTMLElement>('#guard-dot').style.backgroundColor = prefabs.guard.bodyColor;

  const rows = map.rows;
  const tile = map.tileSize;
  const toScene = (point: Point): Point => ({ x: point.x, z: rows.length * tile - point.z });
  const walls = map.walls.map(wall => ({ a: toScene(wall.a), b: toScene(wall.b) }));
  const crates: Point[] = map.objects.filter(object => object.prefab === 'crate').map(object => toScene(object.position));
  const houses: Point[] = map.objects.filter(object => object.prefab === 'house').map(object => toScene(object.position));
  const platform: PlatformConfig = { ...map.platform, position: toScene(map.platform.position) };
  const geometry = new WorldGeometry({
    rows,
    tileSize: tile,
    walls,
    wallThickness: prefabs.wall.thickness,
    collisionObstacles: [
      { positions: crates, width: prefabs.crate.width, depth: prefabs.crate.depth },
      { positions: houses, width: prefabs.house.width, depth: prefabs.house.depth }
    ],
    houses,
    houseWidth: prefabs.house.width,
    houseDepth: prefabs.house.depth,
    platform
  });
  const length = 120;
  const keys = new Set();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x151d1a);
  scene.add(new THREE.HemisphereLight(0xc9e3dc, 0x4a3626, 2));
  const sun = new THREE.DirectionalLight(0xffe6bc, 1.6);
  sun.position.set(-5, 15, 8);
  scene.add(sun);
  const camera = new THREE.OrthographicCamera(-12, 12, 8, -8, 0.1, 100);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  view.prepend(renderer.domElement);
  const visibilityMask = document.createElement('canvas');
  visibilityMask.className = 'visibility-mask';
  visibilityMask.setAttribute('aria-hidden', 'true');
  view.append(visibilityMask);
  const visibilityContext = visibilityMask.getContext('2d');
  if (!visibilityContext) throw new Error('Unable to create the player visibility mask.');
  const maskContext: CanvasRenderingContext2D = visibilityContext;
  const visibilityShape = document.createElement('canvas');
  const visibilityShapeContext = visibilityShape.getContext('2d');
  if (!visibilityShapeContext) throw new Error('Unable to create the player visibility shape.');
  const maskShapeContext: CanvasRenderingContext2D = visibilityShapeContext;

  const assetError = requireElement<HTMLParagraphElement>('#asset-error');
  const textureLoader = new THREE.TextureLoader();
  function loadTexture(name: string): THREE.Texture {
    const texture = textureLoader.load(textures[name], undefined, undefined, () => {
      assetError.hidden = false;
      assetError.textContent = '贴图加载失败：' + name + '。请刷新页面或检查本地贴图包是否完整。';
    });
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }
  const floorTexture = loadTexture(prefabs.floor.texture);
  floorTexture.wrapS = floorTexture.wrapT = THREE.RepeatWrapping;
  floorTexture.repeat.set(4, 4);
  const wallTexture = loadTexture(prefabs.wall.texture);
  wallTexture.wrapS = THREE.RepeatWrapping;
  const crateTexture = loadTexture(prefabs.crate.texture);
  const minerTexture = loadTexture(prefabs.player.texture);
  const houseFrontTexture = loadTexture(prefabs.house.frontTexture);
  const houseRoofTexture = loadTexture(prefabs.house.roofTexture);
  const floorGeometry = new THREE.BoxGeometry(tile, 0.15, tile);
  const floorMaterial = new THREE.MeshStandardMaterial({ map: floorTexture, roughness: 1 });
  const wallMaterial = new THREE.MeshStandardMaterial({ map: wallTexture, emissive: 0x35463d, roughness: 1, side: THREE.DoubleSide });
  const fadedWallMaterial = wallMaterial.clone();
  fadedWallMaterial.transparent = true;
  fadedWallMaterial.opacity = 0.5;
  fadedWallMaterial.depthWrite = false;
  fadedWallMaterial.side = THREE.FrontSide;
  const horizontalWalls: THREE.Mesh[] = [];
  const visualObstacles: THREE.Object3D[] = [];
  const markerMaterial = new THREE.MeshStandardMaterial({ color: 0xe7d083, emissive: 0x735b18 });
  let start!: Point, guardStart!: Point, exit!: Point;
  rows.forEach((row, z) => [...row].forEach((value, x) => {
    const p = geometry.centerOfCell(x, z);
    if (value !== '#') {
      const floor = new THREE.Mesh(floorGeometry, floorMaterial);
      floor.position.set(p.x, -0.075, p.z);
      scene.add(floor);
      if (value === 'S') start = p;
      if (value === 'G') guardStart = p;
      if (value === 'E') {
        exit = p;
        const marker = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.12, 24), markerMaterial);
        marker.position.set(p.x, 0.06, p.z);
        scene.add(marker);
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.5, 0.12), markerMaterial);
        pillar.position.set(p.x, 1.25, p.z);
        scene.add(pillar);
      }
    }
  }));
  for (const { a, b } of walls) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const width = Math.hypot(dx, dz);
    const geometry = new THREE.BoxGeometry(width, prefabs.wall.height, prefabs.wall.thickness);
    const uv = geometry.attributes.uv;
    for (let i = 16; i < uv.count; i++) uv.setX(i, uv.getX(i) * width / tile);
    const wall = new THREE.Mesh(geometry, wallMaterial);
    wall.position.set((a.x + b.x) / 2, prefabs.wall.height / 2, (a.z + b.z) / 2);
    wall.rotation.y = -Math.atan2(dz, dx);
    scene.add(wall);
    wall.updateMatrixWorld();
    visualObstacles.push(wall);
    if (dz === 0) horizontalWalls.push(wall);
  }
  const terrainBoxMaterials = [
    wallMaterial, wallMaterial, floorMaterial, wallMaterial, wallMaterial, wallMaterial
  ];
  function addTerrainBox(width: number, height: number, depth: number, x: number, y: number, z: number): void {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      terrainBoxMaterials
    );
    box.position.set(x, y, z);
    scene.add(box);
    box.updateMatrixWorld();
    visualObstacles.push(box);
  }
  const platformSouthEdge = platform.position.z + platform.depth / 2;
  const stairRise = platform.height / platform.southStairs.steps;
  const stairRun = platform.southStairs.steps * platform.southStairs.stepDepth;
  const sideWidth = (platform.width - platform.southStairs.width) / 2;
  if (sideWidth > 0) {
    for (const side of [-1, 1]) {
      addTerrainBox(
        sideWidth,
        platform.height,
        platform.depth,
        platform.position.x + side * (platform.southStairs.width / 2 + sideWidth / 2),
        platform.height / 2,
        platform.position.z
      );
    }
  }
  const northEdge = platform.position.z - platform.depth / 2;
  const stairTopEdge = platformSouthEdge - stairRun;
  const landingDepth = stairTopEdge - northEdge;
  if (landingDepth > 0) {
    addTerrainBox(
      platform.width,
      platform.height,
      landingDepth,
      platform.position.x,
      platform.height / 2,
      (northEdge + stairTopEdge) / 2
    );
  }
  for (let i = 0; i < platform.southStairs.steps; i++) {
    const treadHeight = stairRise * (i + 1);
    addTerrainBox(
      platform.southStairs.width,
      treadHeight,
      platform.southStairs.stepDepth,
      platform.position.x,
      treadHeight / 2,
      platformSouthEdge - platform.southStairs.stepDepth * (i + 0.5)
    );
  }
  const { width: crateWidth, depth: crateDepth, height: crateHeight } = prefabs.crate;
  for (const cratePosition of crates) {
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(crateWidth, crateHeight, crateDepth),
      new THREE.MeshStandardMaterial({ map: crateTexture, roughness: 1 })
    );
    crate.position.set(cratePosition.x, crateHeight / 2, cratePosition.z);
    scene.add(crate);
    crate.updateMatrixWorld();
    visualObstacles.push(crate);
  }

  const { width: houseWidth, depth: houseDepth, wallHeight: houseWallHeight, roofHeight: houseRoofHeight } = prefabs.house;
  function createHouse(housePosition: Point): void {
  const house = new THREE.Group();
  house.position.set(housePosition.x, 0, housePosition.z);
  const houseWallMaterial = new THREE.MeshStandardMaterial({ color: prefabs.house.wallColor, roughness: 1 });
  const houseBody = new THREE.Mesh(new THREE.BoxGeometry(houseWidth, houseWallHeight, houseDepth), houseWallMaterial);
  houseBody.position.y = houseWallHeight / 2;
  house.add(houseBody);
  const houseFront = new THREE.Mesh(
    new THREE.PlaneGeometry(prefabs.house.frontWidth, houseWallHeight),
    new THREE.MeshStandardMaterial({ map: houseFrontTexture, roughness: 1 })
  );
  houseFront.position.set(0, houseWallHeight / 2, houseDepth / 2 + 0.005);
  house.add(houseFront);
  const roofHalfWidth = houseWidth / 2 + prefabs.house.roofOverhang, roofHalfDepth = houseDepth / 2 + prefabs.house.roofOverhang;
  const roofGeometry = new THREE.BufferGeometry();
  roofGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -roofHalfWidth, houseWallHeight, -roofHalfDepth, 0, houseWallHeight + houseRoofHeight, -roofHalfDepth,
    -roofHalfWidth, houseWallHeight, roofHalfDepth, 0, houseWallHeight + houseRoofHeight, roofHalfDepth,
    0, houseWallHeight + houseRoofHeight, -roofHalfDepth, roofHalfWidth, houseWallHeight, -roofHalfDepth,
    0, houseWallHeight + houseRoofHeight, roofHalfDepth, roofHalfWidth, houseWallHeight, roofHalfDepth
  ], 3));
  houseRoofTexture.wrapS = houseRoofTexture.wrapT = THREE.RepeatWrapping;
  roofGeometry.setAttribute('uv', new THREE.Float32BufferAttribute([
    0, 0, prefabs.house.roofRepeat, 0, 0, prefabs.house.roofRepeat, prefabs.house.roofRepeat, prefabs.house.roofRepeat,
    0, 0, prefabs.house.roofRepeat, 0, 0, prefabs.house.roofRepeat, prefabs.house.roofRepeat, prefabs.house.roofRepeat
  ], 2));
  roofGeometry.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6]);
  roofGeometry.computeVertexNormals();
  house.add(new THREE.Mesh(roofGeometry, new THREE.MeshStandardMaterial({
    map: houseRoofTexture, roughness: 1, side: THREE.DoubleSide
  })));
  const gableGeometry = new THREE.BufferGeometry();
  gableGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -houseWidth / 2, houseWallHeight, houseDepth / 2,
    houseWidth / 2, houseWallHeight, houseDepth / 2,
    0, houseWallHeight + houseRoofHeight, houseDepth / 2,
    -houseWidth / 2, houseWallHeight, -houseDepth / 2,
    houseWidth / 2, houseWallHeight, -houseDepth / 2,
    0, houseWallHeight + houseRoofHeight, -houseDepth / 2
  ], 3));
  gableGeometry.setIndex([0, 1, 2, 3, 4, 5]);
  gableGeometry.computeVertexNormals();
  house.add(new THREE.Mesh(gableGeometry, new THREE.MeshStandardMaterial({
    color: prefabs.house.gableColor, roughness: 1, side: THREE.DoubleSide
  })));
  scene.add(house);
  house.updateMatrixWorld(true);
  visualObstacles.push(house);
  }
  houses.forEach(createHouse);

  const patrol = map.patrol.points.map(toScene);
  const player = new LegacyPlayer(scene, minerTexture, prefabs.player.speed, geometry);
  const guard = new LegacyGuard(scene, prefabs.guard, {
    geometry,
    patrol,
    getStatus: () => status.textContent ?? '',
    setStatus: text => { status.textContent = text; },
    onCaught: () => finish('被看守抓住了')
  });
  let state: 'ready' | 'playing' | 'finished' = 'ready', timeLeft = length;
  let activeLevel = Number(levelSelect.value);
  let lastFrame = 0;
  function updateStartButton(): void {
    const selectedLevel = Number(levelSelect.value);
    restart.textContent = state === 'playing' ? `重新开始第 ${activeLevel} 关` :
      state === 'finished' && selectedLevel === activeLevel ? `重玩第 ${activeLevel} 关` :
        `开始第 ${selectedLevel} 关`;
  }
  function reset() {
    activeLevel = Number(levelSelect.value);
    levelSelect.disabled = true;
    player.reset(start);
    guard.reset(guardStart);
    guardMarker.hidden = true;
    guardAlert.hidden = true;
    state = 'playing';
    timeLeft = length;
    lastFrame = performance.now();
    keys.clear();
    message.hidden = true;
    status.textContent = `第 ${activeLevel} 关：寻找地面井口`;
    updateStartButton();
    updateTimer();
    updateCoordinates();
  }
  function finish(text: string): void {
    state = 'finished';
    levelSelect.disabled = false;
    status.textContent = `第 ${activeLevel} 关：${text}`;
    messageText.textContent = `第 ${activeLevel} 关，${text}。选择关卡后按回车或点击按钮再试一次。`;
    updateStartButton();
    message.hidden = false;
    guardAlert.hidden = true;
    keys.clear();
  }
  function updateTimer() {
    const seconds = Math.max(0, Math.ceil(timeLeft));
    timer.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }
  function updateCoordinates() {
    const position = player.position;
    const z = rows.length * tile - position.z;
    coordinates.textContent = `X ${Math.round(position.x)}  Y ${Math.round(position.y)}  Z ${Math.round(z)}`;
  }
  const wallRay = new THREE.Raycaster();
  const wallRayDirection = new THREE.Vector3();
  const wallRayOrigin = new THREE.Vector3();
  const guardRay = new THREE.Raycaster();
  const guardPoint = new THREE.Vector3();
  const guardScreen = new THREE.Vector3();
  const guardAlertScreen = new THREE.Vector3();
  const cameraOffset = new THREE.Vector3();
  const visibilityScreenPoint = new THREE.Vector3();
  function updateWallOpacity() {
    camera.getWorldDirection(wallRayDirection).negate();
    wallRay.far = camera.position.distanceTo(player.position);
    for (const wall of horizontalWalls) {
      let obscuresPlayer = false;
      for (const x of [-0.3, 0, 0.3]) {
        for (const y of [0.3, 0.9, 1.5]) {
          wallRayOrigin.set(player.position.x + x, player.position.y + y, player.position.z);
          wallRay.set(wallRayOrigin, wallRayDirection);
          if (wallRay.intersectObject(wall, false).length) {
            obscuresPlayer = true;
            break;
          }
        }
        if (obscuresPlayer) break;
      }
      wall.material = obscuresPlayer ? fadedWallMaterial : wallMaterial;
    }
  }
  function updateGuardMarker() {
    guardMarker.hidden = true;
    if (!guard.visible ||
        !geometry.hasLineOfSight(player.position, guard.position, Number.POSITIVE_INFINITY)) return;
    guardPoint.set(guard.position.x, guard.position.y + 0.9, guard.position.z);
    guardScreen.copy(guardPoint).project(camera);
    if (Math.abs(guardScreen.x) > 1 || Math.abs(guardScreen.y) > 1 || Math.abs(guardScreen.z) > 1) return;
    guardRay.far = cameraOffset.subVectors(camera.position, guardPoint).dot(wallRayDirection);
    if (guardRay.far <= 0) return;
    guardRay.set(guardPoint, wallRayDirection);
    if (!guardRay.intersectObjects(visualObstacles, true).length) return;
    guardMarker.style.left = `${(guardScreen.x + 1) * view.clientWidth / 2}px`;
    guardMarker.style.top = `${(1 - guardScreen.y) * view.clientHeight / 2}px`;
    guardMarker.hidden = false;
  }
  function updateGuardAlert() {
    guardAlert.hidden = true;
    if (state !== 'playing' || !guard.visible ||
        !geometry.hasLineOfSight(player.position, guard.position, Number.POSITIVE_INFINITY) ||
        (guard.alertMode !== GuardMode.React && guard.alertMode !== GuardMode.Chase &&
          guard.alertMode !== GuardMode.Investigate && guard.alertMode !== GuardMode.Search)) return;
    guardAlertScreen.set(guard.position.x, guard.position.y + 2.1, guard.position.z).project(camera);
    if (Math.abs(guardAlertScreen.z) > 1) return;
    const margin = 20;
    const left = Math.max(margin, Math.min(view.clientWidth - margin, (guardAlertScreen.x + 1) * view.clientWidth / 2));
    const top = Math.max(margin, Math.min(view.clientHeight - margin, (1 - guardAlertScreen.y) * view.clientHeight / 2));
    guardAlert.style.left = `${left}px`;
    guardAlert.style.top = `${top}px`;
    if (guard.alertMode === GuardMode.React) {
      guardAlert.className = 'reacting';
      guardAlertFill.style.clipPath = `inset(${(1 - guard.alertProgress) * 100}% 0 0 0)`;
    } else if (guard.alertMode === GuardMode.Chase) {
      guardAlert.className = 'chasing';
      guardAlertFill.style.clipPath = 'inset(0 0 0 0)';
    } else {
      guardAlert.className = 'forgetting';
      guardAlertFill.style.clipPath = `inset(${guard.alertProgress * 100}% 0 0 0)`;
    }
    guardAlert.hidden = false;
  }
  function updateVisibilityMask() {
    const width = view.clientWidth, height = view.clientHeight;
    const pixelRatio = renderer.getPixelRatio();
    const bufferWidth = Math.round(width * pixelRatio), bufferHeight = Math.round(height * pixelRatio);
    if (visibilityMask.width !== bufferWidth || visibilityMask.height !== bufferHeight) {
      visibilityMask.width = bufferWidth;
      visibilityMask.height = bufferHeight;
      visibilityShape.width = bufferWidth;
      visibilityShape.height = bufferHeight;
    }
    maskContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    maskContext.globalCompositeOperation = 'source-over';
    maskContext.clearRect(0, 0, width, height);
    maskContext.fillStyle = '#0b100e';
    maskContext.fillRect(0, 0, width, height);
    const maxDistance = Math.hypot(rows[0].length * tile, rows.length * tile);
    const polygon = geometry.visibilityPolygon(player.position, maxDistance);
    maskShapeContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    maskShapeContext.globalCompositeOperation = 'source-over';
    maskShapeContext.clearRect(0, 0, width, height);
    maskShapeContext.fillStyle = '#fff';
    maskShapeContext.beginPath();
    polygon.forEach((point, index) => {
      visibilityScreenPoint.set(point.x, player.position.y + 0.05, point.z).project(camera);
      const x = (visibilityScreenPoint.x + 1) * width / 2;
      const y = (1 - visibilityScreenPoint.y) * height / 2;
      if (index === 0) maskShapeContext.moveTo(x, y);
      else maskShapeContext.lineTo(x, y);
    });
    maskShapeContext.closePath();
    maskShapeContext.fill();
    maskContext.globalCompositeOperation = 'destination-out';
    maskContext.filter = 'blur(6px)';
    maskContext.drawImage(visibilityShape, 0, 0, bufferWidth, bufferHeight, 0, 0, width, height);
    maskContext.filter = 'none';
    visibilityScreenPoint.set(player.position.x, player.position.y + 0.9, player.position.z).project(camera);
    maskContext.beginPath();
    maskContext.arc(
      (visibilityScreenPoint.x + 1) * width / 2,
      (1 - visibilityScreenPoint.y) * height / 2,
      32,
      0,
      Math.PI * 2
    );
    maskContext.fill();
    maskContext.globalCompositeOperation = 'source-over';
  }
  function resize() {
    const width = view.clientWidth, height = view.clientHeight;
    renderer.setSize(width, height, false);
    const vertical = 13;
    const horizontal = vertical * width / height;
    camera.left = -horizontal / 2;
    camera.right = horizontal / 2;
    camera.top = vertical / 2;
    camera.bottom = -vertical / 2;
    camera.updateProjectionMatrix();
  }
  function frame(now: number): void {
    const elapsed = lastFrame ? (now - lastFrame) / 1000 : 0;
    const dt = Math.min(elapsed, 0.05);
    lastFrame = now;
    if (state === 'playing') {
      timeLeft -= elapsed;
      updateTimer();
      if (timeLeft <= 0) {
        finish('时间到了，未能逃出');
      } else {
        let dx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
        let dz = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
        player.move(dx, dz, dt);
        guard.update(dt, elapsed, player.position);
        if (state === 'playing' && Math.hypot(player.position.x - exit.x, player.position.z - exit.z) < 0.75) finish('成功抵达地面井口');
      }
    }
    updateCoordinates();
    camera.position.set(player.position.x, player.position.y + 16, player.position.z + 16);
    camera.lookAt(player.position.x, player.position.y, player.position.z);
    camera.updateMatrixWorld();
    updateWallOpacity();
    updateVisibilityMask();
    updateGuardMarker();
    updateGuardAlert();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  const movementKeys = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
  window.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    if (event.target === levelSelect &&
        ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) return;
    if (key === 'enter' && state !== 'playing' && !event.repeat &&
        (event.target === restart || !(event.target instanceof Element) ||
         !event.target.closest('a, button, input, select, textarea, [contenteditable]'))) {
      event.preventDefault();
      reset();
    }
    if (movementKeys.has(key)) { event.preventDefault(); keys.add(key); }
  });
  window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
  restart.addEventListener('click', reset);
  levelSelect.addEventListener('change', updateStartButton);
  window.addEventListener('resize', resize);
  player.reset(start);
  updateCoordinates();
  guard.reset(guardStart);
  guard.visible = false;
  resize();
  requestAnimationFrame(frame);
})();
