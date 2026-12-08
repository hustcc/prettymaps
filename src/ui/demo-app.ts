import { DEFAULT_MAP_CAPTION, PrettyMap, type PrettyMapData, type PrettyMapShape } from '../map';
import { MAP_THEMES } from '../style';
import { PMTilesClient } from '../tiles/pmtiles-client';
import { createSampleMapData, downloadBlob } from '../utils';
import { searchPlaces, type PlaceResult } from './place-search';

const TILE_ARCHIVE = 'https://ganos.oss-cn-hangzhou.aliyuncs.com/tmp/xianshu/v3.pmtiles';

export class DemoApp {
  private readonly placeForm = document.querySelector<HTMLFormElement>('#place-form')!;
  private readonly placeQuery = document.querySelector<HTMLInputElement>('#place-query')!;
  private readonly placeStatus = document.querySelector<HTMLElement>('#place-status')!;
  private readonly placeResults = document.querySelector<HTMLUListElement>('#place-results')!;
  private readonly form = document.querySelector<HTMLFormElement>('#map-form')!;
  private readonly coordinateFields = document.querySelector<HTMLDetailsElement>('#coordinate-fields')!;
  private readonly longitude = document.querySelector<HTMLInputElement>('#longitude')!;
  private readonly latitude = document.querySelector<HTMLInputElement>('#latitude')!;
  private readonly radius = document.querySelector<HTMLInputElement>('#radius')!;
  private readonly radiusValue = document.querySelector<HTMLOutputElement>('#radius-value')!;
  private readonly theme = document.querySelector<HTMLSelectElement>('#theme')!;
  private readonly shape = document.querySelector<HTMLSelectElement>('#shape')!;
  private readonly caption = document.querySelector<HTMLInputElement>('#caption')!;
  private readonly renderButton = document.querySelector<HTMLButtonElement>('#render-button')!;
  private readonly exportButton = document.querySelector<HTMLButtonElement>('#export-button')!;
  private readonly statusDot = document.querySelector<HTMLElement>('#status-dot')!;
  private readonly statusText = document.querySelector<HTMLElement>('#status-text')!;
  private readonly container = document.querySelector<HTMLElement>('#map')!;
  private readonly map = new PrettyMap({
    container: this.container,
    center: this.center,
    radius: this.radius.valueAsNumber,
    ...this.appearance,
    client: new PMTilesClient(TILE_ARCHIVE),
  });
  private placeSearch?: AbortController;
  private radiusFrame = 0;
  private refreshTimer?: number;
  private renderVersion = 0;

  private get center(): [number, number] {
    return [this.longitude.valueAsNumber, this.latitude.valueAsNumber];
  }

  private get appearance() {
    return {
      theme: MAP_THEMES[this.theme.value as keyof typeof MAP_THEMES],
      shape: this.shape.value as PrettyMapShape,
    };
  }

