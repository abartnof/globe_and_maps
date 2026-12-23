import type { PolityRecord } from './types';

/**
 * Fast ray-casting point-in-polygon check for a [lon, lat] ring.
 */
export function pointInRing(
  lon: number,
  lat: number,
  ring: Array<[number, number]>
): boolean {
  const len = ring.length;
  if (len < 3) return false;

  let inside = false;
  for (let i = 0, j = len - 1; i < len; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];

    const intersects =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;

    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Normalizes a longitude in degrees to [-180, 180).
 */
function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/**
 * Finds the active polity containing (lat, lon) in the given year.
 * Records are checked smallest-area-first so smaller polities nested inside
 * larger empires or regions win cleanly.
 */
export function findPolityAtCoord(
  records: PolityRecord[],
  year: number,
  lat: number,
  lon: number
): PolityRecord | null {
  const active = records.filter((rec) => rec.f <= year && rec.t >= year);
  if (active.length === 0) return null;

  active.sort((a, b) => a.a - b.a);
  const normLon = normalizeLon(lon);

  for (let i = 0; i < active.length; i++) {
    const rec = active[i];
    const rings = rec.r;
    for (let rIdx = 0; rIdx < rings.length; rIdx++) {
      if (pointInRing(normLon, lat, rings[rIdx])) {
        return rec;
      }
    }
  }
  return null;
}
