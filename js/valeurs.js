/* Les valeurs : du relevé (distance, orientation, encre, ombre) à une seule carte de
   gris, celle d'un graveur. Calculée par bandes de lignes, pour que plusieurs
   ouvriers y travaillent ; `finir` passe ensuite sur la planche entière.

   Un relevé b : { w, h, D, K, N, S, R, Up, Fw, E, tx, ty, sun }. N et S viennent tels
   quels de la carte graphique, lignes de bas en haut : N = normale et encre, S = ombre
   et lampes. o : { night, dark, force, meteo, room, lamps }. */
import { h2, noise, fbm, clamp, smooth, TAU } from './outils.js?v=1.1.1';
import { climat, brume, flaques } from './meteo.js?v=1.1.1';

const LUT = Float32Array.from({ length: 256 }, (_, k) => k / 127.5 - 1);

/* Est-on dans la pièce ? murs : un polygone et deux hauteurs, ou la nef. */
export function enveloppe(m) {
  if (!m) return () => false;
  if (m.nef) return (x, y, z) => { x -= m.x0; const ax = Math.abs(x); return y > -2 && y < 650 && ax < m.aw + 20 && z > -20 && (z < m.l + 20 || Math.hypot(x, z - m.l) < m.nw + 20) && !(y > 280 && ax > m.nw + 20); };
  const { bord, bx, y0, y1 } = m;
  return (x, y, z) => { if (y < y0 || y > y1 || x < bx[0] || x > bx[1] || z < bx[2] || z > bx[3]) return false; let c = false; for (let q = 0, n = bord.length - 1; q < bord.length; n = q++) { const a = bord[q], b = bord[n]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
}
const colonnes = b => Float64Array.from({ length: b.w }, (_, x) => (2 * (x + 0.5) / b.w - 1) * b.tx), rangs = b => Float64Array.from({ length: b.h }, (_, y) => (1 - 2 * (y + 0.5) / b.h) * b.ty);

// les prises autour d'un point : une spirale, tournée au hasard à chaque fois
const GRAND = 14, PETIT = 10, spirale = (n, d) => Array.from({ length: n }, (_, s) => { const r = Math.sqrt((s + d) / n); return [Math.cos(s * 2.4) * r, Math.sin(s * 2.4) * r]; });
const S1 = Float64Array.from(spirale(GRAND, 0.5).flat()), S2 = Float64Array.from(spirale(PETIT, 0.6).flat());

/* Les creux : ce qui, tout autour, dépasse devant le plan du mur. Au tiers de la
   définition, et dans le repère de l'objectif : une position = z × (a, c, 1). */
function creux(b, AX, CY, r0, r1) {
  const { w, h, D, K, N, R, Up, Fw } = b, q = 3, aw = Math.ceil(w / q), A = new Float32Array(aw * (r1 - r0)), RAD = 46, foc = h / (2 * b.ty);
  for (let y = r0; y < r1; y++) for (let x = 0; x < aw; x++) {
    const X = Math.min(w - 1, x * q), Y = Math.min(h - 1, y * q), i = Y * w + X, d = D[i]; if (!K[i] || d > 5000) continue;
    const rp = Math.min(w * 0.12, RAD / d * foc); if (rp < 1.5) continue;
    const o = ((h - 1 - Y) * w + X) * 4, n0 = LUT[N[o]], n1 = LUT[N[o + 1]], n2 = LUT[N[o + 2]], nu = n0 * R[0] + n1 * R[1] + n2 * R[2], nv = n0 * Up[0] + n1 * Up[1] + n2 * Up[2], nf = n0 * Fw[0] + n1 * Fw[1] + n2 * Fw[2];
    const a = AX[X], c = CY[Y], pz = d / Math.sqrt(a * a + c * c + 1), px = a * pz, py = c * pz, a0 = h2(x, y, 5) * TAU, c0 = Math.cos(a0), s0 = Math.sin(a0);
    const autour = (S, n, r, max, min, seuil, div) => {
      let k = 0;
      for (let s = 0; s < n; s++) {
        const u = S[s * 2], v = S[s * 2 + 1], fx = X + 0.5 + (u * c0 - v * s0) * r, fy = Y + 0.5 + (u * s0 + v * c0) * r; if (fx < 0 || fy < 0 || fx >= w || fy >= h) continue;
        const xx = fx | 0, yy = fy | 0, j = yy * w + xx; if (!K[j]) continue;
        const e = AX[xx], g = CY[yy], z = D[j] / Math.sqrt(e * e + g * g + 1), dx = e * z - px, dy = g * z - py, dz = z - pz, l2 = dx * dx + dy * dy + dz * dz; if (l2 > max * max || l2 < min * min) continue;
        const l = Math.sqrt(l2), t = (dx * nu + dy * nv + dz * nf) / l - seuil; if (t > 0) k += div ? t * (1 - l / div) : t;
      }
      return k;
    };
    let k = autour(S1, GRAND, rp, RAD * 2, 0.5, 0.08, RAD * 2);
    // … et les petits creux (embrasures, moulures), qui ne comptent que de près
    if (d < 900) { const r2 = Math.min(w * 0.04, 11 / d * foc); if (r2 > 1.2) k += autour(S2, PETIT, r2, 22, 0.3, 0.1, 0) / PETIT * GRAND * 0.55 * (1 - smooth(450, 900, d)); }
    A[(y - r0) * aw + x] = k / GRAND;
  }
  return A;
}

export function bande(b, o, y0, y1) {
  const { w, h, D, K, N, S, R, Up, Fw, E, sun } = b, { night, room } = o, T = new Float32Array(w * (y1 - y0)), dd = new Uint8Array(w * (y1 - y0)), cl = climat(o), neige = cl.t === 'neige' ? 0.45 + 0.55 * cl.f : 0, large = enveloppe(room?.murs), AX = colonnes(b), CY = rangs(b);
  const q = 3, aw = Math.ceil(w / q), ah = Math.ceil(h / q), r0 = Math.max(0, ((y0 / q) | 0) - 1), r1 = Math.min(ah, (((y1 - 1) / q) | 0) + 2), A = creux(b, AX, CY, r0, r1);
  // chaque case moyenne ses neuf voisines, une fois pour toutes
  const ao = new Float32Array(aw * (r1 - r0)); for (let y = r0; y < r1; y++) for (let x = 0; x < aw; x++) { let s = 0, n = 0; for (let a = Math.max(r0, y - 1); a <= Math.min(r1 - 1, y + 1); a++) for (let c = Math.max(0, x - 1); c <= Math.min(aw - 1, x + 1); c++) { s += A[(a - r0) * aw + c]; n++; } ao[(y - r0) * aw + x] = s / n; }
  // les nuées changent lentement : un point sur quatre, puis on relie
  const p = 4, sw = Math.ceil(w / p) + 2, s0 = (y0 / p) | 0, sh = ((y1 - 1) / p | 0) + 2 - s0, nue = new Float32Array(sw * sh * 2);
  const ciel = (() => { for (let y = y0; y < y1; y++) for (let x = 0, i = y * w; x < w; x += 2) if (!K[i + x]) return true; return false; })();
  if (ciel) for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const a = (2 * (x * p + 0.5) / w - 1) * b.tx, c = (1 - 2 * ((y + s0) * p + 0.5) / h) * b.ty, l = 1 / Math.sqrt(a * a + c * c + 1), X = (Fw[0] + R[0] * a + Up[0] * c) * l, Y = (Fw[1] + R[1] * a + Up[1] * c) * l, Z = (Fw[2] + R[2] * a + Up[2] * c) * l;
    const az = Math.atan2(X, -Z), el = Math.asin(Y); nue[(y * sw + x) * 2] = fbm(az * 3.2 + 7, el * 7 + az * 0.7, 40); nue[(y * sw + x) * 2 + 1] = fbm(az * 3.2 + 7.25, el * 7 - 0.35 + az * 0.7, 40);
  }
  const gain = 0.72 + o.dark * 0.56, plat = Math.hypot(sun[0], sun[2]) || 1;
  for (let y = y0; y < y1; y++) {
    const c = CY[y], bx0 = Fw[0] + Up[0] * c, by0 = Fw[1] + Up[1] * c, bz0 = Fw[2] + Up[2] * c, ligne = (h - 1 - y) * w, ra = (((y / q) | 0) - r0) * aw;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, u = i - y0 * w, a1 = AX[x], l = 1 / Math.sqrt(a1 * a1 + c * c + 1), rx = (bx0 + R[0] * a1) * l, ry = (by0 + R[1] * a1) * l, rz = (bz0 + R[2] * a1) * l, k = K[i];
      if (!k) {                                                          // le ciel : de longues nuées, claires d'un côté
        const el = Math.asin(ry), fx = x / p, fy = y / p - s0, gx = fx | 0, gy = fy | 0, m = fx - gx, n = fy - gy, j = (gy * sw + gx) * 2, g = f => (nue[j + f] * (1 - m) + nue[j + 2 + f] * m) * (1 - n) + (nue[j + sw * 2 + f] * (1 - m) + nue[j + sw * 2 + 2 + f] * m) * n, c1 = g(0), c2 = g(1), body = smooth(0.46, 0.66, c1);
        let t = body * (0.24 + clamp((c2 - c1) * 3.2 + 0.12, 0, 0.42)) + (1 - body) * 0.2 * smooth(0.15, 0.9, el);
        t *= smooth(-0.02, 0.22, el);
        // couvert : la nuée se ferme, plus lourde en haut ; le brouillard, lui, blanchit tout
        if (cl.couv) t = cl.t === 'brouillard' ? t * 0.3 * (1 - cl.f) : t * (1 - cl.couv * 0.6) + cl.ciel * (0.55 + 0.45 * smooth(-0.05, 0.6, el)) + (c1 - 0.5) * 0.5 * cl.couv;
        if (night) t = 0.52 + 0.3 * smooth(0, 0.7, el) - body * 0.22 * (1 - cl.couv); if (night && cl.t === 'brouillard') t += (0.3 + 0.12 * smooth(0, 0.8, el) - t) * (0.6 + 0.4 * cl.f);
        T[u] = clamp(t * (night ? 1 : gain * 1.05)); continue;
      }
      const e = (ligne + x) * 4, nx = LUT[N[e]], ny = LUT[N[e + 1]], nz = LUT[N[e + 2]], ink = N[e + 3] / 127.5, ombre = S[e] / 255, lp = S[e + 1] / 255;
      const d = D[i], X = E[0] + rx * d, Y = E[1] + ry * d, Z = E[2] + rz * d, wall = k === 1 || k === 2 || k === 6;
      const lampLit = ink > 1.2, dedans = room ? large(X, Y, Z) : false, pose = neige && !dedans && k !== 5 ? smooth(0.35, 0.75, ny) * smooth(0.28 - 0.3 * neige, 0.5 - 0.3 * neige, fbm(X * 0.03, Z * 0.03, 63)) * neige : 0;
      const a = (lampLit ? (ink < 1.75 ? 0.15 : 0.86) : ink) * (1 - pose), soleil = Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]) * (1 - ombre), lit = soleil + (Math.min(0.4, 0.16 + 0.16 * ny) - soleil) * cl.couv; if (dedans) dd[u] = 1;
      const occ = Math.min(1, ao[ra + ((x / q) | 0)] * 3.4), along = wall ? X * nz - Z * nx : X, dos = 0.5 - 0.5 * (nx * sun[0] + nz * sun[2]) / plat;
      let t;
      if (k > 7) {
        if (dedans) t = 1 - (1 - a) * clamp((night ? 0.17 : (room.amb || 0.31) + 0.04) + (room.gain || (night ? 0.8 : 1)) * 1.15 * lp + (night ? 0 : 0.7 * Math.sqrt(lit)) + 0.08 * ny - occ * 0.26);
        else {                                                           // un passant : le jour et l'ombre plus tranchés, pour le modelé
          const a2 = a + (0.72 - a) * smooth(320, 1300, d) * (k === 9 ? 0.4 : 1);
          if (!night) t = 1 - (1 - a2) * clamp(0.36 + 0.86 * Math.pow(lit, 0.75) + 0.16 * dos + 0.08 * ny - occ * 0.34);
          else t = 0.93 - lp * (1.12 - a2 * 0.75) - 0.12 * dos * (1 - a2) + occ * 0.1 - (k === 9 ? 0.2 : 0);
        }
      } else {
        // la patine : de grandes taches, et des coulures qui descendent des corniches
        let pat = (fbm(along * 0.016, (wall ? Y : Z) * 0.013, 11) - 0.5) * 0.36;
        if (wall) pat += Math.max(0, noise(along * 0.12, Y * 0.008, 21) - 0.62) * 0.55;
        if (dedans) {                                                    // au-dedans : le jour des fenêtres, ou la flamme des bougies
          const li = clamp((night ? 0.12 : room.amb || 0.31) + (room.gain || (night ? 0.72 : 1)) * 1.05 * lp + (night ? 0 : 0.95 * Math.sqrt(lit)) + 0.06 * ny - occ * 0.26);
          t = 1 - li * (1 - Math.min(a, 0.93)) + pat * 0.55;
        } else if (!night) {
          // dans l'ombre, la rue renvoie un peu de jour : chaque plan garde sa valeur, surtout de près
          const close = 1 - smooth(350, 1000, d), bounce = dos + 0.35 * ny;
          const amb = (k === 4 || k === 3 ? 0.6 : 0.5) + (wall ? close * (0.06 + 0.2 * bounce) : 0), li = Math.min(1.08, (amb + 0.68 * Math.sqrt(lit)) * (1 - (0.72 - 0.17 * (wall ? close : 0)) * occ));
          t = 1 - li * (1 - a) + pat * (k === 5 ? 0.5 : 1);
          if (lit < 0.02) t += 0.05; else if (k === 1) t += 0.05;                                     // l'ombre franche
          if (k === 5) t += (noise(X * 0.012, Z * 0.05, 31) - 0.5) * 0.3;
          if (k === 4) t += (noise(X * 0.02, Z * 0.02, 32) - 0.42) * 0.3 * (1 - occ);
        } else {
          t = lampLit ? 0 : 0.8 + a * 0.2 + pat * 0.6 + occ * 0.2 - lp * (0.98 - a * 0.55);
          if (k === 3 && a < 0.1) t -= 0.42; if (k === 4) t -= 0.2;
        }
      }
      if (pose) t -= pose * (night ? 0.3 : 0.2);                             // la neige posée : le papier nu
      const fog = smooth(500, 4600, d), front = dedans ? 0 : (1 - smooth(60, 420, d)) * (wall ? 0.03 : 0.12);
      t = (t * gain + front * (1 - lit * 0.7)) * (1 - 0.72 * fog);
      if (cl.loin && !dedans) { const m = brume(cl, d); t += ((night ? (cl.t === 'brouillard' ? 0.3 : 0.58) : cl.ciel * 0.45) - t) * m; }
      if (k > 7) t = t < 0.45 ? t : 0.45 + (t - 0.45) * 0.62;
      let r = clamp(t < 0.62 ? t : 0.62 + (t - 0.62) * (k === 2 ? 0.95 : 0.6)); if (k === 5 || k === 4) r = Math.min(r, 0.36 + 0.2 * smooth(0.55, 0.95, t));      // les noirs restent transparents : on y voit encore les tailles
      // les bords de la planche : un cadre d'ombre au premier plan, comme chez lui
      if (!night && !room) r = clamp(r + (smooth(0.62, 1.15, Math.abs(2 * x / w - 1)) * 0.13 + smooth(0.7, 1.1, y / h) * 0.2) * smooth(1800, 200, d));
      T[u] = r;
    }
  }
  return { T, dedans: dd };
}

