import type { MapConfig } from './map-config';

const maps = import.meta.glob<MapConfig>('../config/*-map.json', { eager: true, import: 'default' });

export const spatialMaps = Object.entries(maps).map(([path, map]) => {
  const filename = path.slice(path.lastIndexOf('/') + 1);
  if (!map.name || !map.visual || typeof map.visual !== 'object' || Array.isArray(map.visual)) {
    throw new Error(`Missing map name or visual configuration: ${filename}`);
  }
  return { filename, map };
}).sort((a, b) => a.map.name.localeCompare(b.map.name));
