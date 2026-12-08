import type { FeatureCollection } from '@antv/l7';
import { FetchSource, PMTiles, TileType, type Header } from 'pmtiles';
import type { PrettyMapDataSource, PrettyMapRequest } from '../map';
import { circleBounds } from '../utils/geometry';
import { decodeTile, type Tile, type TileData } from './protomaps';

const MERCATOR_LIMIT = 85.05112878;
const WORLD_METERS = 40_075_017;
const TILE_CACHE_SIZE = 48;
const RANGE_TIMEOUT = 8_000;

function tileKey({ x, y, z }: Tile): string {
  return `${z}/${x}/${y}`;
}

function clampLatitude(latitude: number): number {
  return Math.max(-MERCATOR_LIMIT, Math.min(MERCATOR_LIMIT, latitude));
}

function mercatorRow(latitude: number): number {
  const radians = clampLatitude(latitude) * Math.PI / 180;
  return (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2;
}

function requestTiles(request: PrettyMapRequest, { minZoom, maxZoom }: Header): Tile[] {
  const latitude = clampLatitude(request.center[1]);
  const radius = Math.max(1, request.radius);
  const circumference = WORLD_METERS * Math.cos(latitude * Math.PI / 180);
  const [[west, south], [east, north]] = request.bounds ?? circleBounds([request.center[0], latitude], radius);
  const eastEdge = east < west ? east + 360 : east;
  const firstRow = mercatorRow(north);
  const lastRow = mercatorRow(south);
  const span = request.bounds ? Math.max((eastEdge - west) / 360, lastRow - firstRow) : 2 * radius / circumference;
  const z = Math.max(minZoom, Math.min(maxZoom, Math.floor(Math.log2(2 / span))));
  const size = 2 ** z;
  const column = (longitude: number) => Math.floor((longitude + 180) / 360 * size);
  const row = (fraction: number) => Math.max(0, Math.min(size - 1, Math.floor(fraction * size)));

  const tiles: Tile[] = [];
  const firstColumn = column(west);
  const lastColumn = Math.min(column(eastEdge), firstColumn + size - 1);
  const bottomRow = row(lastRow);
  for (let x = firstColumn; x <= lastColumn; x++) {
    const wrappedX = ((x % size) + size) % size;
    for (let y = row(firstRow); y <= bottomRow; y++) tiles.push({ x: wrappedX, y, z });
  }
  return tiles;
}

function merge(collections: FeatureCollection[]): FeatureCollection {
  return { type: 'FeatureCollection', features: collections.flatMap(({ features }) => features) };
}

export class PMTilesClient implements PrettyMapDataSource {
  private archive: PMTiles;
  private header?: Header;
  private readonly cache = new Map<string, TileData>();

  constructor(url: string) {
    const source = new FetchSource(url);
    this.archive = new PMTiles({
      getKey: () => source.getKey(),
      getBytes: (offset, length, signal, etag) => {
        const timeout = AbortSignal.timeout(RANGE_TIMEOUT);
        return source.getBytes(offset, length, signal ? AbortSignal.any([signal, timeout]) : timeout, etag);
      },
    });
  }

  covers(loaded: PrettyMapRequest, visible: PrettyMapRequest): boolean {
    if (!this.header) return false;
    const loadedKeys = new Set(requestTiles(loaded, this.header).map(tileKey));
    return requestTiles(visible, this.header).every((tile) => loadedKeys.has(tileKey(tile)));
  }

  async load(request: PrettyMapRequest, signal?: AbortSignal): Promise<TileData> {
    const archive = this.archive;
    const controller = new AbortController();
    const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    try {
      const header = await archive.getHeader();
      requestSignal.throwIfAborted();
      if (header.tileType !== TileType.Mvt) throw new Error('PMTiles 文件不包含 MVT 矢量瓦片');
      this.header = header;
      const tiles = await Promise.all(requestTiles(request, header).map((tile) => this.loadTile(archive, tile, requestSignal)));
      return {
        water: merge(tiles.map((tile) => tile.water)),
        green: merge(tiles.map((tile) => tile.green)),
        forest: merge(tiles.map((tile) => tile.forest)),
        roads: merge(tiles.map((tile) => tile.roads)),
        buildings: merge(tiles.map((tile) => tile.buildings)),
        outlines: {
          water: merge(tiles.map((tile) => tile.outlines.water)),
          green: merge(tiles.map((tile) => tile.outlines.green)),
          forest: merge(tiles.map((tile) => tile.outlines.forest)),
          buildings: merge(tiles.map((tile) => tile.outlines.buildings)),
        },
      };
    } catch (error) {
      controller.abort();
      signal?.throwIfAborted();
      // PMTiles caches directory promises, including failed reads. Allow the next request to retry.
      if (this.archive === archive) this.archive = new PMTiles(archive.source);
      throw error;
    }
  }

  private async loadTile(archive: PMTiles, tile: Tile, signal: AbortSignal): Promise<TileData> {
    const key = tileKey(tile);
    let data = this.cache.get(key);
    if (!data) {
      const response = await archive.getZxy(tile.z, tile.x, tile.y, signal);
      signal.throwIfAborted();
      data = decodeTile(response?.data, tile);
    }
    this.cache.delete(key);
    this.cache.set(key, data);
    if (this.cache.size > TILE_CACHE_SIZE) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    return data;
  }
}
