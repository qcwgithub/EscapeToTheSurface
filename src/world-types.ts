export interface Point {
  x: number;
  z: number;
}

export interface FloorPrefab {
  texture: string;
}

export interface WallPrefab {
  texture: string;
  height: number;
  thickness: number;
}

export interface PlayerPrefab {
  texture: string;
  speed: number;
}

export interface GuardPrefab {
  bodyColor: string;
  headColor: string;
  speed: number;
  sightDistance: number;
  alertness: number;
  memoryDuration: number;
}

export interface CratePrefab {
  texture: string;
  width: number;
  depth: number;
  height: number;
}

export interface HousePrefab {
  width: number;
  depth: number;
  wallHeight: number;
  roofHeight: number;
  frontWidth: number;
  roofOverhang: number;
  roofRepeat: number;
  wallColor: string;
  gableColor: string;
  frontTexture: string;
  roofTexture: string;
}

export interface WallSegment {
  a: Point;
  b: Point;
}

export interface MapObject {
  prefab: 'house' | 'crate';
  position: Point;
}

export interface PlatformConfig {
  position: Point;
  width: number;
  depth: number;
  height: number;
  southStairs: {
    width: number;
    stepDepth: number;
    steps: number;
  };
}

export interface MapConfig {
  tileSize: number;
  rows: string[];
  walls: WallSegment[];
  objects: MapObject[];
  platform: PlatformConfig;
  patrol: {
    guard: string;
    points: Point[];
  };
}
