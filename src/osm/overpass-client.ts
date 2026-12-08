import osmtogeojson from 'osmtogeojson';
import type { FeatureCollection as GeoJsonFeatureCollection } from 'geojson';
import type { PrettyMapData, PrettyMapRequest } from '../map';
import { buildOverpassQuery, toPrettyMapData } from './utils';
import type { OverpassClientOptions } from './types';

const DEFAULT_ENDPOINT = 'https://overpass.kumi.systems/api/interpreter';
const DEFAULT_TIMEOUT = 45_000;
const RETRY_DELAYS = [1_000, 2_000, 4_000];

export class OverpassClient {
  private readonly endpoint: string;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: OverpassClientOptions = {}) {
    this.endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;
  }

  async load(request: PrettyMapRequest, signal?: AbortSignal): Promise<PrettyMapData> {
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    const body = `data=${encodeURIComponent(buildOverpassQuery(request))}`;
    try {
      const osm = await this.fetchOsm(body, controller.signal);
      const geojson = osmtogeojson(osm) as GeoJsonFeatureCollection;
      return toPrettyMapData(geojson);
    } catch (error) {
      if (timedOut) throw new Error(`Overpass request timed out after ${this.timeoutMs / 1000}s`);
      throw error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }

  private async fetchOsm(body: string, signal: AbortSignal): Promise<unknown> {
    for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetcher(this.endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body,
          signal,
        });
      } catch (error) {
        if (signal.aborted || attempt === RETRY_DELAYS.length) throw error;
        await this.wait(RETRY_DELAYS[attempt], signal);
        continue;
      }
      const text = await response.text();
      if (response.ok) {
        try {
          return JSON.parse(text);
        } catch {
          if (attempt === RETRY_DELAYS.length) throw this.nonJsonError(text);
        }
      } else {
        const error = new Error(`Overpass request failed: ${response.status} ${response.statusText}`);
        if (!this.isRetryableStatus(response.status) || attempt === RETRY_DELAYS.length) throw error;
      }
      await this.wait(RETRY_DELAYS[attempt], signal);
    }
    throw new Error('Overpass request failed');
  }

  private isRetryableStatus(status: number): boolean {
    return status === 429 || status >= 500;
  }

  private nonJsonError(text: string): Error {
    const remark = text.match(/<remark>([\s\S]*?)<\/remark>/)?.[1]?.trim();
    const runtimeError = text.match(/<strong[^>]*>Error<\/strong>:\s*([^<]+)/i)?.[1]?.trim();
    const message = remark ?? runtimeError;
    return new Error(message ? `Overpass error: ${message}` : 'Overpass returned a non-JSON response');
  }

  private wait(delayMs: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    return new Promise((resolve, reject) => {
      const abort = () => {
        clearTimeout(timeout);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      const timeout = setTimeout(() => {
        signal.removeEventListener('abort', abort);
        resolve();
      }, delayMs);
      signal.addEventListener('abort', abort, { once: true });
    });
  }
}

