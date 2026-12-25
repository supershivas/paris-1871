/* La main du graveur : `outil` trace un trait (tremblé, pression, effilé), `tailler`
   pose une passe entière de hachures. Rien ici ne dépend de la page : les cinq passes
   se font en même temps, chacune par un ouvrier. */
import { h2, noise, fbm, clamp, smooth } from './outils.js?v=1.1.1';

export const PASSES = 5;
export const plume = (mm, fine) => 0.185 * mm * (1.3 - fine * 0.6);
export function outil(ctx, mm, tr, n0 = 0) {
  // la main : une déformation lente, commune à tous les traits, pour que rien ne soit droit
  const L1 = 15 * mm, L2 = 4.2 * mm, A1 = 0.85 * mm * tr, A2 = 0.26 * mm * tr;
  const bendX = (x, y) => (noise(x / L1, y / L1, 101) - 0.5) * 2 * A1 + (noise(x / L2, y / L2, 102) - 0.5) * 2 * A2;
  const bendY = (x, y) => (noise(x / L1, y / L1, 103) - 0.5) * 2 * A1 + (noise(x / L2, y / L2, 104) - 0.5) * 2 * A2;
  let nStroke = n0, open = 0; ctx.beginPath();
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
    ctx.moveTo(lx[0], lx[1]); for (let k = 1; k < n; k++) ctx.lineTo(lx[k * 2], lx[k * 2 + 1]); for (let k = n - 1; k >= 0; k--) ctx.lineTo(rx[k * 2], rx[k * 2 + 1]);
    if (++open > 250) flush();
  }

  return { stroke, flush, compte: () => nStroke - n0 };
}

// b : le relevé ; T : les valeurs ; L : la passe, de 0 (les gris) à 4 (les noirs)
export function tailler(ctx, b, T, L, { W, H, mm, gs, fine, tr }) {
  const { w: gw, h: gh, D, K, N, R, Up, Fw } = b, base = plume(mm, fine), { stroke, flush, compte } = outil(ctx, mm, tr, 100000 * (L + 1));
  const n_ = (i, c) => { const y = (i / gw) | 0; return N[((gh - 1 - y) * gw + i - y * gw) * 4 + c] / 127.5 - 1; };       // la normale, lue dans le relevé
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
    const n0 = n_(i, 0), n1 = n_(i, 1), n2 = n_(i, 2); let tx, ty, tz;
    if (n1 > 0.92 || n1 < -0.92) { const l = Math.hypot(R[0], R[2]) || 1; tx = R[0] / l; ty = 0; tz = R[2] / l; } else { const l = Math.hypot(n0, n2) || 1; tx = n2 / l; ty = 0; tz = -n0 / l; }
    const bx = n1 * tz - n2 * ty, by = n2 * tx - n0 * tz, bz = n0 * ty - n1 * tx, c = Math.cos(an), s = Math.sin(an) * (by < 0 ? -1 : 1);
    const vx = tx * c + bx * s, vy = ty * c + by * s, vz = tz * c + bz * s;
    const X = (x / W * 2 - 1) * b.tx, Y = (1 - y / H * 2) * b.ty, r = vx * R[0] + vy * R[1] + vz * R[2], u = vx * Up[0] + vy * Up[1] + vz * Up[2], f = vx * Fw[0] + vy * Fw[1] + vz * Fw[2];
    const sx = r - X * f, sy = -(u - Y * f), l = Math.hypot(sx, sy) || 1; o[0] = sx / l; o[1] = sy / l;
  };
  const st = 0.46 * mm, dir = [1, 0];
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
          if (K[j] !== K[i] || n_(j, 0) * n_(i, 0) + n_(j, 1) * n_(i, 1) + n_(j, 2) * n_(i, 2) < 0.93) break;                     // le bord d'un volume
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
        for (let head = 0; head < queue.length; head += 2) { plant(queue[head], queue[head + 1]); if (head > 60000) { queue.splice(0, head + 2); head = -2;  } }
        queue.length = 0;
      }
      
    }
    flush();
  return compte();
}
