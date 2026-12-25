/* Le graveur : une vue de la ville devient une eau-forte, à la façon des Vues de
   Rome de Piranèse. Ce n'est pas un filtre posé sur une image : chaque trait est
   tracé, avec un début, une fin, une pression et un tremblé.

   1. relever() : la carte graphique dit, pour chaque point de la vue, la distance,
      l'orientation, l'encre propre, la matière et l'ombre portée.
   2. valeurs() : on en tire une seule carte de gris, celle d'un graveur : soleil
      rasant, creux noirs, premier plan sombre, lointains pâles, murs patinés, nuages.
   3. graver() : d'abord les arêtes (corniches, fenêtres, pierres), puis cinq
      passes de hachures. Chaque passe ne travaille que dans les gris plus sombres
      que son seuil, avec son angle à elle, couché dans le plan du mur : les traits
      fuient avec la perspective. Un trait s'arrête au bord d'un volume, ou quand
      il touche son voisin ; le suivant repart à côté.
   Tout passe enfin par une même déformation lente (`bend`) : aucune droite. */
import { BAYER4 } from './trame.js?v=1.1.0';
import { climat, brume, flaques, tomber } from './meteo.js?v=1.1.0';
import { makeRue } from './rue.js?v=1.1.0';
import { passant, contours, numero } from './passants.js?v=1.1.0';

const FAR = 9000, TAU = Math.PI * 2;

