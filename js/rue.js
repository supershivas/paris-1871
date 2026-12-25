/* La rue de 1871, pour les repérages : ce qui traîne le long des murs et des
   quais (charrettes, tombereaux, fiacres dételés, tonneaux, étals, caisses de
   bouquinistes, barricades, barques) et les passants.

   Chaque chose a un rang de 0 à 1 : elle paraît quand la densité demandée le
   dépasse. Les passants (leur place seulement ; leur dessin est
   dans passants.js) vont seuls ou par petits groupes. Unités : le pixel du jeu (5 cm). */
import { hash } from './ville/city.js?v=1.1.1';
import { CELL as C } from './ville/scale.js?v=1.1.1';
const TAU = Math.PI * 2, WATER = -70;

// ─── Bâtir un objet dans son repère : x en long, z en travers, y en haut ───
export function kit(out, o, ry, bend = p => p) {
  const c = Math.cos(ry), s = Math.sin(ry), W = p => { const q = bend(p); return [o[0] + q[0] * c + q[2] * s, o[1] + q[1], o[2] - q[0] * s + q[2] * c]; };
  const dir = d => [d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c];
  const k = {
    W,
    line: (pts, w = 1) => out.line(pts.map(W), w),
    face(pts, n, ink = 0.3, kind = 6, w = 0.9) { const q = pts.map(W); for (let i = 1; i < q.length - 1; i++) out.tri(q[0], q[i], q[i + 1], dir(n), ink, kind); if (w && !out.mesh) out.line([...q, q[0]], w); },
    // une boîte ; flare évase le haut
    box(x, y, z, w, h, d, ink = 0.3, { flare = 0, kind = 6, rz = 0, ry: r2 = 0, lw = 0.9, top = ink * 0.6 } = {}) {
      const cr = Math.cos(rz), sr = Math.sin(rz), c2 = Math.cos(r2), s2 = Math.sin(r2);
      const P = (a, b, e) => { const f = 1 + flare * b, px = a * w / 2 * f, py = b * h, pz = e * d / 2 * f, qx = px * cr - py * sr, qy = px * sr + py * cr; return [x + qx * c2 + pz * s2, y + qy, z - qx * s2 + pz * c2]; };
      const n = (a, b, e) => { const p0 = P(0, 0.5, 0), p1 = P(a, 0.5 + b, e); return p1.map((v, i) => v - p0[i]); };
      const F = (q, m, i) => k.face(q.map(v => P(...v)), n(...m), i, kind, lw);
      F([[-1, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1]], [0, 0, 1], ink); F([[-1, 0, -1], [1, 0, -1], [1, 1, -1], [-1, 1, -1]], [0, 0, -1], ink);
      F([[1, 0, -1], [1, 0, 1], [1, 1, 1], [1, 1, -1]], [1, 0, 0], ink); F([[-1, 0, -1], [-1, 0, 1], [-1, 1, 1], [-1, 1, -1]], [-1, 0, 0], ink);
      F([[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]], [0, 1, 0], top); F([[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]], [0, -1, 0], ink);
    },
    // une perche entre deux points
    beam(a, b, t = 1.2, ink = 0.4, w = 0.9) {
      const d = b.map((v, i) => v - a[i]), l = Math.hypot(...d) || 1, u = d.map(v => v / l), h = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], x = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
      let p = x(u, h); const pl = Math.hypot(...p); p = p.map(v => v / pl * t / 2); const q = x(u, p), at = (o2, i, j) => o2.map((v, m) => v + p[m] * i + q[m] * j), R = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let i = 0; i < 4; i++) { const [A, B] = [R[i], R[(i + 1) % 4]], n = [0, 1, 2].map(m => p[m] * (A[0] + B[0]) + q[m] * (A[1] + B[1])); k.face([at(a, ...A), at(a, ...B), at(b, ...B), at(b, ...A)], n, ink, 6, 0); if (!out.mesh) k.line([at(a, ...A), at(b, ...A)], w); }
    },
    // une roue de charron, dans le plan x-y
    wheel(x, y, z, r, tilt = 0) {
      const N = 18, P = (a, q, e) => [x + Math.cos(a) * q, y + Math.sin(a) * q, z + e + Math.sin(a) * q * tilt], t = r > 9 ? 1.5 : 1.1;
      for (let i = 0; i < N; i++) { const a = i / N * TAU, b = (i + 1) / N * TAU, m = [Math.cos(a), Math.sin(a), 0]; for (const e of [-0.8, 0.8]) k.face([P(a, r - t, e), P(b, r - t, e), P(b, r, e), P(a, r, e)], [0, 0, e], 0.42, 6, 0); k.face([P(a, r, -0.8), P(b, r, -0.8), P(b, r, 0.8), P(a, r, 0.8)], m, 0.3, 6, 0); k.face([P(a, r - t, -0.8), P(b, r - t, -0.8), P(b, r - t, 0.8), P(a, r - t, 0.8)], m.map(v => -v), 0.5, 6, 0); }
      const ring = (q, e) => k.line(Array.from({ length: 25 }, (_, i) => P(i / 24 * TAU, q, e)), 1);
      if (!out.mesh) { ring(r, 0.9); ring(r, -0.9); ring(r - t, 0.9); ring(r * 0.2, 1.6); ring(r * 0.2, -1.6); }
      const n = r > 9 ? 12 : 10; for (let i = 0; i < n; i++) { const a = (i + 0.3) / n * TAU; k.beam(P(a, r * 0.16, 0), P(a, r - t, 0), 0.75, 0.45, 0.8); }
      k.beam([x, y, z - 2], [x, y, z + 2], r * 0.3, 0.45);
    },
    // un tonneau, debout ou couché le long de z
    barrel(x, y, z, r, h, lying = false) {
      const N = 12, L = [[0, 0.8], [0.16, 0.92], [0.5, 1], [0.84, 0.92], [1, 0.8]], P = (a, [t, q]) => (lying ? [x + Math.cos(a) * r * q, y + r + Math.sin(a) * r * q, z + (t - 0.5) * h] : [x + Math.cos(a) * r * q, y + t * h, z + Math.sin(a) * r * q]);
      for (let i = 0; i < N; i++) { const a = i / N * TAU, b = (i + 1) / N * TAU, m = lying ? [Math.cos(a), Math.sin(a), 0] : [Math.cos(a), 0, Math.sin(a)]; for (let j = 0; j < 4; j++) k.face([P(a, L[j]), P(b, L[j]), P(b, L[j + 1]), P(a, L[j + 1])], m, 0.26, 6, 0); if (!out.mesh) k.line(L.map(l => P(a, l)), 0.75); }
      for (const e of [0, 1]) k.face(Array.from({ length: N }, (_, i) => P(i / N * TAU, [e, 0.78])), lying ? [0, 0, e * 2 - 1] : [0, e * 2 - 1, 0], e && !lying ? 0.04 : 0.3, 6, 0);
      if (!out.mesh) for (const [l, w] of [[L[0], 1], [L[4], 1], [L[1], 1.7], [L[3], 1.7], [[0.36, 0.98], 0.8], [[0.64, 0.98], 0.8]]) k.line(Array.from({ length: 19 }, (_, i) => P(i / 18 * TAU, l)), w);
    },
    // un sac affaissé
    sack(x, y, z, r, h, sd = 0) {
      const N = 9, L = [[0, 0.95], [0.2, 1.1], [0.55, 0.95], [0.82, 0.55], [0.9, 0.26], [1.05, 0.42]], P = (a, [t, q], i) => [x + Math.cos(a) * r * q * (0.9 + 0.2 * hash(i, sd, 5)), y + t * h, z + Math.sin(a) * r * q * (0.9 + 0.2 * hash(i, sd, 6))];
      for (let j = 0; j < 5; j++) for (let i = 0; i < N; i++) { const a = i / N * TAU, b = (i + 1) / N * TAU; k.face([P(a, L[j], i), P(b, L[j], (i + 1) % N), P(b, L[j + 1], (i + 1) % N), P(a, L[j + 1], i)], [Math.cos(a), j > 2 ? 0.8 : 0.1, Math.sin(a)], 0.12, 6, 0); }
      if (!out.mesh) { for (let i = 0; i < N; i += 2) k.line(L.map(l => P(i / N * TAU, l, i)), 0.8); for (const j of [0, 4]) k.line(Array.from({ length: N + 1 }, (_, i) => P(i / N * TAU, L[j], i % N)), 1.1); }
    },
    basket(x, y, z, r, h) { const P = (a, q, t) => [x + Math.cos(a) * r * q, y + t, z + Math.sin(a) * r * q], N = 10; for (let i = 0; i < N; i++) { const a = i / N * TAU, b = (i + 1) / N * TAU; k.face([P(a, 0.75, 0), P(b, 0.75, 0), P(b, 1, h), P(a, 1, h)], [Math.cos(a), 0, Math.sin(a)], 0.28, 6, 0); if (!out.mesh) k.line([P(a, 0.75, 0), P(a, 1, h)], 0.6); } k.face(Array.from({ length: N }, (_, i) => P(i / N * TAU, 0.9, h * 0.8)), [0, 1, 0], 0.6, 6, 0); if (!out.mesh) for (const t of [0, 0.35, 0.7, 1]) k.line(Array.from({ length: 13 }, (_, i) => P(i / 12 * TAU, 0.75 + 0.25 * t, h * t)), t === 1 ? 1.2 : 0.6); },
  };
  return k;
}

