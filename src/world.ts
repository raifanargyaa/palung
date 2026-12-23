/** The 3D scene: relief, quakes, frame and labels. It knows nothing about the page around it. */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { AREA, CITIES, isShown, type Near, type Quakes, type Relief } from "./data";
import type { Shot } from "./shots";

const MID = { lon: 117.5, lat: -2.5 };
const KM = 1 / 111.2; // one unit is one degree, so depth is drawn at true scale
const FLOOR = 700;
const RELIEF_X = 10; // relief height is exaggerated, depth is not
const FIELD = 0x4a0f1c;

const at = (lon: number, lat: number, depth: number, out = new THREE.Vector3()) =>
  out.set(lon - MID.lon, -depth * KM, MID.lat - lat);

const beadVertex = /* glsl */ `
  attribute float mag; attribute float day;
  uniform vec4 box, near; uniform vec2 span; uniform float timeMix, minMag, glow, scale, dpr, clear, boost;
  varying vec3 tint; varying float lit;
  vec3 ramp(float km) {
    vec3 c = mix(vec3(1., .93, .76), vec3(1., .66, .33), smoothstep(0., 70., km));
    c = mix(c, vec3(1., .40, .38), smoothstep(70., 200., km));
    c = mix(c, vec3(.80, .56, 1.), smoothstep(200., 420., km));
    return mix(c, vec3(.45, .84, 1.), smoothstep(420., 620., km));
  }
  void main() {
    vec2 a = smoothstep(box.xz - .15, box.xz + .15, position.xz);
    vec2 b = 1. - smoothstep(box.yw - .15, box.yw + .15, position.xz);
    float inTime = step(span.x, day) * step(day, span.y);
    float fresh = glow * inTime * exp(-(span.y - day) / 45.);
    float show = a.x * a.y * b.x * b.y * mix(1., inTime, timeMix) * step(minMag - .001, mag);
    // near is x, z, east-west squeeze and radius in degrees; a radius of 0 turns it off
    if (near.w > 0.) show *= step(length((position.xz - near.xy) * vec2(near.z, 1.)), near.w);
    vec4 view = modelViewMatrix * vec4(position, 1.);
    vec4 clip = projectionMatrix * view;
    show *= mix(1., smoothstep(-.34, -.22, clip.x / clip.w), clear);
    float radius = .026 * pow(1.66, mag - 4.5) * boost * (1. + fresh * .5);
    gl_PointSize = show < .02 ? 0. : max(radius * 2. * scale / -view.z, 1.7 * boost * dpr) * show;
    gl_Position = show < .02 ? vec4(2., 2., 2., 1.) : clip;
    tint = mix(ramp(-position.y / ${KM.toFixed(8)}), vec3(1.), fresh * .7);
    lit = smoothstep(3., 9., gl_PointSize);
  }`;
const beadFragment = /* glsl */ `
  varying vec3 tint; varying float lit;
  void main() {
    vec2 p = gl_PointCoord * 2. - 1.;
    float r = dot(p, p);
    if (r > 1.) discard;
    float light = dot(vec3(p.x, -p.y, sqrt(1. - r)), normalize(vec3(-.45, .7, .6)));
    gl_FragColor = vec4(tint * mix(.92, .5 + .55 * max(light, 0.), lit), 1.);
  }`;