// ce qui regarde la planche entière : flaques, halos, réserves, arêtes claires
export function finir(b, o, T) {
  const { w, h, D, K, R, Up, Fw } = b, cl = climat(o);
  const ray = (x, y, r) => { const a = (2 * (x + 0.5) / w - 1) * b.tx, c = (1 - 2 * (y + 0.5) / h) * b.ty, l = 1 / Math.sqrt(a * a + c * c + 1); r[0] = (Fw[0] + R[0] * a + Up[0] * c) * l; r[1] = (Fw[1] + R[1] * a + Up[1] * c) * l; r[2] = (Fw[2] + R[2] * a + Up[2] * c) * l; };
  if (cl.t === 'pluie') flaques(b, T, cl, noise, ray);
  if (o.night && cl.loin && !o.room) halos(b, T, cl, o.lamps);
  // la réserve : un filet de papier autour de ce qui est nettement devant (une charrette, un passant)
  const m = Math.max(1, Math.round(w / 850)), R8 = [-m, m, -m * w, m * w, -m * w - m, -m * w + m, m * w - m, m * w + m], cp = T.slice();
  for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) { const i = y * w + x; if (cp[i] < 0.1) continue; const d = D[i]; for (let q = 0; q < 8; q++) { const j = i + R8[q], e = D[j]; if (d <= e) continue; if (K[j] > 7 && d > e + 3.2 + e * 0.006) { T[i] = 0; break; } if (e < 1100 && d - e > 14 + e * 0.05) { T[i] = cp[i] * 0.3; break; } } }
  arris(b, cp, T, m);
  return T;
}

