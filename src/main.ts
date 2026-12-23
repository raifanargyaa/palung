import { formatDate, parseQuakes, parseRelief, type Facts } from "./data";
import { Explore } from "./explore";
import { hold, mix, progress, SHOTS } from "./shots";
import { World } from "./world";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const BASE = import.meta.env.BASE_URL + "data/";

async function load(name: string) {
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res;
}

function fillFacts(facts: Facts) {
  document.querySelectorAll<HTMLElement>("[data-fact]").forEach((el) => {
    const v = facts[el.dataset.fact as keyof Facts];
    if (typeof v === "number") el.textContent = v.toLocaleString("en-GB");
    else if (typeof v === "string") el.textContent = v;
  });
}

async function start() {
  let world: World;
  try {
    world = new World($<HTMLCanvasElement>("scene"), $("labels"));
  } catch {
    $("hint").textContent = "This browser can’t draw 3D. Turn on hardware acceleration, or try another browser.";
    return;
  }
  const [facts, relief, quakes] = await Promise.all([
    load("facts.json").then((r) => r.json() as Promise<Facts>),
    load("relief.json").then((r) => r.json()).then(parseRelief),
    load("quakes.csv").then((r) => r.text()).then((t) => parseQuakes(t, 1500)),
  ]);
  fillFacts(facts);
  world.setRelief(relief);
  world.setQuakes(quakes);

  const sections = [...document.querySelectorAll<HTMLElement>("#story section")];
  const shots = sections.map((s) => SHOTS[s.dataset.shot!]);
  const aceh = sections.findIndex((s) => s.dataset.shot === "aceh");
  const acehDays: number[] = [];
  for (let k = 0; k < quakes.count; k++)
    if (Math.abs(quakes.day[k] - facts.acehDay) <= 90 && quakes.lon[k] < 100 && quakes.lat[k] > -2) acehDays.push(quakes.day[k]);
  let centres: number[] = [];
  const measure = () => {
    // A long section holds its shot from start to end, so it counts as two stops.
    centres = sections.flatMap((s) => {
      const top = s.offsetTop, h = s.offsetHeight, half = innerHeight / 2;
      return s.classList.contains("long") ? [top + half * 1.3, top + h - half * 1.3] : [top + h / 2];
    });
    centres[0] = innerHeight / 2;
  };
  const stops = shots.flatMap((s, i) => (i === aceh ? [s, s] : [s]));

  const follow = () => {
    const p = progress(centres, scrollY + innerHeight / 2);
    const i = Math.min(stops.length - 2, Math.floor(p));
    const phone = innerWidth <= 760;
    const shot = mix(stops[i], stops[i + 1], hold(p - i));
    // On a phone the text sits below the scene, so the scene moves up instead of sideways.
    // It also moves closer, because a narrow screen would otherwise show the slices far too small.
    const near = (0.6 + 0.4 * shot.clear) * (0.7 + 0.3 * Math.min(1, (shot.box[1] - shot.box[0] - 8) / 40));
    world.aim(phone ? { ...shot, dist: shot.dist * near, x: 0, y: 0.17 - (1 - shot.clear) * 0.07, clear: 0 } : shot);
    document.body.classList.toggle("past", scrollY > innerHeight * 0.6);

    const run = Math.min(1, Math.max(0, p - aceh)); // 0 to 1 while the Aceh section scrolls by
    const from = facts.acehDay - 90, to = from + run * 180;
    world.setView({ from, to, minMag: 0, glow: 1 });
    if (Math.abs(p - aceh - 0.5) > 1) return;
    $("clock").textContent = formatDate(to);
    const n = acehDays.filter((d) => d <= to).length;
    $("tally").textContent = `${n.toLocaleString("en-GB")} quakes so far`;
  };

  let back = 0;
  const close = () => {
    if (!explore.open) return;
    explore.end();
    document.body.classList.remove("exploring");
    $("panel").hidden = true;
    $("open").textContent = "Explore";
    scrollTo({ top: back, behavior: "instant" });
    if (location.hash === "#explore") history.replaceState(null, "", location.pathname + location.search);
    follow();
  };
  const explore = new Explore(world, quakes, facts.updated, close);
  const open = () => {
    if (explore.open) return;
    back = scrollY;
    document.body.classList.add("exploring");
    $("panel").hidden = false;
    $("open").textContent = "Back to the story";
    explore.start();
  };
  $("open").addEventListener("click", () => (explore.open ? close() : open()));
  $("open2").addEventListener("click", open);
  $("home").addEventListener("click", (e) => { e.preventDefault(); close(); scrollTo({ top: 0 }); });

  $("strongest").append(...facts.strongest.map((s) => {
    const li = document.createElement("li"), b = document.createElement("button");
    b.type = "button";
    const cells = [["b", s.mag.toFixed(1)], ["span", s.place.replace(/^\d{4} /, "")], ["span", s.date]].map(([tag, text]) => {
      const el = document.createElement(tag);
      el.textContent = text;
      return el;
    });
    b.append(...cells);
    b.addEventListener("click", () => { open(); explore.show(s); });
    li.append(b);
    return li;
  }));

  addEventListener("scroll", () => { if (!explore.open) follow(); }, { passive: true });
  new ResizeObserver(() => { measure(); if (!explore.open) follow(); }).observe($("story"));
  addEventListener("resize", () => { measure(); if (!explore.open) follow(); });
  measure();
  follow();
  $("hint").textContent = "Scroll to go under";
  if (location.hash === "#explore") open();

  const frame = (now: number) => {
    if (explore.open) explore.tick(now);
    world.tick(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  if (import.meta.env.DEV) Object.assign(window, { palung: { world, explore, quakes } });
}

start().catch((e) => {
  console.error(e);
  $("hint").textContent = "The earthquake data didn’t load. Check your connection and reload the page.";
});
