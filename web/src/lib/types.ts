export interface PolityRecord {
  n: string;
  f: number;
  t: number;
  m?: string;
  a: number;
  c: [number, number];
  r: Array<Array<[number, number]>>;
}

export interface CliopatriaPayload {
  meta: {
    minYear: number;
    maxYear: number;
    polityCount: number;
    recordCount: number;
  };
  records: PolityRecord[];
}

/** [lon_ra_deg, lat_dec_deg, mag, bv] */
export type StarTuple = [number, number, number, number];

export interface ConstellationRecord {
  id: string;
  n: string;
  l: Array<Array<[number, number]>>;
}

export interface CelestialPayload {
  stars: StarTuple[];
  constellations: ConstellationRecord[];
}

export interface PolitySummary {
  name: string;
  fromYear: number;
  toYear: number;
  memberOf?: string;
  maxArea: number;
  centroid: [number, number];
  color: string;
}
