/* La météo : ce qu'elle change aux valeurs (ciel couvert, lointains mangés, neige
   posée, flaques), et ce qui tombe, tracé par-dessus la gravure. Une goutte est un
   trait noir sur le papier clair, un trait de papier dans les noirs. */
const TAU = Math.PI * 2;
export const TEMPS = [['clair', 'Clair'], ['couvert', 'Couvert'], ['pluie', 'Pluie'], ['neige', 'Neige'], ['brouillard', 'Brouillard']];

/* couv : ce que les nuages prennent au soleil ; ciel : le gris de la nuée ;
   loin : la distance (1 = 5 cm) où l'air efface les choses, 0 = air limpide */
export function climat(v) {
  const f = v.force, t = v.meteo, mix = (a, b) => a + (b - a) * f;
  if (t === 'couvert') return { t, f, couv: mix(0.6, 0.95), ciel: mix(0.2, 0.46), loin: 0 };
  if (t === 'pluie') return { t, f, couv: mix(0.75, 1), ciel: mix(0.26, 0.5), loin: mix(4200, 1500) };
  if (t === 'neige') return { t, f, couv: mix(0.7, 0.95), ciel: mix(0.3, 0.44), loin: mix(3600, 1100) };
  if (t === 'brouillard') return { t, f, couv: 0.95, ciel: 0, loin: v.night ? mix(1300, 260) : mix(2200, 300) };
  return { t: 'clair', f: 0, couv: 0, ciel: 0, loin: 0 };
}
export const brume = (c, d) => (c.loin ? 1 - Math.exp(-Math.pow(d / c.loin, 1.6)) : 0);

/* Les flaques : le pavé mouillé renvoie ce qui est au-dessus. On suit le rayon
   réfléchi dans la vue jusqu'à toucher quelque chose ; sinon, c'est le ciel. */
export function flaques(b, T, c, noise, ray) {
  const { w, h, D, K, E, R, Up, Fw } = b, src = T.slice(), r = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (K[i] !== 4 || D[i] > 1800) continue;
    ray(x, y, r); const d = D[i], X = r[0] * d, Y = r[1] * d, Z = r[2] * d, wx = E[0] + X, wz = E[2] + Z;
    const n = noise(wx * 0.021, wz * 0.021, 61) * 0.7 + noise(wx * 0.07, wz * 0.07, 62) * 0.3; if (n < 0.62 - 0.16 * c.f) { T[i] = Math.min(0.56, T[i] + 0.05 * c.f); continue; }
    let v = 0.06;
    for (let s = 14, k = 0; k < 26; k++, s *= 1.2) {
      const px = X + r[0] * s, py = Y - r[1] * s, pz = Z + r[2] * s, f = px * Fw[0] + py * Fw[1] + pz * Fw[2]; if (f < 2) break;
      const sx = ((px * R[0] + py * R[1] + pz * R[2]) / f / b.tx + 1) / 2 * w | 0, sy = (1 - (px * Up[0] + py * Up[1] + pz * Up[2]) / f / b.ty) / 2 * h | 0;
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) break;
      const j = sy * w + sx, l = Math.hypot(px, py, pz); if (!K[j]) { v = src[j] * 0.4; continue; }
      if (K[j] !== 4 && D[j] < l && D[j] > l - s * 0.6 - 30) { v = 0.12 + src[j] * 0.85; break; }
    }
    T[i] = v;
  }
}

