import type { FeatureCollection } from '@antv/l7';
import type { PrettyMapTheme } from '../style';

export interface PrettyMapRequest {
  center: [number, number];
  radius: number;
  bounds?: [[west: number, south: number], [east: number, north: number]];
}

export interface PrettyMapData {
  water: FeatureCollection;
  green: FeatureCollection;
  forest: FeatureCollection;
  roads: FeatureCollection;
  buildings: FeatureCollection;
  outlines?: Record<'water' | 'green' | 'forest' | 'buildings', FeatureCollection>;
}

export interface PrettyMapDataSource {
  load(request: PrettyMapRequest, signal?: AbortSignal): Promise<PrettyMapData>;
  covers?(loaded: PrettyMapRequest, visible: PrettyMapRequest): boolean;
}

export type PrettyMapShape = 'circle' | 'square' | 'rectangle' | 'portrait';

export interface PrettyMapAppearance {
  theme?: PrettyMapTheme;
  shape?: PrettyMapShape;
}

export interface PrettyMapOptions extends PrettyMapRequest, PrettyMapAppearance {
  container: string | HTMLElement;
  client?: PrettyMapDataSource;
}

