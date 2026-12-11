import * as THREE from 'three';
import { GuardMode } from './guard-mode';
import type { WorldGeometry } from './world-geometry';
import type { GuardPrefab, Point } from './world-types';

interface GuardWorld {
  geometry: WorldGeometry;
  patrol: Point[];
  getStatus(): string;
  setStatus(text: string): void;
  onCaught(): void;
}

export class LegacyGuard {
  readonly object: THREE.Group;
  private mode = GuardMode.Patrol;
  private patrolIndex = 0;
  private lastSeen: Point | null = null;
  private target: Point | null = null;
  private path: Point[] = [];
  private replan = 0;
  private searchIndex = 0;
  private reactionLeft = 0;
  private reactionDuration = 0;
  private reactionPreviousMode: GuardMode | null = null;
  private reactionPreviousStatus = '';
  private memoryElapsed = 0;

  constructor(
    scene: THREE.Scene,
    private readonly prefab: GuardPrefab,
    private readonly world: GuardWorld
  ) {
    this.object = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: prefab.bodyColor, roughness: 0.85 });
    const headMaterial = new THREE.MeshStandardMaterial({ color: prefab.headColor });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.95, 10), bodyMaterial);
    body.position.y = 0.55;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), headMaterial);
    head.position.y = 1.48;
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.32, 0.16, 10), bodyMaterial);
    hat.position.y = 1.77;
    this.object.add(body, head, hat);
    scene.add(this.object);
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  get visible(): boolean {
    return this.object.visible;
  }

  set visible(value: boolean) {
    this.object.visible = value;
  }

  get alertMode(): GuardMode {
    return this.mode;
  }

  get alertProgress(): number {
    if (this.mode === GuardMode.React) {
      return this.reactionDuration > 0 ? 1 - this.reactionLeft / this.reactionDuration : 1;
    }
    return this.prefab.memoryDuration > 0
      ? Math.min(1, this.memoryElapsed / this.prefab.memoryDuration) : 1;
  }

  reset(position: Point): void {
    this.position.set(position.x, this.world.geometry.groundHeight(position.x, position.z), position.z);
    this.visible = true;
    this.mode = GuardMode.Patrol;
    this.patrolIndex = 0;
    this.lastSeen = null;
    this.target = null;
    this.path = [];
    this.replan = 0;
    this.searchIndex = 0;
    this.reactionLeft = 0;
    this.reactionDuration = 0;
    this.reactionPreviousMode = null;
    this.reactionPreviousStatus = '';
    this.memoryElapsed = 0;
  }

  update(dt: number, elapsed: number, player: Point): void {
    const seen = this.world.geometry.hasLineOfSight(this.position, player, this.prefab.sightDistance);
    if (seen && this.prefab.alertness > 0 && this.mode !== GuardMode.Chase) {
      if (this.mode !== GuardMode.React) {
        this.reactionPreviousMode = this.mode;
        this.reactionPreviousStatus = this.world.getStatus();
        this.reactionDuration = 5 * (10 - this.prefab.alertness) / 9;
        this.reactionLeft = this.reactionDuration;
        this.mode = GuardMode.React;
        this.world.setStatus('看守正在反应');
      } else {
        this.reactionLeft = Math.max(0, this.reactionLeft - elapsed);
      }
      if (this.reactionLeft > 0) return;
      this.mode = GuardMode.Chase;
      this.replan = 0;
    } else if (!seen && this.mode === GuardMode.React) {
      this.mode = this.reactionPreviousMode ?? GuardMode.Patrol;
      this.world.setStatus(this.reactionPreviousStatus);
      this.reactionLeft = 0;
      this.reactionDuration = 0;
      this.reactionPreviousMode = null;
    }
    if (seen && this.mode === GuardMode.Chase) {
      this.memoryElapsed = 0;
      this.lastSeen = { x: player.x, z: player.z };
      this.world.setStatus('看守发现了你！');
      if (this.world.geometry.isSegmentClear(this.position, this.lastSeen)) {
        this.target = this.lastSeen;
        this.path = [this.lastSeen];
        this.replan = 0;
      } else {
        this.replan -= dt;
        if (this.replan <= 0) {
          this.setTarget(this.lastSeen);
          this.replan = 0.35;
        }
      }
    } else if (this.mode === GuardMode.Chase) {
      if (!this.lastSeen) throw new Error('Guard entered chase without a last-seen player position.');
      this.mode = GuardMode.Investigate;
      this.setTarget(this.lastSeen);
      this.memoryElapsed = 0;
      this.world.setStatus('脱离视线，看守正在搜索');
    }
    if (!seen && (this.mode === GuardMode.Investigate || this.mode === GuardMode.Search)) {
      this.memoryElapsed = Math.min(this.prefab.memoryDuration, this.memoryElapsed + dt);
      if (this.memoryElapsed >= this.prefab.memoryDuration) {
        this.mode = GuardMode.Idle;
        this.target = null;
        this.path = [];
        this.world.setStatus('看守忘记了你，正在发呆');
      }
    }
    if (this.mode === GuardMode.Patrol && !this.target) this.setTarget(this.world.patrol[this.patrolIndex]);
    if (this.path.length) {
      const next = this.path[0];
      const dx = next.x - this.position.x, dz = next.z - this.position.z;
      const distance = Math.hypot(dx, dz);
      const step = this.prefab.speed * dt;
      if (distance <= step) {
        this.position.x = next.x;
        this.position.z = next.z;
        this.position.y = this.world.geometry.groundHeight(next.x, next.z);
        this.path.shift();
      } else {
        this.position.x += dx / distance * step;
        this.position.z += dz / distance * step;
        this.position.y = this.world.geometry.groundHeight(this.position.x, this.position.z);
      }
    } else if (this.mode === GuardMode.Patrol) {
      this.patrolIndex = (this.patrolIndex + 1) % this.world.patrol.length;
      this.target = null;
    } else if (this.mode === GuardMode.Investigate) {
      this.mode = GuardMode.Search;
      this.searchIndex = 0;
      this.target = null;
    } else if (this.mode === GuardMode.Search && !this.target) {
      if (!this.lastSeen) throw new Error('Guard entered search without a last-seen player position.');
      const cell = this.world.geometry.cellAt(this.lastSeen.x, this.lastSeen.z);
      const candidates = [[1, 0], [0, 1], [-1, 0], [0, -1]]
        .map(([dx, dz]) => ({ x: cell.x + dx, z: cell.z + dz }))
        .filter(point => this.world.geometry.isWalkable(point.x, point.z));
      if (candidates.length) {
        const destination = candidates[this.searchIndex % candidates.length];
        this.setTarget(this.world.geometry.centerOfCell(destination.x, destination.z));
        this.searchIndex++;
      }
    } else if (this.mode === GuardMode.Search && !this.path.length) {
      this.target = null;
    }
    if (this.mode === GuardMode.Chase &&
        Math.hypot(player.x - this.position.x, player.z - this.position.z) < 0.75 &&
        this.world.geometry.hasLineOfSight(this.position, player, this.prefab.sightDistance)) {
      this.world.onCaught();
    }
  }

  private setTarget(point: Point): void {
    this.target = point;
    this.path = this.world.geometry.findPath(this.position, point);
    if (this.path.length > 1 && this.world.geometry.isSegmentClear(this.position, this.path[1])) this.path.shift();
  }
}
