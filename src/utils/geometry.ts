import type { Feature, FeatureCollection } from '@antv/l7';

const EARTH_RADIUS = 6_371_008.8;
type Position = [number, number];

function destination(center: Position, distance: number, bearing: number): Position {
  const angularDistance = distance / EARTH_RADIUS;
  const latitude = center[1] * Math.PI / 180;
  const longitude = center[0] * Math.PI / 180;
  const angle = bearing * Math.PI / 180;
  const targetLatitude = Math.asin(
    Math.sin(latitude) * Math.cos(angularDistance) +
    Math.cos(latitude) * Math.sin(angularDistance) * Math.cos(angle),
  );
  const targetLongitude = longitude + Math.atan2(
    Math.sin(angle) * Math.sin(angularDistance) * Math.cos(latitude),
    Math.cos(angularDistance) - Math.sin(latitude) * Math.sin(targetLatitude),
  );
  return [targetLongitude * 180 / Math.PI, targetLatitude * 180 / Math.PI];
}

export function circleBounds(center: Position, radius: number): [Position, Position] {
  const north = destination(center, radius, 0);
  const east = destination(center, radius, 90);
  const south = destination(center, radius, 180);
  const west = destination(center, radius, 270);
  return [[west[0], south[1]], [east[0], north[1]]];
}

export function distanceInMeters(from: Position, to: Position): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (to[1] - from[1]) * radians;
  const longitudeDelta = (to[0] - from[0]) * radians;
  const haversine = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(from[1] * radians) * Math.cos(to[1] * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export function polygonBoundaryCollection(data: FeatureCollection): FeatureCollection {
  const features: Feature[] = data.features.flatMap((feature) => {
    if (feature.geometry.type === 'Polygon') {
      return [{
        type: 'Feature' as const,
        properties: feature.properties,
        geometry: { type: 'MultiLineString' as const, coordinates: feature.geometry.coordinates },
      }];
    }
    if (feature.geometry.type === 'MultiPolygon') {
      return [{
        type: 'Feature' as const,
        properties: feature.properties,
        geometry: {
          type: 'MultiLineString' as const,
          coordinates: feature.geometry.coordinates.flat(),
        },
      }];
    }
    return [];
  });
  return { type: 'FeatureCollection', features };
}

