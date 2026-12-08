import type { HexColor } from '@antv/l7';

interface AreaStyle {
  fill: HexColor;
  outline: HexColor;
  outlineWidth: number;
}

interface RoadStyle {
  fill: HexColor;
  outline: HexColor;
  outlineWidth: number;
  fallbackWidth: number;
  widths: Record<string, number>;
}

interface BuildingStyle {
  palette: HexColor[];
  outline: HexColor;
  outlineWidth: number;
}

export interface PrettyMapTheme {
  background: HexColor;
  perimeter: { color: HexColor; width: number };
  water: AreaStyle;
  green: AreaStyle;
  forest: AreaStyle;
  roads: RoadStyle;
  buildings: BuildingStyle;
  attribution: { color: HexColor; outline: HexColor; size: number };
}