  start(): void {
    this.placeForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.searchPlace();
    });
    this.placeQuery.addEventListener('input', () => this.clearPlaceSearch());
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.render();
    });
    this.form.addEventListener('invalid', (event) => {
      if (event.target === this.longitude || event.target === this.latitude) this.coordinateFields.open = true;
    }, true);
    this.radius.addEventListener('input', () => this.updateRadiusLabel());
    this.updateRadiusLabel();
    this.theme.addEventListener('change', () => void this.applyAppearance());
    this.shape.addEventListener('change', () => {
      if (this.form.reportValidity()) void this.render();
    });
    this.caption.value = DEFAULT_MAP_CAPTION;
    this.caption.placeholder = DEFAULT_MAP_CAPTION;
    this.caption.addEventListener('input', () => this.map.setCaption(this.caption.value));
    this.container.addEventListener('wheel', (event) => {
      // Read the camera after L7 has handled the wheel and the map has clamped its zoom.
      window.cancelAnimationFrame(this.radiusFrame);
      this.radiusFrame = window.requestAnimationFrame(() => this.syncVisibleRadius());
      if (event.deltaY !== 0 && !this.renderButton.disabled) this.scheduleCoverageRefresh();
      else window.clearTimeout(this.refreshTimer);
    }, { passive: true });
    this.container.addEventListener('lostpointercapture', () => {
      if (!this.renderButton.disabled) this.scheduleCoverageRefresh();
    });
    this.container.addEventListener('pointermove', (event) => {
      if (event.buttons & 1 && !this.renderButton.disabled) this.scheduleCoverageRefresh();
    });
    new ResizeObserver(() => {
      if (!this.renderButton.disabled) this.scheduleCoverageRefresh();
    }).observe(this.container);
    this.exportButton.addEventListener('click', () => void this.export());
    void this.render();
  }

  private updateRadiusLabel(): void {
    const label = `${this.radius.valueAsNumber.toLocaleString('zh-CN')} 米`;
    this.radiusValue.value = label;
    this.radius.setAttribute('aria-valuetext', label);
  }

  private syncVisibleRadius(): void {
    if (this.renderButton.disabled) return;
    const radius = this.map.getVisibleRadius();
    if (radius === undefined) return;

    this.radius.valueAsNumber = Math.round(radius);
    this.updateRadiusLabel();
  }

  private clearPlaceSearch(): void {
    this.placeSearch?.abort();
    this.placeSearch = undefined;
    this.placeResults.hidden = true;
    this.placeResults.replaceChildren();
    this.placeStatus.textContent = '';
  }

  private async searchPlace(): Promise<void> {
    this.clearPlaceSearch();
    const query = this.placeQuery.value.trim();
    if (!query) {
      this.placeStatus.textContent = '请输入地名';
      return;
    }

    const controller = new AbortController();
    this.placeSearch = controller;
    this.placeStatus.textContent = '正在搜索…';
    try {
      const places = await searchPlaces(query, this.center, controller.signal);
      if (controller.signal.aborted) return;
      this.placeResults.replaceChildren(...places.map((place) => this.placeResultItem(place)));
      this.placeResults.hidden = places.length === 0;
      this.placeStatus.textContent = places.length ? `找到 ${places.length} 个地点` : '没有找到地点，试试其他地名';
    } catch (error) {
      if (controller.signal.aborted) return;
      console.warn('[l7-pretty-maps] Place search failed:', error);
      this.placeStatus.textContent = '地名搜索暂不可用，请稍后重试';
    }
  }

  private placeResultItem(place: PlaceResult): HTMLLIElement {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const name = document.createElement('strong');
    name.textContent = place.name;
    button.type = 'button';
    button.append(name);
    if (place.area) {
      const area = document.createElement('span');
      area.textContent = place.area;
      button.append(area);
    }
    button.addEventListener('click', () => {
      this.longitude.valueAsNumber = place.center[0];
      this.latitude.valueAsNumber = place.center[1];
      this.placeQuery.value = place.name;
      this.clearPlaceSearch();
      void this.render();
    });
    item.append(button);
    return item;
  }

  private async render(): Promise<void> {
    window.clearTimeout(this.refreshTimer);
    const version = ++this.renderVersion;
    this.setBusy(true, '正在读取地图瓦片…');
    const request = {
      center: this.center,
      radius: this.radius.valueAsNumber,
    };
    try {
      await this.map.setAppearance(this.appearance);
      if (version !== this.renderVersion) return;
      const data = await this.map.load(request);
      if (version === this.renderVersion) {
        this.setBusy(false, this.featureCount(data));
        this.scheduleCoverageRefresh();
      }
    } catch (error) {
      if (version !== this.renderVersion) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      const message = error instanceof Error ? error.message : String(error);
      console.warn('[l7-pretty-maps] PMTiles rendering failed:', error);
      const sample = createSampleMapData(request.center);
      await this.map.render(sample, request);
      if (version === this.renderVersion) {
        this.setBusy(false, `地图瓦片暂不可用（${message}），已显示离线示例`);
      }
    }
  }

  private scheduleCoverageRefresh(): void {
    window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => void this.refreshCoverage(), 300);
  }

  private async refreshCoverage(): Promise<void> {
    if (this.renderButton.disabled) return;
    const version = this.renderVersion;
    try {
      const pending = this.map.expandCoverage();
      if (!pending) return;
      this.statusText.textContent = '正在加载周边地图…';
      const data = await pending;
      if (version === this.renderVersion && !this.renderButton.disabled) {
        this.statusText.textContent = this.featureCount(data);
        // Check again in case the view moved while data was loading.
        this.scheduleCoverageRefresh();
      }
    } catch (error) {
      if (version !== this.renderVersion || this.renderButton.disabled) return;
      console.warn('[l7-pretty-maps] Could not load surrounding map data:', error);
      this.statusText.textContent = '周边数据暂不可用，已保留当前地图';
    }
  }

  private featureCount(data: PrettyMapData): string {
    const { water, green, forest, roads, buildings } = data;
    const total = [water, green, forest, roads, buildings].reduce((sum, collection) => sum + collection.features.length, 0);
    return total ? `已绘制 ${total.toLocaleString()} 个地图要素 · PMTiles` : '该范围内没有可绘制的地图要素';
  }

  private async applyAppearance(): Promise<void> {
    const version = this.renderVersion;
    this.setControlsDisabled(true);
    try {
      await this.map.setAppearance(this.appearance);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (version === this.renderVersion) this.statusText.textContent = `更新样式失败：${message}`;
    } finally {
      if (version === this.renderVersion) this.setControlsDisabled(false);
    }
  }

  private async export(): Promise<void> {
    const version = this.renderVersion;
    this.setControlsDisabled(true);
    this.statusText.textContent = '正在导出 PNG…';
    try {
      downloadBlob(await this.map.exportImage(), 'l7-pretty-map.png');
      if (version === this.renderVersion) this.statusText.textContent = 'PNG 已导出';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (version === this.renderVersion) this.statusText.textContent = `导出失败：${message}`;
    } finally {
      if (version === this.renderVersion) this.setControlsDisabled(false);
    }
  }

  private setBusy(busy: boolean, message: string, failed = false): void {
    this.setControlsDisabled(busy);
    this.renderButton.textContent = busy ? '生成中…' : '生成地图';
    this.statusText.textContent = message;
    this.statusDot.dataset.state = failed ? 'error' : busy ? 'busy' : 'ready';
  }

  private setControlsDisabled(disabled: boolean): void {
    this.renderButton.disabled = disabled;
    this.exportButton.disabled = disabled;
    this.theme.disabled = disabled;
    this.shape.disabled = disabled;
  }
}

