import type { PrettyMapRequest } from '../map';

export interface PlaceResult {
  center: PrettyMapRequest['center'];
  name: string;
  area: string;
}

interface PhotonFeature {
  geometry: { type: string; coordinates: number[] };
  properties: Partial<Record<'name' | 'street' | 'district' | 'city' | 'county' | 'state' | 'country', string>>;
}

export async function searchPlaces(
  query: string,
  [longitude, latitude]: PrettyMapRequest['center'],
  signal: AbortSignal,
): Promise<PlaceResult[]> {
  const url = new URL('https://photon.komoot.io/api/');
  url.search = new URLSearchParams({ q: query, limit: '5' }).toString();
  if (Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90) {
    url.searchParams.set('lon', String(longitude));
    url.searchParams.set('lat', String(latitude));
  }
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
  if (!response.ok) throw new Error(`Photon returned HTTP ${response.status}`);

  const { features } = await response.json() as { features: PhotonFeature[] };
  return features.flatMap(({ geometry, properties }) => {
    const [lon, lat] = geometry.coordinates;
    const { name, street, district, city, county, state, country } = properties;
    const label = name ?? street ?? district ?? city ?? county ?? state ?? country;
    if (!label || geometry.type !== 'Point' || !(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) return [];

    const area = [...new Set([street, district, city, county, state, country])]
      .filter((part) => part && part !== label)
      .join(' · ');
    return [{ center: [lon, lat], name: label, area }];
  });
}
