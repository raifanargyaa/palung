/** Camera positions for the story, and the maths that moves between them. */
import { AREA } from "./data";

export interface Shot {
  lon: number; lat: number; depth: number; // point the camera looks at, depth in km
  dist: number; turn: number; tilt: number; // turn 0 looks north, 90 looks west. tilt 90 looks straight down
  box: [west: number, east: number, south: number, north: number]; // only quakes inside are drawn
  gap: number;  // 0 to 1, shows the outline of the quiet zone under Java
  time: number; // 0 to 1, how strongly the time window applies
  x: number; y: number; // shifts the scene on wide screens, as a share of the window
  clear: number; // 0 to 1, keeps the text column on the left free of map and beads
}

const ALL: Shot["box"] = [AREA.west - 1, AREA.east + 1, AREA.south - 1, AREA.north + 1];
const JAVA: Shot["box"] = [106, 114, AREA.south - 1, -3];

export const SHOTS: Record<string, Shot> = {
  intro: { lon: 117.5, lat: -3.5, depth: 230, dist: 41, turn: -20, tilt: 15, box: ALL, gap: 0, time: 0, x: 0.03, y: -0.25, clear: 0 },
  above: { lon: 117.5, lat: -2.5, depth: 0, dist: 58, turn: 0, tilt: 86, box: ALL, gap: 0, time: 0, x: 0.165, y: 0, clear: 1 },
  side: { lon: 110, lat: -7.6, depth: 330, dist: 17, turn: 90, tilt: 5, box: JAVA, gap: 0, time: 0, x: 0.17, y: 0, clear: 1 },
  quiet: { lon: 110, lat: -7.2, depth: 390, dist: 14.5, turn: 78, tilt: 3, box: JAVA, gap: 1, time: 0, x: 0.17, y: 0, clear: 1 },
  aceh: { lon: 96.2, lat: 3.9, depth: 20, dist: 17, turn: 14, tilt: 52, box: [92, 100, -2, 9], gap: 0, time: 1, x: 0.17, y: 0, clear: 1 },
  banda: { lon: 128, lat: -6.2, depth: 280, dist: 22, turn: -62, tilt: 24, box: [122, 134, -11.5, -2.5], gap: 0, time: 0, x: 0.17, y: 0, clear: 1 },
  below: { lon: 117.5, lat: -3.5, depth: 260, dist: 41, turn: 22, tilt: -20, box: ALL, gap: 0, time: 0, x: 0.17, y: 0, clear: 1 },
};

const clamp = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (t: number) => { const c = clamp(t); return c * c * (3 - 2 * c); };
/** Holds each shot still for a while, then moves. Without the pause the text and the view never line up. */
export const hold = (t: number, still = 0.28) => smooth((t - still) / (1 - 2 * still));

export function mix(a: Shot, b: Shot, t: number): Shot {
  const m = (x: number, y: number) => x * (1 - t) + y * t; // exact at both ends
  return {
    lon: m(a.lon, b.lon), lat: m(a.lat, b.lat), depth: m(a.depth, b.depth),
    dist: m(a.dist, b.dist), turn: m(a.turn, b.turn), tilt: m(a.tilt, b.tilt),
    box: a.box.map((v, i) => m(v, b.box[i])) as Shot["box"], gap: m(a.gap, b.gap), time: m(a.time, b.time),
    x: m(a.x, b.x), y: m(a.y, b.y), clear: m(a.clear, b.clear),
  };
}

/** Position between shots, as an index with a fraction, for the middle of the screen at `y`. */
export function progress(centres: number[], y: number): number {
  if (y <= centres[0]) return 0;
  for (let i = 0; i < centres.length - 1; i++)
    if (y < centres[i + 1]) return i + (y - centres[i]) / (centres[i + 1] - centres[i]);
  return centres.length - 1;
}
