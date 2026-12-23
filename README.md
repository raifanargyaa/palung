# Palung

An interactive 3D story about the ground beneath Indonesia, drawn by 45,946 real earthquakes.

From above they look like scatter. Tilt the view and they reveal a tectonic plate sinking under Java, a quiet zone 300 to 480 km down, and a slab folded like a spoon under the Banda Sea.

**Live: https://palung.vercel.app** (Indonesian: https://palung.vercel.app/?lang=id)

## What you can do

- Scroll through the story, or open Explore and turn the block yourself.
- Filter by magnitude, play the years since 1973, or see the last 30 days live from USGS.
- Pick a city to see every quake within 150 km of it, and the strongest one.
- Switch between English and Indonesian.

## Run it

Needs Node.js 22 or later.

```bash
npm install
npm run dev
```

`npm test` runs the tests, `npm run build` writes the site to `dist/`, and `npm run data` downloads fresh data (Python 3, no packages needed).

## How it works

| File | Job |
|---|---|
| `scripts/build_data.py` | Downloads the USGS catalogue and relief tiles, checks them, and computes every number the story quotes |
| `src/data.ts` | Parsing, filtering and describing earthquakes. No drawing |
| `src/text.ts` | Everything the page says, in English and Indonesian |
| `src/shots.ts` | Camera positions for the story and the maths between them |
| `src/world.ts` | The three.js scene, shaders, labels and picking |
| `src/explore.ts` | Filters, timeline, live data and details card |
| `src/main.ts` | Loads the data and connects scrolling to the camera |

## Decisions worth knowing

- **One draw call for all quakes.** Each is a point shaded to look like a sphere. Filtering happens in the shader, so changing the year or magnitude never rebuilds the geometry.
- **It draws only when something changes.** An idle page does no rendering work.
- **The numbers cannot drift from the data.** The page reads them from `facts.json`, and a test counts the Java slice again from the shipped catalogue.
- **The source is not trusted blindly.** USGS returned one California earthquake in the Indonesia query. The pipeline filters it and a test guards against it.
- **The two languages are checked against each other.** A test fails if a paragraph has no translation, or if a translation drops one of its numbers.
- **The live feed can fail.** The page then says so and shows the saved catalogue.

## Limits

- 13,352 quakes have a depth of exactly 10 or 33 km, the standard values used when depth is uncertain. They form thin flat layers.
- Quakes below about magnitude 5 were recorded less completely in the early years.
- Relief height is exaggerated ten times. Depth is true scale.
- This is not a warning service. For alerts in Indonesia, use [BMKG](https://www.bmkg.go.id/).

## Sources

Earthquakes: [USGS](https://earthquake.usgs.gov/fdsnws/event/1/). Relief: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/). Java seismic gap: [USGS, Java and vicinity](https://www.usgs.gov/publications/seismicity-earth-1900-2012-java-and-vicinity). Banda arc: [Spakman and Hall, 2010](https://doi.org/10.1038/ngeo917).