// ─── Le chargement d'une charrette ───
function load(k, y, w, d, sd) {
  const r = n => hash(sd, n, 81), t = r(0);
  if (t < 0.25) for (let i = 0; i < 5; i++) k.sack(-w * 0.32 + (i % 3) * w * 0.32, y + (i > 2 ? 8 : 0), (i % 2 - 0.5) * d * 0.4, 5, 10, sd + i);
  else if (t < 0.5) { for (let i = 0; i < 3; i++) k.barrel(-w * 0.3 + i * w * 0.3, y, 0, 5, d * 0.85, true); k.barrel(-w * 0.15, y + 8.6, 0, 5, d * 0.85, true); }
  else if (t < 0.75) {                                                   // un déménagement : l'armoire, la table à l'envers, la chaise
    k.box(-w * 0.2, y, 0, w * 0.42, 19, d * 0.7, 0.34); k.line([[-w * 0.2, y, d * 0.36], [-w * 0.2, y + 19, d * 0.36]], 0.9);
    k.box(w * 0.24, y, 0, w * 0.36, 9, d * 0.8, 0.22, { rz: 0.06 }); k.box(w * 0.24, y + 10, 0, w * 0.34, 1.4, d * 0.7, 0.2, { rz: -0.1 }); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.beam([w * 0.24 + a * w * 0.14, y + 11, b * d * 0.28], [w * 0.26 + a * w * 0.17, y + 20, b * d * 0.33], 1);
    k.beam([-w * 0.45, y + 19, -d * 0.3], [w * 0.45, y + 13, d * 0.35], 0.6, 0.6);
  } else {                                                               // du bois, des fagots
    for (let i = 0; i < 9; i++) k.beam([-w * 0.62 + r(i + 5) * 5, y + 1.4 + ((i / 4) | 0) * 2.6, (i % 4 - 1.5) * d * 0.22], [w * 0.6 + r(i + 20) * 8, y + 1.8 + ((i / 4) | 0) * 2.6 + r(i + 40) * 2, (i % 4 - 1.5) * d * 0.2], 2.3, 0.26);
  }
}

