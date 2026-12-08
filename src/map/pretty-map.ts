import {
  Map as L7Map,
  type Accessor,
  type FeatureCollection,
  type HexColor,
  type LineLayerConfig,
  type PolygonLayerConfig,
} from '@antv/l7';
import { OverpassClient } from '../osm';
import { PAPER_THEME, type PrettyMapTheme } from '../style';
import { paletteColor, roadWidth } from '../style/utils';
import {
  circleBounds,
  distanceInMeters,
  polygonBoundaryCollection,
} from '../utils';
import type {
  PrettyMapAppearance,
  PrettyMapData,
  PrettyMapDataSource,
  PrettyMapOptions,
  PrettyMapRequest,
  PrettyMapShape,
} from './types';

const MAX_LIVE_RADIUS = 6_000;
export const DEFAULT_MAP_CAPTION = 'Powered by OpenStreetMap & AntV L7';
const OSM_CREDIT = '© OpenStreetMap contributors';
const CAPTION_FONT = 'system-ui, sans-serif';
const CIRCLE_CAPTION_INSET = 0.12;
const CIRCLE_CREDIT_INSET = 0.07;
const RECTANGULAR_CREDIT_INSET = 12;
const CIRCLE_CAPTION_WIDTH = 0.65;

export class PrettyMap {
  private readonly map: L7Map;
  private readonly container: HTMLElement;
  private readonly perimeter: HTMLElement;
  private readonly caption: HTMLElement;
  private readonly client: PrettyMapDataSource;
  private theme: PrettyMapTheme;
  private shape: PrettyMapShape;
  private request: PrettyMapRequest;
  private data?: PrettyMapData;
  private renderQueue = Promise.resolve();
  private loadController: AbortController | null = null;
  private pendingLoad?: Promise<PrettyMapData>;
  private coverage?: PrettyMapRequest;
  private fittedView?: { zoom: number; span: number };
  private navigationAttached = false;

  constructor(options: PrettyMapOptions) {
    this.request = { center: options.center, radius: options.radius };
    this.client = options.client ?? new OverpassClient();
    this.theme = options.theme ?? PAPER_THEME;
    this.shape = options.shape ?? 'circle';
    this.map = new L7Map({
      container: options.container,
      map: {
        type: 'none',
        center: options.center,
        zoom: 14,
        pitch: 0,
      },
    });
    this.container = this.map.getContainer();
    this.container.style.overflow = 'hidden';
    this.perimeter = document.createElement('div');
    this.perimeter.style.cssText =
      'position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:3;container-type:inline-size;';
    this.caption = document.createElement('span');
    this.caption.textContent = DEFAULT_MAP_CAPTION;
    this.caption.style.cssText =
      `position:absolute;left:50%;transform:translateX(-50%);white-space:nowrap;user-select:none;` +
      `overflow:hidden;text-overflow:ellipsis;line-height:1.2;paint-order:stroke fill;font-family:${CAPTION_FONT};`;
    this.perimeter.append(this.caption);
    this.container.append(this.perimeter);
    this.styleFrame();
  }

  load(request: PrettyMapRequest = this.request): Promise<PrettyMapData> {
    return this.fetchData(request, false);
  }

  getVisibleRadius(): number | undefined {
    const { fittedView, request } = this;
    if (!fittedView) return;

    return request.radius * (this.frameSpan() / fittedView.span) *
      2 ** (fittedView.zoom - this.map.getZoom());
  }

  expandCoverage(): Promise<PrettyMapData> | undefined {
    const { coverage, request } = this;
    if (!coverage || this.loadController) return;
    const visibleRadius = this.getVisibleRadius();
    if (visibleRadius === undefined) return;

    const limit = Math.max(MAX_LIVE_RADIUS, request.radius);
    const radius = Math.min(limit, visibleRadius);
    const center = this.map.getCenter();
    if (this.client.covers) {
      const visible = this.viewportRequest();
      if (!this.client.covers(coverage, visible)) return this.fetchData(visible, true);
      return;
    }
    const requiredRadius = Math.round(radius + distanceInMeters(coverage.center, center));
    if (requiredRadius <= coverage.radius) return;

    // Center the buffered query on the current view so dragging can move beyond the original area.
    return this.fetchData({
      center,
      radius: Math.min(limit, Math.max(request.radius, Math.ceil(radius * 1.5))),
    }, true);
  }