// ─── Le hasard, lisse ───
function h2(x, y, s) { let t = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177)) | 0; t = Math.imul(t ^ (t >>> 13), 1274126177); t ^= t >>> 16; return (t >>> 0) / 4294967296; }
export function noise(x, y, s = 0) {
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  return (h2(i, j, s) * (1 - u) + h2(i + 1, j, s) * u) * (1 - v) + (h2(i, j + 1, s) * (1 - u) + h2(i + 1, j + 1, s) * u) * v;
}
const fbm = (x, y, s) => noise(x, y, s) * 0.55 + noise(x * 2.1, y * 2.1, s + 1) * 0.28 + noise(x * 4.3, y * 4.3, s + 2) * 0.17;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// ─── Les shaders ───
const VS = `
attribute vec2 aM; varying vec3 vP; varying vec3 vN; varying vec2 vM;
void main() { vP = position; vN = normal; vM = vec2(aM.x / 100.0, aM.y); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const FS = `
precision highp float;
uniform int uMode; uniform vec3 uEye; uniform mat4 uSunM; uniform sampler2D uShadow; uniform vec3 uSun; uniform float uNight; uniform float uTexel; uniform vec4 uLamp[24]; uniform float uIn; uniform float uCov; uniform float uLoin; uniform float uSnow;
varying vec3 vP; varying vec3 vN; varying vec2 vM;
vec3 pack(float d) { d = clamp(d, 0.0, 0.999999); vec3 e = fract(d * vec3(1.0, 255.0, 65025.0)); e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0); return e; }
float unpack(vec3 c) { return dot(c, vec3(1.0, 1.0 / 255.0, 1.0 / 65025.0)); }
float shade() {
  vec4 q = uSunM * vec4(vP + vN * 1.1, 1.0); vec3 s = q.xyz * 0.5 + 0.5;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) return 0.0;
  float k = 0.0;
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) k += s.z - 0.0004 > unpack(texture2D(uShadow, s.xy + vec2(float(a), float(b)) * uTexel).rgb) ? 1.0 : 0.0;
  return k / 9.0;
}
float lampAt(vec3 n) { float k = 0.0; for (int i = 0; i < 24; i++) if (uLamp[i].w > 0.0) { vec3 d = uLamp[i].xyz - vP; float t = clamp(1.0 - length(d) / uLamp[i].w, 0.0, 1.0); k += t * t * (0.4 + 0.6 * max(dot(n, normalize(d)), 0.0)); } return min(k, 1.0); }
void main() {
  float dist = length(vP - uEye);
  if (uMode == 0) { gl_FragColor = vec4(pack(dist / ${FAR}.0), vM.y / 16.0); return; }
  if (uMode == 1) { gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, vM.x * 0.5); return; }
  if (uMode == 4) { gl_FragColor = vec4(pack(gl_FragCoord.z), 1.0); return; }
  float sh = shade(), lp = uNight > 0.5 || uIn > 0.5 ? lampAt(vN) : 0.0;
  if (uMode == 2) { gl_FragColor = vec4(sh, lp, 0.0, 1.0); return; }
  // l'esquisse, pendant qu'on se déplace
  float ink = vM.x > 1.0 ? (uNight > 0.5 ? 0.0 : 0.86) : vM.x, lit = mix(max(dot(vN, uSun), 0.0) * (1.0 - sh), 0.25 + 0.2 * vN.y, uCov);
  bool dehors = uIn < 0.5 || dist > 1400.0; if (dehors && vN.y > 0.5 && vM.y != 5.0) ink *= 1.0 - uSnow;
  float d = 1.0 - (0.42 + 0.72 * lit) * (1.0 - ink);
  if (uNight > 0.5) d = vM.x > 1.0 ? 0.0 : clamp(0.62 + d * 0.35 - lp * 0.75, 0.0, 1.0);
  if (uIn > 0.5 && vP.y > -1.0 && dist < 1400.0) d = 1.0 - (0.2 + 0.75 * lp + 0.5 * lit) * (1.0 - min(ink, 0.9));
  d *= mix(1.0, 0.35, smoothstep(600.0, 4200.0, dist));
  if (uLoin > 0.0 && dehors) d = mix(d, uNight > 0.5 ? 0.8 : 0.04, 1.0 - exp(-pow(dist / uLoin, 1.6)));
  float k = floor(clamp(d, 0.0, 1.0) * 7.0 + 0.5) / 7.0 * 0.82;            // un lavis en quelques gris, pour cadrer
  gl_FragColor = vec4(mix(vec3(0.965, 0.955, 0.925), vec3(0.09, 0.085, 0.08), k), 1.0);
}`;

export function makeGraveur(THREE, ville, canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
  renderer.autoClear = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 4 / 3, 2, 60000);
  const SH = Math.min(4096, renderer.capabilities.maxTextureSize);
  const rt = (w, h, f = THREE.NearestFilter) => new THREE.WebGLRenderTarget(w, h, { minFilter: f, magFilter: f, generateMipmaps: false });
  const shadowRT = rt(SH, SH), sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 9000);
  const U = { uMode: { value: 3 }, uEye: { value: new THREE.Vector3() }, uSunM: { value: new THREE.Matrix4() }, uShadow: { value: shadowRT.texture }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uNight: { value: 0 }, uTexel: { value: 1 / SH }, uIn: { value: 0 }, uCov: { value: 0 }, uLoin: { value: 0 }, uSnow: { value: 0 }, uLamp: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS, side: THREE.DoubleSide });
  for (const t of ville.tiles) { scene.add(new THREE.Mesh(t.base, mat)); if (t.simple) scene.add(t.mesh = new THREE.Mesh(t.simple, mat)); }

  // les maisons proches passent en relief ; les plus anciennes rendent leur mémoire
  const NEAR = 760; let turn = 0;
  function detail(pos, budget) {
    let left = 0; turn++; const t0 = performance.now(), want = ville.tiles.filter(t => t.mesh).map(t => ({ t, d: Math.hypot(t.x - pos[0], t.z - pos[2]) + Math.max(0, pos[1] - 100) * 0.6 })).sort((a, b) => a.d - b.d);
    for (const { t, d } of want) {
      if (d < NEAR) { t.used = turn; if (!t.fineGeo) { if (performance.now() - t0 > budget) { left++; continue; } t.fineGeo = t.carve(); changed = true; } }
      const on = !!t.fineGeo && d < NEAR * 1.25; if (on !== t.detailed) { t.detailed = on; t.mesh.geometry = on ? t.fineGeo : t.simple; changed = true; }
      if (t.fineGeo && !on && turn - t.used > 40) { t.fineGeo.dispose(); t.fineGeo = null; }
    }
    return left;
  }
  // la rue : les objets proches, puis les passants, qui regardent toujours le papier en face
  const models = new Map(); let changed = false, rue = null, rueKey = '', thingMesh = null, folkMesh = null, folkKey = '', crowd = [], shown = [];
  // une pièce remplace les cases où elle se trouve ; null : on est dehors
  let room = null, roomMesh = null;
  function entrer(p) {
    const old = [...ville.vides]; ville.vides.clear(); for (const c of p?.cells || []) ville.vides.add(c);
    for (const t of ville.tiles) if (t.houses.some(e => ville.vides.has(e.cell) || old.includes(e.cell))) { if (t.fineGeo) { t.fineGeo.dispose(); t.fineGeo = null; } t.detailed = false; t.mesh.geometry = t.simple; }
    if (roomMesh) { scene.remove(roomMesh); roomMesh.geometry.dispose(); roomMesh = null; } room = p; if (p) roomMesh = swap(null, ville.build(out => { for (const i of p.items) i.emit(out); })); shadowKey = folkKey = '';
  }
  const foule = v => [...rue.folk.filter(p => p.rank < v.folk && !v.gone.includes(p.sd)), ...(room ? room.folk.filter(p => p.rank < v.folk && !v.gone.includes(p.sd)) : []), ...v.cast.filter(p => !p.lieu || p.lieu === room?.id).map(p => ({ ...p, cast: true }))];
  const swap = (old, g) => { if (old) { scene.remove(old); old.geometry.dispose(); } const m = new THREE.Mesh(g, mat); m.frustumCulled = false; scene.add(m); return m; };
  function street(v) {
    if (!rue || rue.seed !== v.seed) { rue = makeRue(ville, v.seed); rue.seed = v.seed; rueKey = folkKey = ''; }
    const k = [v.seed, v.things, v.night, Math.round(v.pos[0] / 250), Math.round(v.pos[2] / 250)].join();
    if (k !== rueKey) { rueKey = k; shown = rue.things.filter(t => t.rank < v.things && !(t.day && v.night) && Math.hypot(t.x - v.pos[0], t.z - v.pos[2]) < 2600); thingMesh = swap(thingMesh, ville.build(out => { for (const t of shown) t.emit(out); })); changed = true; }
    // les passants : des modèles posés dans la ville ; plus fins de près, repris d'un cadre à l'autre
    const near = p => Math.hypot(p.x - v.pos[0], p.z - v.pos[2]), level = d => (d < 190 ? 3 : d < 520 ? 2 : 1), list = foule(v).map(p => ({ p, d: near(p) })).filter(o => o.d < 2200 && (o.d > 9 || Math.abs((o.p.y || 0) + 25 - v.pos[1]) > 45)).sort((a, b) => a.d - b.d).slice(0, 220), f = [v.seed, v.night, ...list.map(o => o.p.sd * 4 + level(o.d)), ...foule(v).filter(p => p.cast).map(p => [p.sd, p.x, p.z, p.a, p.pose].join(':')), room?.id].sort().join();
    if (f !== folkKey) {
      folkKey = f; crowd = list.map(({ p, d }) => {
        const L = level(d), po = typeof p.pose === 'number' ? p.pose : p.pose ? numero(p.pose) : -1, id = p.sd + ':' + L + ':' + v.night + ':' + po, h = p.y || 0; let m = models.get(id); if (!m) models.set(id, m = passant(p.sd, v.night, L, po)); else { models.delete(id); models.set(id, m); }
        const c = Math.cos(p.a), q = Math.sin(p.a), z = m.size; return { ...p, d, s: m, turn: n => [n[0] * c + n[2] * q, n[1], -n[0] * q + n[2] * c], at: w => [p.x + (w[0] * c + w[2] * q) * z, h + w[1] * z, p.z + (-w[0] * q + w[2] * c) * z], back: w => { const x = (w[0] - p.x) / z, y = (w[2] - p.z) / z; return [x * c - y * q, (w[1] - h) / z, x * q + y * c]; } };
      });
      while (models.size > 420) models.delete(models.keys().next().value);
      folkMesh = swap(folkMesh, ville.build(out => { for (const p of crowd) {
        for (const g of p.s.surfs) { const Q = g.P.map(l => l.map(p.at)), M = g.N.map(l => l.map(p.turn)), V = (i, k) => out.vert(Q[i][k], M[i][k], Array.isArray(g.ink) ? g.ink[i][k] : g.ink, g.kind); for (let i = 0; i < g.m - 1; i++) for (let k = 0; k < (g.wrap ? g.n : g.n - 1); k++) { const l = (k + 1) % g.n; V(i, k); V(i, l); V(i + 1, l); V(i, k); V(i + 1, l); V(i + 1, k); } }
        for (const g of p.s.flats) { const q = g.p.map(p.at), o = p.at(g.o), c = [0, 1, 2].map(k => (q[0][k] + q[2][k]) / 2 - o[k]); out.tri(q[0], q[1], q[2], c, g.ink, g.kind); out.tri(q[0], q[2], q[3], c, g.ink, g.kind); }
      } })); changed = true;
    } else for (const p of crowd) p.d = near(p);
  }
  let shadowKey = '';
  function prepare(v, budget = 5) {
    changed = false; detail(v.pos, budget); street(v);
    camera.position.set(...v.pos);
    const cp = Math.cos(v.pitch), dir = new THREE.Vector3(Math.sin(v.yaw) * cp, Math.sin(v.pitch), -Math.cos(v.yaw) * cp);
    camera.up.set(0, 1, 0); camera.lookAt(camera.position.clone().add(dir));
    camera.aspect = v.ratio; camera.fov = v.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    U.uEye.value.copy(camera.position); U.uNight.value = v.night ? 1 : 0;
    const el = v.sunH * Math.PI / 180, az = v.sunA * Math.PI / 180;
    U.uSun.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    // l'ombre : une carte centrée devant la caméra
    const R = 1300, c = camera.position.clone().addScaledVector(new THREE.Vector3(dir.x, 0, dir.z).normalize(), R * 0.72); c.y = 100; c.x = Math.round(c.x / 60) * 60; c.z = Math.round(c.z / 60) * 60;
    const key = [c.x, c.z, v.sunA, v.sunH].join();
    if (key !== shadowKey || changed) {
      shadowKey = key;
      Object.assign(sunCam, { left: -R, right: R, top: R, bottom: -R, near: 1400, far: 4600 });
      sunCam.position.copy(c).addScaledVector(U.uSun.value, 3000); sunCam.lookAt(c); sunCam.updateProjectionMatrix(); sunCam.updateMatrixWorld();
      U.uSunM.value.multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse);
      U.uShadow.value = null; pass(4, shadowRT, sunCam, 0xffffff); U.uShadow.value = shadowRT.texture;
    }
    U.uIn.value = room ? 1 : 0; const cl = climat(v); U.uCov.value = cl.couv; U.uLoin.value = cl.loin; U.uSnow.value = cl.t === 'neige' ? 0.5 + 0.5 * cl.f : 0;
    if (room) { const q = [...(v.night ? room.candles : room.lights)].sort((a, b) => Math.hypot(a[0] - c.x, a[2] - c.z) - Math.hypot(b[0] - c.x, b[2] - c.z)); U.uLamp.value.forEach((u, k) => (q[k] ? u.set(...q[k]) : u.set(0, 0, 0, 0))); }
    else if (v.night) {
      const near = ville.lamps.map(l => [l[0], l[1], (l[0] - c.x) ** 2 + (l[1] - c.z) ** 2 + 0.4 * ((l[0] - v.pos[0]) ** 2 + (l[1] - v.pos[2]) ** 2)]).sort((a, b) => a[2] - b[2]);
      U.uLamp.value.forEach((u, k) => (near[k] ? u.set(near[k][0], 58, near[k][1], 250) : u.set(0, 0, 0, 0)));
    }
  }
  function pass(mode, target, cam, bg) {
    U.uMode.value = mode; renderer.setRenderTarget(target); renderer.setClearColor(bg, target ? (mode === 4 ? 1 : 0) : 1); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null);
  }
  function esquisse(v, w, h) { renderer.setPixelRatio(1); if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false); prepare(v); pass(3, null, camera, v.night ? 0x2b2a28 : 0xf6f4ec); }

  // ─── 1. Le relevé ───
  function relever(v, w, h) {
    prepare(v, 1e9);
    const t = rt(w, h), buf = [0, 1, 2].map(m => { pass(m, t, camera, 0); const b = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(t, 0, 0, w, h, b); return b; });
    t.dispose();
    const N = w * h, D = new Float32Array(N), K = new Uint8Array(N), nx = new Float32Array(N), ny = new Float32Array(N), nz = new Float32Array(N), ink = new Float32Array(N), sh = new Float32Array(N), lp = new Float32Array(N);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, o = ((h - 1 - y) * w + x) * 4, a = buf[0], b = buf[1], c = buf[2];
      K[i] = Math.round(a[o + 3] / 255 * 16);
      D[i] = K[i] ? (a[o] / 255 + a[o + 1] / 65025 + a[o + 2] / 16581375) * FAR : 1e6;
      nx[i] = b[o] / 127.5 - 1; ny[i] = b[o + 1] / 127.5 - 1; nz[i] = b[o + 2] / 127.5 - 1; ink[i] = b[o + 3] / 127.5; sh[i] = c[o] / 255; lp[i] = c[o + 1] / 255;
    }
    const e = camera.matrixWorld.elements, ty = Math.tan(v.fov * Math.PI / 360);
    return { w, h, D, K, nx, ny, nz, ink, sh, lp, R: [e[0], e[1], e[2]], Up: [e[4], e[5], e[6]], Fw: [-e[8], -e[9], -e[10]], E: v.pos, tx: ty * v.ratio, ty, sun: U.uSun.value.toArray() };
  }

  // ─── 2. Les valeurs ───
  function valeurs(b, v) {
    const { w, h, D, K, nx, ny, nz, ink, sh, lp, R, Up, Fw, E, sun } = b, T = new Float32Array(w * h), cl = climat(v), neige = cl.t === 'neige' ? 0.45 + 0.55 * cl.f : 0; b.dedans = new Uint8Array(w * h);
    const ray = (x, y, o) => { const a = (2 * (x + 0.5) / w - 1) * b.tx, c = (1 - 2 * (y + 0.5) / h) * b.ty, l = 1 / Math.hypot(a, c, 1); o[0] = (Fw[0] + R[0] * a + Up[0] * c) * l; o[1] = (Fw[1] + R[1] * a + Up[1] * c) * l; o[2] = (Fw[2] + R[2] * a + Up[2] * c) * l; };
    // les creux : ce qui, tout autour, dépasse devant le plan du mur (calculé au quart)
    const q = 3, aw = Math.ceil(w / q), ah = Math.ceil(h / q), A = new Float32Array(aw * ah), r0 = [0, 0, 0], r1 = [0, 0, 0], RAD = 46;
    for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) {
      const X = Math.min(w - 1, x * q), Y = Math.min(h - 1, y * q), i = Y * w + X; if (!K[i] || D[i] > 5000) continue;
      ray(X, Y, r0); const px = r0[0] * D[i], py = r0[1] * D[i], pz = r0[2] * D[i], rp = Math.min(w * 0.12, RAD / D[i] * h / (2 * b.ty)), a0 = h2(x, y, 5) * TAU;
      if (rp < 1.5) continue;
      let k = 0;
      for (let s = 0; s < 14; s++) {
        const a = a0 + s * 2.4, rr = rp * Math.sqrt((s + 0.5) / 14), xx = Math.round(X + Math.cos(a) * rr), yy = Math.round(Y + Math.sin(a) * rr);
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx; if (!K[j]) continue;
        ray(xx, yy, r1); const dx = r1[0] * D[j] - px, dy = r1[1] * D[j] - py, dz = r1[2] * D[j] - pz, l = Math.hypot(dx, dy, dz);
        if (l > RAD * 2 || l < 0.5) continue;
        k += Math.max(0, (dx * nx[i] + dy * ny[i] + dz * nz[i]) / l - 0.08) * (1 - l / (RAD * 2));
      }
      // … et les petits creux (embrasures, moulures), qui ne comptent que de près
      if (D[i] < 900) { const r2 = Math.min(w * 0.04, 11 / D[i] * h / (2 * b.ty)); if (r2 > 1.2) { let f = 0; for (let s = 0; s < 10; s++) { const a = a0 + s * 2.4, rr = r2 * Math.sqrt((s + 0.6) / 10), xx = Math.round(X + Math.cos(a) * rr), yy = Math.round(Y + Math.sin(a) * rr); if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx; if (!K[j]) continue; ray(xx, yy, r1); const dx = r1[0] * D[j] - px, dy = r1[1] * D[j] - py, dz = r1[2] * D[j] - pz, l = Math.hypot(dx, dy, dz); if (l > 22 || l < 0.3) continue; f += Math.max(0, (dx * nx[i] + dy * ny[i] + dz * nz[i]) / l - 0.1); } k += f / 10 * 14 * 0.55 * (1 - smooth(450, 900, D[i])); } }
      A[y * aw + x] = k / 14;
    }
    const ao = (x, y) => { let s = 0, n = 0; const X = (x / q) | 0, Y = (y / q) | 0; for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) { const xx = X + a, yy = Y + c; if (xx >= 0 && yy >= 0 && xx < aw && yy < ah) { s += A[yy * aw + xx]; n++; } } return s / n; };
    const night = v.night, gain = 0.72 + v.dark * 0.56;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; ray(x, y, r0);
      if (!K[i]) {                                                       // le ciel : de longues nuées, claires d'un côté
        const az = Math.atan2(r0[0], -r0[2]), el = Math.asin(r0[1]), c = fbm(az * 3.2 + 7, el * 7 + az * 0.7, 40), c2 = fbm(az * 3.2 + 7.25, el * 7 - 0.35 + az * 0.7, 40);
        const body = smooth(0.46, 0.66, c);
        let t = body * (0.24 + clamp((c2 - c) * 3.2 + 0.12, 0, 0.42)) + (1 - body) * 0.2 * smooth(0.15, 0.9, el);
        t *= smooth(-0.02, 0.22, el);
        // couvert : la nuée se ferme, plus lourde en haut ; le brouillard, lui, blanchit tout
        if (cl.couv) t = cl.t === 'brouillard' ? t * 0.3 * (1 - cl.f) : t * (1 - cl.couv * 0.6) + cl.ciel * (0.55 + 0.45 * smooth(-0.05, 0.6, el)) + (c - 0.5) * 0.5 * cl.couv;
        if (night) t = 0.52 + 0.3 * smooth(0, 0.7, el) - body * 0.22 * (1 - cl.couv); if (night && cl.t === 'brouillard') t += (0.3 + 0.12 * smooth(0, 0.8, el) - t) * (0.6 + 0.4 * cl.f);
        T[i] = clamp(t * (night ? 1 : gain * 1.05)); continue;
      }
      const d = D[i], X = E[0] + r0[0] * d, Y = E[1] + r0[1] * d, Z = E[2] + r0[2] * d, k = K[i], wall = k === 1 || k === 2 || k === 6;
      const lampLit = ink[i] > 1.2, dedans = room && room.large(X, Y, Z), pose = neige && !dedans && k !== 5 ? smooth(0.35, 0.75, ny[i]) * smooth(0.28 - 0.3 * neige, 0.5 - 0.3 * neige, fbm(X * 0.03, Z * 0.03, 63)) * neige : 0, a = (lampLit ? (ink[i] < 1.75 ? 0.15 : 0.86) : ink[i]) * (1 - pose), soleil = Math.max(0, nx[i] * sun[0] + ny[i] * sun[1] + nz[i] * sun[2]) * (1 - sh[i]), lit = soleil + (Math.min(0.4, 0.16 + 0.16 * ny[i]) - soleil) * cl.couv; if (dedans) b.dedans[i] = 1;
      const occ = Math.min(1, ao(x, y) * 3.4), along = wall ? X * nz[i] - Z * nx[i] : X;
      // la patine : de grandes taches, et des coulures qui descendent des corniches
      let pat = (fbm(along * 0.016, (wall ? Y : Z) * 0.013, 11) - 0.5) * 0.36;
      if (wall) pat += Math.max(0, noise(along * 0.12, Y * 0.008, 21) - 0.62) * 0.55;
      let t;
      if (dedans && !(k > 7)) {                                            // au-dedans : le jour des fenêtres, ou la flamme des bougies
        const li = clamp((night ? 0.12 : room.amb || 0.31) + (room.gain || (night ? 0.72 : 1)) * 1.05 * lp[i] + (night ? 0 : 0.95 * Math.sqrt(lit)) + 0.06 * ny[i] - occ * 0.26);
        t = 1 - li * (1 - Math.min(a, 0.93)) + pat * 0.55;
      } else if (dedans) { const a2 = a; t = 1 - (1 - a2) * clamp((night ? 0.17 : (room.amb || 0.31) + 0.04) + (room.gain || (night ? 0.8 : 1)) * 1.15 * lp[i] + (night ? 0 : 0.7 * Math.sqrt(lit)) + 0.08 * ny[i] - occ * 0.26); }
      else if (k > 7) {                                                       // un passant : le jour et l'ombre plus tranchés, pour le modelé
        const by = 0.5 - 0.5 * (nx[i] * sun[0] + nz[i] * sun[2]) / Math.hypot(sun[0], sun[2]), a2 = a + (0.72 - a) * smooth(320, 1300, d) * (k === 9 ? 0.4 : 1);
        if (!night) t = 1 - (1 - a2) * clamp(0.36 + 0.86 * Math.pow(lit, 0.75) + 0.16 * by + 0.08 * ny[i] - occ * 0.34);
        else t = 0.93 - lp[i] * (1.12 - a2 * 0.75) - 0.12 * by * (1 - a2) + occ * 0.1 - (k === 9 ? 0.2 : 0);
      } else if (!night) {
        // dans l'ombre, la rue renvoie un peu de jour : chaque plan garde sa valeur, surtout de près
        const close = 1 - smooth(350, 1000, d), bounce = 0.5 - 0.5 * (nx[i] * sun[0] + nz[i] * sun[2]) / Math.hypot(sun[0], sun[2]) + 0.35 * ny[i];
        const amb = (k === 4 || k === 3 ? 0.6 : 0.5) + (wall ? close * (0.06 + 0.2 * bounce) : 0), li = Math.min(1.08, (amb + 0.68 * Math.sqrt(lit)) * (1 - (0.72 - 0.17 * (wall ? 1 - smooth(350, 1000, d) : 0)) * occ));
        t = 1 - li * (1 - a) + pat * (k === 5 ? 0.5 : 1);
        if (lit < 0.02) t += 0.05; else if (k === 1) t += 0.05;                                       // l'ombre franche
        if (k === 5) t += (noise(X * 0.012, Z * 0.05, 31) - 0.5) * 0.3;
        if (k === 4) t += (noise(X * 0.02, Z * 0.02, 32) - 0.42) * 0.3 * (1 - occ);
      } else {
        t = lampLit ? 0 : 0.8 + a * 0.2 + pat * 0.6 + occ * 0.2 - lp[i] * (0.98 - a * 0.55);
        if (k === 3 && a < 0.1) t -= 0.42; if (k === 4) t -= 0.2;
      }
      if (pose) t -= pose * (night ? 0.3 : 0.2);                             // la neige posée : le papier nu
      const fog = smooth(500, 4600, d), front = dedans ? 0 : (1 - smooth(60, 420, d)) * (wall ? 0.03 : 0.12);
      t = (t * gain + front * (1 - lit * 0.7)) * (1 - 0.72 * fog);
      if (cl.loin && !dedans) { const m = brume(cl, d); t += ((night ? (cl.t === 'brouillard' ? 0.3 : 0.58) : cl.ciel * 0.45) - t) * m; }
      if (k > 7) t = t < 0.45 ? t : 0.45 + (t - 0.45) * 0.62;
      T[i] = clamp(t < 0.62 ? t : 0.62 + (t - 0.62) * (k === 2 ? 0.95 : 0.6)); if (k === 5 || k === 4) T[i] = Math.min(T[i], 0.36 + 0.2 * smooth(0.55, 0.95, t));      // les noirs restent transparents : on y voit encore les tailles
    }
    // les bords de la planche : un cadre d'ombre au premier plan, comme chez lui
    if (!night && !room) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!K[i]) continue; const cx = Math.abs(2 * x / w - 1), cy = y / h; T[i] = clamp(T[i] + (smooth(0.62, 1.15, cx) * 0.13 + smooth(0.7, 1.1, cy) * 0.2) * smooth(1800, 200, D[i])); }
    if (cl.t === 'pluie') flaques(b, T, cl, noise, ray);
    if (night && cl.loin && !room) halos(b, T, cl);
    // la réserve : un filet de papier autour de ce qui est nettement devant (une charrette, un passant)
    const m = Math.max(1, Math.round(w / 850)), R8 = [[-m, 0], [m, 0], [0, -m], [0, m], [-m, -m], [m, -m], [-m, m], [m, m]], cp = T.slice();
    for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) { const i = y * w + x; if (cp[i] < 0.1) continue; for (const [a, c] of R8) { const j = i + c * w + a; if (K[j] > 7 && D[i] > D[j] + 3.2 + D[j] * 0.006) { T[i] = 0; break; } if (D[j] < 1100 && D[i] - D[j] > 14 + D[j] * 0.05) { T[i] = cp[i] * 0.3; break; } } }
    arris(b, cp, T, ray, m);
    return T;
  }

  // la nuit, l'air chargé s'éclaire autour des réverbères
  function halos(b, T, cl) {
    const { w, h, D, R, Up, Fw, E } = b;
    for (const l of ville.lamps) {
      const x = l[0] - E[0], y = 58 - E[1], z = l[1] - E[2], f = x * Fw[0] + y * Fw[1] + z * Fw[2], d = Math.hypot(x, y, z); if (f < 20 || d > 2200) continue;
      const cx = ((x * R[0] + y * R[1] + z * R[2]) / f / b.tx + 1) / 2 * w, cy = (1 - (x * Up[0] + y * Up[1] + z * Up[2]) / f / b.ty) / 2 * h, r = (60 + 50 * cl.f) * h / (2 * b.ty) / f, g = 0.62 * (1 - brume(cl, d) * 0.7);
      for (let Y = Math.max(0, Math.floor(cy - r)); Y < Math.min(h, cy + r); Y++) for (let X = Math.max(0, Math.floor(cx - r)); X < Math.min(w, cx + r); X++) { const q = 1 - Math.hypot(X - cx, Y - cy) / r, i = Y * w + X; if (q > 0 && D[i] > d - 30) T[i] = Math.max(0, T[i] - g * q * q); }
    }
  }

  /* Le filet de lumière sur les arêtes : un point du mur juste derrière une saillie
     (moulure, volet, chambranle) reste presque blanc. C'est lui qui détache les volumes. */
  function arris(b, cp, T, ray, m) {
    const { w, h, D, K, nx, ny, nz } = b, A = [0, 0, 0], B = [0, 0, 0], N = [[m, 0], [-m, 0], [0, m], [0, -m]];
    for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) {
      const i = y * w + x, d = D[i]; if (d > 800 || cp[i] < 0.3 || !(K[i] === 1 || K[i] === 2 || K[i] === 6 || K[i] > 7)) continue;
      ray(x, y, A);
      for (const [a, c] of N) { const j = i + c * w + a; if (!K[j]) continue; if (Math.abs(D[j] - d) < 0.5) continue; ray(x + a, y + c, B); const o = (B[0] * D[j] - A[0] * d) * nx[i] + (B[1] * D[j] - A[1] * d) * ny[i] + (B[2] * D[j] - A[2] * d) * nz[i]; if (o > 0.7 + d * 0.0022) { T[i] = Math.min(T[i], cp[i] * (0.3 + 0.5 * smooth(400, 800, d))); break; } }
    }
  }

  /* ─── 3. La gravure ───
     Un générateur : il rend la main régulièrement pour que la planche se dessine
     sous les yeux et qu'un mouvement puisse l'interrompre. */
  function* graver(v, ctx, W, H, dpi) {
    const mm = dpi / 25.4, gs = Math.min(1, 1500 / Math.max(W, H)), gw = Math.round(W * gs), gh = Math.round(H * gs);
    const b = relever(v, gw, gh); yield 0.02;
    const T = valeurs(b, v); yield 0.06;
    const { D, K, nx, ny, nz, R, Up, Fw, E } = b, tr = v.tremble, fine = v.fine, cl = climat(v), neige = cl.t === 'neige' ? cl.f : -1;
    const kx = W / 2 / b.tx, ky = H / 2 / b.ty;                           // focale en pixels
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#000';

    if (v.trame) {                                                       // la trame de Fusain, sous les hachures
      const im = ctx.getImageData(0, 0, W, H), p = im.data, c = Math.max(1, Math.round(mm * 0.085));
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const t = T[Math.min(gh - 1, (y * gs) | 0) * gw + Math.min(gw - 1, (x * gs) | 0)], n = t > 0.68 ? 8 : t > 0.42 ? 4 : t > 0.24 ? 2 : 0;   // trois valeurs
        if (BAYER4[((y / c) | 0) & 3][((x / c) | 0) & 3] < n) { const o = (y * W + x) * 4; p[o] = p[o + 1] = p[o + 2] = 0; }
      }
      ctx.putImageData(im, 0, 0); yield 0.08;
    }

    // la main : une déformation lente, commune à tous les traits, pour que rien ne soit droit
    const L1 = 15 * mm, L2 = 4.2 * mm, A1 = 0.85 * mm * tr, A2 = 0.26 * mm * tr;
    const bendX = (x, y) => (noise(x / L1, y / L1, 101) - 0.5) * 2 * A1 + (noise(x / L2, y / L2, 102) - 0.5) * 2 * A2;
    const bendY = (x, y) => (noise(x / L1, y / L1, 103) - 0.5) * 2 * A1 + (noise(x / L2, y / L2, 104) - 0.5) * 2 * A2;
    let nStroke = 0, open = 0; ctx.beginPath();
    const flush = () => { ctx.fill(); ctx.beginPath(); open = 0; };
    /* Un trait : une suite de points, une épaisseur, effilé aux bouts. taper : 0 (franc) à 1 (fuseau) */
    function stroke(P, w, taper = 0.7) {
      const n = P.length / 2; if (n < 2) return;
      const id = ++nStroke, X = new Array(n), Y = new Array(n);
      for (let k = 0; k < n; k++) { const x = P[k * 2], y = P[k * 2 + 1]; X[k] = x + bendX(x, y); Y[k] = y + bendY(x, y); }
      const lx = [], rx = [];
      for (let k = 0; k < n; k++) {
        const a = Math.max(0, k - 1), c = Math.min(n - 1, k + 1), dx = X[c] - X[a], dy = Y[c] - Y[a], l = Math.hypot(dx, dy) || 1, t = k / (n - 1);
        const press = (1 - taper) + taper * Math.min(1, Math.min(t * 5 + 0.25, (1 - t) * 2.6 + 0.12)), hw = w * 0.5 * press * (0.78 + 0.44 * noise(k * 0.55, id * 7.3, 105));
        lx.push(X[k] - dy / l * hw, Y[k] + dx / l * hw); rx.push(X[k] + dy / l * hw, Y[k] - dx / l * hw);
      }
      ctx.moveTo(lx[0], lx[1]); for (let k = 1; k < n; k++) ctx.lineTo(lx[k * 2], lx[k * 2 + 1]); for (let k = n - 1; k >= 0; k--) ctx.lineTo(rx[k * 2], rx[k * 2 + 1]); ctx.closePath();
      if (++open > 250) flush();
    }

    // ── les arêtes ──
    const proj = (p, o) => { const x = p[0] - E[0], y = p[1] - E[1], z = p[2] - E[2], f = x * Fw[0] + y * Fw[1] + z * Fw[2]; o[2] = f; o[3] = Math.hypot(x, y, z); if (f > 0.5) { o[0] = W / 2 + (x * R[0] + y * R[1] + z * R[2]) / f * kx; o[1] = H / 2 - (x * Up[0] + y * Up[1] + z * Up[2]) / f * ky; } return o; };
    const seen = (x, y, d, tol = 2.2) => {                                          // le point est-il devant ? (on tolère un pas de côté)
      const X = (x * gs) | 0, Y = (y * gs) | 0; if (X < 0 || Y < 0 || X >= gw || Y >= gh) return false;
      if (cl.t !== 'clair' && !b.dedans[Y * gw + X]) {                               // l'air mange les traits lointains, la neige les pavés
        if (cl.loin && noise(x / (1.6 * mm), y / (1.6 * mm), 170) < brume(cl, d) * 1.25 - 0.22) return false;
        if (neige >= 0 && K[Y * gw + X] === 4 && noise(x / (5 * mm), y / (2 * mm), 171) < 0.5 + 0.4 * neige) return false;
      }
      const lim = d - tol - d * (tol < 2 ? 0.003 : 0.006);
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) { const xx = X + a, yy = Y + c; if (xx >= 0 && yy >= 0 && xx < gw && yy < gh && D[yy * gw + xx] >= lim) return true; }
      return false;
    };
    const base = 0.185 * mm * (1.3 - fine * 0.6), step = 0.42 * mm, near = 3;
    let seed = 1; const rnd = () => h2(seed++, 77, 9);
    function seg(a, c, w) {
      let p = proj(a, [0, 0, 0, 0]), q = proj(c, [0, 0, 0, 0]);
      if (p[2] < near && q[2] < near) return;
      if (p[2] < near || q[2] < near) { const t = (near - p[2]) / (q[2] - p[2]), m = [0, 1, 2].map(k => a[k] + (c[k] - a[k]) * t); if (p[2] < near) { p = proj(m, p); a = m; } else { q = proj(m, q); c = m; } }
      if (Math.max(p[0], q[0]) < 0 || Math.min(p[0], q[0]) > W || Math.max(p[1], q[1]) < 0 || Math.min(p[1], q[1]) > H) return;
      let dx = q[0] - p[0], dy = q[1] - p[1]; const len = Math.hypot(dx, dy); if (len < 0.5 * mm * 0.6) return;
      dx /= len; dy /= len;
      // le bout du trait dépasse un peu, comme une main qui ne s'arrête pas pile
      const over = Math.min(len * 0.05, 0.5 * mm) * tr, t0 = Math.max(0, -Math.min(dx > 0 ? p[0] / dx : (p[0] - W) / dx, 1e9)) , n = Math.max(1, Math.ceil(len / step)), iz0 = 1 / p[2], iz1 = 1 / q[2]; void t0;
      const ph = rnd() * 50, wob = 0.12 * mm * tr, bow = (rnd() - 0.5) * Math.min(len * 0.012, 0.5 * mm) * tr;
      let run = [], left = (14 + rnd() * 26) * mm, dd = (p[3] + q[3]) / 2, fogW = 1 - 0.55 * smooth(500, 4200, dd), ww = w * base * fogW * (0.8 + 0.5 * clamp(260 / dd, 0, 1.6));
      const end = () => { if (run.length >= 6) { stroke(run, ww * (0.85 + rnd() * 0.3), 0.45); if (w >= 1 && rnd() < 0.22 * tr) { const s = 0.17 * mm * (rnd() < 0.5 ? -1 : 1), c0 = Math.floor(run.length * 0.3 * rnd() / 2) * 2; stroke(run.slice(c0).map((v2, k) => v2 + (k & 1 ? dx : -dy) * s), ww * 0.6, 0.9); } } run = []; };
      // on ne parcourt que ce qui passe dans le cadre
      let ta = 0, tb = 1; for (const [o, d, hi] of [[p[0], dx * len, W], [p[1], dy * len, H]]) { if (Math.abs(d) < 1e-6) continue; const u = (-25 - o) / d, w2 = (hi + 25 - o) / d; ta = Math.max(ta, Math.min(u, w2)); tb = Math.min(tb, Math.max(u, w2)); } if (ta > tb) return;
      for (let k = Math.floor(ta * n), kz = Math.min(n, Math.ceil(tb * n)); k <= kz; k++) {
        const t = k / n, x = p[0] + dx * len * t, y = p[1] + dy * len * t; if (x < -20 || y < -20 || x > W + 20 || y > H + 20) { end(); continue; }
        const zt = 1 / (iz0 + (iz1 - iz0) * t), f = zt * iz0 * (1 - t), dist = (p[3] / p[2] * (1 - t) + q[3] / q[2] * t) * zt; void f;
        if (!seen(x, y, dist)) { end(); continue; }
        const off = (noise(ph + len * t / (2.6 * mm), 3, 106) - 0.5) * 2 * wob + bow * 4 * t * (1 - t);
        if (!run.length && k === 0) run.push(x - dx * over, y - dy * over);
        run.push(x - dy * off, y + dx * off); left -= step;
        if (left < 0) { end(); left = (10 + rnd() * 30) * mm; if (rnd() < 0.5) k += 1; else if (k) k -= 1; }        // on lève la plume
      }
      if (run.length) run.push(q[0] + dx * over, q[1] + dy * over);
      end();
    }
    const out = {
      lod: 0, fine: false, tri: () => {},
      line(pts, w = 1) { for (let k = 1; k < pts.length; k++) if (pts.length > 4) { poly(pts, w); return; } else seg(pts[k - 1], pts[k], w); },
      // une touffe d'herbe sèche entre deux pierres
      tuft(a, size, n) {
        const p = proj(a, [0, 0, 0, 0]); if (p[2] < near || !seen(p[0], p[1], p[3] - 3)) return;
        const s = size * kx / p[2]; if (s < 0.9 * mm) return;
        const m = 5 + Math.min(16, Math.round(s / mm * 1.4)); void n;
        for (let k = 0; k < m; k++) { const an = -Math.PI / 2 + (rnd() - 0.5) * 2.3, l = s * (0.45 + 0.75 * rnd()), x0 = p[0] + (rnd() - 0.5) * s * 0.5, droop = l * (0.25 + 0.5 * rnd()), P = []; for (let q = 0; q <= 6; q++) { const t = q / 6; P.push(x0 + Math.cos(an) * l * t, p[1] + Math.sin(an) * l * t + droop * t * t); } stroke(P, base * (0.6 + 0.6 * rnd()), 0.9); }
      },
      limb(a, c, r0, r1) {
        const p = proj(a, [0, 0, 0, 0]), q = proj(c, [0, 0, 0, 0]); if (p[2] < near || q[2] < near) return;
        const w0 = r0 * 2 * kx / p[2], w1 = r1 * 2 * kx / q[2], len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 0.4 * mm) return;
        const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2; const mg = 60 + len / 2; if (mx < -mg || my < -mg || mx > W + mg || my > H + mg || !(seen(mx, my, (p[3] + q[3]) / 2 - r0 - 1) || mx < 0 || my < 0 || mx > W || my > H)) return;
        const n = Math.max(3, Math.ceil(len / step / 1.5)), ph = rnd() * 40, dx = (q[0] - p[0]) / len, dy = (q[1] - p[1]) / len, twist = Math.min(len * 0.07, 0.6 * mm);
        const edge = (s, wv) => { const P = []; for (let k = 0; k <= n; k++) { const t = k / n, o = s * (w0 + (w1 - w0) * t) / 2 + (noise(ph + t * 3, 5, 107) - 0.5) * 2 * twist * Math.sin(t * Math.PI); P.push(p[0] + dx * len * t - dy * o, p[1] + dy * len * t + dx * o); } stroke(P, wv, 0.25); };
        if (w0 > base * 2.6) { edge(-1, base); edge(1, base * 1.5); if (w0 > base * 4) edge(0.55, base * 0.8); if (w0 > base * 7) { edge(0.2, base * 0.6); edge(0.78, base * 0.8); } } else edge(0, Math.max(base * 0.45, (w0 + w1) / 2));
      },
    };
    // une courbe (arche, rosace, lézarde) : un seul geste, tant qu'elle se voit
    function poly(pts, w) {
      let run = [], o = [0, 0, 0, 0], px = null, py = 0, dd = 300;
      const end = () => { if (run.length >= 4) stroke(run, w * base * (1 - 0.55 * smooth(500, 4200, dd)) * (0.8 + 0.5 * clamp(260 / dd, 0, 1.6)), 0.35); run = []; };
      for (const p of pts) {
        proj(p, o); if (o[2] < near) { end(); px = null; continue; } dd = o[3];
        if (px !== null) { const l = Math.hypot(o[0] - px, o[1] - py), n = Math.max(1, Math.min(200, Math.ceil(l / step))); for (let k = 1; k <= n; k++) { const x = px + (o[0] - px) * k / n, y = py + (o[1] - py) * k / n; if (seen(x, y, o[3])) run.push(x + (noise(x / mm, y / mm, 108) - 0.5) * 0.16 * mm * tr, y + (noise(x / mm, y / mm, 109) - 0.5) * 0.16 * mm * tr); else end(); } }
        px = o[0]; py = o[1];
      }
      end();
    }
    const pxPer = kx / mm;                                                // millimètres de papier par unité, à distance 1
    const list = [...ville.items.filter(i => !ville.vides.size || !ville.vides.has(i.emit.cell) || !i.tile), ...shown, ...(room ? room.items : [])].map(it => { const x = it.x - E[0], y = it.y - E[1], z = it.z - E[2], f = x * Fw[0] + y * Fw[1] + z * Fw[2]; return { it, f, d: Math.hypot(x, y, z), sx: x * R[0] + y * R[1] + z * R[2], sy: x * Up[0] + y * Up[1] + z * Up[2] }; })
      .filter(o => o.f > -o.it.r && o.d < 6500 && Math.abs(o.sx) < Math.max(0, o.f) * b.tx + o.it.r * 1.6 && Math.abs(o.sy) < Math.max(0, o.f) * b.ty + o.it.r * 1.6).sort((p, q) => p.d - q.d);
    let clock = performance.now();
    for (let k = 0; k < list.length; k++) {
      const o = list[k], s = pxPer / Math.max(20, o.d - o.it.r * 0.7);     // mm de papier par unité
      out.lod = s > 0.075 ? 2 : s > 0.024 ? 1 : 0; out.fine = !!o.it.tile?.detailed; seed = 1 + Math.round(o.it.x * 7 + o.it.z * 13);
      o.it.emit(out);
      if (performance.now() - clock > 24) { flush(); yield 0.08 + 0.3 * k / list.length; clock = performance.now(); }
    }
    flush();

    // ── les passants : leurs contours vus d'ici, puis les revers, les plis, les boutons ──
    for (const p of crowd) {
      const S = p.s, o = proj([p.x, (p.y || 0) + S.size * 0.5, p.z], [0, 0, 0, 0]); if (o[2] < near - S.size * 0.4) continue;
      const k = S.size * kx / Math.max(o[2], 6), zoom = k / mm; if (zoom < 1.1 || o[0] < -k || o[0] > W + k || o[1] < -k * 1.4 || o[1] > H + k * 1.4) continue;
      seed = 1 + p.sd; const wd = base * (0.62 + 0.75 * clamp((zoom - 4) / 60)) * (1 - 0.4 * smooth(700, 2200, p.d)), q = [0, 0, 0, 0];
      const trait = (pts, w, taper) => {                                   // un geste souple, tant que le volume se voit
        let run = [], px = null, py = 0, pd = 0; const end = () => { if (run.length >= 4) stroke(run, w * (0.88 + 0.24 * rnd()), taper); run = []; };
        for (const c of pts) {
          proj(p.at(c), q); if (q[2] < near) { end(); px = null; continue; }
          if (px !== null) { const l = Math.hypot(q[0] - px, q[1] - py), n = Math.max(1, Math.min(160, Math.ceil(l / (0.32 * mm)))); for (let i = run.length ? 1 : 0; i <= n; i++) { const x = px + (q[0] - px) * i / n, y = py + (q[1] - py) * i / n; if (x < -20 || y < -20 || x > W + 20 || y > H + 20 || !seen(x, y, pd + (q[3] - pd) * i / n, 0.5)) end(); else run.push(x + (noise(x / mm * 0.6, y / mm * 0.6, 108) - 0.5) * 0.22 * mm * tr, y + (noise(x / mm * 0.6, y / mm * 0.6, 109) - 0.5) * 0.22 * mm * tr); } }
          px = q[0]; py = q[1]; pd = q[3];
        }
        end();
      };
      for (const l of contours(S, p.back(E))) trait(l, wd * 1.35, 0.3);
      for (const l of S.lines) if (zoom > [0, 5, 22, 48][l.l]) trait(l.p, wd * l.w * 0.9, 0.55);
      if (performance.now() - clock > 24) { flush(); yield 0.39; clock = performance.now(); }
    }
    flush();

    // ── les hachures ──
    /* Par matière, l'angle (en degrés) de chaque passe dans le plan de la surface :
       0 = l'horizontale du mur, 90 = la verticale (ou la pente d'un toit). */
    const ANG = { 0: [2, 9, -8, 16, -14], 1: [58, 98, 8, -40, 24], 8: [16, 64, -26, 90, 42], 9: [24, -30, 70, 0, 45], 10: [10, 58, -34, 88, 36], 2: [86, 38, 2, -40, 62], 3: [88, 60, 4, -40, 30], 4: [2, 22, -20, 62, -40], 5: [0, 7, -9, 14, -12], 6: [86, 45, 4, -42, 66] };
    const TH = [0.13, 0.33, 0.52, 0.7, 0.86], sp0 = 0.43 * mm * (1.4 - fine * 0.8), MG = 2.5 * mm, CELLP = Math.max(2, sp0 * 0.42), ow = Math.ceil((W + 2 * MG) / CELLP) + 2, oh = Math.ceil((H + 2 * MG) / CELLP) + 2, ox = x => ((x + MG) / CELLP) | 0;
    const dirAt = (x, y, i, layer, o) => {                               // le sens du trait en ce point, à l'écran
      const k = K[i], a0 = ANG[k] || ANG[1];
      // la main travaille par plaques : d'une plaque à l'autre, l'angle change un peu
      const Q = 13 * mm, gx = x / Q + (noise(y / Q, 1, 120 + layer) - 0.5) * 1.2, gy = y / Q + (noise(x / Q, 2, 120 + layer) - 0.5) * 1.2, pt = (h2(Math.floor(gx), Math.floor(gy), 130 + layer) - 0.5) * 22;
      const an = (a0[layer] + pt * (k === 5 || k === 0 ? 0.35 : 1) + (noise(x / (7 * mm), y / (7 * mm), 140 + layer) - 0.5) * 20 * (0.4 + 0.6 * tr)) * Math.PI / 180;
      if (!k) { const c = (fbm(x / (46 * mm), y / (24 * mm), 150) - 0.5) * 1.3; const t = an + c; o[0] = Math.cos(t); o[1] = Math.sin(t); return; }
      const n0 = nx[i], n1 = ny[i], n2 = nz[i]; let tx, ty, tz;
      if (n1 > 0.92 || n1 < -0.92) { const l = Math.hypot(R[0], R[2]) || 1; tx = R[0] / l; ty = 0; tz = R[2] / l; } else { const l = Math.hypot(n0, n2) || 1; tx = n2 / l; ty = 0; tz = -n0 / l; }
      const bx = n1 * tz - n2 * ty, by = n2 * tx - n0 * tz, bz = n0 * ty - n1 * tx, c = Math.cos(an), s = Math.sin(an) * (by < 0 ? -1 : 1);
      const vx = tx * c + bx * s, vy = ty * c + by * s, vz = tz * c + bz * s;
      const X = (x / W * 2 - 1) * b.tx, Y = (1 - y / H * 2) * b.ty, r = vx * R[0] + vy * R[1] + vz * R[2], u = vx * Up[0] + vy * Up[1] + vz * Up[2], f = vx * Fw[0] + vy * Fw[1] + vz * Fw[2];
      const sx = r - X * f, sy = -(u - Y * f), l = Math.hypot(sx, sy) || 1; o[0] = sx / l; o[1] = sy / l;
    };
    const st = 0.46 * mm, dir = [1, 0], total = TH.length;
    for (let L = 0; L < total; L++) {
      const occ = new Int32Array(ow * oh), th = TH[L], minL = (L > 1 ? 1.7 : 1.2) * mm;
      const idx = (x, y) => Math.max(0, Math.min(gh - 1, (y * gs) | 0)) * gw + Math.max(0, Math.min(gw - 1, (x * gs) | 0));
      const space = (t, i) => { const e = t - th; return sp0 * (1.8 - 0.9 * clamp(e / 0.3)) * (L > 1 ? 1.15 : 1) * (K[i] === 0 ? 1.5 : 1) * (1 + 0.25 * smooth(600, 4200, D[i])); };
      const free = (x, y, r, id) => { const cx = ox(x), cy = ox(y), m = Math.max(1, Math.round(r / CELLP - 0.3)); for (let a = -m; a <= m; a++) for (let c = -m; c <= m; c++) { if (a * a + c * c > m * m + 0.6) continue; const X = cx + a, Y = cy + c; if (X < 0 || Y < 0 || X >= ow || Y >= oh) continue; const o = occ[Y * ow + X]; if (o && o !== id) return false; } return true; };
      let id = 0; const queue = [];
      const grow = (x, y, sgn, id2, max, i0) => {
        const P = []; let i = i0, px = 0, py = 0, len = 0;
        dirAt(x, y, i, L, dir); px = dir[0] * sgn; py = dir[1] * sgn;
        while (len < max) {
          const x2 = x + px * st, y2 = y + py * st; if (x2 < -MG || y2 < -MG || x2 >= W + MG || y2 >= H + MG) break;
          const j = idx(x2, y2);
          if (j !== i) {
            if (K[j] !== K[i] || nx[j] * nx[i] + ny[j] * ny[i] + nz[j] * nz[i] < 0.93) break;                     // le bord d'un volume
            if (K[j] && Math.abs(D[j] - D[i]) > 4 + D[i] * 0.03) break;
          }
          const t = T[j]; if (t < th - 0.03 + (h2(id2, 3, 160) - 0.5) * 0.07) break;                                // la lumière revient
          if (!free(x2, y2, space(t, j) * 0.62, id2)) break;
          x = x2; y = y2; i = j; len += st; P.push(x, y);
          dirAt(x, y, i, L, dir); const s = dir[0] * px + dir[1] * py < 0 ? -1 : 1; px = dir[0] * s; py = dir[1] * s;
        }
        return P;
      };
      const plant = (x, y) => {
        if (x < -MG || y < -MG || x >= W + MG || y >= H + MG) return;
        const i = idx(x, y), t = T[i]; if (t < th) return;
        const sp = space(t, i); if (!free(x, y, sp * 0.8, -1)) return;
        id++; const max = (K[i] === 0 ? 11 + 26 * h2(id, 1, L) : K[i] === 5 ? 6 + 22 * h2(id, 1, L) : 3.5 + 8.5 * h2(id, 1, L)) * mm;
        const a = grow(x, y, -1, id, max * 0.5, i), c = grow(x, y, 1, id, max * 0.5, i);
        const P = []; for (let k = a.length - 2; k >= 0; k -= 2) P.push(a[k], a[k + 1]); P.push(x, y); for (const q of c) P.push(q);
        if (P.length * st / 2 < (K[i] > 7 ? 0.5 * mm : minL)) { occ[ox(y) * ow + ox(x)] = id; return; }
        for (let k = 0; k < P.length; k += 2) occ[ox(P[k + 1]) * ow + ox(P[k])] = id;
        const far = 1 - 0.45 * smooth(500, 4200, D[i]), wd = base * (0.55 + 0.7 * clamp((t - th) / 0.4)) * (L > 1 ? 0.86 : 1) * (K[i] ? far : 0.62);
        stroke(P, wd, 0.85);
        // les voisins : à un écart, de part et d'autre — c'est ce qui fait une taille régulière
        for (const f of [0.2, 0.55, 0.85]) { const k = Math.min(P.length / 2 - 2, Math.max(0, Math.floor(P.length / 2 * f))) * 2; if (k < 0) continue; const dx = P[k + 2] - P[k], dy = P[k + 3] - P[k + 1], l = Math.hypot(dx, dy) || 1, s = sp * 1.02; queue.push(P[k] - dy / l * s, P[k + 1] + dx / l * s, P[k] + dy / l * s, P[k + 1] - dx / l * s); }
      };
      const G0 = sp0 * 1.6, rows = Math.ceil(H / G0), cols = Math.ceil(W / G0);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          plant((c + h2(c, r, 170 + L)) * G0, (r + h2(c, r, 180 + L)) * G0);
          for (let head = 0; head < queue.length; head += 2) { plant(queue[head], queue[head + 1]); if (head > 60000) { queue.splice(0, head + 2); head = -2; if (performance.now() - clock > 24) { flush(); yield 0.4 + 0.58 * (L + r / rows) / total; clock = performance.now(); } } }
          queue.length = 0;
        }
        if (performance.now() - clock > 24) { flush(); yield 0.4 + 0.58 * (L + r / rows) / total; clock = performance.now(); }
      }
      flush();
    }
    if (cl.t !== 'clair') { for (const q of tomber({ W, H, mm, gs, gw, gh, b, T, c: cl, vent: v.vent, h2, ctx, stroke, flush, kx })) { void q; yield 0.99; } }
    // le tirage : une encre, un papier, rien entre les deux
    const im = ctx.getImageData(0, 0, W, H), p = im.data; for (let k = 0; k < p.length; k += 4) p[k] = p[k + 1] = p[k + 2] = p[k] < 140 ? 0 : 255;
    ctx.putImageData(im, 0, 0);
    yield 1;
    return nStroke;
  }
  /* Aller se placer devant un passant : on tourne autour de lui jusqu'à trouver un
     endroit d'où rien ne le cache. serre : en gros plan, à hauteur de tête. */
  function viser(v, serre, skip, cible = null) {
    street(v); const obst = [...rue.things.filter(t => t.rank < v.things).map(t => [t.x, t.z, t.r * 0.6]), ...ville.posts], all = foule(v).filter(p => (room ? room.dedans(p.x, room.sol + 20, p.z, 0) : !(p.y > 0) && p.x < 30000)), mur = (x, y, z) => (room ? !room.dedans(x, y, z) : ville.inside(x, y, z)), po = p => (typeof p.pose === 'number' ? p.pose : p.pose ? numero(p.pose) : -1);
    const list = all.map(p => ({ p, d: Math.hypot(p.x - v.pos[0], p.z - v.pos[2]) })).filter(o => (cible === null ? !skip.has(o.p.sd) : o.p.sd === cible)).sort((a, b) => a.d - b.d).slice(0, 60);
    for (const { p } of list) {
      const s = passant(p.sd, v.night, 1, po(p)), h = p.y || 0, tall = serre ? s.size * 0.62 : s.size * 1.42, fov = serre ? 34 : 42, dist = tall / 2 / Math.tan(fov * Math.PI / 360) / Math.min(1, v.ratio * (serre ? 1 : 1.25)), y = serre ? s.size * (s.head - 0.1) : 27, a0 = p.a + (h2(p.sd, 5, 9) - 0.5) * 2.2;
      for (let k = 0; k < 14; k++) {
        const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.45, dx = Math.sin(a), dz = Math.cos(a); let ok = true;
        for (let t = 4; t <= dist + 14 && ok; t += 7) { const x = p.x + dx * t, z = p.z + dz * t; if (mur(x, h + y, z) || !room && obst.some(o => Math.hypot(o[0] - x, o[1] - z) < o[2] + 5) || all.some(q => q !== p && Math.hypot(q.x - x, q.z - z) < 13)) ok = false; }
        if (ok) return { sd: p.sd, pos: [p.x + dx * dist, h + y, p.z + dz * dist], yaw: Math.atan2(-dx, dz), pitch: serre ? 0 : Math.atan2(s.size * 0.56 - y, dist), fov };
      }
    }
    return null;
  }
  return { esquisse, graver, viser, entrer, poseDe: (sd, night) => passant(sd, night, 0).pose, foule: v => { street(v); return foule(v); }, objets: () => shown, camera, dispose: () => renderer.dispose() };
}
