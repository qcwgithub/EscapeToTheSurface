import * as THREE from 'three';
import type { WorldGeometry } from './world-geometry';
import type { Point } from './world-types';

export class LegacyPlayer {
  readonly object: THREE.Group;

  constructor(
    scene: THREE.Scene,
    texture: THREE.Texture,
    private readonly speed: number,
    private readonly geometry: WorldGeometry
  ) {
    this.object = new THREE.Group();
    const sprite = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.8), new THREE.MeshBasicMaterial({
      map: texture, transparent: false, alphaTest: 0.2, depthWrite: true
    }));
    sprite.position.y = 0.9;
    this.object.add(sprite);
    scene.add(this.object);
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  reset(position: Point): void {
    this.position.set(position.x, this.geometry.groundHeight(position.x, position.z), position.z);
  }

  move(directionX: number, directionZ: number, dt: number): void {
    const magnitude = Math.hypot(directionX, directionZ);
    if (!magnitude) return;

    const dx = directionX / magnitude * this.speed * dt;
    const dz = directionZ / magnitude * this.speed * dt;
    const moveTo = (x: number, z: number): void => {
      if (!this.geometry.canTraverse(this.position, { x, z })) return;
      this.position.set(x, this.geometry.groundHeight(x, z), z);
    };
    moveTo(this.position.x + dx, this.position.z);
    moveTo(this.position.x, this.position.z + dz);
  }
}
