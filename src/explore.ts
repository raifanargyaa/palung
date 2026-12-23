/** Free exploration: filters, timeline, live data and the details card. */
import { CITIES, countShown, describePlace, energyVsM5, FIRST_YEAR, formatDate, isShown, perYear, push, readFeed, strongest, toDate, toDay, yearStart, type Near, type Quakes, type Strong } from "./data";
import { SHOTS } from "./shots";
import { getLang, LOCALE, num, t } from "./text";
import type { World } from "./world";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const LIVE = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson";
const VIEWS = [["block", "intro"], ["above", "above"], ["java", "side"], ["aceh", "aceh"], ["banda", "banda"], ["below", "below"]] as const;
const RADIUS = 150; // km around a chosen city

const mag1 = (n: number) => n.toLocaleString(LOCALE[getLang()], { minimumFractionDigits: 1, maximumFractionDigits: 1 });

type Mode = { kind: "all" } | { kind: "year"; year: number } | { kind: "recent" };

export class Explore {
  private mode: Mode = { kind: "all" };
  private minMag = 4.5;
  private playing = false;
  private head = 0; // playback position, in days
  private lastYear = new Date().getUTCFullYear();
  private live: () => string = () => "";
  private near: Near | null = null;
  private city = "";
  private peak = -1;
  private asked = false;
  private wasPlaying = 0;
  open = false;

  constructor(private world: World, private q: Quakes, private updatedDay: number, private onClose: () => void) {
    const group = (id: string, items: { text?: string; run: () => void; on: boolean }[], sticky: boolean) => {
      items.forEach(({ text, run, on }) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = text ?? "";
        if (sticky) b.setAttribute("aria-pressed", String(on));
        b.addEventListener("click", () => {
          if (sticky) for (const o of $(id).children) o.setAttribute("aria-pressed", String(o === b));
          run();
        });
        $(id).append(b);
      });
    };
    group("mags", [4.5, 5, 6, 7, 8].map((m) => ({ text: `M${m}+`, on: m === 4.5, run: () => { this.minMag = m; this.drawBars(); this.update(); } })), true);
    group("views", VIEWS.map(([, key]) => ({ on: false, run: () => world.flyTo(key === "intro" ? { ...SHOTS.intro, tilt: 24, dist: 45 } : SHOTS[key]) })), false);