  render(data: PrettyMapData, request: PrettyMapRequest = this.request): Promise<void> {
    return this.queueRender(() => this.renderView(data, request));
  }

  setAppearance(appearance: PrettyMapAppearance): Promise<void> {
    return this.queueRender(async () => {
      const { theme = this.theme, shape = this.shape } = appearance;
      const shapeChanged = shape !== this.shape;
      const themeChanged = theme !== this.theme;
      if (!shapeChanged && !themeChanged) return;

      this.shape = shape;
      this.theme = theme;
      this.styleFrame();
      if (!this.data) return;
      if (shapeChanged) this.fitFrame();
      if (themeChanged) await this.renderLayers(this.data);
    });
  }

  setCaption(text: string): void {
    this.caption.textContent = text.trim() || DEFAULT_MAP_CAPTION;
  }

  async exportImage(): Promise<Blob> {
    if (this.client.covers) {
      await this.pendingLoad;
      await this.expandCoverage();
    }
    await this.renderQueue;
    const { theme, shape } = this;
    const caption = this.caption.textContent ?? DEFAULT_MAP_CAPTION;
    const source = await this.map.exportImage();
    const image = await createImageBitmap(source);
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Unable to create export canvas');

    const scale = image.width / Math.max(1, this.container.clientWidth);
    context.beginPath();
    if (shape === 'circle') {
      const centerX = image.width / 2;
      const centerY = image.height / 2;
      context.ellipse(centerX, centerY, centerX, centerY, 0, 0, Math.PI * 2);
    } else {
      context.rect(0, 0, image.width, image.height);
    }
    context.clip();
    context.fillStyle = theme.background;
    context.fillRect(0, 0, image.width, image.height);
    context.drawImage(image, 0, 0);
    this.drawCaption(context, image.width, image.height, scale, theme, shape, caption);
    if (theme.perimeter.width > 0) {
      context.strokeStyle = theme.perimeter.color;
      context.lineWidth = 2 * theme.perimeter.width * scale;
      context.stroke();
    }
    image.close();

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Unable to encode PNG'));
      }, 'image/png');
    });
  }

  destroy(): void {
    this.loadController?.abort();
    this.container.removeEventListener('wheel', this.clampZoom);
    this.map.destroy();
    this.perimeter.remove();
  }

  private readonly clampZoom = (): void => {
    if (!this.fittedView) return;
    const maxRadius = Math.max(MAX_LIVE_RADIUS, this.request.radius);
    const limit = this.coverage ? maxRadius : Math.min(maxRadius, this.request.radius * 1.5);
    const visibleSpan = this.frameSpan() / this.fittedView.span;
    const minimumZoom = this.fittedView.zoom + Math.log2(visibleSpan * this.request.radius / limit);
    if (this.map.getZoom() < minimumZoom) this.map.setZoom(minimumZoom);
  };

  private attachNavigationConstraint(): void {
    if (this.navigationAttached) return;
    this.navigationAttached = true;
    this.container.addEventListener('wheel', this.clampZoom);
  }

  private queueRender(update: () => Promise<void>): Promise<void> {
    const render = this.renderQueue.then(async () => {
      await this.map.ready;
      await update();
    });
    this.renderQueue = render.catch(() => undefined);
    return render;
  }

  private fetchData(request: PrettyMapRequest, preserveView: boolean): Promise<PrettyMapData> {
    this.loadController?.abort();
    const controller = new AbortController();
    this.loadController = controller;
    const pending = this.loadAndRender(request, preserveView, controller.signal).finally(() => {
      if (this.loadController !== controller) return;
      this.loadController = null;
      this.pendingLoad = undefined;
    });
    this.pendingLoad = pending;
    return pending;
  }

  private async loadAndRender(request: PrettyMapRequest, preserveView: boolean, signal: AbortSignal): Promise<PrettyMapData> {
    const tiled = Boolean(this.client.covers);
    let coverage = request;
    if (tiled && !preserveView) {
      await this.queueRender(async () => {
        signal.throwIfAborted();
        this.prepareView(request);
        coverage = this.viewportRequest();
      });
    }
    const data = await this.client.load(coverage, signal);
    await this.queueRender(async () => {
      signal.throwIfAborted();
      if (!tiled && !preserveView) this.prepareView(request);
      await this.renderLayers(data);
      this.data = data;
      this.coverage = coverage;
    });
    return data;
  }

  private viewportRequest(): PrettyMapRequest {
    const { clientWidth: width, clientHeight: height } = this.container;
    const southwest = this.map.unproject([0, height]);
    const northeast = this.map.unproject([width, 0]);
    return {
      center: this.map.getCenter(),
      radius: this.getVisibleRadius() ?? this.request.radius,
      bounds: southwest && northeast ? [southwest, northeast] : undefined,
    };
  }

  private prepareView(request: PrettyMapRequest): void {
    this.attachNavigationConstraint();
    this.request = request;
    this.fitFrame();
  }

  private async renderView(data: PrettyMapData, request: PrettyMapRequest): Promise<void> {
    this.prepareView(request);
    this.coverage = undefined;
    await this.renderLayers(data);
    this.data = data;
  }

  private styleFrame(): void {
    this.container.dataset.shape = this.shape;
    this.container.style.borderRadius = this.shape === 'circle' ? '50%' : '0';
    this.container.style.background = this.theme.background;
    this.perimeter.style.boxShadow =
      `inset 0 0 0 ${this.theme.perimeter.width}px ${this.theme.perimeter.color}`;
    this.caption.style.bottom = this.shape === 'circle'
      ? `${CIRCLE_CAPTION_INSET * 100}%`
      : `${RECTANGULAR_CREDIT_INSET}px`;
    this.caption.style.maxWidth = this.shape === 'circle'
      ? `${CIRCLE_CAPTION_WIDTH * 100}%`
      : `calc(100% - ${RECTANGULAR_CREDIT_INSET * 2}px)`;
    this.caption.style.color = this.theme.attribution.color;
    this.caption.style.fontSize = `min(${this.theme.attribution.size}px, 3.2cqw)`;
    this.caption.style.webkitTextStroke = `2px ${this.theme.attribution.outline}`;
  }

  private fitFrame(): void {
    const { center, radius } = this.request;
    const { clientWidth: width, clientHeight: height } = this.container;
    // Updating the camera makes L7 use the current frame dimensions in fitBounds.
    this.map.setCenter(center);
    this.map.fitBounds(circleBounds(center, radius));

    // Fit the farthest visible point (the oval edge or a rectangle corner) inside the query radius.
    const span = this.frameSpan();
    const zoom = this.map.getZoom() - Math.log2(span / Math.max(1, Math.min(width, height)));
    this.fittedView = { zoom, span };
    this.map.setZoom(zoom);
  }

  private frameSpan(): number {
    const { clientWidth: width, clientHeight: height } = this.container;
    return this.shape === 'circle' ? Math.max(1, width, height) : Math.max(1, Math.hypot(width, height));
  }

  private async renderLayers(data: PrettyMapData): Promise<void> {
    const { outlines } = data;
    await this.addPolygonPair('green', data.green, this.theme.green, 10, outlines?.green);
    await this.addPolygonPair('forest', data.forest, this.theme.forest, 12, outlines?.forest);
    await this.addPolygonPair('water', data.water, this.theme.water, 14, outlines?.water);
    await this.addRoads(data.roads);
    await this.addBuildings(data.buildings, outlines?.buildings);
  }

  private async drawLayer(config: (PolygonLayerConfig | LineLayerConfig) & { data: FeatureCollection }): Promise<void> {
    if (config.data.features.length === 0) {
      this.map.removeLayer(config.id);
    } else if (this.map.getLayer(config.id)) {
      await this.map.updateLayer(config.id, config);
    } else {
      await this.map.addLayer(config);
    }
  }

  private async addPolygon(
    id: string,
    data: FeatureCollection,
    color: HexColor,
    zIndex: number,
  ): Promise<void> {
    await this.drawLayer({
      id,
      type: 'polygon',
      data,
      getFillColor: color,
      zIndex,
    });
  }

  private async addPolygonPair(
    name: 'green' | 'forest' | 'water',
    data: FeatureCollection,
    style: PrettyMapTheme['green'],
    zIndex: number,
    outline = polygonBoundaryCollection(data),
  ): Promise<void> {
    await this.addPolygon(`${name}-fill`, data, style.fill, zIndex);
    await this.drawLayer({
      id: `${name}-outline`,
      type: 'line',
      data: outline,
      getWidth: style.outlineWidth,
      getColor: style.outline,
      zIndex: zIndex + 1,
    });
  }

  private async addRoads(data: FeatureCollection): Promise<void> {
    const style = this.theme.roads;
    const width: Accessor<number> = ({ properties }) =>
      roadWidth(properties.highway, style.widths, style.fallbackWidth);
    const outlineWidth: Accessor<number> = (datum, index) =>
      width(datum, index) + style.outlineWidth * 2;
    await this.drawLayer({
      id: 'road-outline',
      type: 'line',
      data,
      getWidth: outlineWidth,
      getColor: style.outline,
      zIndex: 30,
    });
    await this.drawLayer({
      id: 'road-fill',
      type: 'line',
      data,
      getWidth: width,
      getColor: style.fill,
      zIndex: 31,
    });
  }

  private async addBuildings(data: FeatureCollection, outline = polygonBoundaryCollection(data)): Promise<void> {
    const style = this.theme.buildings;
    await this.drawLayer({
      id: 'building-fill',
      type: 'polygon',
      data,
      getFillColor: ({ properties, index }) =>
        paletteColor(style.palette, properties.osmId ?? index),
      zIndex: 40,
    });
    await this.drawLayer({
      id: 'building-outline',
      type: 'line',
      data: outline,
      getWidth: style.outlineWidth,
      getColor: style.outline,
      zIndex: 41,
    });
  }

  private drawCaption(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    scale: number,
    theme: PrettyMapTheme,
    shape: PrettyMapShape,
    caption: string,
  ): void {
    const fontSize = Math.min(theme.attribution.size * scale, width * 0.032);
    const inset = shape === 'circle' ? height * CIRCLE_CAPTION_INSET : RECTANGULAR_CREDIT_INSET * scale;
    const maxWidth = shape === 'circle'
      ? width * CIRCLE_CAPTION_WIDTH
      : Math.max(1, width - RECTANGULAR_CREDIT_INSET * 2 * scale);
    const x = width / 2;
    const y = height - inset - fontSize * 0.6;
    context.save();
    context.font = `${fontSize}px ${CAPTION_FONT}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    context.lineWidth = 2 * scale;
    context.strokeStyle = theme.attribution.outline;
    context.fillStyle = theme.attribution.color;
    context.strokeText(caption, x, y, maxWidth);
    context.fillText(caption, x, y, maxWidth);

    // The PNG carries the data credit that appears below the controls in the demo.
    const creditY = height - (shape === 'circle' ? height * CIRCLE_CREDIT_INSET : inset / 2);
    const creditWidth = shape === 'circle' ? width * 0.45 : maxWidth;
    context.font = `${Math.min(fontSize * 0.8, 8 * scale)}px ${CAPTION_FONT}`;
    context.strokeText(OSM_CREDIT, x, creditY, creditWidth);
    context.fillText(OSM_CREDIT, x, creditY, creditWidth);
    context.restore();
  }
}

