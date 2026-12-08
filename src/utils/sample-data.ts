import type { Feature, FeatureCollection, Geometry } from '@antv/l7';
import type { PrettyMapData } from '../map';

type Position = [number, number];

function offset(center: Position, x: number, y: number): Position {
  const longitudeScale = 111_320 * Math.cos(center[1] * Math.PI / 180);
  return [center[0] + x / longitudeScale, center[1] + y / 110_540];
}

function feature(geometry: Geometry, properties: Record<string, unknown>): Feature {
  return { type: 'Feature', geometry, properties };
}

function collection(features: Feature[]): FeatureCollection {
  return { type: 'FeatureCollection', features };
}

function polygon(
  center: Position,
  coordinates: Array<[number, number]>,
  properties: Record<string, unknown>,
): Feature {
  const ring = coordinates.map(([x, y]) => offset(center, x, y));
  ring.push(ring[0]);
  return feature({ type: 'MultiPolygon', coordinates: [[[...ring]]] }, properties);
}

function building(
  center: Position,
  x: number,
  y: number,
  width: number,
  height: number,
  angle: number,
  id: string,
): Feature {
  const corners: Array<[number, number]> = [
    [-width / 2, -height / 2],
    [width / 2, -height / 2],
    [width / 2, height / 2],
    [-width / 2, height / 2],
  ];
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return polygon(center, corners.map(([cornerX, cornerY]) => [
    x + cornerX * cosine - cornerY * sine,
    y + cornerX * sine + cornerY * cosine,
  ]), { building: 'yes', osmId: id });
}

function road(center: Position, points: Array<[number, number]>, highway: string): Feature {
  return feature({
    type: 'MultiLineString',
    coordinates: [points.map(([x, y]) => offset(center, x, y))],
  }, { highway });
}

export function createSampleMapData(center: Position): PrettyMapData {
  const roads: Feature[] = [];
  for (let x = -480; x <= 480; x += 120) {
    roads.push(road(center, [[x, -560], [x + ((x / 120) % 2) * 18, 0], [x, 560]],
      x === 0 ? 'primary' : Math.abs(x) === 240 ? 'secondary' : 'residential'));
  }
  for (let y = -480; y <= 480; y += 120) {
    roads.push(road(center, [[-560, y], [0, y + ((y / 120) % 2) * 14], [560, y]],
      y === 0 ? 'primary' : Math.abs(y) === 240 ? 'secondary' : 'residential'));
  }
  roads.push(road(center, [[-560, -390], [-120, -40], [210, 190], [560, 410]], 'tertiary'));

  const buildings: Feature[] = [];
  let buildingIndex = 0;
  for (let x = -420; x <= 420; x += 120) {
    for (let y = -420; y <= 420; y += 120) {
      if (x < -120 && y < 120) continue;
      if (x > 120 && y > 120) continue;
      const width = 58 + (buildingIndex % 3) * 9;
      const height = 42 + (buildingIndex % 4) * 7;
      buildings.push(building(
        center,
        x + 52,
        y + 54,
        width,
        height,
        ((buildingIndex % 5) - 2) * 0.035,
        `sample-building-${buildingIndex}`,
      ));
      buildingIndex++;
    }
  }

  const water = polygon(center, [
    [-540, -420], [-390, -455], [-245, -385], [-175, -255], [-205, -95],
    [-305, 25], [-460, 70], [-555, -55],
  ], { natural: 'water', osmId: 'sample-water' });
  const green = polygon(center, [
    [155, 135], [485, 155], [510, 430], [315, 500], [140, 365],
  ], { leisure: 'park', osmId: 'sample-green' });
  const forest = polygon(center, [
    [-505, 145], [-250, 115], [-135, 260], [-205, 510], [-470, 485],
  ], { landuse: 'forest', osmId: 'sample-forest' });

  return {
    water: collection([water]),
    green: collection([green]),
    forest: collection([forest]),
    roads: collection(roads),
    buildings: collection(buildings),
  };
}