    const city = $<HTMLSelectElement>("city");
    city.append(new Option("", ""), ...CITIES.map(([name]) => name).sort().map((name) => new Option(name, name)));
    city.addEventListener("change", () => this.goNear(city.value));
    $("peak").addEventListener("click", () => { this.stop(); this.select(this.peak); });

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
    this.pointer();
    this.relabel();
  }

  /** Puts every label in the current language. */
  relabel() {
    [...$("views").children].forEach((b, i) => (b.textContent = t()[VIEWS[i][0]]));
    $<HTMLSelectElement>("city").options[0].text = t().everywhere;
    $("play").textContent = this.playing ? t().pause : t().play;
    $("all").textContent = t().all;
    $("recent").textContent = t().last30;
    this.drawBars();
    if (!this.playing) this.update();
    this.select(this.chosen);
  }

  private goNear(name: string) {
    const c = CITIES.find(([n]) => n === name);
    this.city = name;
    this.near = c ? { lon: c[1], lat: c[2], km: RADIUS } : null;
    this.select(-1);
    this.drawBars();
    if (!this.playing) this.update();
    if (c) this.world.flyTo({ lon: c[1], lat: c[2], depth: 60, dist: 9, turn: -20, tilt: 34 });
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
    $<HTMLSelectElement>("city").value = "";
    this.goNear("");
    this.set({ kind: "year", year: toDate(s.day).getUTCFullYear() });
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
    this.world.setView({ from: this.head - 365, to: this.head, minMag: this.minMag, glow: 1, boost: 1.7, near: this.near });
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
    $("play").textContent = t().pause;
  }
  private stop() {
    if (!this.playing) return;
    this.playing = false;
    $("play").textContent = t().play;
    this.update();
  }

  private set(mode: Mode) { this.mode = mode; this.select(-1); this.update(); }

  private update() {
    const [from, to] = this.range();
    this.world.setView({ from, to, minMag: this.minMag, glow: 0, boost: this.mode.kind === "all" && this.minMag < 6 && !this.near ? 1 : 1.7, near: this.near });
    this.count(from, to);
    this.paint();
  }

  private paint() {
    const m = this.mode;
    $("all").setAttribute("aria-pressed", String(m.kind === "all"));
    $("recent").setAttribute("aria-pressed", String(m.kind === "recent"));
    $("yearText").textContent = m.kind === "all" ? t().allYears : m.kind === "recent" ? t().last30 : String(m.year);
    if (m.kind === "year") $<HTMLInputElement>("year").value = String(m.year);
    [...$("bars").children].forEach((b, i) => b.classList.toggle("on", m.kind === "all" || (m.kind === "year" && m.year === FIRST_YEAR + i)));
  }

  private count(from: number, to: number) {
    const n = countShown(this.q, from, to, this.minMag, this.near);
    const strong = document.createElement("strong");
    strong.textContent = num(n);
    $("sum").replaceChildren(strong, this.mode.kind === "recent"
      ? `${this.near ? t().recentNear(RADIUS, this.city) : t().recent} ${this.live()}`
      : this.near ? t().near(n, RADIUS, this.city) : t().shown(n));
    // While the years play, the strongest would change every moment, so it stays hidden.
    this.peak = this.near && !this.playing ? strongest(this.q, from, to, this.minMag, this.near) : -1;
    $("peak").hidden = this.peak < 0;
    if (this.peak >= 0) $("peak").textContent = t().strongest(mag1(this.q.mag[this.peak]));
  }

  private drawBars() {
    const bins = perYear(this.q, this.lastYear, this.minMag, this.near);
    const top = Math.max(1, ...bins);
    $("bars").replaceChildren(...bins.map((n) => {
      const i = document.createElement("i");
      i.style.height = `${(n / top) * 100}%`;
      return i;
    }));
    this.paint();
  }

  private chosen = -1;
  private select(i: number) {
    this.chosen = i;
    this.world.choose(i);
    $("card").hidden = i < 0;
    if (i < 0) return;
    const { mag, lon, lat, depth, day } = this.q;
    const ratio = energyVsM5(mag[i]);
    const times = ratio >= 10 ? num(Number(ratio.toPrecision(2))) : mag1(ratio);
    $("c-mag").textContent = t().magnitude(mag1(mag[i]));
    $("c-place").textContent = describePlace(lon[i], lat[i]);
    $("c-depth").textContent = `${Math.round(depth[i])} km`;
    $("c-date").textContent = formatDate(day[i]);
    $("c-energy").textContent = t().energy(times);
  }

  private pointer() {
    const canvas = $<HTMLCanvasElement>("scene");
    let down = { x: 0, y: 0 }, queued = false;
    const find = (e: PointerEvent) => this.world.pick(e.clientX, e.clientY, ...this.window(), this.minMag, this.near);
    canvas.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
    canvas.addEventListener("pointerup", (e) => {
      if (this.open && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) {
        const i = find(e);
        this.stop();
        this.select(i >= 0 && isShown(this.q, i, ...this.range(), this.minMag, this.near) ? i : -1);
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
    this.live = () => t().checking;
    try {
      const res = await fetch(LIVE, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(String(res.status));
      let last = 0;
      for (let i = 0; i < this.q.count; i++) last = Math.max(last, this.q.day[i]);
      for (const row of readFeed(await res.json(), last)) push(this.q, row);
      this.world.refreshQuakes();
      const now = new Date();
      this.live = () => t().live(now.toLocaleTimeString(LOCALE[getLang()], { hour: "2-digit", minute: "2-digit" }));
    } catch {
      this.live = () => t().saved(formatDate(this.updatedDay));
    }
    if (this.open && !this.playing) { this.drawBars(); this.update(); }
  }
}
