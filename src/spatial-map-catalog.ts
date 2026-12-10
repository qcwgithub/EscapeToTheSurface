import type { SpatialDemoMap } from './spatial-demo-geometry';
import type { Position3 } from './spatial-geometry';

interface SpatialVisualConfig {
  background: string;
  colors: Record<string, string>;
  guardHeadColor: string;
  lighting: {
    sky: string; ground: string; ambientIntensity: number;
    sun: string; sunIntensity: number; sunPosition: Position3;
  };
  grid: { solid: string; spacing: number; offsetY: number; color: string; opacity: number };
  stairsStepsPerUnit: number;
  camera: { verticalSpan: number; targetHeight: number; elevation: number; distance: number; smooth: number };
  legend: { kind: string; label: string; heightOf?: string }[];
  levels: { solid: string; label: string }[];
  platformStatuses: { solid: string; label: string; stations: string[]; directions: string[] }[];
  fadeAreas: { area: string; solids: string[] }[];
  occlusionGroups: { label: string; kinds: string[] }[];
}

const maps = import.meta.glob<SpatialDemoMap>('../config/*-map.json', { eager: true, import: 'default' });
const visuals = import.meta.glob<SpatialVisualConfig>('../config/*-visual.json', { eager: true, import: 'default' });

export const spatialMaps = Object.entries(maps).map(([path, map]) => {
  const filename = path.slice(path.lastIndexOf('/') + 1);
  if (!map.name || !map.visual) throw new Error(`Missing map name or visual configuration: ${filename}`);
  const visual = visuals[`../config/${map.visual}`];
  if (!visual) throw new Error(`Missing visual configuration for ${filename}: ${map.visual}`);
  return { filename, map, visual };
}).sort((a, b) => a.map.name.localeCompare(b.map.name));
