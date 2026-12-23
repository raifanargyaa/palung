/** Everything about the earthquake records: parsing, filtering and describing them. No drawing here. */
import { getLang, LOCALE, t } from "./text";

export interface Quakes {
  count: number;
  day: Float32Array; // days since 1 January 1973, UTC
  lon: Float32Array;
  lat: Float32Array;
  depth: Float32Array; // km
  mag: Float32Array;
}

export interface Strong { day: number; lon: number; lat: number; depth: number; mag: number; place: string; date: string }
export interface Facts {
  count: number; updated: string; deepest: number; shallowShare: number; fixedDepth: number;
  javaAbove: number; javaGap: number; javaBelow: number;
  acehBefore: number; acehAfter: number; acehDay: number; strongest: Strong[];
}
export interface Relief { cols: number; rows: number; metres: Float32Array }

export const AREA = { west: 93, east: 142, south: -13, north: 8 };
export const FIRST_YEAR = 1973;
const EPOCH = Date.UTC(FIRST_YEAR, 0, 1);
const DAY = 86_400_000;

export const toDate = (day: number) => new Date(EPOCH + day * DAY);
export const toDay = (ms: number) => (ms - EPOCH) / DAY;
export const yearStart = (year: number) => toDay(Date.UTC(year, 0, 1));
export const formatDate = (day: number, month: "long" | "short" = "long") =>
  toDate(day).toLocaleDateString(LOCALE[getLang()], { day: "numeric", month, year: "numeric", timeZone: "UTC" });

/** Reads the CSV into typed arrays. Rows that are not five finite numbers are skipped. */
export function parseQuakes(csv: string, spare = 0): Quakes {
  const lines = csv.split("\n");
  const size = lines.length + spare;
  const q: Quakes = {
    count: 0,
    day: new Float32Array(size), lon: new Float32Array(size), lat: new Float32Array(size),
    depth: new Float32Array(size), mag: new Float32Array(size),
  };
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(",");
    if (cells.length === 5) push(q, cells.map(Number));
  }
  return q;
}

/** Adds one record if it is complete and there is room. */
export function push(q: Quakes, [day, lon, lat, depth, mag]: number[]): boolean {
  if (q.count >= q.day.length || ![day, lon, lat, depth, mag].every(Number.isFinite)) return false;
  const i = q.count++;
  q.day[i] = day; q.lon[i] = lon; q.lat[i] = lat; q.depth[i] = depth; q.mag[i] = mag;
  return true;
}

interface Feed { features?: { properties?: { time?: number; mag?: number }; geometry?: { coordinates?: number[] } }[] }

/** Turns the USGS live feed into rows, keeping only this area and records newer than the saved catalogue. */
export function readFeed(feed: Feed, afterDay: number): number[][] {
  return (feed.features ?? []).flatMap((f) => {
    const [lon, lat, depth] = f.geometry?.coordinates ?? [];
    const { time, mag } = f.properties ?? {};
    if (time === undefined || mag === undefined || mag === null || depth === undefined) return [];
    const day = toDay(time);
    const inside = lon >= AREA.west && lon <= AREA.east && lat >= AREA.south && lat <= AREA.north;
    return inside && mag >= 4.5 && day > afterDay + 0.05 ? [[day, lon, lat, Math.max(0, depth), mag]] : [];
  }).sort((a, b) => a[0] - b[0]);
}

/** A circle on the surface. Depth does not count, so quakes far below a city are included. */
export interface Near { lon: number; lat: number; km: number }
const RAD = Math.PI / 180;
const KM_PER_DEGREE = 111.2;

/** Flat-earth distance on the surface, scaled at the city's latitude. The shader uses the same formula. */
export const kmFrom = (n: Near, lon: number, lat: number) =>
  Math.hypot((lon - n.lon) * Math.cos(n.lat * RAD), lat - n.lat) * KM_PER_DEGREE;

export const isShown = (q: Quakes, i: number, from: number, to: number, minMag: number, near: Near | null = null) =>
  q.day[i] >= from && q.day[i] <= to && q.mag[i] >= minMag - 0.001 && (!near || kmFrom(near, q.lon[i], q.lat[i]) <= near.km);

/** The strongest quake among those shown, or -1. */
export function strongest(q: Quakes, from: number, to: number, minMag: number, near: Near | null): number {
  let best = -1;
  for (let i = 0; i < q.count; i++) if (isShown(q, i, from, to, minMag, near) && (best < 0 || q.mag[i] > q.mag[best])) best = i;
  return best;
}

