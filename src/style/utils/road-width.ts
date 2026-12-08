export function roadWidth(
  highway: unknown,
  widths: Record<string, number>,
  fallback: number,
): number {
  return widths[String(highway)] ?? fallback;
}