/* Ce qui tombe. o : { W, H, mm, gs, gw, gh, b, T, c, vent, h2, ctx, stroke, flush, kx } */
export function* tomber(o) {
  const { W, H, mm, gs, gw, gh, b, T, c, vent, h2, ctx, stroke, flush, kx } = o; if (c.t !== 'pluie' && c.t !== 'neige') return;
  const { D, K, dedans } = b; let n = 1; const rnd = () => h2(n++, 91, 12), cm2 = W * H / (100 * mm * mm);
  const at = (x, y) => { const X = (x * gs) | 0, Y = (y * gs) | 0; return X < 0 || Y < 0 || X >= gw || Y >= gh ? -1 : Y * gw + X; };
  const papier = [], encre = [];
  if (c.t === 'pluie') {
    const pente = vent * 0.75;
    // du plus loin au plus près : plus rare, plus long, plus gras ; une goutte passe derrière ce qui est devant elle
    for (const [z, par, l0, l1, ep] of [[1000, 9, 4, 9, 0.14], [380, 5, 8, 16, 0.2], [90, 1.2, 14, 30, 0.3]]) {
      for (let k = Math.round(cm2 * par * (0.25 + 0.75 * c.f)); k > 0; k--) {
        const a = pente + (rnd() - 0.5) * 0.07, dx = Math.sin(a), dy = Math.cos(a), len = (l0 + (l1 - l0) * rnd()) * mm, x0 = (rnd() * 1.3 - 0.15) * W, y0 = rnd() * (H + len) - len, st = 0.6 * mm;
        let run = [], clair = null; const end = () => { if (run.length >= 8) (clair ? encre : papier).push([run, ep * mm * (clair ? 0.85 : 1.7)]); run = []; };
        for (let s = 0; s <= len; s += st) {
          const x = x0 + dx * s, y = y0 + dy * s, i = at(x, y); if (i < 0 || dedans[i] || D[i] < z) { end(); continue; }
          const q = clair === null || !run.length ? T[i] < 0.34 : clair ? T[i] < 0.46 : T[i] < 0.24;      // on ne change pas d'avis à chaque taille
          if (q !== clair) { end(); clair = q; } run.push(x, y);
        }
        end();
      }
      yield;
    }
    // les éclaboussures sur le pavé, les ronds sur l'eau
    for (let k = Math.round(cm2 * 9 * (0.3 + 0.7 * c.f)); k > 0; k--) {
      const x = rnd() * W, y = rnd() * H, i = at(x, y); if (i < 0 || dedans[i] || (K[i] !== 4 && K[i] !== 5) || D[i] > 900 || b.N[((b.h - 1 - ((i / gw) | 0)) * gw + i % gw) * 4 + 1] < 229) continue;
      const s = Math.min(3.2 * mm, (K[i] === 5 ? 9 : 5) * (0.6 + 0.8 * rnd()) * kx / D[i]); if (s < 0.45 * mm) continue;
      const plat = Math.max(0.12, Math.min(0.6, (y / H - 0.5) * 2 * b.ty - b.Fw[1])), P = [], a0 = rnd() * TAU; for (let q = 0; q <= 14; q++) { const a = a0 + q / 14 * TAU * 0.82; P.push(x + Math.cos(a) * s, y + Math.sin(a) * s * plat); }
      const l = T[i] < 0.34 ? encre : papier; l.push([P, 0.11 * mm * (l === papier ? 1.4 : 1)]);
      if (K[i] === 4) for (const q of [-0.6, 0.1, 0.7]) l.push([[x + q * s * 0.5, y - s * 0.2, x + q * s * 0.9, y - s * 0.8, x + q * s * 1.3, y - s * (0.9 + 0.5 * rnd())], 0.12 * mm]);
    }
  }
  flush(); ctx.fillStyle = '#fff'; for (const [P, w] of papier) stroke(P, w, 0.7); flush(); yield;
  if (c.t === 'neige') {
    for (const [z, par, r0, r1] of [[1100, 42, 0.17, 0.3], [380, 16, 0.3, 0.5], [80, 2.6, 0.55, 1.15]]) {
      let q = 0;
      for (let k = Math.round(cm2 * par * (0.2 + 0.8 * c.f)); k > 0; k--) {
        const x = rnd() * W, y = rnd() * H, i = at(x, y), r = (r0 + (r1 - r0) * rnd()) * mm, a0 = rnd() * TAU; if (i < 0 || dedans[i] || D[i] < z) continue;
        // un flocon : une pastille mal ronde, étirée dans le sens du vent
        const m = r > 0.4 * mm ? 11 : 7, et = 1 + Math.abs(vent) * 0.9, an = Math.PI / 2 - vent * 1.1, ca = Math.cos(an), sa = Math.sin(an);
        for (let p = 0; p <= m; p++) { const a = a0 + p / m * TAU, rr = r * (0.75 + 0.5 * h2(p % m, n, 13)), u = Math.cos(a) * rr * et, w = Math.sin(a) * rr; ctx[p ? 'lineTo' : 'moveTo'](x + u * ca - w * sa, y + u * sa + w * ca); } ctx.closePath();
        if (r > 0.45 * mm && T[i] < 0.3) { const P = []; for (let p = 0; p <= 6; p++) { const a = 0.3 + p / 6 * 2.4; P.push(x + Math.cos(a) * r, y + Math.sin(a) * r); } encre.push([P, 0.1 * mm]); }
        if (++q > 400) { flush(); q = 0; }
      }
      flush(); yield;
    }
  }
  ctx.fillStyle = '#000'; for (const [P, w] of encre) stroke(P, w, 0.7); flush();
}
