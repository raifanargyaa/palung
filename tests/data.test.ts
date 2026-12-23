import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { countShown, describePlace, energyVsM5, parseQuakes, kmFrom, parseRelief, perYear, push, readFeed, strongest, toDay, yearStart } from "../src/data";
import { PAGE_ID, pickLang, setLang } from "../src/text";
import { hold, mix, progress, SHOTS } from "../src/shots";

const csv = "day,lon,lat,depth,mag\n0.5,95.98,3.30,30,9.1\n400,110,-8,100,5.0\nbad,row\n401,110,-8,x,5.0\n";

describe("catalogue", () => {
  it("skips broken rows", () => expect(parseQuakes(csv).count).toBe(2));
  it("filters by time and magnitude", () => {
    const q = parseQuakes(csv);
    expect(countShown(q, 0, 1000, 4.5)).toBe(2);
    expect(countShown(q, 0, 1000, 5)).toBe(2); // 5.0 itself counts as 5+
    expect(countShown(q, 0, 1000, 6)).toBe(1);
    expect(countShown(q, 300, 1000, 4.5)).toBe(1);
  });
  it("groups by calendar year", () => expect(perYear(parseQuakes(csv), 1975, 4.5)).toEqual([1, 1, 0]));
  it("does not write past its spare room", () => {
    const q = parseQuakes("h\n1,100,0,10,5", 0);
    while (push(q, [2, 100, 0, 10, 5]));
    expect(q.count).toBe(q.day.length);
  });
});

describe("live feed", () => {
  const feature = (lon: number, lat: number, mag: number | undefined, time: number) =>
    ({ properties: { mag, time }, geometry: { coordinates: [lon, lat, 20] } });
  const now = Date.UTC(2026, 11, 24);
  it("keeps only new quakes in the area", () => {
    const rows = readFeed({ features: [feature(110, -8, 5, now), feature(-70, -20, 6, now), feature(110, -8, 5, now - 1e10), feature(110, -8, undefined, now)] }, toDay(now) - 1);
    expect(rows).toHaveLength(1);
  });
  it("accepts an empty reply", () => expect(readFeed({}, 0)).toEqual([]));
});

describe("descriptions", () => {
  it("names the nearest city and direction", () => {
    expect(describePlace(100.35, -1.95)).toBe("111 km south of Padang");
    expect(describePlace(106.85, -6.21)).toBe("At Jakarta");
    expect(describePlace(105.85, -6.21)).toMatch(/km (west|northwest|southwest|southeast|east) of/);
  });
  it("scales energy by about 32 per magnitude", () => expect(energyVsM5(6)).toBeCloseTo(31.6, 1));
});

describe("languages", () => {
  it("uses the link first, then the saved choice, then English", () => {
    expect(pickLang("?lang=id", "en")).toBe("id");
    expect(pickLang("", "id")).toBe("id");
    expect(pickLang("?lang=xx", null)).toBe("en");
  });
  it("describes places in Indonesian", () => {
    setLang("id");
    expect(describePlace(100.35, -1.95)).toBe("111 km di selatan Padang");
    setLang("en");
  });
  it("translates every marked element and keeps its numbers", () => {
    const html = readFileSync("index.html", "utf8");
    const keys = [...html.matchAll(/data-t="([^"]+)"/g)].map((m) => m[1]);
    expect(keys.sort()).toEqual(Object.keys(PAGE_ID).sort());
    const facts = (s: string) => [...s.matchAll(/data-fact="([^"]+)"/g)].map((m) => m[1]).sort();
    expect(facts(Object.values(PAGE_ID).join(""))).toEqual(facts(html));
  });
});

describe("near a city", () => {
  const padang = { lon: 100.35, lat: -0.95, km: 150 };
  it("measures distance on the surface", () => {
    expect(kmFrom(padang, 100.35, -1.95)).toBeCloseTo(111.2, 1);
    expect(kmFrom(padang, 101.35, -0.95)).toBeCloseTo(111.2, 0);
  });
  it("counts and finds the strongest only inside the circle", () => {
    const q = parseQuakes("h\n1,100.35,-1,10,5\n2,100.4,-1.5,90,7.6\n3,110,-8,10,9\n");
    expect(countShown(q, 0, 10, 4.5, padang)).toBe(2);
    expect(strongest(q, 0, 10, 4.5, padang)).toBe(1);
    expect(strongest(q, 0, 10, 8, padang)).toBe(-1);
    expect(perYear(q, 1973, 4.5, padang)).toEqual([2]);
  });
});

describe("story camera", () => {
  it("finds the position between chapters", () => {
    expect(progress([100, 300, 500], 0)).toBe(0);
    expect(progress([100, 300, 500], 400)).toBe(1.5);
    expect(progress([100, 300, 500], 900)).toBe(2);
  });
  it("starts and ends exactly on a shot", () => {
    expect(mix(SHOTS.side, SHOTS.aceh, hold(0.1))).toEqual(SHOTS.side);
    expect(mix(SHOTS.side, SHOTS.aceh, hold(0.95))).toEqual(SHOTS.aceh);
  });
});

describe("shipped data matches what the story says", () => {
  const read = (f: string) => readFileSync(`public/data/${f}`, "utf8");
  const q = parseQuakes(read("quakes.csv"));
  const facts = JSON.parse(read("facts.json"));
  const slice = (from: number, to: number) => {
    let n = 0;
    for (let i = 0; i < q.count; i++)
      if (q.lon[i] >= 106 && q.lon[i] <= 114 && q.lat[i] < -3 && q.depth[i] >= from && q.depth[i] < to) n++;
    return n;
  };
  it("has every quake, all inside the area and strong enough", () => {
    expect(q.count).toBe(facts.count);
    for (let i = 0; i < q.count; i++)
      if (q.lon[i] < 93 || q.lon[i] > 142 || q.lat[i] < -13 || q.lat[i] > 8 || q.mag[i] < 4.49) throw new Error(`Record ${i} does not belong here`);
  });
  it("shows the quiet zone under Java", () => {
    // The CSV rounds depth and position, so allow a few quakes to cross a boundary.
    expect(Math.abs(slice(300, 480) - facts.javaGap)).toBeLessThanOrEqual(2);
    expect(slice(300, 480)).toBeLessThan(slice(480, 800) / 5);
  });
  it("covers 1973 to the update date", () => {
    expect(q.day[0]).toBeLessThan(yearStart(1974));
    expect(facts.strongest[0].mag).toBe(9.1);
  });
  it("puts Jakarta on land and the Java trench below 6 km", () => {
    const r = parseRelief(JSON.parse(read("relief.json")));
    const at = (lon: number, lat: number) => r.metres[Math.round((8 - lat) * 12) * r.cols + Math.round((lon - 93) * 12)];
    expect(at(107.6, -6.9)).toBeGreaterThan(300);
    expect(Math.min(at(110, -10.3), at(110, -10.5), at(110, -10.7))).toBeLessThan(-6000);
  });
});