export function countShown(q: Quakes, from: number, to: number, minMag: number, near: Near | null = null): number {
  let n = 0;
  for (let i = 0; i < q.count; i++) if (isShown(q, i, from, to, minMag, near)) n++;
  return n;
}

/** Number of quakes in each calendar year, starting at FIRST_YEAR. */
export function perYear(q: Quakes, lastYear: number, minMag: number, near: Near | null = null): number[] {
  const bins = new Array<number>(lastYear - FIRST_YEAR + 1).fill(0);
  for (let i = 0; i < q.count; i++) {
    if (!isShown(q, i, -Infinity, Infinity, minMag, near)) continue;
    const b = toDate(q.day[i]).getUTCFullYear() - FIRST_YEAR;
    if (b >= 0 && b < bins.length) bins[b]++;
  }
  return bins;
}

export function parseRelief(raw: { cols: number; rows: number; unit: number; delta: number[] }): Relief {
  const metres = new Float32Array(raw.cols * raw.rows);
  let v = 0;
  raw.delta.forEach((d, i) => { v = i % raw.cols ? v + d : d; metres[i] = v * raw.unit; });
  return { cols: raw.cols, rows: raw.rows, metres };
}

/** Energy compared with a magnitude 5 quake. One magnitude step is about 32 times the energy. */
export const energyVsM5 = (mag: number) => 10 ** (1.5 * (mag - 5));

export const CITIES: [name: string, lon: number, lat: number, big?: boolean][] = [
  ["Banda Aceh", 95.32, 5.55, true], ["Medan", 98.67, 3.59, true], ["Padang", 100.35, -0.95, true], ["Bengkulu", 102.26, -3.8],
  ["Palembang", 104.75, -2.98], ["Bandar Lampung", 105.26, -5.43], ["Singapore", 103.82, 1.35], ["Kuala Lumpur", 101.69, 3.14],
  ["Jakarta", 106.85, -6.21, true], ["Bandung", 107.61, -6.91], ["Yogyakarta", 110.37, -7.8, true], ["Surabaya", 112.75, -7.25, true],
  ["Denpasar", 115.22, -8.65, true], ["Mataram", 116.12, -8.58], ["Waingapu", 120.26, -9.66], ["Maumere", 122.21, -8.62], ["Kupang", 123.6, -10.17, true],
  ["Dili", 125.57, -8.56], ["Pontianak", 109.34, -0.03], ["Balikpapan", 116.83, -1.27], ["Tarakan", 117.63, 3.3],
  ["Makassar", 119.42, -5.14, true], ["Palu", 119.87, -0.9, true], ["Kendari", 122.51, -3.99], ["Gorontalo", 123.06, 0.54], ["Manado", 124.84, 1.49, true],
  ["Ternate", 127.38, 0.79], ["Ambon", 128.18, -3.7, true], ["Saumlaki", 131.3, -7.97], ["Tual", 132.75, -5.63], ["Sorong", 131.25, -0.88, true],
  ["Manokwari", 134.08, -0.86], ["Biak", 136.08, -1.18], ["Nabire", 135.5, -3.37], ["Jayapura", 140.72, -2.53, true], ["Merauke", 140.4, -8.5],
  ["Davao", 125.61, 7.07], ["Christmas Island", 105.63, -10.45], ["Darwin", 130.84, -12.46], ["Sibolga", 98.78, 1.74], ["Gunungsitoli", 97.61, 1.29],
];

/** "96 km southwest of Padang", measured to the nearest city in the list above. */
export function describePlace(lon: number, lat: number): string {
  let best = { name: "", km: Infinity, dx: 0, dy: 0 };
  for (const [name, clon, clat] of CITIES) {
    const dy = (lat - clat) * KM_PER_DEGREE;
    const dx = (lon - clon) * KM_PER_DEGREE * Math.cos(((lat + clat) / 2) * RAD);
    const km = Math.hypot(dx, dy);
    if (km < best.km) best = { name, km, dx, dy };
  }
  if (best.km < 8) return t().at(best.name);
  const turn = Math.round(Math.atan2(best.dx, best.dy) / (Math.PI / 4));
  return t().from(Math.round(best.km), t().compass[(turn + 8) % 8], best.name);
}