const reliefVertex = /* glsl */ `
  attribute float metres; varying float h; varying vec3 at; varying vec4 clip;
  void main() { h = metres; at = position; gl_Position = clip = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const reliefFragment = /* glsl */ `
  varying float h; varying vec3 at; varying vec4 clip; uniform float clear;
  float line(float v) { return 1. - min(abs(fract(v - .5) - .5) / fwidth(v), 1.); }
  void main() {
    vec3 n = normalize(cross(dFdx(at), dFdy(at)));
    float sun = .72 + .5 * abs(dot(n, normalize(vec3(-.6, .55, -.5))));
    float land = smoothstep(-20., 20., h);
    vec3 sea = mix(vec3(.50, .14, .20), vec3(.13, .02, .05), smoothstep(-300., -7000., h));
    vec4 c = mix(vec4(sea, .62), vec4(vec3(.95, .62, .50) * sun, .80), land);
    float contour = line(h / 1000.) * (1. - land) * .34;
    float coast = 1. - min(abs(h) / (fwidth(h) * 1.2), 1.);
    c = mix(c, vec4(1., .80, .72, 1.), max(contour, coast * .9));
    gl_FragColor = vec4(c.rgb, c.a * mix(1., smoothstep(-.42, -.18, clip.x / clip.w), clear));
  }`;

export interface View { from: number; to: number; minMag: number; glow: number; boost?: number; near?: Near | null }
export interface Picked { index: number; x: number; y: number }

export class World {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.1, 400);
  private orbit: OrbitControls;
  private beads!: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private relief!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private gap: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private ring: HTMLElement;
  private labels: { el: HTMLElement; pos: THREE.Vector3; kind: "city" | "big" | "depth"; corner?: number; w: number }[] = [];
  private quakes!: Quakes;
  private shot: Shot | null = null;
  private goal: Shot | null = null;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; look0: THREE.Vector3; look1: THREE.Vector3; t: number } | null = null;
  private offset = { x: 0, y: 0 };
  private size = { w: 1, h: 1 };
  private dirty = true;
  private last = 0;
  private free = false;
  private chosen = -1;
  readonly still = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(private canvas: HTMLCanvasElement, private labelBox: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(FIELD);
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enabled = false;
    this.orbit.enableDamping = !this.still.matches;
    this.orbit.minDistance = 3;
    this.orbit.maxDistance = 90;
    this.orbit.addEventListener("change", () => (this.dirty = true));
    this.orbit.addEventListener("start", () => (this.flight = null));
    this.gap = this.frame();
    this.ring = document.createElement("i");
    this.ring.className = "ring";
    this.ring.hidden = true;
    labelBox.append(this.ring);
    this.addLabels();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  // ---------- building ----------

  setRelief(r: Relief) {
    const pos = new Float32Array(r.cols * r.rows * 3);
    const index = new Uint32Array((r.cols - 1) * (r.rows - 1) * 6);
    for (let j = 0, k = 0, n = 0; j < r.rows; j++)
      for (let i = 0; i < r.cols; i++, k++) {
        const lon = AREA.west + (i / (r.cols - 1)) * (AREA.east - AREA.west);
        const lat = AREA.north - (j / (r.rows - 1)) * (AREA.north - AREA.south);
        pos.set([lon - MID.lon, (r.metres[k] / 1000) * KM * RELIEF_X, MID.lat - lat], k * 3);
        if (i < r.cols - 1 && j < r.rows - 1) {
          index.set([k, k + r.cols, k + 1, k + 1, k + r.cols, k + r.cols + 1], n);
          n += 6;
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("metres", new THREE.BufferAttribute(r.metres, 1));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.relief = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: reliefVertex, fragmentShader: reliefFragment, uniforms: { clear: { value: 0 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.relief.renderOrder = 0;
    this.scene.add(this.relief);
    this.dirty = true;
  }

  setQuakes(q: Quakes) {
    this.quakes = q;
    const pos = new Float32Array(q.day.length * 3);
    for (let i = 0; i < q.count; i++) pos.set([q.lon[i] - MID.lon, -q.depth[i] * KM, MID.lat - q.lat[i]], i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("mag", new THREE.BufferAttribute(q.mag, 1));
    g.setAttribute("day", new THREE.BufferAttribute(q.day, 1));
    g.setDrawRange(0, q.count);
    this.beads = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: beadVertex, fragmentShader: beadFragment,
      uniforms: {
        box: { value: new THREE.Vector4() }, span: { value: new THREE.Vector2(0, 1e6) }, timeMix: { value: 0 },
        minMag: { value: 0 }, glow: { value: 0 }, scale: { value: 1 }, dpr: { value: 1 }, clear: { value: 0 }, boost: { value: 1 }, near: { value: new THREE.Vector4(0, 0, 1, 0) },
      },
    }));
    this.beads.frustumCulled = false;
    // Transparent queue on purpose: beads draw after the see-through relief, so the ground never hides them.
    this.beads.material.transparent = true;
    this.beads.material.blending = THREE.NoBlending;
    this.beads.renderOrder = 2;
    this.scene.add(this.beads);
    this.resize();
  }

  /** Call after new records were pushed into the same arrays. */
  refreshQuakes() {
    const q = this.quakes, g = this.beads.geometry;
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    for (let i = g.drawRange.count; i < q.count; i++) pos.setXYZ(i, q.lon[i] - MID.lon, -q.depth[i] * KM, MID.lat - q.lat[i]);
    for (const name of ["position", "mag", "day"]) (g.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
    g.setDrawRange(0, q.count);
    this.dirty = true;
  }

  private lines(points: number[][], color: number, opacity: number) {
    const g = new THREE.BufferGeometry().setFromPoints(points.map(([lon, lat, d]) => at(lon, lat, d)));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    l.renderOrder = 1;
    this.scene.add(l);
    return l;
  }

  private frame() {
    const loop = (w: number, e: number, s: number, n: number, d: number) =>
      [[w, s, d], [e, s, d], [e, s, d], [e, n, d], [e, n, d], [w, n, d], [w, n, d], [w, s, d]];
    const { west, east, south, north } = AREA;
    const posts = [[west, south], [east, south], [east, north], [west, north]].flatMap(([x, y]) => [[x, y, 0], [x, y, FLOOR]]);
    this.lines([...loop(west, east, south, north, 0), ...loop(west, east, south, north, FLOOR), ...posts], 0xffb9a3, 0.5);
    this.lines([100, 200, 300, 400, 500, 600].flatMap((d) => loop(west, east, south, north, d)), 0xffb9a3, 0.13);
    const quiet = [300, 480].flatMap((d) => loop(106, 114, -9.5, -3, d));
    const gap = this.lines(quiet, 0xfff0c2, 0);
    gap.visible = false;
    return gap;
  }

  private addLabels() {
    const add = (text: string, pos: THREE.Vector3, kind: "city" | "big" | "depth", corner?: number) => {
      const el = document.createElement("span");
      el.className = kind === "depth" ? "depth" : "city";
      el.textContent = text;
      this.labelBox.append(el);
      this.labels.push({ el, pos, kind, corner, w: text.length * 7.4 + 14 });
    };
    CITIES.forEach(([name, lon, lat, big]) => add(name, at(lon, lat, -8), big ? "big" : "city"));
    this.labels.sort((a, b) => Number(b.kind === "big") - Number(a.kind === "big")); // big cities claim space first
    [[AREA.west, AREA.south], [AREA.east, AREA.south], [AREA.east, AREA.north], [AREA.west, AREA.north]].forEach(([lon, lat], c) =>
      [100, 200, 300, 400, 500, 600, 700].forEach((d) => add(`${d} km`, at(lon, lat, d), "depth", c)));
    // A second ruler beside the Java slice, where the frame itself is far off screen.
    [100, 200, 300, 400, 500, 600].forEach((d) => add(`${d} km`, at(110, -12.4, d), "depth", 9));
  }

  // ---------- control ----------

  setView(v: View) {
    const u = this.beads.material.uniforms;
    u.span.value.set(v.from, v.to);
    u.minMag.value = v.minMag;
    u.glow.value = v.glow;
    u.boost.value = v.boost ?? 1; // fewer beads on screen can afford to be bigger
    if (v.near) u.near.value.set(v.near.lon - MID.lon, MID.lat - v.near.lat, Math.cos(THREE.MathUtils.degToRad(v.near.lat)), v.near.km * KM);
    else u.near.value.set(0, 0, 1, 0);
    this.dirty = true;
  }

  /** Story mode: move towards a shot. */
  aim(shot: Shot) {
    this.goal = shot;
    if (!this.shot || this.still.matches) this.shot = shot;
  }

  /** Free mode: the visitor holds the camera. */
  explore(on: boolean) {
    this.free = on;
    this.orbit.enabled = on;
    this.flight = null;
    this.choose(-1);
    if (on) {
      // Opening #explore directly skips the story, so nothing has placed the camera yet.
      if (this.shot) {
        at(this.shot.lon, this.shot.lat, this.shot.depth, this.orbit.target);
        this.camera.position.copy(this.place(this.shot, this.orbit.target));
      }
      const u = this.beads.material.uniforms;
      u.box.value.set(-26, 26, -12, 12);
      u.timeMix.value = 1;
      u.clear.value = this.relief.material.uniforms.clear.value = 0;
      this.gap.visible = false;
      this.offset = { x: 0, y: this.size.w < 760 ? 0.09 : 0.04 };
      this.applyOffset();
    }
    this.dirty = true;
  }

  flyTo(shot: Pick<Shot, "lon" | "lat" | "depth" | "dist" | "turn" | "tilt">) {
    const look1 = at(shot.lon, shot.lat, shot.depth);
    const to = this.place(shot, look1);
    if (this.still.matches) {
      this.camera.position.copy(to);
      this.orbit.target.copy(look1);
      this.orbit.update();
      this.dirty = true;
    } else this.flight = { from: this.camera.position.clone(), to, look0: this.orbit.target.clone(), look1, t: 0 };
  }

  choose(i: number) {
    this.chosen = i;
    this.ring.hidden = true;
    this.dirty = true;
  }

  /** Nearest visible quake to a point on screen. Nearer to the camera wins when two overlap. */
  pick(x: number, y: number, from: number, to: number, minMag: number, near: Near | null = null): number {
    const q = this.quakes, p = new THREE.Vector3(), m = new THREE.Matrix4();
    m.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    const scale = this.size.h / (2 * Math.tan(THREE.MathUtils.degToRad(17.5)));
    const boost = this.beads.material.uniforms.boost.value as number;
    let best = -1, score = Infinity;
    for (let i = 0; i < q.count; i++) {
      if (!isShown(q, i, from, to, minMag, near)) continue;
      at(q.lon[i], q.lat[i], q.depth[i], p);
      const far = p.distanceTo(this.camera.position);
      p.applyMatrix4(m);
      if (p.z > 1) continue;
      const away = Math.hypot(((p.x + 1) / 2) * this.size.w - x, ((1 - p.y) / 2) * this.size.h - y);
      const reach = Math.max(9, (0.026 * boost * 1.66 ** (q.mag[i] - 4.5) * scale) / far);
      if (away > reach) continue;
      const s = away / reach + far * 0.06;
      if (s < score) { score = s; best = i; }
    }
    return best;
  }

  // ---------- frame loop ----------

  private place(s: Pick<Shot, "dist" | "turn" | "tilt">, look: THREE.Vector3) {
    const a = THREE.MathUtils.degToRad(s.turn), e = THREE.MathUtils.degToRad(s.tilt);
    const wide = Math.min(2.3, Math.max(1, 1.45 / (this.size.w / this.size.h)));
    const d = s.dist * wide;
    return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(d).add(look);
  }

  private applyOffset() {
    const { w, h } = this.size;
    this.camera.setViewOffset(w, h, -this.offset.x * w, this.offset.y * h, w, h);
  }

  private resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.size = { w, h };
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.applyOffset();
    this.camera.updateProjectionMatrix();
    if (this.beads) {
      this.beads.material.uniforms.scale.value = (h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(17.5)));
      this.beads.material.uniforms.dpr.value = dpr;
    }
    this.dirty = true;
  }

  /** Draws only when something changed, so an idle page costs nothing. */
  tick(now: number) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.free) {
      if (this.flight) {
        const f = this.flight;
        f.t = Math.min(1, f.t + dt / 1.5);
        const k = f.t * f.t * f.t * (f.t * (f.t * 6 - 15) + 10);
        this.camera.position.lerpVectors(f.from, f.to, k);
        this.orbit.target.lerpVectors(f.look0, f.look1, k);
        if (f.t === 1) this.flight = null;
        this.dirty = true;
      }
      this.orbit.update();
    } else if (this.goal && this.shot && this.beads) this.follow(dt);
    if (!this.dirty) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    this.drawLabels();
  }

  private follow(dt: number) {
    const a = this.shot!, b = this.goal!;
    const k = 1 - Math.exp(-dt * 7);
    let moved = 0;
    const step = (x: number, y: number) => { moved = Math.max(moved, Math.abs(y - x)); return x + (y - x) * k; };
    this.shot = {
      lon: step(a.lon, b.lon), lat: step(a.lat, b.lat), depth: a.depth + (b.depth - a.depth) * k,
      dist: step(a.dist, b.dist), turn: step(a.turn, b.turn), tilt: step(a.tilt, b.tilt),
      box: a.box.map((v, i) => step(v, b.box[i])) as Shot["box"], gap: step(a.gap, b.gap), time: step(a.time, b.time),
      x: step(a.x, b.x), y: step(a.y, b.y), clear: step(a.clear, b.clear),
    };
    if (moved < 0.001) this.shot = b;
    if (a === b && !this.dirty) return;
    const s = this.shot, u = this.beads.material.uniforms;
    at(s.lon, s.lat, s.depth, this.orbit.target);
    this.camera.position.copy(this.place(s, this.orbit.target));
    this.camera.lookAt(this.orbit.target);
    this.offset = { x: s.x, y: s.y };
    this.applyOffset();
    u.clear.value = this.relief.material.uniforms.clear.value = s.clear;
    u.box.value.set(s.box[0] - MID.lon, s.box[1] - MID.lon, MID.lat - s.box[3], MID.lat - s.box[2]);
    u.timeMix.value = s.time;
    this.gap.visible = s.gap > 0.02;
    this.gap.material.opacity = s.gap;
    this.dirty = true;
  }

  private drawLabels() {
    const { w, h } = this.size, p = new THREE.Vector3();
    const java = !this.free && !!this.shot && this.shot.box[1] - this.shot.box[0] < 9 && Math.abs(this.shot.lon - 110) < 1;
    const seen = (v: THREE.Vector3) => { p.copy(v).project(this.camera); return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, ok: p.z < 1 }; };
    // Depth numbers go on whichever corner of the frame is furthest right on screen.
    let corner = -1, right = -Infinity;
    for (const l of this.labels) {
      if (l.kind !== "depth" || l.corner === 9 || !l.el.textContent!.startsWith("400")) continue;
      const s = seen(l.pos);
      if (s.ok && s.x > right && s.x < w - 60 && s.y > 0 && s.y < h) { right = s.x; corner = l.corner!; }
    }
    if (java) corner = 9;
    const story = this.free ? null : this.shot;
    const left = story && story.clear > 0.5 ? w * 0.36 : 4;
    if (story && !java && story.tilt > 0) corner = -1; // the ruler only helps when looking from the side or below
    const near = this.camera.position.distanceTo(this.orbit.target) < 24;
    const flat = this.camera.position.y > 0.6;
    const taken: { x: number; y: number; w: number }[] = [];
    for (const l of this.labels) {
      const wanted = l.kind === "depth" ? l.corner === corner : !java && flat && !(story && story.tilt < 20) && (l.kind === "big" || near);
      let s = { x: 0, y: 0, ok: false };
      if (wanted) s = seen(l.pos);
      const clear = s.ok && s.x > left && s.x < w - l.w && s.y > 8 && s.y < h - 8 &&
        !taken.some((t) => Math.abs(t.y - s.y) < 19 && s.x < t.x + t.w && t.x < s.x + l.w);
      l.el.hidden = !clear;
      if (clear) {
        taken.push({ x: s.x, y: s.y, w: l.w });
        l.el.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)`;
      }
    }
    if (this.chosen >= 0) {
      const q = this.quakes, i = this.chosen, s = seen(at(q.lon[i], q.lat[i], q.depth[i]));
      this.ring.hidden = !s.ok;
      this.ring.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)`;
    }
  }
}
