"""Builds the data files the site loads. Standard library only.

  public/data/quakes.csv    every M4.5+ earthquake around Indonesia since 1973 (USGS)
  public/data/relief.json   land and seafloor height grid (AWS Terrain Tiles)
  public/data/facts.json    every number the story quotes, computed here and nowhere else

Run: npm run data
"""
import csv, io, json, math, struct, sys, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "data"
WEST, EAST, SOUTH, NORTH = 93, 142, -13, 8
MIN_MAG = 4.5
EPOCH = datetime(1973, 1, 1)
STEPS = 12  # relief samples per degree
ZOOM = 5


def get(url: str) -> bytes:
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "earthquake-visualisation"})
            return urllib.request.urlopen(req, timeout=50).read()
        except Exception:
            if attempt == 2:
                raise


# ---------- earthquakes ----------

def catalogue(span):
    """USGS returns at most 20,000 events per request, so the years are split."""
    start, end = span
    url = (f"https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&minmagnitude={MIN_MAG}"
           f"&minlatitude={SOUTH}&maxlatitude={NORTH}&minlongitude={WEST}&maxlongitude={EAST}"
           f"&orderby=time-asc&starttime={start}&endtime={end}")
    return list(csv.DictReader(io.StringIO(get(url).decode())))


def quakes():
    years = [1973, 1983, 1990, 1996, 2002, 2006, 2010, 2016, 2022, datetime.now().year + 1]
    spans = [(f"{a}-01-01", f"{b}-01-01") for a, b in zip(years, years[1:])]
    with ThreadPoolExecutor(3) as pool:
        raw = [r for part in pool.map(catalogue, spans) for r in part]
    seen, rows = set(), []
    for r in raw:
        if r["id"] in seen or r["type"] != "earthquake" or not r["depth"]:
            continue
        # USGS occasionally returns an event outside the requested area, so check again.
        if not (WEST <= float(r["longitude"]) <= EAST and SOUTH <= float(r["latitude"]) <= NORTH and float(r["mag"]) >= MIN_MAG):
            continue
        seen.add(r["id"])
        t = datetime.fromisoformat(r["time"].rstrip("Z"))
        rows.append(((t - EPOCH).total_seconds() / 86400, float(r["longitude"]), float(r["latitude"]),
                     max(0.0, float(r["depth"])), float(r["mag"]), r["place"]))
    return rows


def write_quakes(name, rows):
    lines = ["day,lon,lat,depth,mag"]
    lines += [f"{d:.1f},{lo:.2f},{la:.2f},{de:.0f},{m:.1f}" for d, lo, la, de, m, _ in rows]
    (OUT / name).write_text("\n".join(lines) + "\n")


def facts(rows):
    depth = [r[3] for r in rows]
    java = [r for r in rows if 106 <= r[1] <= 114 and r[2] < -3]
    aceh_day = (datetime(2004, 12, 26, 0, 58, 53) - EPOCH).total_seconds() / 86400
    aceh = [r for r in rows if r[1] < 100 and r[2] > -2]
    band = lambda a, b: sum(a <= r[3] < b for r in java)
    top = sorted(rows, key=lambda r: -r[4])[:8]
    date = lambda d: EPOCH + timedelta(days=d)
    return {
        "count": len(rows),
        "firstYear": 1973,
        "updated": date(rows[-1][0]).strftime("%-d %B %Y"),
        "deepest": round(max(depth)),
        "shallowShare": round(100 * sum(d < 70 for d in depth) / len(depth)),
        "fixedDepth": sum(d in (10, 33) for d in depth),
        "javaTotal": len(java), "javaAbove": band(0, 300), "javaGap": band(300, 480), "javaBelow": band(480, 800),
        "acehBefore": sum(-90 <= r[0] - aceh_day < 0 for r in aceh),
        "acehAfter": sum(0 < r[0] - aceh_day <= 90 for r in aceh),
        "acehDay": round(aceh_day, 1),
        "strongest": [{"day": round(r[0], 1), "lon": round(r[1], 2), "lat": round(r[2], 2), "depth": round(r[3]),
                       "mag": round(r[4], 1), "place": r[5], "date": date(r[0]).strftime("%-d %b %Y")} for r in top],
    }


