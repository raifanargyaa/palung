/** Free exploration: filters, timeline, live data and the details card. */
import { countShown, describePlace, energyVsM5, FIRST_YEAR, formatDate, isShown, perYear, push, readFeed, toDay, yearStart, type Quakes, type Strong } from "./data";
import { SHOTS } from "./shots";
import type { World } from "./world";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const LIVE = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson";
const VIEWS = [["Whole block", "intro"], ["Above", "above"], ["Java", "side"], ["Aceh", "aceh"], ["Banda Sea", "banda"], ["Below", "below"]] as const;

type Mode = { kind: "all" } | { kind: "year"; year: number } | { kind: "recent" };

export class Explore {
  private mode: Mode = { kind: "all" };
  private minMag = 4.5;
  private playing = false;
  private head = 0; // playback position, in days
  private lastYear = new Date().getUTCFullYear();
  private live = "";
  private asked = false;
  private wasPlaying = 0;
  open = false;

  constructor(private world: World, private q: Quakes, private updated: string, private onClose: () => void) {
    const group = (id: string, items: { text: string; run: () => void; on: boolean }[], sticky: boolean) => {
      items.forEach(({ text, run, on }) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = text;
        if (sticky) b.setAttribute("aria-pressed", String(on));
        b.addEventListener("click", () => {
          if (sticky) for (const o of $(id).children) o.setAttribute("aria-pressed", String(o === b));
          run();
        });
        $(id).append(b);
      });
    };
    group("mags", [4.5, 5, 6, 7, 8].map((m) => ({ text: `M${m}+`, on: m === 4.5, run: () => { this.minMag = m; this.drawBars(); this.update(); } })), true);
    group("views", VIEWS.map(([text, key]) => ({ text, on: false, run: () => world.flyTo(key === "intro" ? { ...SHOTS.intro, tilt: 24, dist: 45 } : SHOTS[key]) })), false);

