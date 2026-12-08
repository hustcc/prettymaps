import type { FeatureCollection } from '@antv/l7';
import { VectorTile } from '@mapbox/vector-tile';
import type { Feature } from 'geojson';
import { PbfReader } from 'pbf';
import type { PrettyMapData } from '../map';
import { toPrettyMapData } from '../osm/utils/transform';
import { polygonBoundaryCollection } from '../utils/geometry';

export interface Tile {
  x: number;
  y: number;
  z: number;
}

export type TileData = PrettyMapData & { outlines: NonNullable<PrettyMapData['outlines']> };

const LAYERS = ['buildings', 'roads', 'water', 'landuse', 'natural', 'landcover'];
const FOREST = new Set(['forest', 'wood', 'scrub']);
const GREEN = new Set([
  'garden', 'grass', 'grassland', 'meadow', 'nature_reserve', 'park', 'pitch', 'recreation_ground', 'village_green',
]);
const ROAD_CLASSES = new Map([
  ['highway', 'motorway'], ['major_road', 'primary'], ['medium_road', 'secondary'],
  ['minor_road', 'residential'], ['path', 'path'],
]);

function osmTags(layer: string, kind: string, detail: string | undefined, type: number): Record<string, string> | undefined {
  if (layer === 'roads') {
    const highway = ROAD_CLASSES.get(kind);
    if (highway && type === 2) return { highway: detail?.replace(/_link$/, '') || highway };
  }
  if (type !== 3) return;
  if (layer === 'buildings') return kind === 'building_part' ? undefined : { building: 'yes' };
  if (layer === 'water' || kind === 'wetland') return { natural: 'water' };
  if (FOREST.has(kind)) return { landuse: 'forest' };
  if (GREEN.has(kind)) return { leisure: 'park' };
}

type Position = [number, number];
type Bounds = [west: number, south: number, east: number, north: number];

function tileBounds({ x, y, z }: Tile): Bounds {
  const size = 2 ** z;
  const latitude = (row: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / size))) * 180 / Math.PI;
  return [x / size * 360 - 180, latitude(y + 1), (x + 1) / size * 360 - 180, latitude(y)];
}

function removeTileEdges(ring: Position[], [west, south, east, north]: Bounds): Position[][] {
  const lines: Position[][] = [];
  let start = 0;
  for (let index = 1; index < ring.length; index++) {
    const [x, y] = ring[index];
    const [previousX, previousY] = ring[index - 1];
    // Clipped polygons gain straight edges along the tile buffer. Do not outline those edges.
    if ((x === previousX && (x < west || x > east)) || (y === previousY && (y < south || y > north))) {
      if (index - start > 1) lines.push(ring.slice(start, index));
      start = index;
    }
  }
  if (ring.length - start > 1) lines.push(ring.slice(start));
  return lines;
}

function tileOutlines(data: FeatureCollection, bounds: Bounds): FeatureCollection {
  const { features } = polygonBoundaryCollection(data);
  return {
    type: 'FeatureCollection',
    features: features.flatMap((feature) => {
      if (feature.geometry.type !== 'MultiLineString') return [];
      const coordinates = feature.geometry.coordinates.flatMap((ring) => removeTileEdges(ring, bounds));
      return coordinates.length ? [{ ...feature, geometry: { type: 'MultiLineString' as const, coordinates } }] : [];
    }),
  };
}

export function decodeTile(bytes: ArrayBuffer | undefined, coordinates: Tile): TileData {
  const features: Feature[] = [];
  if (bytes) {
    const { x, y, z } = coordinates;
    const tile = new VectorTile(new PbfReader(new Uint8Array(bytes)));
    for (const name of LAYERS) {
      const layer = tile.layers[name];
      if (!layer) continue;
      for (let index = 0; index < layer.length; index++) {
        const vector = layer.feature(index);
        const kind = String(vector.properties['pmap:kind'] ?? '');
        const detail = vector.properties['pmap:kind_detail'];
        const tags = osmTags(name, kind, typeof detail === 'string' ? detail : undefined, vector.type);
        if (!tags) continue;
        const feature = vector.toGeoJSON(x, y, z);
        feature.properties = { ...tags, id: vector.id };
        features.push(feature);
      }
    }
  }
  const data = toPrettyMapData({ type: 'FeatureCollection', features });
  const bounds = tileBounds(coordinates);
  return {
    ...data,
    outlines: {
      water: tileOutlines(data.water, bounds),
      green: tileOutlines(data.green, bounds),
      forest: tileOutlines(data.forest, bounds),
      buildings: tileOutlines(data.buildings, bounds),
    },
  };
}
