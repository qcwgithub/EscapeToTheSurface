import type {
  CratePrefab,
  FloorPrefab,
  GuardPrefab,
  HousePrefab,
  MapConfig,
  PlayerPrefab,
  WallPrefab
} from './world-types';

declare global {
  interface Window {
    MINE_TEXTURES: Record<string, string>;
    MINE_FLOOR_PREFAB: FloorPrefab;
    MINE_WALL_PREFAB: WallPrefab;
    MINE_PLAYER_PREFAB: PlayerPrefab;
    MINE_GUARD_PREFAB: GuardPrefab;
    MINE_CRATE_PREFAB: CratePrefab;
    MINE_HOUSE_PREFAB: HousePrefab;
    MINE_MAP: MapConfig;
  }
}

export {};