# ---------- relief ----------

def decode_png(data: bytes):
    """Minimal decoder for the 8-bit RGB/RGBA tiles used here."""
    pos, idat = 8, b""
    while pos < len(data):
        size, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + size]
        if kind == b"IHDR":
            w, h, bits, color, _, _, lace = struct.unpack(">IIBBBBB", body)
            assert bits == 8 and color in (2, 6) and not lace, "unexpected tile format"
            n = 3 if color == 2 else 4
        elif kind == b"IDAT":
            idat += body
        pos += size + 12
    raw, stride = zlib.decompress(idat), w * n
    prev, rows, p = bytearray(stride), [], 0
    for _ in range(h):
        mode, line = raw[p], bytearray(raw[p + 1:p + 1 + stride])
        p += stride + 1
        for i in range(stride):
            a = line[i - n] if i >= n else 0
            b = prev[i]
            c = prev[i - n] if i >= n else 0
            if mode == 1: line[i] = (line[i] + a) & 255
            elif mode == 2: line[i] = (line[i] + b) & 255
            elif mode == 3: line[i] = (line[i] + (a + b) // 2) & 255
            elif mode == 4:
                q = a + b - c
                pa, pb, pc = abs(q - a), abs(q - b), abs(q - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        prev = line
    return rows, n


def relief():
    size = 256 * 2 ** ZOOM
    px = lambda lon: (lon + 180) / 360 * size
    py = lambda lat: (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * size
    tiles = [(x, y) for x in range(int(px(WEST) // 256), int(px(EAST) // 256) + 1)
             for y in range(int(py(NORTH) // 256), int(py(SOUTH) // 256) + 1)]
    fetch = lambda t: get(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{t[0]}/{t[1]}.png")
    with ThreadPoolExecutor(6) as pool:
        images = dict(zip(tiles, map(decode_png, pool.map(fetch, tiles))))

    def metres(x, y):
        rows, n = images[(x // 256, y // 256)]
        i = (x % 256) * n
        r, g, b = rows[y % 256][i:i + 3]
        return r * 256 + g + b / 256 - 32768

    cols, count = (EAST - WEST) * STEPS + 1, (NORTH - SOUTH) * STEPS + 1
    grid = []
    for j in range(count):
        y = py(NORTH - j / STEPS) - .5
        for i in range(cols):
            x = px(WEST + i / STEPS) - .5
            x0, y0 = int(x), int(y)
            fx, fy = x - x0, y - y0
            top = metres(x0, y0) * (1 - fx) + metres(x0 + 1, y0) * fx
            low = metres(x0, y0 + 1) * (1 - fx) + metres(x0 + 1, y0 + 1) * fx
            grid.append(round((top * (1 - fy) + low * fy) / 10))
    # Each value is stored as the change from its left neighbour, which compresses far better.
    delta = [v - (grid[k - 1] if k % cols else 0) for k, v in enumerate(grid)]
    return {"cols": cols, "rows": count, "unit": 10, "delta": delta}, min(grid) * 10, max(grid) * 10


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    only = sys.argv[1:]
    if not only or "quakes" in only:
        rows = quakes()
        write_quakes("quakes.csv", rows)
        f = facts(rows)
        (OUT / "facts.json").write_text(json.dumps(f, indent=1))
        print(json.dumps({k: v for k, v in f.items() if k != "strongest"}))
        for s in f["strongest"]:
            print(s["date"], s["mag"], s["place"])
    if not only or "relief" in only:
        data, low, high = relief()
        (OUT / "relief.json").write_text(json.dumps(data, separators=(",", ":")))
        print("relief", data["cols"], "x", data["rows"], "from", low, "to", high, "m")
