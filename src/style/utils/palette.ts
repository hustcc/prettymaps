import type { HexColor } from '@antv/l7';

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index++) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

export function paletteColor(palette: HexColor[], key: unknown): HexColor {
  return palette[hash(String(key)) % palette.length];
}