// la nuit, l'air chargé s'éclaire autour des réverbères
function halos(b, T, cl, lamps) {
  const { w, h, D, R, Up, Fw, E } = b;
  for (const l of lamps) {
    const x = l[0] - E[0], y = 58 - E[1], z = l[1] - E[2], f = x * Fw[0] + y * Fw[1] + z * Fw[2], d = Math.hypot(x, y, z); if (f < 20 || d > 2200) continue;
    const cx = ((x * R[0] + y * R[1] + z * R[2]) / f / b.tx + 1) / 2 * w, cy = (1 - (x * Up[0] + y * Up[1] + z * Up[2]) / f / b.ty) / 2 * h, r = (60 + 50 * cl.f) * h / (2 * b.ty) / f, g = 0.62 * (1 - brume(cl, d) * 0.7);
    for (let Y = Math.max(0, Math.floor(cy - r)); Y < Math.min(h, cy + r); Y++) for (let X = Math.max(0, Math.floor(cx - r)); X < Math.min(w, cx + r); X++) { const q = 1 - Math.hypot(X - cx, Y - cy) / r, i = Y * w + X; if (q > 0 && D[i] > d - 30) T[i] = Math.max(0, T[i] - g * q * q); }
  }
}

/* Le filet de lumière sur les arêtes : un point du mur juste derrière une saillie
   (moulure, volet, chambranle) reste presque blanc. C'est lui qui détache les volumes. */
