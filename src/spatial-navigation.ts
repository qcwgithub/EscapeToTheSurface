import { movePlayer, standableHeights } from './spatial-geometry.ts';
import type { MovementSettings, Position3, Solid } from './spatial-geometry.ts';

interface Node extends Position3 {
  ix: number;
  iz: number;
  key: string;
}

export class SpatialNavigation {
  private readonly spacing = 0.5;
  private readonly heights = new Map<string, number[]>();
  private readonly solids: readonly Solid[];
  private readonly settings: MovementSettings;

  constructor(solids: readonly Solid[], settings: MovementSettings) {
    this.solids = solids;
    this.settings = settings;
  }

  private node(ix: number, iz: number, y: number): Node {
    return {
      ix, iz, x: this.settings.bounds.minX + ix * this.spacing,
      z: this.settings.bounds.minZ + iz * this.spacing, y,
      key: `${ix},${iz},${Math.round(y * 100000)}`
    };
  }

  private nodesAt(ix: number, iz: number): Node[] {
    const key = `${ix},${iz}`;
    let heights = this.heights.get(key);
    if (!heights) {
      const sample = this.node(ix, iz, 0);
      heights = standableHeights(this.solids, sample.x, sample.z, this.settings);
      this.heights.set(key, heights);
    }
    return heights.map(y => this.node(ix, iz, y));
  }

  private connects(from: Position3, to: Position3): boolean {
    const result = movePlayer(this.solids, from, to.x - from.x, to.z - from.z, this.settings);
    return Math.hypot(result.x - to.x, result.z - to.z) < 1e-5 && Math.abs(result.y - to.y) < 1e-5;
  }

  private nearby(position: Position3, asTarget: boolean): Node[] {
    const ix = Math.round((position.x - this.settings.bounds.minX) / this.spacing);
    const iz = Math.round((position.z - this.settings.bounds.minZ) / this.spacing);
    const result: Node[] = [];
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (const node of this.nodesAt(ix + dx, iz + dz)) {
          if (asTarget ? this.connects(node, position) : this.connects(position, node)) result.push(node);
        }
      }
    }
    return result.sort((a, b) =>
      Math.hypot(a.x - position.x, a.z - position.z) - Math.hypot(b.x - position.x, b.z - position.z));
  }

  findPath(from: Position3, to: Position3): Position3[] | null {
    if (this.connects(from, to)) return [{ ...to }];
    const starts = this.nearby(from, false);
    const goals = new Map(this.nearby(to, true).map(node => [node.key, node]));
    if (!starts.length || !goals.size) return null;
    const open = new Map<string, { node: Node; cost: number; score: number }>();
    const costs = new Map<string, number>();
    const previous = new Map<string, string>();
    const visited = new Map<string, Node>();
    for (const node of starts) {
      const cost = Math.hypot(node.x - from.x, node.z - from.z);
      costs.set(node.key, cost);
      open.set(node.key, { node, cost, score: cost + Math.hypot(node.x - to.x, node.z - to.z) });
    }
    while (open.size) {
      let current: { node: Node; cost: number; score: number } | undefined;
      for (const item of open.values()) {
        if (!current || item.score < current.score) current = item;
      }
      if (!current) break;
      open.delete(current.node.key);
      visited.set(current.node.key, current.node);
      if (goals.has(current.node.key)) {
        const path: Position3[] = [{ ...to }];
        let key: string | undefined = current.node.key;
        while (key) {
          const node = visited.get(key);
          if (!node) throw new Error('Navigation path is incomplete');
          path.unshift({ x: node.x, y: node.y, z: node.z });
          key = previous.get(key);
        }
        return path;
      }
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ix = current.node.ix + dx, iz = current.node.iz + dz;
        const moved = movePlayer(this.solids, current.node, dx * this.spacing, dz * this.spacing, this.settings);
        const next = this.nodesAt(ix, iz).find(node =>
          Math.abs(node.x - moved.x) < 1e-5 && Math.abs(node.z - moved.z) < 1e-5 &&
          Math.abs(node.y - moved.y) < 1e-5);
        if (!next || visited.has(next.key)) continue;
        const cost = current.cost + this.spacing;
        if (cost >= (costs.get(next.key) ?? Infinity)) continue;
        costs.set(next.key, cost);
        previous.set(next.key, current.node.key);
        open.set(next.key, { node: next, cost, score: cost + Math.hypot(next.x - to.x, next.z - to.z) });
      }
    }
    return null;
  }
}
