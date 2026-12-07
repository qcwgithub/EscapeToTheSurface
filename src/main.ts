import * as THREE from 'three';
import textureMap from '../assets/mine-textures.json';
import floorPrefab from '../config/floor1.json';
import wallPrefab from '../config/wall1.json';
import playerPrefab from '../config/player1.json';
import guardPrefab from '../config/guard1.json';
import cratePrefab from '../config/crate1.json';
import housePrefab from '../config/house1.json';
import mapConfig from '../config/map1.json';
import type {
  CratePrefab,
  FloorPrefab,
  GuardPrefab,
  HousePrefab,
  MapConfig,
  PlayerPrefab,
  Point,
  WallPrefab,
  WallSegment
} from './world-types';
type GuardMode = 'patrol' | 'react' | 'chase' | 'investigate' | 'search' | 'idle';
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
  const radius = 0.30;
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
  function center(x: number, z: number): Point { return { x: (x + 0.5) * tile, z: (z + 0.5) * tile }; }
  function cell(x: number, z: number): Point { return { x: Math.floor(x / tile), z: Math.floor(z / tile) }; }
  function walkable(x: number, z: number): boolean {
    return z >= 0 && z < rows.length && x >= 0 && x < rows[z].length && rows[z][x] !== '#';
  }
  rows.forEach((row, z) => [...row].forEach((value, x) => {
    const p = center(x, z);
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
  const crates: Point[] = map.objects.filter(object => object.prefab === 'crate').map(object => toScene(object.position));
  const houses: Point[] = map.objects.filter(object => object.prefab === 'house').map(object => toScene(object.position));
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

  function character(color: string, headColor: string): THREE.Group {
    const group = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    const headMaterial = new THREE.MeshStandardMaterial({ color: headColor });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.95, 10), bodyMaterial);
    body.position.y = 0.55;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), headMaterial);
    head.position.y = 1.48;
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.32, 0.16, 10), bodyMaterial);
    hat.position.y = 1.77;
    group.add(body, head, hat);
    scene.add(group);
    return group;
  }
  const player = new THREE.Group();
  const playerSprite = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.8), new THREE.MeshBasicMaterial({
    map: minerTexture, transparent: false, alphaTest: 0.2, depthWrite: true
  }));
  playerSprite.position.y = 0.9;
  player.add(playerSprite);
  scene.add(player);
  const guard = character(prefabs.guard.bodyColor, prefabs.guard.headColor);

  function wallLocal(point: Point, wall: WallSegment): { along: number; across: number; length: number } {
    const dx = wall.b.x - wall.a.x, dz = wall.b.z - wall.a.z;
    const length = Math.hypot(dx, dz);
    const x = point.x - wall.a.x, z = point.z - wall.a.z;
    return { along: (x * dx + z * dz) / length, across: (z * dx - x * dz) / length, length };
  }
  function wallBlocksSight(from: Point, to: Point, wall: WallSegment): boolean {
    const a = wallLocal(from, wall), b = wallLocal(to, wall);
    let minT = 0, maxT = 1;
    for (const [start, end, min, max] of [
      [a.along, b.along, 0, a.length],
      [a.across, b.across, -prefabs.wall.thickness / 2, prefabs.wall.thickness / 2]
    ]) {
      const delta = end - start;
      if (Math.abs(delta) < 1e-9) {
        if (start < min || start > max) return false;
      } else {
        const t1 = (min - start) / delta, t2 = (max - start) / delta;
        minT = Math.max(minT, Math.min(t1, t2));
        maxT = Math.min(maxT, Math.max(t1, t2));
        if (minT > maxT) return false;
      }
    }
    return true;
  }
  function clearAt(x: number, z: number): boolean {
    if (x < tile || z < tile || x > (rows[0].length - 1) * tile || z > (rows.length - 1) * tile) return false;
    const obstacles: Array<{ positions: Point[]; width: number; depth: number }> = [
      { positions: crates, width: crateWidth, depth: crateDepth },
      { positions: houses, width: houseWidth, depth: houseDepth }
    ];
    for (const { positions, width, depth } of obstacles) {
      for (const position of positions) {
        const closestX = Math.max(position.x - width / 2, Math.min(x, position.x + width / 2));
        const closestZ = Math.max(position.z - depth / 2, Math.min(z, position.z + depth / 2));
        if ((x - closestX) ** 2 + (z - closestZ) ** 2 < radius ** 2) return false;
      }
    }
    for (const wall of walls) {
      const p = wallLocal({ x, z }, wall);
      const along = Math.max(0, Math.min(p.along, p.length));
      const across = Math.max(-prefabs.wall.thickness / 2, Math.min(p.across, prefabs.wall.thickness / 2));
      if ((p.along - along) ** 2 + (p.across - across) ** 2 < radius ** 2) return false;
    }
    return true;
  }
  function movePlayer(dx: number, dz: number): void {
    if (clearAt(player.position.x + dx, player.position.z)) player.position.x += dx;
    if (clearAt(player.position.x, player.position.z + dz)) player.position.z += dz;
  }
  function clearSegment(from: Point, to: Point): boolean {
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.ceil(distance / 0.1));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!clearAt(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t)) return false;
    }
    return true;
  }
  function hasSight(a: Point, b: Point, maxDistance = prefabs.guard.sightDistance): boolean {
    const distance = Math.hypot(a.x - b.x, a.z - b.z);
    if (distance > maxDistance) return false;
    if (walls.some(wall => wallBlocksSight(a, b, wall))) return false;
    const steps = Math.max(1, Math.ceil(distance / 0.1));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      if (houses.some(position => Math.abs(x - position.x) <= houseWidth / 2 && Math.abs(z - position.z) <= houseDepth / 2)) return false;
    }
    return true;
  }
  function pathTo(from: Point, target: Point): Point[] {
    const step = 0.5;
    const width = rows[0].length * tile / step;
    const height = rows.length * tile / step;
    const key = (x: number, z: number): string => `${x},${z}`;
    const point = (x: number, z: number): Point => ({ x: (x + 0.5) * step, z: (z + 0.5) * step });
    function anchor(position: Point): { x: number; z: number; distance: number } | undefined {
      const baseX = Math.floor(position.x / step);
      const baseZ = Math.floor(position.z / step);
      const candidates = [];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = baseX + dx, z = baseZ + dz;
          if (x < 0 || z < 0 || x >= width || z >= height) continue;
          const p = point(x, z);
          if (clearAt(p.x, p.z) && clearSegment(position, p)) {
            candidates.push({ x, z, distance: Math.hypot(p.x - position.x, p.z - position.z) });
          }
        }
      }
      candidates.sort((a, b) => a.distance - b.distance);
      return candidates[0];
    }
    const a = anchor(from), b = anchor(target);
    if (!a || !b) return [];
    const queue: Array<{ x: number; z: number }> = [a], previous = new Map<string, { x: number; z: number } | null>([[key(a.x, a.z), null]]);
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      if (current.x === b.x && current.z === b.z) break;
      for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const x = current.x + dx, z = current.z + dz, k = key(x, z);
        const p = point(x, z);
        if (x >= 0 && z >= 0 && x < width && z < height && !previous.has(k) &&
            clearAt(p.x, p.z) && clearSegment(point(current.x, current.z), p)) {
          previous.set(k, current);
          queue.push({ x, z });
        }
      }
    }
    if (!previous.has(key(b.x, b.z))) return [];
    const result = [];
    let c: { x: number; z: number } | null = b;
    while (c) {
      result.push(point(c.x, c.z));
      c = previous.get(key(c.x, c.z)) ?? null;
    }
    result.reverse();
    result.push({ x: target.x, z: target.z });
    return result;
  }
  const patrol = map.patrol.points.map(toScene);
  let state: 'ready' | 'playing' | 'finished' = 'ready', timeLeft = length;
  let mode: GuardMode = 'patrol', patrolIndex = 0;
  let lastSeen: Point | null = null, target: Point | null = null, path: Point[] = [], replan = 0, searchIndex = 0;
  let reactionLeft = 0, reactionDuration = 0, reactionPreviousMode: GuardMode | null = null;
  let reactionPreviousStatus = '';
  let memoryElapsed = 0;
  let lastFrame = 0;
  function setTarget(point: Point): void {
    target = point;
    path = pathTo(guard.position, point);
    if (path.length > 1 && clearSegment(guard.position, path[1])) path.shift();
  }
  function reset() {
    player.position.set(start.x, 0, start.z);
    guard.position.set(guardStart.x, 0, guardStart.z);
    guard.visible = true;
    guardMarker.hidden = true;
    guardAlert.hidden = true;
    state = 'playing';
    timeLeft = length;
    mode = 'patrol';
    patrolIndex = 0;
    lastSeen = null;
    target = null;
    path = [];
    replan = 0;
    searchIndex = 0;
    reactionLeft = 0;
    reactionDuration = 0;
    reactionPreviousMode = null;
    reactionPreviousStatus = '';
    memoryElapsed = 0;
    lastFrame = performance.now();
    keys.clear();
    message.hidden = true;
    status.textContent = '寻找地面井口';
    restart.textContent = '重新开始';
    updateTimer();
    updateCoordinates();
  }
  function finish(text: string): void {
    state = 'finished';
    status.textContent = text;
    messageText.textContent = text + '。按回车或点击“重新开始”再试一次。';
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
  function advanceGuard(dt: number, elapsed: number): void {
    const seen = hasSight(guard.position, player.position);
    if (seen && prefabs.guard.alertness > 0 && mode !== 'chase') {
      if (mode !== 'react') {
        reactionPreviousMode = mode;
        reactionPreviousStatus = status.textContent;
        reactionDuration = 5 * (10 - prefabs.guard.alertness) / 9;
        reactionLeft = reactionDuration;
        mode = 'react';
        status.textContent = '看守正在反应';
      } else {
        reactionLeft = Math.max(0, reactionLeft - elapsed);
      }
      if (reactionLeft > 0) return;
      mode = 'chase';
      replan = 0;
    } else if (!seen && mode === 'react') {
      mode = reactionPreviousMode ?? 'patrol';
      status.textContent = reactionPreviousStatus;
      reactionLeft = 0;
      reactionDuration = 0;
      reactionPreviousMode = null;
    }
    if (seen && mode === 'chase') {
      memoryElapsed = 0;
      lastSeen = { x: player.position.x, z: player.position.z };
      status.textContent = '看守发现了你！';
      if (clearSegment(guard.position, lastSeen)) {
        target = lastSeen;
        path = [lastSeen];
        replan = 0;
      } else {
        replan -= dt;
        if (replan <= 0) { setTarget(lastSeen); replan = 0.35; }
      }
    } else if (mode === 'chase') {
      if (!lastSeen) throw new Error('Guard entered chase without a last-seen player position.');
      mode = 'investigate';
      setTarget(lastSeen);
      memoryElapsed = 0;
      status.textContent = '脱离视线，看守正在搜索';
    }
    if (!seen && (mode === 'investigate' || mode === 'search')) {
      memoryElapsed = Math.min(prefabs.guard.memoryDuration, memoryElapsed + dt);
      if (memoryElapsed >= prefabs.guard.memoryDuration) {
        mode = 'idle';
        target = null;
        path = [];
        status.textContent = '看守忘记了你，正在发呆';
      }
    }
    if (mode === 'patrol' && !target) setTarget(patrol[patrolIndex]);
    if (path.length) {
      const next = path[0];
      const dx = next.x - guard.position.x, dz = next.z - guard.position.z;
      const distance = Math.hypot(dx, dz);
      const step = prefabs.guard.speed * dt;
      if (distance <= step) {
        guard.position.x = next.x;
        guard.position.z = next.z;
        path.shift();
      } else {
        guard.position.x += dx / distance * step;
        guard.position.z += dz / distance * step;
      }
    } else if (mode === 'patrol') {
      patrolIndex = (patrolIndex + 1) % patrol.length;
      target = null;
    } else if (mode === 'investigate') {
      mode = 'search';
      searchIndex = 0;
      target = null;
    } else if (mode === 'search' && !target) {
      if (!lastSeen) throw new Error('Guard entered search without a last-seen player position.');
      const c = cell(lastSeen.x, lastSeen.z);
      const candidates = [[1, 0], [0, 1], [-1, 0], [0, -1]]
        .map(([dx, dz]) => ({ x: c.x + dx, z: c.z + dz }))
        .filter(p => walkable(p.x, p.z));
      if (candidates.length) {
        const destination = candidates[searchIndex % candidates.length];
        setTarget(center(destination.x, destination.z));
        searchIndex++;
      }
    } else if (mode === 'search' && !path.length) {
      target = null;
    }
    if (mode === 'chase' && Math.hypot(player.position.x - guard.position.x, player.position.z - guard.position.z) < 0.75 && hasSight(guard.position, player.position)) {
      finish('被看守抓住了');
    }
  }
  const wallRay = new THREE.Raycaster();
  const wallRayDirection = new THREE.Vector3();
  const wallRayOrigin = new THREE.Vector3();
  const guardRay = new THREE.Raycaster();
  const guardPoint = new THREE.Vector3();
  const guardScreen = new THREE.Vector3();
  const guardAlertScreen = new THREE.Vector3();
  const cameraOffset = new THREE.Vector3();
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
    if (!guard.visible) return;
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
        (mode !== 'react' && mode !== 'chase' && mode !== 'investigate' && mode !== 'search')) return;
    guardAlertScreen.set(guard.position.x, guard.position.y + 2.1, guard.position.z).project(camera);
    if (Math.abs(guardAlertScreen.z) > 1) return;
    const margin = 20;
    const left = Math.max(margin, Math.min(view.clientWidth - margin, (guardAlertScreen.x + 1) * view.clientWidth / 2));
    const top = Math.max(margin, Math.min(view.clientHeight - margin, (1 - guardAlertScreen.y) * view.clientHeight / 2));
    guardAlert.style.left = `${left}px`;
    guardAlert.style.top = `${top}px`;
    if (mode === 'react') {
      guardAlert.className = 'reacting';
      const progress = reactionDuration > 0 ? 1 - reactionLeft / reactionDuration : 1;
      guardAlertFill.style.clipPath = `inset(${(1 - progress) * 100}% 0 0 0)`;
    } else if (mode === 'chase') {
      guardAlert.className = 'chasing';
      guardAlertFill.style.clipPath = 'inset(0 0 0 0)';
    } else {
      guardAlert.className = 'forgetting';
      const progress = prefabs.guard.memoryDuration > 0
        ? Math.min(1, memoryElapsed / prefabs.guard.memoryDuration) : 1;
      guardAlertFill.style.clipPath = `inset(${progress * 100}% 0 0 0)`;
    }
    guardAlert.hidden = false;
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
        const magnitude = Math.hypot(dx, dz);
        if (magnitude) movePlayer(dx / magnitude * prefabs.player.speed * dt, dz / magnitude * prefabs.player.speed * dt);
        advanceGuard(dt, elapsed);
        if (state === 'playing' && Math.hypot(player.position.x - exit.x, player.position.z - exit.z) < 0.75) finish('成功抵达地面井口');
      }
    }
    updateCoordinates();
    camera.position.set(player.position.x, 16, player.position.z + 16);
    camera.lookAt(player.position.x, 0, player.position.z);
    camera.updateMatrixWorld();
    updateWallOpacity();
    updateGuardMarker();
    updateGuardAlert();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  const movementKeys = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
  window.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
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
  window.addEventListener('resize', resize);
  player.position.set(start.x, 0, start.z);
  updateCoordinates();
  guard.position.set(guardStart.x, 0, guardStart.z);
  guard.visible = false;
  resize();
  requestAnimationFrame(frame);
})();