const THINGS = {
  // la charrette à bras, posée sur ses brancards
  charrette(out, o, ry, sd) {
    const up = hash(sd, 1) < 0.25, a = up ? 0.55 : -0.24, R = 12, c = Math.cos(a), s = Math.sin(a), k = kit(out, o, ry, ([x, y, z]) => [x * c - (y - R) * s, R + x * s + (y - R) * c, z]);
    k.box(-1, 13, 0, 36, 1.6, 17, 0.3); for (const z of [-8.6, 8.6]) { k.beam([-19, 13, z], [44, 14, z * 0.8], 1.6); k.beam([-19, 23, z * 1.15], [17, 23, z * 1.15], 1.1); for (let x = -18; x <= 17; x += 5) k.beam([x, 14, z], [x, 23, z * 1.15], 0.8, 0.4, 0.7); }
    k.box(-19, 14, 0, 1.2, 9, 17, 0.3); k.box(17, 14, 0, 1.2, 7, 17, 0.3); k.beam([43, 14, -7], [43, 14, 7], 1.2);
    k.wheel(0, R, -11, R); k.wheel(0, R, 11, R); k.beam([0, R, -11], [0, R, 11], 1.6);
    if (hash(sd, 2) < 0.75 && !up) load(k, 14.8, 34, 16, sd);
  },
  // le tombereau, haut sur roues, brancards en l'air ou à terre
  tombereau(out, o, ry, sd) {
    const up = hash(sd, 1) < 0.45, a = up ? 0.42 : -0.2, R = 15, c = Math.cos(a), s = Math.sin(a), k = kit(out, o, ry, ([x, y, z]) => [x * c - (y - R) * s, R + x * s + (y - R) * c, z]);
    k.box(-3, 15, 0, 34, 15, 18, 0.32, { flare: 0.18 }); k.box(-3, 28.5, 0, 36, 0.8, 19, 0.75, { lw: 0 });
    for (const x of [-14, -3, 8]) for (const z of [-1, 1]) k.beam([x, 15, z * 9.3], [x * 1.17, 30, z * 11], 1.3); for (const z of [-1, 1]) { k.beam([-20, 15, z * 7], [52, 17, z * 8], 2); k.line([[-20, 22, z * 10.1], [15, 22, z * 10.1]], 0.7); }
    k.wheel(-3, R, -14, R, 0.04); k.wheel(-3, R, 14, R, -0.04); k.beam([-3, R, -14], [-3, R, 14], 2);
    if (hash(sd, 2) < 0.5 && !up) for (let i = 0; i < 4; i++) k.sack(-12 + i * 6, 25, (i % 2 - 0.5) * 7, 5, 10, sd + i);
  },
  // le fiacre dételé
  fiacre(out, o, ry, sd) {
    const k = kit(out, o, ry); void sd;
    k.box(-4, 13, 0, 24, 13, 19, 0.62, { flare: 0.12 }); k.box(-4, 26, 0, 27, 13, 21, 0.66); k.box(-4, 39, 0, 30, 2, 24, 0.7, { top: 0.03 });
    for (const z of [-1, 1]) { const w = (x0, y0, x1, y1, i, lw) => k.face([[x0, y0, z * 10.7], [x1, y0, z * 10.7], [x1, y1, z * 10.7], [x0, y1, z * 10.7]], [0, 0, z], i, i > 0.8 ? 2 : 6, lw); w(-8.5, 28, 0.5, 37, 0.95, 1); w(-15.5, 28, -10.5, 37, 0.95, 0.9); w(2.5, 28, 7.5, 37, 0.95, 0.9); k.line([[-9.4, 14, z * 10.6], [-9.4, 38, z * 10.8]], 0.9); k.line([[1.4, 14, z * 10.6], [1.4, 38, z * 10.8]], 0.9); k.box(11, 28, z * 11.5, 3, 5, 3, 0.2); k.box(-4, 9, z * 12, 9, 1, 3.5, 0.5); }
    k.box(15, 22, 0, 11, 3, 15, 0.4); k.box(20.5, 14, 0, 2, 9, 14, 0.5, { rz: -0.3 }); k.box(11, 24, 0, 1.6, 8, 14, 0.4);
    k.beam([-22, 11, 0], [24, 11, 0], 2.4); for (const [x, r] of [[-13, 12], [17, 9]]) { k.wheel(x, r, -11.5, r); k.wheel(x, r, 11.5, r); k.beam([x, r, -11.5], [x, r, 11.5], 1.8); }
    for (const z of [-5, 5]) k.beam([24, 9, z], [58, 1.4, z * 1.3], 1.5);
  },
  // le haquet : deux longues poutres et des fûts
  haquet(out, o, ry, sd) {
    const k = kit(out, o, ry); for (const z of [-6, 6]) k.beam([-40, 13, z], [36, 13, z], 2.4); for (const x of [-34, -12, 12, 32]) k.beam([x, 13.5, -7], [x, 13.5, 7], 1.6);
    const n = 3 + (hash(sd, 3) > 0.5 ? 1 : 0); for (let i = 0; i < n; i++) k.barrel(-29 + i * 15, 14.4, 0, 7, 18, true); if (n > 3) k.barrel(-14, 27, 0, 7, 18, true);
    for (const x of [-22, 22]) { k.wheel(x, 11, -11, 11); k.wheel(x, 11, 11, 11); k.beam([x, 11, -11], [x, 11, 11], 1.8); }
  },
  tas(out, o, ry, sd) {
    const k = kit(out, o, ry), r = n => hash(sd, n, 82), n = 2 + Math.floor(r(0) * 3);
    for (let i = 0; i < n; i++) k.barrel((i - n / 2) * 13, 0, r(i) * 5 - 2, 6, 17); if (n > 2) k.barrel(-13, 17, 0, 6, 17);
    if (r(7) < 0.6) { k.box(n * 7 + 6, 0, 0, 13, 9, 10, 0.24, { ry: r(8) - 0.5 }); k.box(n * 7 + 5, 9.2, 1, 10, 7, 9, 0.2, { ry: r(9) - 0.2 }); } else for (let i = 0; i < 3; i++) k.sack(n * 7 + 4 + (i % 2) * 8, i > 1 ? 8 : 0, i > 1 ? 1 : (i - 0.5) * 6, 5, 11, sd + i);
    if (r(10) < 0.4) k.basket(-n * 7 - 5, 0, 3, 5, 6);
  },
  // l'étal : une table, une toile tendue, des paniers
  etal(out, o, ry, sd) {
    const k = kit(out, o, ry), P = [[-19, -8], [19, -8], [19, 8], [-19, 8]]; for (const [x, z] of P) k.beam([x, 0, z], [x, z > 0 ? 34 : 42, z], 1.2);
    k.box(0, 14, 1, 40, 1.6, 17, 0.2); k.face([[-23, 43, -10], [23, 43, -10], [24, 31, 14], [-24, 31, 14]], [0, 1, 0.5], 0.1, 6, 1); k.face([[-23, 42.6, -10], [23, 42.6, -10], [24, 30.6, 14], [-24, 30.6, 14]], [0, -1, -0.5], 0.6, 6, 0);
    if (!out.mesh) for (let x = -18; x <= 18; x += 6) k.line([[x, 43.2, -10], [x * 1.04, 31.2, 14]], 0.7); for (let x = -24; x < 24; x += 6) k.face([[x, 31, 14], [x + 6, 31, 14], [x + 3, 26.5, 14.4]], [0, 0, 1], 0.2, 6, 0.8);
    for (let i = 0; i < 4; i++) k.basket(-14 + i * 9.4, 15.6, 1 + (i % 2) * 4, 4, 4); for (let i = 0; i < 3; i++) if (hash(sd, i, 83) < 0.7) k.basket(-14 + i * 14, 0, 14, 5, 7);
    for (let i = 0; i < 4; i++) k.beam([-12 + i * 8, 39, -7], [-12 + i * 8, 31 - 3 * hash(sd, i, 84), -7], 1.2, 0.7);          // ce qui pend au crochet, en temps de siège
  },
  // la caisse du bouquiniste, posée sur le parapet, couvercle relevé (rentrée chaque soir jusqu'en 1891)
  bouquiniste(out, o, ry, sd) {
    const k = kit(out, o, ry); for (const e of [-1, 0, 1]) {
      const x = e * 21; if (hash(sd, e + 3) < 0.15) continue; k.box(x, 11, 0, 19.5, 6, 9, 0.42, { top: 0.55 });
      k.face([[x - 9.7, 17, -4.5], [x + 9.7, 17, -4.5], [x + 9.7, 24.5, -8.5], [x - 9.7, 24.5, -8.5]], [0, 0.3, 1], 0.5, 6, 1); k.face([[x - 9.7, 17, -4.9], [x + 9.7, 17, -4.9], [x + 9.7, 24.5, -8.9], [x - 9.7, 24.5, -8.9]], [0, -0.3, -1], 0.5, 6, 0);
      for (const z of [-2.4, 1.6]) { let u = x - 9; while (u < x + 8.6) { const w = 0.8 + 1.1 * hash(sd, u * 9 | 0, 85), h = 2 + 2.6 * hash(sd, u * 9 | 0, 86); k.face([[u, 17, z + 1.4], [u + w, 17, z + 1.4], [u + w, 17 + h, z + 1.2], [u, 17 + h, z + 1.2]], [0, 0.2, 1], hash(sd, u * 9 | 0, 87) < 0.4 ? 0.7 : 0.05, 6, 0.6); u += w; } }
    }
    // les gravures pincées sur un fil, le tabouret
    k.beam([-32, 0, 7], [-32, 30, -2], 1); k.beam([32, 0, 7], [32, 30, -2], 1); k.line([[-32, 29, -2], [-10, 27.4, -2], [10, 27.4, -2], [32, 29, -2]], 0.8);
    for (let i = 0; i < 6; i++) if (hash(sd, i, 88) < 0.75) { const x = -26 + i * 10; k.face([[x, 27.4, -1.6], [x + 6, 27.4, -1.6], [x + 6.3, 19.5, -1.2], [x - 0.3, 19.5, -1.2]], [0, 0, 1], 0.02, 6, 0.8); if (!out.mesh) k.line([[x + 1.4, 21.5, -1], [x + 2.6, 25, -1], [x + 4.4, 22.4, -1]], 0.7); }
    k.box(38, 8, 12, 7, 1.4, 7, 0.3); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.beam([38 + a * 2, 8, 12 + b * 2], [38 + a * 3.6, 0, 12 + b * 3.6], 0.9);
  },
  // la barricade : des pavés, des planches, une roue, un drapeau sans couleur
  barricade(out, o, ry, sd) {
    const k = kit(out, o, ry), r = (i, n) => hash(sd, i, n, 89);
    for (let i = 0; i < 150; i++) { const t = r(i, 1), x = (r(i, 2) - 0.5) * 150, hmax = 24 * (1 - (x / 86) ** 2), y = t * hmax, w = 13 * (1 - t) + 3, s = 4 + 3 * r(i, 3); k.box(x, y, (r(i, 4) - 0.5) * 2 * w, s * 1.3, s, s, 0.1 + 0.2 * r(i, 5), { kind: 1, ry: r(i, 6) * 3, rz: (r(i, 7) - 0.5) * 0.7, top: 0.02, lw: 0.8 }); }
    k.wheel(-34, 26, 10, 13, 0.3); k.barrel(26, 20, 2, 7, 18); k.barrel(43, 14, -2, 7, 18); for (let i = 0; i < 6; i++) k.beam([-60 + i * 21, 4, 18], [-46 + i * 20, 30 + 8 * r(i, 8), -8 + 12 * r(i, 9)], 2, 0.3);
    k.beam([2, 18, 0], [8, 74, 0], 1.3); k.face([[8, 73, 0], [22, 70, 3], [34, 73, -1], [35, 58, 1], [22, 55, 4], [6.5, 58, 0]], [0, 0, 1], 0.75, 6, 1.1);
  },
  echelle(out, o, ry) { const k = kit(out, o, ry); for (const x of [-4, 4]) k.beam([x, 0, 12], [x * 0.8, 64, -5], 1.2); for (let i = 1; i < 10; i++) k.beam([-4, i * 6.4, 12 - i * 1.7], [4, i * 6.4, 12 - i * 1.7], 0.8); },
  // la barque amarrée ; le bateau-lavoir
  barque(out, o, ry, sd) { hull(kit(out, o, ry), 58, 15, 8, sd); const k = kit(out, o, ry); for (const x of [-12, 8]) k.box(x, 5, 0, 4, 1, 13, 0.3); k.beam([-14, 7, -4], [30, 9, 6], 0.9); if (hash(sd, 4) < 0.4) k.beam([10, 2, 0], [12, 62, 0], 1.6); },
  lavoir(out, o, ry, sd) {
    const k = kit(out, o, ry); hull(k, 190, 40, 11, sd); k.box(0, 9, 0, 146, 2, 34, 0.2);
    for (let x = -70; x <= 70; x += 14) for (const z of [-16, 16]) k.beam([x, 11, z], [x, 34, z], 1.6); k.box(-40, 11, 0, 50, 23, 26, 0.36);
    for (const z of [-1, 1]) { k.face([[-77, 33, z * 21], [77, 33, z * 21], [75, 45, 0], [-75, 45, 0]], [0, 1, z], 0.12, 3, 1); for (let x = -56; x < 60; x += 14) if (hash(sd, x, z, 7) < 0.6) k.face([[x, 32, z * 17], [x + 9, 32, z * 17], [x + 8.6, 19 + 4 * hash(sd, x, 8), z * 17.6], [x + 0.6, 20, z * 17.4]], [0, 0, z], 0.02, 6, 0.8); }
    k.box(-52, 42, 0, 5, 16, 5, 0.6); for (let x = -28; x < 66; x += 13) k.face([[x, 12, 14], [x + 10, 12, 14], [x + 10, 21, 14], [x, 21, 14]], [0, 0, 1], 0.5, 6, 0.8);
  },
};
function hull(k, L, B, H, sd) {
  void sd; const S = Array.from({ length: 11 }, (_, i) => { const t = i / 10 * 2 - 1, w = Math.pow(1 - Math.abs(t) ** 3, 0.7), sh = 3 * t * t * (L > 100 ? 0.8 : 1.6); return { x: t * L / 2, w: w * B / 2, y: H + sh }; });
  for (const z of [-1, 1]) { for (let i = 0; i < 10; i++) { const a = S[i], b = S[i + 1]; k.face([[a.x * 0.95, -1, z * a.w * 0.75], [b.x * 0.95, -1, z * b.w * 0.75], [b.x, b.y, z * b.w], [a.x, a.y, z * a.w]], [0, -0.1, z], 0.5, 6, 0); k.face([[a.x, a.y, z * a.w], [b.x, b.y, z * b.w], [b.x, 4, 0], [a.x, 4, 0]], [0, 1, -z * 0.4], 0.62, 6, 0); } k.line(S.map(p => [p.x, p.y, z * p.w]), 1.6); k.line(S.map(p => [p.x, p.y - 2.4, z * p.w * 0.95]), 0.8); k.line(S.map(p => [p.x * 0.95, 0, z * p.w * 0.76]), 1); }
}

