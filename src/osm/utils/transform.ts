import type { Feature as L7Feature, FeatureCollection, Geometry } from '@antv/l7';
import type {
  Feature as GeoJsonFeature,
  FeatureCollection as GeoJsonFeatureCollection,
  GeoJsonProperties,
  Geometry as GeoJsonGeometry,
  Position as GeoJsonPosition,
} from 'geojson';
import type { PrettyMapData } from '../../map';

type PolygonCategory = 'water' | 'green' | 'forest' | 'buildings';
type Position = [number, number];

function emptyCollection(): FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

function position(value: GeoJsonPosition): Position {
  return [value[0], value[1]];
}

function normalizedProperties(properties: GeoJsonProperties): Record<string, unknown> {
  const source = properties ?? {};
  const tags = typeof source.tags === 'object' && source.tags !== null
    ? source.tags as Record<string, unknown>
    : {};
  return {
    ...source,
    ...tags,
    osmId: source.id ?? source['@id'] ?? tags.id,
  };
}

function polygonGeometry(geometry: GeoJsonGeometry): Geometry | null {
  if (geometry.type === 'Polygon') {
    return {
      type: 'MultiPolygon',
      coordinates: [geometry.coordinates.map((ring) => ring.map(position))],
    };
  }
  if (geometry.type === 'MultiPolygon') {
    return {
      type: 'MultiPolygon',
      coordinates: geometry.coordinates.map((polygon) =>
        polygon.map((ring) => ring.map(position))),
    };
  }
  return null;
}

function lineGeometry(geometry: GeoJsonGeometry): Geometry | null {
  if (geometry.type === 'LineString') {
    return {
      type: 'MultiLineString',
      coordinates: [geometry.coordinates.map(position)],
    };
  }
  if (geometry.type === 'MultiLineString') {
    return {
      type: 'MultiLineString',
      coordinates: geometry.coordinates.map((line) => line.map(position)),
    };
  }
  return null;
}

function polygonCategory(properties: Record<string, unknown>): PolygonCategory | null {
  if (properties.building) return 'buildings';
  if (
    ['water', 'bay', 'wetland'].includes(String(properties.natural)) ||
    properties.waterway === 'riverbank' ||
    ['reservoir', 'basin'].includes(String(properties.landuse))
  ) return 'water';
  if (
    properties.landuse === 'forest' ||
    ['wood', 'scrub'].includes(String(properties.natural))
  ) return 'forest';
  if (
    ['grass', 'meadow', 'recreation_ground'].includes(String(properties.landuse)) ||
    properties.natural === 'grassland' ||
    ['park', 'garden', 'golf_course'].includes(String(properties.leisure))
  ) return 'green';
  return null;
}

function normalizedFeature(
  feature: GeoJsonFeature<GeoJsonGeometry>,
  geometry: Geometry,
  properties: Record<string, unknown>,
): L7Feature {
  return { type: 'Feature', geometry, properties };
}

export function toPrettyMapData(source: GeoJsonFeatureCollection): PrettyMapData {
  const result: PrettyMapData = {
    water: emptyCollection(),
    green: emptyCollection(),
    forest: emptyCollection(),
    roads: emptyCollection(),
    buildings: emptyCollection(),
  };

  for (const feature of source.features) {
    if (!feature.geometry) continue;
    const properties = normalizedProperties(feature.properties);
    if (properties.highway) {
      const geometry = lineGeometry(feature.geometry);
      if (geometry) result.roads.features.push(normalizedFeature(feature, geometry, properties));
      continue;
    }
    const category = polygonCategory(properties);
    if (!category) continue;
    const geometry = polygonGeometry(feature.geometry);
    if (geometry) result[category].features.push(normalizedFeature(feature, geometry, properties));
  }

  return result;
}

