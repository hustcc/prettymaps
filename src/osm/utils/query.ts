import type { PrettyMapRequest } from '../../map';

export function buildOverpassQuery({ center, radius }: PrettyMapRequest): string {
  const [longitude, latitude] = center;
  const around = `(around:${Math.round(radius)},${latitude},${longitude})`;
  return `[out:json][timeout:30];
(
  way["building"]${around};
  way["natural"~"^(water|bay|wetland|wood|scrub|grassland)$"]${around};
  way["waterway"="riverbank"]${around};
  way["landuse"~"^(reservoir|basin|forest|grass|meadow|recreation_ground)$"]${around};
  way["leisure"~"^(park|garden|golf_course)$"]${around};
  way["highway"]["area"!="yes"]${around};
);
out body geom;`;
}