// ─── Où l'on met tout ça ───
export function makeRue(ville, seed) {
  const { city, warp, G } = ville, things = [], folk = [], S = seed * 97 + city.seed;
  const taken = city.props.map(p => [p[1], p[2], p[0] === 'tree' ? 14 : 12]), near = new Map();
  const cell = (x, z) => `${(x / C) | 0},${(z / C) | 0}`; for (const t of taken) { const k = cell(t[0], t[1]); if (!near.has(k)) near.set(k, []); near.get(k).push(t); }
  const clear = (x, z, r) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of near.get(cell(x + a * C, z + b * C)) || []) if (Math.hypot(t[0] - x, t[1] - z) < r + t[2]) return false; return true; };
  const put = (type, x, z, a, rank, r, h, y = 0) => { if (!clear(x, z, r * 0.55)) return false; const t = [x, z, r * 0.6], k = cell(x, z); if (!near.has(k)) near.set(k, []); near.get(k).push(t); const d = warp.dirToWorld(x, z, Math.cos(a), -Math.sin(a)), o = G(x, y, z); things.push({ type, x: o[0], y: y + h / 2, z: o[2], o, ry: Math.atan2(-d[1], d[0]), rank, r: Math.max(r, h / 2), sd: Math.round(x * 3 + z * 7) + S }); return true; };
  // les barricades : quelques-unes, en travers d'une avenue
  let nb = 0; for (let k = 0; k < 400 && nb < 7; k++) { const i = 4 + Math.floor(hash(k, 1, S) * (city.w - 8)), j = 4 + Math.floor(hash(k, 2, S) * (city.h - 8)); if (city.kind(i, j) !== 'B' || city.at(i, j) || city.cathedral && Math.hypot(i - city.cathedral.i0, j - city.cathedral.j0) < 9) continue; const ns = city.walk(i, j - 3) && city.walk(i, j + 3) && !(city.walk(i - 4, j) && city.walk(i + 4, j)); if (put('barricade', (i + 0.5) * C, (j + 0.5) * C, ns ? 0 : Math.PI / 2, 0.25 + 0.7 * hash(k, 3, S), 80, 70)) nb++; }
  for (let j = 0; j < city.h; j++) for (let i = 0; i < city.w; i++) {
    const R = n => hash(i, j, n, S), k = city.kind(i, j), x = i * C, z = j * C, D = [[1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2], [0, 1, 0], [0, -1, Math.PI]];
    if (k === '~') {                                                     // le long du quai : des barques, un bateau-lavoir de loin en loin
      const q = D.filter(([a, b]) => { const m = city.kind(i + a, j + b); return m !== '~' && m !== '=' && m !== '#'; }); if (q.length !== 1) continue; const [a, b] = q[0], along = a ? Math.PI / 2 : 0, wide = [-2, -1, 1, 2].every(e => city.kind(i + (b ? e : 0), j + (a ? e : 0)) === '~');
      if (wide && R(1) < 0.12) put('lavoir', x + 30 + a * 4, z + 30 + b * 4, along, R(2), 95, 60, WATER); else if (R(1) > 0.55) put('barque', x + 30 + a * 15, z + 30 + b * 15, along + (R(3) - 0.5) * 0.2 + (R(4) < 0.5 ? Math.PI : 0), R(2), 30, 24, WATER);
      continue;
    }
    if (!city.walk(i, j) || k === 'P') continue;
    const quay = k !== '=' && D.find(([a, b]) => city.kind(i + a, j + b) === '~');
    if (quay && hash(i >> 2, j >> 2, 5, S) < 0.62) { const [a, b, t] = quay; if (put('bouquiniste', x + 30 + a * 27, z + 30 + b * 27, t + Math.PI, R(6) * 0.8, 32, 30)) things[things.length - 1].day = true; }
    const wall = k !== '=' && D.find(([a, b]) => city.at(i + a, j + b) > 0 && city.kind(i + a, j + b) !== 'N');
    if (wall && R(7) < 0.5) {
      const [a, b, t] = wall, u = 12 + 36 * R(8), T = R(9), type = T < 0.27 ? 'charrette' : T < 0.42 ? 'tombereau' : T < 0.55 ? 'tas' : T < 0.67 ? 'etal' : T < 0.78 ? 'haquet' : T < 0.9 ? 'fiacre' : 'echelle';
      const off = { tas: 19, etal: 12, echelle: 21, charrette: 8, tombereau: 2, haquet: 6, fiacre: 0 }[type], rot = type === 'etal' || type === 'echelle' || type === 'tas' ? t + Math.PI : t + (R(10) < 0.5 ? 0 : Math.PI) + (R(11) - 0.5) * 0.5;
      put(type, x + 30 + a * off + (b ? u - 30 : 0), z + 30 + b * off + (a ? u - 30 : 0), rot, R(12), { tas: 20, etal: 24, echelle: 8, charrette: 32, tombereau: 36, haquet: 42, fiacre: 42 }[type], 44);
    }
    // les passants, seuls ou par petits groupes qui complotent
    if (R(20) < 0.55) { const n = R(21) < 0.5 ? 1 : R(21) < 0.8 ? 2 : 3 + Math.floor(R(22) * 2), cx = x + 10 + 40 * R(23), cz = z + 10 + 40 * R(24), rank = R(25); for (let q = 0; q < n; q++) { const px = cx + (q ? Math.cos(R(30) * 6 + q * 2.1) * (20 + 12 * R(31 + q)) : 0), pz = cz + (q ? Math.sin(R(30) * 6 + q * 2.1) * (20 + 12 * R(41 + q)) : 0); if (city.walk(Math.floor(px / C), Math.floor(pz / C)) && clear(px, pz, 5)) { const o = G(px, 0, pz); const mid = G(cx, 0, cz), go = Math.floor(R(26) * 4) * Math.PI / 2 + (R(27) - 0.5) * 0.7; folk.push({ x: o[0], z: o[2], rank, a: n > 1 ? (q ? Math.atan2(mid[0] - o[0], mid[2] - o[2]) + (R(50 + q) - 0.5) * 0.7 : R(28) * 6.28) : go, sd: i * 131 + j * 977 + q * 17 + S }); } } }
  }
  for (const t of things) t.emit = out => THINGS[t.type](out, t.o, t.ry, t.sd);
  return { things, folk };
}
