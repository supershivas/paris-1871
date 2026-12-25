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
import { BAYER4 } from './trame.js?v=1.1.1';
import { h2, noise, fbm, clamp, smooth, FAR } from './outils.js?v=1.1.1';
import { outil, plume, PASSES } from './tailles.js?v=1.1.1';
import { equipe } from './equipe.js?v=1.1.1';
import { climat, brume, tomber } from './meteo.js?v=1.1.1';
import { makeRue } from './rue.js?v=1.1.1';
import { passant, contours, numero } from './passants.js?v=1.1.1';

// ─── Les shaders ───
const VS = `
attribute vec2 aM; varying vec3 vP; varying vec3 vN; varying vec2 vM;
void main() { vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; vN = mat3(modelMatrix) * normal / length(modelMatrix[0].xyz); vM = vec2(aM.x / 100.0, aM.y); gl_Position = projectionMatrix * viewMatrix * p; }`;
const FTETE = `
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
float lampAt(vec3 n) { float k = 0.0; for (int i = 0; i < 24; i++) if (uLamp[i].w > 0.0) { vec3 d = uLamp[i].xyz - vP; float t = clamp(1.0 - length(d) / uLamp[i].w, 0.0, 1.0); k += t * t * (0.4 + 0.6 * max(dot(n, normalize(d)), 0.0)); } return min(k, 1.0); }`;
// le relevé : trois images d'un seul passage (distance et matière, normale et encre, ombre et lampes)
const FR = `layout(location = 0) out highp vec4 o0; layout(location = 1) out highp vec4 o1; layout(location = 2) out highp vec4 o2;${FTETE}
void main() { o0 = vec4(pack(length(vP - uEye) / ${FAR}.0), vM.y / 16.0); o1 = vec4(normalize(vN) * 0.5 + 0.5, vM.x * 0.5); o2 = vec4(shade(), uNight > 0.5 || uIn > 0.5 ? lampAt(vN) : 0.0, 0.0, 1.0); }`;
const FS = `${FTETE}
void main() {
  float dist = length(vP - uEye);
  if (uMode == 4) { gl_FragColor = vec4(pack(gl_FragCoord.z), 1.0); return; }
  float sh = shade(), lp = uNight > 0.5 || uIn > 0.5 ? lampAt(vN) : 0.0;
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
  const gens = equipe();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
  renderer.autoClear = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 4 / 3, 2, 60000);
  const SH = Math.min(4096, renderer.capabilities.maxTextureSize);
  const rt = (w, h, f = THREE.NearestFilter) => new THREE.WebGLRenderTarget(w, h, { minFilter: f, magFilter: f, generateMipmaps: false });
  const shadowRT = rt(SH, SH), sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 9000);
  const U = { uMode: { value: 3 }, uEye: { value: new THREE.Vector3() }, uSunM: { value: new THREE.Matrix4() }, uShadow: { value: shadowRT.texture }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uNight: { value: 0 }, uTexel: { value: 1 / SH }, uIn: { value: 0 }, uCov: { value: 0 }, uLoin: { value: 0 }, uSnow: { value: 0 }, uLamp: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS, side: THREE.DoubleSide }), matR = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FR, side: THREE.DoubleSide, glslVersion: THREE.GLSL3 });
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
  const models = new Map(), coins = new Map(); let gens3d = []; const COIN = 500; let changed = false, rue = null, rueKey = '', folkKey = '', crowd = [], shown = [];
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
    // les objets, rangés par coins de rue : un coin bâti le reste, on n'en change que la visibilité
    const k = [v.seed, v.things, v.night].join();
    if (k !== rueKey) {
      rueKey = k; for (const c of coins.values()) if (c.mesh) { scene.remove(c.mesh); c.mesh.geometry.dispose(); } coins.clear(); changed = true;
      for (const t of rue.things) { if (!(t.rank < v.things) || (t.day && v.night)) continue; const i = Math.floor(t.x / COIN), j = Math.floor(t.z / COIN), q = i + ',' + j; if (!coins.has(q)) coins.set(q, { x: (i + 0.5) * COIN, z: (j + 0.5) * COIN, l: [], mesh: null, on: false }); coins.get(q).l.push(t); }
      shown = null;
    }
    let autre = !shown;
    for (const c of coins.values()) {
      const on = Math.hypot(c.x - v.pos[0], c.z - v.pos[2]) < 2600; if (on === c.on) continue; c.on = on; autre = changed = true;
      if (on && !c.mesh) { c.mesh = new THREE.Mesh(ville.build(out => { for (const t of c.l) t.emit(out); }), mat); scene.add(c.mesh); } c.mesh.visible = on;
    }
    if (autre) shown = [...coins.values()].filter(c => c.on).flatMap(c => c.l);
    // les passants : des modèles posés dans la ville ; plus fins de près, repris d'un cadre à l'autre
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw), large = Math.tan(v.fov * Math.PI / 360) * Math.hypot(v.ratio, 1) * 1.25, plonge = Math.abs(v.pitch) > 0.5;
    const devant = p => { const x = p.x - v.pos[0], z = p.z - v.pos[2], f = x * sy - z * cy; return plonge || (f > 0 && Math.abs(x * cy + z * sy) < f * large + 250); };      // assez de marge pour les ombres portées
    const near = p => Math.hypot(p.x - v.pos[0], p.z - v.pos[2]), level = d => (d < 190 ? 3 : d < 520 ? 2 : 1), list = foule(v).map(p => ({ p, d: near(p) })).filter(o => o.d < 2200 && (o.d > 9 || Math.abs((o.p.y || 0) + 25 - v.pos[1]) > 45)).sort((a, b) => a.d - b.d).slice(0, 220).filter(o => o.d < 420 || devant(o.p)), f = [v.seed, v.night, ...list.map(o => o.p.sd * 4 + level(o.d)), ...foule(v).filter(p => p.cast).map(p => [p.sd, p.x, p.z, p.a, p.pose].join(':')), room?.id].sort().join();
    if (f !== folkKey) {
      folkKey = f; crowd = list.map(({ p, d }) => {
        const L = level(d), po = typeof p.pose === 'number' ? p.pose : p.pose ? numero(p.pose) : -1, id = p.sd + ':' + L + ':' + v.night + ':' + po, h = p.y || 0; let m = models.get(id); if (!m) models.set(id, m = passant(p.sd, v.night, L, po)); else { models.delete(id); models.set(id, m); }
        const c = Math.cos(p.a), q = Math.sin(p.a), z = m.size; return { ...p, d, s: m, turn: n => [n[0] * c + n[2] * q, n[1], -n[0] * q + n[2] * c], at: w => [p.x + (w[0] * c + w[2] * q) * z, h + w[1] * z, p.z + (-w[0] * q + w[2] * c) * z], back: w => { const x = (w[0] - p.x) / z, y = (w[2] - p.z) / z; return [x * c - y * q, (w[1] - h) / z, x * q + y * c]; } };
      });
      while (models.size > 420) { const [k, m] = models.entries().next().value; m.geo?.dispose(); models.delete(k); }
      // un modèle se bâtit une fois ; ensuite on le pose, on le tourne, on l'agrandit
      while (gens3d.length < crowd.length) { const m = new THREE.Mesh(undefined, mat); m.matrixAutoUpdate = false; scene.add(m); gens3d.push(m); }
      gens3d.forEach((m, q) => { const p = crowd[q]; m.visible = !!p; if (!p) return; m.geometry = p.s.geo ||= corps(p.s); m.matrix.makeRotationY(p.a).scale(new THREE.Vector3(p.s.size, p.s.size, p.s.size)).setPosition(p.x, p.y || 0, p.z); m.matrixWorldNeedsUpdate = true; }); changed = true;
    } else for (const p of crowd) p.d = near(p);
  }
  // la géométrie d'un personnage, dans son propre repère
  function corps(s) {
    let nv = 0, ni = 0; for (const g of s.surfs) { nv += g.m * g.n; ni += (g.m - 1) * (g.wrap ? g.n : g.n - 1) * 6; } nv += s.flats.length * 6; ni += s.flats.length * 6;
    const P = new Float32Array(nv * 3), N = new Int8Array(nv * 4), M = new Uint8Array(nv * 2), I = new Uint32Array(ni); let v = 0, e = 0;
    const vert = (p, n, ink, kind) => { P.set(p, v * 3); N[v * 4] = n[0] * 127; N[v * 4 + 1] = n[1] * 127; N[v * 4 + 2] = n[2] * 127; M[v * 2] = ink * 100; M[v * 2 + 1] = kind; return v++; };
    for (const g of s.surfs) {
      const o = v; for (let i = 0; i < g.m; i++) for (let k = 0; k < g.n; k++) vert(g.P[i][k], g.N[i][k], Array.isArray(g.ink) ? g.ink[i][k] : g.ink, g.kind);
      for (let i = 0; i < g.m - 1; i++) for (let k = 0; k < (g.wrap ? g.n : g.n - 1); k++) { const l = (k + 1) % g.n, a = o + i * g.n, b = a + g.n; I[e++] = a + k; I[e++] = a + l; I[e++] = b + l; I[e++] = a + k; I[e++] = b + l; I[e++] = b + k; }
    }
    for (const g of s.flats) {
      const q = g.p, r = [0, 1, 2].map(k => (q[0][k] + q[2][k]) / 2 - g.o[k]);
      for (const [a, b, c] of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]) {
        const u = [0, 1, 2].map(k => b[k] - a[k]), w = [0, 1, 2].map(k => c[k] - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1, d = (n[0] * r[0] + n[1] * r[1] + n[2] * r[2] < 0 ? -1 : 1) / l;
        for (const p of [a, b, c]) I[e++] = vert(p, n.map(x => x * d), g.ink, g.kind);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('aM', new THREE.BufferAttribute(M, 2)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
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
  // Tant que rien ne bouge dans la scène, le dernier relevé reste bon.
  let dernier = null, relu = 0;
  function relever(v, w, h) {
    const cle = JSON.stringify([w, h, v.pos, v.yaw, v.pitch, v.fov, v.ratio, v.night, v.sunA, v.sunH, v.things, v.folk, v.seed, v.cast, v.gone, room?.id]);
    if (dernier?.cle === cle) return dernier;
    prepare(v, 1e9);
    const t = new THREE.WebGLRenderTarget(w, h, { count: 3, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }), gl = renderer.getContext(), M = w * h;
    scene.overrideMaterial = matR; pass(0, t, camera, 0); scene.overrideMaterial = null; renderer.setRenderTarget(t);
    const [P, N, S] = [0, 1, 2].map(k => { const o = new Uint8Array(M * 4); gl.readBuffer(gl.COLOR_ATTACHMENT0 + k); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, o); return o; });
    gl.readBuffer(gl.COLOR_ATTACHMENT0); renderer.setRenderTarget(null); t.dispose();
    const D = new Float32Array(M), K = new Uint8Array(M);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0, o = (h - 1 - y) * w * 4; x < w; x++, i++, o += 4) { const k = (P[o + 3] * 16 / 255 + 0.5) | 0; K[i] = k; D[i] = k ? (P[o] / 255 + P[o + 1] / 65025 + P[o + 2] / 16581375) * FAR : 1e6; }
    const e = camera.matrixWorld.elements, ty = Math.tan(v.fov * Math.PI / 360);
    return dernier = { cle, id: ++relu, w, h, D, K, N, S, R: [e[0], e[1], e[2]], Up: [e[4], e[5], e[6]], Fw: [-e[8], -e[9], -e[10]], E: [...v.pos], tx: ty * v.ratio, ty, sun: U.uSun.value.toArray() };
  }

  /* ─── 3. La gravure ───
     Un générateur : il rend la main régulièrement pour que la planche se dessine
     sous les yeux et qu'un mouvement puisse l'interrompre. */
  function* graver(v, ctx, W, H, dpi) {
    const mm = dpi / 25.4, gs = Math.min(1, 1500 / Math.max(W, H)), gw = Math.round(W * gs), gh = Math.round(H * gs);
    const b = relever(v, gw, gh); yield 0.02;
    const { D, K, R, Up, Fw, E } = b, tr = v.tremble, fine = v.fine, cl = climat(v), neige = cl.t === 'neige' ? cl.f : -1;
    const kx = W / 2 / b.tx, ky = H / 2 / b.ty;                           // focale en pixels
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#000';

    // les valeurs et les hachures se font à côté, pendant qu'on trace ici les contours
    const suite = gens.lancer(b, { night: v.night, dark: v.dark, force: v.force, meteo: v.meteo, room: room && { amb: room.amb, gain: room.gain, murs: room.murs }, lamps: ville.lamps }, { W, H, mm, gs, fine, tr }, image => ctx.drawImage(image, 0, 0));
    if (room && cl.t !== 'clair') while (!suite.T) { gens.avancer(); yield 0.05; }          // la brume doit savoir où sont les murs
    const { stroke, flush, compte } = outil(ctx, mm, tr);

    // ── les arêtes ──
    const proj = (p, o) => { const x = p[0] - E[0], y = p[1] - E[1], z = p[2] - E[2], f = x * Fw[0] + y * Fw[1] + z * Fw[2]; o[2] = f; o[3] = Math.hypot(x, y, z); if (f > 0.5) { o[0] = W / 2 + (x * R[0] + y * R[1] + z * R[2]) / f * kx; o[1] = H / 2 - (x * Up[0] + y * Up[1] + z * Up[2]) / f * ky; } return o; };
    const seen = (x, y, d, tol = 2.2) => {                                          // le point est-il devant ? (on tolère un pas de côté)
      const X = (x * gs) | 0, Y = (y * gs) | 0; if (X < 0 || Y < 0 || X >= gw || Y >= gh) return false;
      if (cl.t !== 'clair' && !(room && suite.dedans[Y * gw + X])) {                               // l'air mange les traits lointains, la neige les pavés
        if (cl.loin && noise(x / (1.6 * mm), y / (1.6 * mm), 170) < brume(cl, d) * 1.25 - 0.22) return false;
        if (neige >= 0 && K[Y * gw + X] === 4 && noise(x / (5 * mm), y / (2 * mm), 171) < 0.5 + 0.4 * neige) return false;
      }
      const lim = d - tol - d * (tol < 2 ? 0.003 : 0.006);
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) { const xx = X + a, yy = Y + c; if (xx >= 0 && yy >= 0 && xx < gw && yy < gh && D[yy * gw + xx] >= lim) return true; }
      return false;
    };
    const base = plume(mm, fine), step = 0.42 * mm, near = 3;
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

    while (suite.reste) { gens.avancer(); yield 0.4 + 0.58 * (1 - suite.reste / PASSES); }
    const T = suite.T; b.dedans = suite.dedans;
    if (v.trame) {                                                       // la trame de Fusain, entre les hachures
      const im = ctx.getImageData(0, 0, W, H), p = im.data, c = Math.max(1, Math.round(mm * 0.085));
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const t = T[Math.min(gh - 1, (y * gs) | 0) * gw + Math.min(gw - 1, (x * gs) | 0)], n = t > 0.68 ? 8 : t > 0.42 ? 4 : t > 0.24 ? 2 : 0;   // trois valeurs
        if (BAYER4[((y / c) | 0) & 3][((x / c) | 0) & 3] < n) { const o = (y * W + x) * 4; p[o] = p[o + 1] = p[o + 2] = 0; }
      }
      ctx.putImageData(im, 0, 0);
    }

    if (cl.t !== 'clair') { for (const q of tomber({ W, H, mm, gs, gw, gh, b, T, c: cl, vent: v.vent, h2, ctx, stroke, flush, kx })) { void q; yield 0.99; } }
    // le tirage : une encre, un papier, rien entre les deux
    const im = ctx.getImageData(0, 0, W, H), p = im.data; for (let k = 0; k < p.length; k += 4) p[k] = p[k + 1] = p[k + 2] = p[k] < 140 ? 0 : 255;
    ctx.putImageData(im, 0, 0);
    yield 1;
    return compte() + suite.traits;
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
  return { esquisse, graver, arreter: gens.arreter, viser, entrer, poseDe: (sd, night) => passant(sd, night, 0).pose, foule: v => { street(v); return foule(v); }, objets: () => shown, camera, dispose: () => renderer.dispose() };
}