function arris(b, cp, T, m) {
  const { w, h, D, K, N, R, Up, Fw } = b, AX = colonnes(b), CY = rangs(b), V = [m, 0, -m, 0, 0, m, 0, -m];
  for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) {
    const i = y * w + x, d = D[i], k = K[i]; if (d > 800 || cp[i] < 0.3 || !(k === 1 || k === 2 || k === 6 || k > 7)) continue;
    let nu = 2, nv = 0, nf = 0, pz = 0;
    for (let q = 0; q < 8; q += 2) {
      const X = x + V[q], Y = y + V[q + 1], j = Y * w + X; if (!K[j] || Math.abs(D[j] - d) < 0.5) continue;
      if (nu === 2) { const o = ((h - 1 - y) * w + x) * 4, n0 = LUT[N[o]], n1 = LUT[N[o + 1]], n2 = LUT[N[o + 2]]; nu = n0 * R[0] + n1 * R[1] + n2 * R[2]; nv = n0 * Up[0] + n1 * Up[1] + n2 * Up[2]; nf = n0 * Fw[0] + n1 * Fw[1] + n2 * Fw[2]; pz = d / Math.sqrt(AX[x] * AX[x] + CY[y] * CY[y] + 1); }
      const a = AX[X], c = CY[Y], z = D[j] / Math.sqrt(a * a + c * c + 1), o = (a * z - AX[x] * pz) * nu + (c * z - CY[y] * pz) * nv + (z - pz) * nf;
      if (o > 0.7 + d * 0.0022) { T[i] = Math.min(T[i], cp[i] * (0.3 + 0.5 * smooth(400, 800, d))); break; }
    }
  }
}
