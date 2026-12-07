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
  bodyColor: number;
  headColor: number;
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
  wallColor: number;
  gableColor: number;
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

export interface MapConfig {
  tileSize: number;
  rows: string[];
  walls: WallSegment[];
  objects: MapObject[];
  patrol: {
    guard: string;
    points: Point[];
  };
}