    const slider = $<HTMLInputElement>("year");
    slider.min = String(FIRST_YEAR); slider.max = String(this.lastYear); slider.value = slider.max;
    slider.addEventListener("input", () => { this.stop(); this.set({ kind: "year", year: Number(slider.value) }); });
    $("lastYear").textContent = String(this.lastYear);
    $("all").addEventListener("click", () => { this.stop(); this.set({ kind: "all" }); });
    $("recent").addEventListener("click", () => { this.stop(); this.set({ kind: "recent" }); });
    $("play").addEventListener("click", () => (this.playing ? this.stop() : this.play()));
    $("shut").addEventListener("click", () => this.select(-1));
    addEventListener("keydown", (e) => {
      if (!this.open || e.key !== "Escape") return;
      if ($("card").hidden) this.onClose(); else this.select(-1);
    });
    this.drawBars();
    this.pointer();
  }

  start() {
    this.open = true;
    this.world.explore(true);
    this.update();
    if (!this.asked) void this.loadLive();
  }
  end() {
    this.stop();
    this.select(-1);
    this.open = false;
    this.world.explore(false);
  }

  show(s: Strong) {
    this.set({ kind: "year", year: new Date(s.date + " UTC").getUTCFullYear() });
    this.world.flyTo({ lon: s.lon, lat: s.lat, depth: s.depth, dist: 13, turn: -20, tilt: 34 });
    let best = -1, gap = Infinity;
    for (let i = 0; i < this.q.count; i++) {
      const d = Math.abs(this.q.day[i] - s.day) + Math.abs(this.q.mag[i] - s.mag) * 10;
      if (d < gap) { gap = d; best = i; }
    }
    this.select(best);
  }

  /** Called every frame while open. */
  tick(now: number) {
    const dt = Math.min(0.05, (now - this.wasPlaying) / 1000);
    this.wasPlaying = now;
    if (!this.playing) return;
    this.head += dt * 640; // about 1.75 years per second
    const end = yearStart(this.lastYear + 1);
    if (this.head >= end) { this.stop(); this.set({ kind: "all" }); return; }
    const year = Math.min(this.lastYear, FIRST_YEAR + Math.floor(this.head / 365.25));
    if (this.mode.kind !== "year" || this.mode.year !== year) { this.mode = { kind: "year", year }; this.paint(); }
    this.world.setView({ from: this.head - 365, to: this.head, minMag: this.minMag, glow: 1, boost: 1.7 });
    this.count(this.head - 365, this.head);
  }

  private range(): [number, number] {
    const m = this.mode;
    if (m.kind === "all") return [-1, 1e6];
    if (m.kind === "recent") return [toDay(Date.now()) - 30, 1e6];
    return [yearStart(m.year), yearStart(m.year + 1)];
  }
  private window(): [number, number] { return this.playing ? [this.head - 365, this.head] : this.range(); }

  private play() {
    this.select(-1);
    this.playing = true;
    this.head = this.mode.kind === "year" && this.mode.year < this.lastYear ? yearStart(this.mode.year) : 0;
    $("play").textContent = "Pause";
  }
  private stop() {
    if (!this.playing) return;
    this.playing = false;
    $("play").textContent = "Play the years";
    this.update();
  }

  private set(mode: Mode) { this.mode = mode; this.select(-1); this.update(); }

  private update() {
    const [from, to] = this.range();
    this.world.setView({ from, to, minMag: this.minMag, glow: 0, boost: this.mode.kind === "all" && this.minMag < 6 ? 1 : 1.7 });
    this.count(from, to);
    this.paint();
  }

  private paint() {
    const m = this.mode;
    $("all").setAttribute("aria-pressed", String(m.kind === "all"));
    $("recent").setAttribute("aria-pressed", String(m.kind === "recent"));
    $("yearText").textContent = m.kind === "all" ? "All years" : m.kind === "recent" ? "Last 30 days" : String(m.year);
    if (m.kind === "year") $<HTMLInputElement>("year").value = String(m.year);
    [...$("bars").children].forEach((b, i) => b.classList.toggle("on", m.kind === "all" || (m.kind === "year" && m.year === FIRST_YEAR + i)));
  }

  private count(from: number, to: number) {
    const n = countShown(this.q, from, to, this.minMag);
    const strong = document.createElement("strong");
    strong.textContent = n.toLocaleString("en-GB");
    $("sum").replaceChildren(strong, this.mode.kind === "recent" ? `in the last 30 days. ${this.live}` : n === 1 ? "earthquake shown" : "earthquakes shown");
  }

  private drawBars() {
    const bins = perYear(this.q, this.lastYear, this.minMag);
    const top = Math.max(1, ...bins);
    $("bars").replaceChildren(...bins.map((n) => {
      const i = document.createElement("i");
      i.style.height = `${(n / top) * 100}%`;
      return i;
    }));
    this.paint();
  }

  private select(i: number) {
    this.world.choose(i);
    $("card").hidden = i < 0;
    if (i < 0) return;
    const { mag, lon, lat, depth, day } = this.q;
    const ratio = energyVsM5(mag[i]);
    const times = ratio >= 10 ? Number(ratio.toPrecision(2)).toLocaleString("en-GB") : ratio.toFixed(1);
    $("c-mag").textContent = `Magnitude ${mag[i].toFixed(1)}`;
    $("c-place").textContent = describePlace(lon[i], lat[i]);
    $("c-depth").textContent = `${Math.round(depth[i])} km`;
    $("c-date").textContent = formatDate(day[i]);
    $("c-energy").textContent = `About ${times} times a magnitude 5`;
  }

  private pointer() {
    const canvas = $<HTMLCanvasElement>("scene");
    let down = { x: 0, y: 0 }, queued = false;
    const find = (e: PointerEvent) => this.world.pick(e.clientX, e.clientY, ...this.window(), this.minMag);
    canvas.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
    canvas.addEventListener("pointerup", (e) => {
      if (this.open && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) {
        const i = find(e);
        this.stop();
        this.select(i >= 0 && isShown(this.q, i, ...this.range(), this.minMag) ? i : -1);
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!this.open || e.buttons || queued || e.pointerType === "touch") return;
      queued = true;
      requestAnimationFrame(() => { queued = false; canvas.classList.toggle("hit", find(e) >= 0); });
    });
  }

  private async loadLive() {
    this.asked = true;
    this.live = "Checking USGS for new ones.";
    try {
      const res = await fetch(LIVE, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(String(res.status));
      let last = 0;
      for (let i = 0; i < this.q.count; i++) last = Math.max(last, this.q.day[i]);
      for (const row of readFeed(await res.json(), last)) push(this.q, row);
      this.world.refreshQuakes();
      this.live = `Live from USGS, checked at ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}.`;
    } catch {
      this.live = `The live feed can’t be reached, so this is the copy saved on ${this.updated}.`;
    }
    if (this.open && !this.playing) { this.drawBars(); this.update(); }
  }
}
