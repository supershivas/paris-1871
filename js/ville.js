/* La ville du jeu, prête à être gravée (repérages pour Fusain).

   Même plan, même grille déformée, mêmes tirages au sort que le jeu (city.js,
   warp.js, buildings.js, world3d.js), mais sans une seule texture : les façades
   sont des volumes et des **traits**. Chaque objet sait émettre deux choses :
     tri(…)   des triangles (position, normale, encre, matière) : ils servent à
              savoir ce qu'on voit, d'où vient l'ombre, dans quel sens va le mur ;
     line(…)  les arêtes à dessiner (corniches, fenêtres, joints…), émises à la
              demande selon la distance (niveau 0 : la masse, 1 : les ouvertures,
              2 : le détail).
   Matières : 1 mur, 2 vitre, 3 toit, 4 sol, 5 eau, 6 fer et bois. Encre : 0
   (papier) à 1 (noir) ; 2 = une fenêtre qui s'allume la nuit, 1,5 = la vitre d'un réverbère. */
import { makeCity, hash, rng } from './ville/city.js?v=1.0.0';
import { makeWarp } from './ville/warp.js?v=1.0.0';
import { CELL, FLOOR } from './ville/scale.js?v=1.0.0';
import { createMesher } from './ville/geo.js?v=1.0.0';
import { findBridges, addBridge } from './ville/bridges3d.js?v=1.0.0';
import { buildCathedral } from './ville/cathedral3d.js?v=1.0.0';
import { buildPropGeometries } from './ville/props3d.js?v=1.0.0';

export const WATER_Y = -70;
const C = CELL, F = FLOOR;
const nop = () => {};

export function makeVille(THREE, data) {
  const city = makeCity(data), warp = makeWarp(city), S = city.seed;
  const G = (x, y, z) => { const o = warp.fwd(x, z); return [o[0], y, o[1]]; };   // grille → monde

  // ─── Les triangles, rangés par pâté de cases (pour ne rendre que ce qui se voit) ───
  const TILE = 6, tiles = new Map(), fresh = () => ({ p: [], n: [], m: [] });
  const tileAt = (i, j) => { const k = ((i / TILE) | 0) + ',' + ((j / TILE) | 0); if (!tiles.has(k)) tiles.set(k, { ...fresh(), flat: fresh(), houses: [], x: 0, z: 0, detailed: false }); return tiles.get(k); };
  function triOut(t) {
    return (a, b, c, ref, ink, kind) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const l = Math.hypot(x, y, z); if (l < 1e-6) return;
      const s = ref && x * ref[0] + y * ref[1] + z * ref[2] < 0 ? -1 / l : 1 / l; x *= s; y *= s; z *= s;
      t.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      for (let k = 0; k < 3; k++) { t.n.push(x * 127, y * 127, z * 127, 0); t.m.push(ink * 100, kind); }
    };
  }

  /* Un pan de mur : u le long (0…W), v la hauteur, o la saillie. P rend un point du monde. */
  function panel(out, P, ref) {
    const T = out.tri, L = out.line;
    const quadP = (a, b, c, d, r, ink, kind) => { T(a, b, c, r, ink, kind); T(a, c, d, r, ink, kind); };
    const pn = {
      P,
      quad(u0, v0, u1, v1, ink, kind = 1, o = 0) { quadP(P(u0, v0, o), P(u1, v0, o), P(u1, v1, o), P(u0, v1, o), ref, ink, kind); },
      fan(pts, ink, kind = 2, o = 0.2) { const q = pts.map(p => P(p[0], p[1], o)); for (let i = 1; i < q.length - 1; i++) T(q[0], q[i], q[i + 1], ref, ink, kind); },
      line(pts, w = 1, lod = 1, o = 0.3) { if (out.lod >= lod) L(pts.map(p => P(p[0], p[1], o)), w); },
      rect(u0, v0, u1, v1, w = 1, lod = 1, o = 0.3) {
        if (out.lod < lod) return;
        for (const s of [[[u0, v0], [u0, v1]], [[u0, v1], [u1, v1]], [[u1, v1], [u1, v0]], [[u1, v0], [u0, v0]]]) pn.line(s, w, lod, o);
      },
      // une moulure en saillie (corniche, balcon) : elle porte une ombre
      slab(u0, u1, v0, v1, d, lod = 0, ink = 0.02, w = 1) {
        const a = P(u0, v0, 0), b = P(u1, v0, 0), A = P(u0, v0, d), B = P(u1, v0, d), a2 = P(u0, v1, 0), b2 = P(u1, v1, 0), A2 = P(u0, v1, d), B2 = P(u1, v1, d);
        quadP(A, B, B2, A2, ref, ink, 1); quadP(a, b, B, A, [0, -1, 0], 0.3, 1); quadP(a2, b2, B2, A2, [0, 1, 0], 0, 1);
        quadP(a, A, A2, a2, [a[0] - b[0], 0, a[2] - b[2]], ink, 1); quadP(b, B, B2, b2, [b[0] - a[0], 0, b[2] - a[2]], ink, 1);
        if (out.lod >= lod) { L([A, B], w); L([A2, B2], w); if (out.lod > lod) { L([A, A2], w * 0.8); L([B, B2], w * 0.8); } }
      },
      // une boîte entre deux profondeurs (panneaux de porte, meneaux)
      slab2(u0, u1, v0, v1, o0, o1, ink = 0.1) {
        const q = (o, u, v) => P(u, v, o), A = q(o1, u0, v0), B = q(o1, u1, v0), D = q(o1, u1, v1), E = q(o1, u0, v1), a = q(o0, u0, v0), b = q(o0, u1, v0), d = q(o0, u1, v1), e = q(o0, u0, v1), s = [b[0] - a[0], 0, b[2] - a[2]];
        quadP(A, B, D, E, ref, ink, 6); quadP(a, b, B, A, [0, -1, 0], ink, 6); quadP(e, d, D, E, [0, 1, 0], ink * 0.5, 6); quadP(a, A, E, e, s.map(v => -v), ink, 6); quadP(b, B, D, d, s, ink, 6);
        if (out.lod >= 2) for (const [m, n] of [[A, B], [B, D], [D, E], [E, A]]) L([m, n], 0.7);
      },
      // un bandeau en relief entre deux courbes de même nombre de points (archivolte)
      mould(a, b, d, ink = 0.03, w = 0.9, o0 = 0) {
        for (let k = 0; k < a.length - 1; k++) {
          const p = P(a[k][0], a[k][1], o0 + d), q = P(a[k + 1][0], a[k + 1][1], o0 + d), r = P(b[k + 1][0], b[k + 1][1], o0 + d), s = P(b[k][0], b[k][1], o0 + d); quadP(p, q, r, s, ref, ink, 1);
          const p0 = P(a[k][0], a[k][1], o0), q0 = P(a[k + 1][0], a[k + 1][1], o0), r0 = P(b[k + 1][0], b[k + 1][1], o0), s0 = P(b[k][0], b[k][1], o0), n = [0, 1, 2].map(m => s[m] - p[m]);
          quadP(p, q, q0, p0, n.map(v => -v), ink + 0.05, 1); quadP(s, r, r0, s0, n, ink, 1);
        }
        pn.line(a, w, 1, o0 + d + 0.1); pn.line(b, w, 1, o0 + d + 0.1);
      },
      // un étage de mur percé de ses baies, avec l'épaisseur de la pierre
      cut(y0, y1, holes, ink) {
        let u = 0; const side = (() => { const a = P(0, 0, 0), b = P(C, 0, 0); return [b[0] - a[0], 0, b[2] - a[2]]; })(), neg = side.map(v => -v);
        for (const h of holes) {
          const { u0, u1, v0, v1, d } = h, kd = h.kind || 2;
          if (u0 > u) pn.quad(u, y0, u0, y1, ink); if (v0 > y0) pn.quad(u0, y0, u1, v0, ink);
          const top = h.arc ? h.arc.slice(1, -1) : [[u0, v1], [u1, v1]];
          for (let k = 0; k < top.length - 1; k++) { const [a, b] = [top[k], top[k + 1]]; quadP(P(a[0], a[1], 0), P(b[0], b[1], 0), P(b[0], y1, 0), P(a[0], y1, 0), ref, ink, 1); quadP(P(a[0], a[1], 0), P(b[0], b[1], 0), P(b[0], b[1], -d), P(a[0], a[1], -d), [0, -1, 0], ink + 0.12, 1); }
          const vl = top[0][1]; quadP(P(u0, v0, 0), P(u0, vl, 0), P(u0, vl, -d), P(u0, v0, -d), side, ink + 0.03, 1); quadP(P(u1, v0, 0), P(u1, vl, 0), P(u1, vl, -d), P(u1, v0, -d), neg, ink + 0.03, 1); quadP(P(u0, v0, 0), P(u1, v0, 0), P(u1, v0, -d), P(u0, v0, -d), [0, 1, 0], 0, 1);
          const o = h.arc || [[u0, v0], [u0, v1], [u1, v1], [u1, v0]]; pn.fan(o, h.ink, kd, -d);
          if (h.arc) { pn.line(o, 1.1, 1, 0.1); pn.line(o, 0.8, 1, -d + 0.1); } else { pn.rect(u0, v0, u1, v1, 1.1, 1, 0.1); pn.rect(u0, v0, u1, v1, 0.8, 1, -d + 0.1); }
          u = u1;
        }
        if (u < C) pn.quad(u, y0, C, y1, ink);
      },
      // une ogive ou un plein cintre : la courbe, du pied gauche au pied droit
      arch(cx, y0, hw, hs, hp, pow = 1.7, seg = 12) {
        const pts = [[cx - hw, y0]];
        for (let k = 0; k <= seg; k++) { const x = -hw + 2 * hw * k / seg; pts.push([cx + x, y0 + hs + hp * (pow === 2 ? Math.sqrt(Math.max(0, 1 - (x / hw) ** 2)) : 1 - Math.pow(Math.abs(x) / hw, pow))]); }
        pts.push([cx + hw, y0]);
        return pts;
      },
    };
    return pn;
  }

  // une boîte en coordonnées de la grille, posée sur (x, y, z) = le centre de sa base
  function gbox(out, x, y, z, w, h, d, ink, kind, lod = 0, lw = 0.9, top = 0) {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [G(x + a * w / 2, y, z + b * d / 2), G(x + a * w / 2, y + h, z + b * d / 2)]);
    const mid = G(x, y, z);
    for (let k = 0; k < 4; k++) {
      const a = c[k], b = c[(k + 1) % 4], r = [(a[0][0] + b[0][0]) / 2 - mid[0], 0, (a[0][2] + b[0][2]) / 2 - mid[2]];
      out.tri(a[0], b[0], b[1], r, ink, kind); out.tri(a[0], b[1], a[1], r, ink, kind);
      if (out.lod >= lod) { out.line([a[0], a[1]], lw); out.line([a[1], b[1]], lw); }
    }
    out.tri(c[0][1], c[1][1], c[2][1], [0, 1, 0], top, 3); out.tri(c[0][1], c[2][1], c[3][1], [0, 1, 0], top, 3);
  }

  // ─── Les façades (mêmes règles et mêmes tirages que buildings.js) ───
  const GLASS = 0.86;
  function windowAt(pn, u0, u1, v0, v1, lit, near) {
    pn.quad(u0, v0, u1, v1, lit ? 2 : GLASS, 2, 0.2);
    pn.rect(u0, v0, u1, v1, 1, 1);
    pn.rect(u0 - 1.6, v0 - 1, u1 + 1.6, v1 + 2, 0.6, 2);
    void near;
  }
  function door(pn, cx, hw, top, w = 1) { const a = pn.arch(cx, 0, hw, top - hw * 0.8, hw * 0.8, 2); pn.fan(a, 0.92); pn.line(a, w, 1); pn.line(pn.arch(cx, 0, hw + 3, top - hw * 0.8, hw * 0.8 + 3, 2), 0.7, 2); return a; }

  function facade(out, pn, c2, i, j, face, n) {
    const fid = face === 'A' ? 1 : 2, ni = face === 'A' ? i : i + 1, nj = face === 'A' ? j + 1 : j;
    const nb = c2.at(ni, nj), k0 = Math.max(0, nb);
    const onStreet = (nb === 0 && !c2.isWater(ni, nj)) || c2.kind(ni, nj) === '=';
    const old = n <= 3, hv = hash(i, j, 77, S), passage = c2.kind(i, j) === 'P';
    const fine = !!out.fine, wallInk = old ? 0.1 : 0.04, holes = [];
    if (!fine) pn.quad(0, k0 * F, C, n * F, wallInk, 1);
    // une fenêtre, une porte : un aplat de loin ; de près, une embrasure, ses moulures, sa menuiserie
    const win = (u0, u1, v0, v1, lit, d = 6) => {
      if (!fine) return windowAt(pn, u0, u1, v0, v1, lit);
      holes.push({ u0, u1, v0, v1, d, ink: lit ? 2 : GLASS });
      const W = u1 - u0, H = v1 - v0, o = -d + 0.7, wood = (a, b, c, e) => pn.quad(a, b, c, e, 0.1, 6, o);
      wood(u0, v0, u0 + 0.9, v1); wood(u1 - 0.9, v0, u1, v1); wood(u0, v1 - 1, u1, v1); wood(u0, v0, u1, v0 + (H > 34 ? 6 : 1.2)); wood(u0 + W / 2 - 0.8, v0, u0 + W / 2 + 0.8, v1);
      for (const t of H > 34 ? [0.38, 0.62, 0.84] : [0.5]) wood(u0, v0 + H * t - 0.35, u1, v0 + H * t + 0.35);
      if (!old) { pn.slab(u0 - 2.6, u0, v0, v1 + 2.6, 1.5, 2, 0.02, 0.7); pn.slab(u1, u1 + 2.6, v0, v1 + 2.6, 1.5, 2, 0.02, 0.7); pn.slab(u0, u1, v1, v1 + 2.6, 1.5, 2, 0.02, 0.7); pn.slab(u0 - 4, u1 + 4, v1 + 2.6, v1 + 4.2, 3.4, 1, 0.02, 0.9); }
      else pn.slab(u0 - 1.5, u1 + 1.5, v1, v1 + 2.6, 0.9, 2, 0.08, 0.8);
      if (v0 % F > 7) pn.slab(u0 - 3, u1 + 3, v0 - 2, v0, 3.6, 1, 0.02, 0.9);
    };
    const gate = (cx, hw, top, w = 1, d = 9, glass = 0) => {
      if (!fine) return glass ? (pn.fan(pn.arch(cx, 0, hw, top - hw * 0.8, hw * 0.8, 2), glass), pn.line(pn.arch(cx, 0, hw, top - hw * 0.8, hw * 0.8, 2), w, 1)) : door(pn, cx, hw, top, w);
      const hs = top - hw * 0.8, hp = hw * 0.8, a = pn.arch(cx, 0, hw, hs, hp, 2, 10);
      holes.push({ u0: cx - hw, u1: cx + hw, v0: 0, v1: top, arc: a, d, ink: glass || (d > 20 ? 0.97 : 0.55), kind: glass || d > 20 ? 2 : 6 });
      pn.mould(a, pn.arch(cx, 0, hw + 3.2, hs, hp + 3.2, 2, 10), 2.2);
      pn.slab(cx - 2, cx + 2, top - 0.5, top + 5.5, 3.6, 1, 0.02, 0.9);                                    // la clé
      pn.slab(cx - hw - 1.5, cx + hw + 1.5, 0, 1.6, 4.5, 1, 0.02, 0.9);                                     // le seuil
      if (d > 20) return;
      const o = -d + 0.4, wood = (x0, y0, x1, y1, i = 0.12) => pn.quad(x0, y0, x1, y1, i, 6, o + 0.3);
      if (glass) { wood(cx - 0.8, 0, cx + 0.8, top); wood(cx - hw, hs - 1, cx + hw, hs + 1); wood(cx - hw, 9, cx + hw, 10.5); pn.quad(cx - hw, 0, cx + hw, 9, 0.4, 6, o + 0.2); return; }
      // deux vantaux à panneaux, un heurtoir, une imposte
      pn.fan(pn.arch(cx, hs + 1, hw - 1.5, 0.1, hp - 3, 2, 8), 0.9, 2, o + 0.4); pn.slab2(cx - hw, cx + hw, hs - 1, hs + 1, o, o + 1.8);
      pn.line([[cx, 0], [cx, hs]], 1.2, 1, o + 0.6);
      for (const s of [-1, 1]) for (const [p, q] of [[3, hs * 0.3], [hs * 0.36, hs * 0.9]]) { const x = [cx + s * 1.8, cx + s * (hw - 1.8)].sort((m, z) => m - z); pn.slab2(x[0], x[1], p, q, o, o + 1.1, 0.42); pn.rect(x[0] + 1.3, p + 1.3, x[1] - 1.3, q - 1.3, 0.6, 2, o + 1.3); }
      pn.fan([[cx + 1.4, hs * 0.5], [cx + 2.8, hs * 0.5], [cx + 2.8, hs * 0.5 + 2], [cx + 1.4, hs * 0.5 + 2]], 0.95, 2, o + 1.6);
    };
    // l'enseigne, au bout de sa potence de fer
    const sign = () => {
      const u = hash(i, j, fid, 141, S) < 0.5 ? 3 : C - 3, q = hash(i, j, fid, 142, S), P = pn.P, sh = q < 0.35 ? [[6, 60], [17, 60], [17, 71], [6, 71]] : q < 0.7 ? Array.from({ length: 12 }, (_, m) => [11.5 + 5.6 * Math.cos(m / 12 * 6.283), 65 + 5.6 * Math.sin(m / 12 * 6.283)]) : [[7, 62], [11.5, 59], [16, 62], [16, 71], [7, 71]];
      const pts = sh.map(([o, v]) => P(u, v, o)); for (const s of [0.4, -0.4]) { const w = sh.map(([o, v]) => P(u + s, v, o)); for (let m = 1; m < w.length - 1; m++) out.tri(w[0], w[m], w[m + 1], ref2(pn, -s, 0), 0.3, 6); }
      if (out.lod >= 1) { out.line([...pts, pts[0]], 1.1); out.line([P(u, 74, 0), P(u, 74, 19)], 1.5); out.line([P(u, 82, 0), P(u, 79, 6), P(u, 75, 12), P(u, 74, 17), P(u, 76, 19)], 0.9); for (const o of [8, 15]) out.line([P(u, 74, o), P(u, 70, o)], 0.7); if (out.lod >= 2) for (const v of [64, 67]) out.line([P(u + 0.5, v, 9), P(u + 0.5, v, 14)], 0.8); }
    };
    const cut = k => pn.cut(k * F, (k + 1) * F, holes.sort((a, b) => a.u0 - b.u0), wallInk);
    for (let k = k0; k < n; k++) { holes.length = 0; floor(k); if (fine) cut(k); }
    function floor(k) {
      const R = (...a) => hash(i, j, k, fid, ...a, S), y = k * F;
      if (passage && k === 0) { gate(30, 17, 54, 1.2, 34); return; }
      if (!old) {
        const wins = hv < 0.3 ? [[5, 14], [25, 34], [45, 54]] : [[8, 20], [40, 52]];
        if (k === 0) {
          const r = R(1), type = !onStreet ? 'court' : r < 0.32 ? 'boutique' : r < 0.52 ? 'cochere' : r < 0.7 ? 'cafe' : 'porte', lit = R(7) < 0.35;
          let free = [[0, 60]];
          if (type === 'court') { for (const [a, b] of wins) win(a, b, 14, 32, false); }
          else if (type === 'boutique') { gate(30, 15, 48, 1.1, 7, lit ? 2 : 0.9); free = [[0, 11], [49, 60]]; }
          else if (type === 'cochere') { gate(30, 14, 50, 1.2, 11); free = [[0, 12], [48, 60]]; }
          else if (type === 'cafe') { if (fine) { holes.push({ u0: 6, u1: 54, v0: 4, v1: 38, d: 7, ink: lit ? 2 : 0.88 }); pn.quad(6, 4, 54, 12, 0.4, 6, -5); pn.quad(6, 31, 54, 32.4, 0.12, 6, -5.6); for (const u of [6, 18, 30, 42, 53]) pn.slab2(u - 0.2, u + 1.6, 4, 38, -6.5, -3.5, 0.25); pn.slab(2, 58, 0, 3, 4, 1, 0.05); } else { pn.quad(6, 4, 54, 38, lit ? 2 : 0.88, 2, 0.2); pn.rect(6, 4, 54, 38, 1, 1); } for (const u of [18, 30, 42]) pn.line([[u, 4], [u, 38]], 0.7, 1); pn.slab(4, 56, 40, 43, 13, 1, 0.12); free = [[0, 4], [56, 60]]; }
          else { gate(30, 8, 44, 1, 7); win(4, 13, 16, 34, false); win(47, 56, 16, 34, false); free = []; }
          if (out.lod >= 2) for (let v = 6; v < 60; v += 6) for (const [a, b] of (v > 50 ? [[0, 60]] : free)) pn.line([[a, v], [b, v]], 0.6, 2);
          pn.slab(0, C, y + 56, y + 59, 2, 1, 0.02, 0.8);
          return;
        }
        const h = k === 1 ? 28 : 41, v0 = y + (k === 1 ? 12 : 6);
        wins.forEach(([a, b], w) => {
          win(a, b, v0, v0 + h, R(5 + w) < 0.16);
          const m = (a + b) / 2;
          if (!fine) { pn.line([[m, v0], [m, v0 + h]], 0.6, 2); pn.line([[a, v0 + h * 0.72], [b, v0 + h * 0.72]], 0.6, 2); }
          if (k === 2) { pn.slab(a - 3, b + 3, v0 + h + 3, v0 + h + 5, 3, 1, 0.02, 0.8); pn.line([[a - 3, v0 + h + 5], [m, v0 + h + 10], [b + 3, v0 + h + 5]], 0.9, 1); }
          else if (k !== 5 && k >= 3) { pn.slab(a - 2, b + 2, y, y + 2, 3, 2, 0.02, 0.7); if (out.lod >= 2) { pn.line([[a - 2, y + 12], [b + 2, y + 12]], 0.7, 2, 3); for (let u = a - 2; u <= b + 2; u += 2.6) pn.line([[u, y + 2], [u, y + 12]], 0.5, 2, 3); } }
        });
        if (k === 2 || k === 5) {                                    // le balcon filant
          pn.slab(0, C, y - 2, y + 1, 8, 1, 0.05);
          pn.line([[0, y + 13], [C, y + 13]], 0.9, 1, 7.5);
          if (out.lod >= 2) for (let u = 1; u < C; u += 2.8) pn.line([[u, y + 1], [u, y + 13]], 0.5, 2, 7.5);
          if (fine) for (let u = 6; u < C; u += 16) { pn.slab(u - 1.6, u + 1.6, y - 6, y - 2, 6.5, 1, 0.03, 0.8); pn.slab(u - 1.6, u + 1.6, y - 11, y - 6, 3.4, 1, 0.03, 0.8); } else if (out.lod >= 2) for (let u = 6; u < C; u += 24) pn.line([[u, y - 2], [u, y - 9]], 1.4, 2, 2);
        } else pn.line([[0, y + F - 1], [C, y + F - 1]], 0.6, 1);
        if (k === n - 1) {
          pn.slab(0, C, n * F - 5, n * F, 7, 0, 0.02, 1.1);
          if (fine) for (let u = 3; u < C; u += 7.5) pn.slab(u, u + 3, n * F - 8.5, n * F - 5, 4.6, 2, 0.03, 0.7); else if (out.lod >= 2) for (let u = 2; u < C; u += 4.5) pn.line([[u, n * F - 5], [u, n * F - 9]], 1, 2, 1.5);
        }
      } else {
        const count = hash(i, j, face === 'A' ? 31 : 32, S) < 0.5 ? 1 : 2;
        const wins = (count === 1 ? [25] : [11, 38]).map((x, w) => x + Math.floor(R(11 + w) * 6) - 3);
        if (k === 0 && onStreet && R(1) < 0.55) {                    // la devanture de bois
          const lit = R(7) < 0.4;
          if (fine) {                                                  // en relief : pilastres, soubassement, bandeau, auvent
            holes.push({ u0: 9, u1: 25, v0: 12, v1: 40, d: 5, ink: lit ? 2 : 0.88 }, { u0: 28, u1: 38, v0: 0, v1: 40, d: 9, ink: 0.6, kind: 6 }, { u0: 41, u1: 52, v0: 12, v1: 40, d: 5, ink: lit ? 2 : 0.88 });
            for (const u of [5, 25.4, 38.4, 52.4]) pn.slab(u, u + 2.6, 0, 42, 3.6, 1, 0.22, 0.9);
            pn.slab(9, 25, 0, 11, 2.2, 1, 0.3, 0.8); pn.slab(41, 52, 0, 11, 2.2, 1, 0.3, 0.8); pn.rect(11, 2, 23, 9, 0.6, 2, 2.5); pn.rect(43, 2, 50, 9, 0.6, 2, 2.5);
            pn.slab(5, 55, 42, 50, 2.8, 1, 0.16, 0.9); pn.slab(3, 57, 50, 53, 8, 1, 0.08);
            for (const u of [14.2, 19.4, 46]) pn.quad(u, 12, u + 0.8, 40, 0.1, 6, -4.3); for (const [a, b] of [[9, 25], [41, 52]]) pn.quad(a, 26, b, 26.8, 0.1, 6, -4.3);
            pn.slab2(29.5, 36.5, 2, 14, -8.8, -7.8, 0.5); pn.fan([[29.5, 17], [36.5, 17], [36.5, 37], [29.5, 37]], 0.92, 2, -8.4); pn.slab(28, 38, 0, 1.8, 3.5, 1, 0.03);
            for (let u = 12; u < 50; u += 2.2 + 2.6 * R(140 + (u | 0))) pn.line([[u, 44], [u + 0.6, 48]], 1, 2, 3.2);   // l'enseigne peinte
            for (let u = 10; u < 24; u += 3.4) { const g = 2 + 4 * R(150 + (u | 0)); pn.fan([[u, 12], [u + 2.4, 12], [u + 2, 12 + g], [u + 0.4, 12 + g]], 0.25, 6, -1.5); pn.line([[u, 12], [u + 0.4, 12 + g], [u + 2, 12 + g], [u + 2.4, 12]], 0.6, 2, -1.3); }
            sign(); return;
          }
          pn.quad(5, 0, 55, 50, 0.3, 6, 0.4); pn.rect(5, 0, 55, 50, 1, 1, 0.6);
          pn.quad(8, 12, 25, 40, lit ? 2 : 0.88, 2, 0.6); pn.rect(8, 12, 25, 40, 0.8, 1, 0.8);
          pn.quad(28, 1, 37, 40, 0.94, 2, 0.6); pn.rect(28, 1, 37, 40, 0.8, 1, 0.8);
          pn.quad(40, 12, 52, 40, lit ? 2 : 0.88, 2, 0.6); pn.rect(40, 12, 52, 40, 0.8, 1, 0.8);
          for (const u of [14, 19, 46]) pn.line([[u, 12], [u, 40]], 0.5, 2, 0.8);
          pn.slab(3, 57, 50, 53, 7, 1, 0.1);
        } else if (k === 0) {
          if (fine && onStreet) { holes.push({ u0: 24, u1: 36, v0: 0, v1: 37, d: 8, ink: 0.55, kind: 6 }); for (const [a, b] of [[2, 14], [16, 25]]) pn.slab2(26, 34, a, b, -7.8, -6.8, 0.45); pn.fan([[26, 28], [34, 28], [34, 35], [26, 35]], 0.92, 2, -7.4); pn.slab(21, 24, 0, 40, 1.4, 1, 0.06); pn.slab(36, 39, 0, 40, 1.4, 1, 0.06); pn.slab(20, 40, 40, 43, 4, 1, 0.03, 0.9); pn.slab(22, 38, 0, 2, 5, 1, 0.03); pn.slab(21, 39, 0, 1, 9, 1, 0.03); if (R(130) < 0.4) sign(); }
          else if (onStreet) { pn.quad(24, 0, 36, 37, 0.94, 2, 0.2); pn.rect(24, 0, 36, 37, 1, 1); pn.slab(22, 38, 37, 40, 2, 1, 0.03, 0.8); }
          else for (const x of wins) win(x, x + 10, 16, 32, false);
        } else wins.forEach((x, w) => {
          win(x, x + 10, y + 14, y + 34, R(5 + w) < 0.2);
          if (fine) {                                                  // les volets, plus ou moins rabattus
            for (const s of [-1, 1]) {
              const a = (0.12 + 1.25 * R(120 + w * 2 + (s > 0)) ** 2.2) * 1.2, uh = s < 0 ? x - 0.3 : x + 10.3, c0 = Math.cos(a) * 5.6 * s, d0 = 0.9 + Math.sin(a) * 5.6; if (uh + c0 < 1 || uh + c0 > C - 1) continue;
              const A = pn.P(uh, y + 13, 0.9), B = pn.P(uh + c0, y + 13, d0), D = pn.P(uh + c0, y + 35, d0), E = pn.P(uh, y + 35, 0.9);
              out.tri(A, B, D, ref2(pn, s * Math.sin(a), Math.cos(a)), 0.36, 6); out.tri(A, D, E, ref2(pn, s * Math.sin(a), Math.cos(a)), 0.36, 6);
              out.line([A, B, D, E, A], 0.95); if (out.lod >= 2) for (let v = 15.5; v < 34; v += 2.4) out.line([pn.P(uh + c0 * 0.14, y + v, 0.9 + (d0 - 0.9) * 0.14), pn.P(uh + c0 * 0.86, y + v, 0.9 + (d0 - 0.9) * 0.86)], 0.5);
            }
            if (R(135 + w) < 0.3) { pn.slab(x - 1, x + 11, y + 13.5, y + 17, 4.5, 2, 0.3, 0.8); if (out.tuft) for (const u of [1, 5, 9]) out.tuft(pn.P(x + u, y + 17, 2.5), 4.5, 0); }   // une jardinière morte
            return;
          }
          pn.line([[x + 5, y + 14], [x + 5, y + 34]], 0.6, 2); pn.slab(x - 2, x + 12, y + 11.5, y + 13.5, 2.5, 1, 0.02, 0.8);
          for (const [a, b] of [[x - 7, x - 1], [x + 11, x + 17]]) if (a > 0 && b < C) { pn.quad(a, y + 13, b, y + 35, 0.34, 6, 0.5); pn.rect(a, y + 13, b, y + 35, 0.8, 1, 0.7); if (out.lod >= 2) for (let v = 16; v < 34; v += 3) pn.line([[a, y + v], [b, y + v]], 0.45, 2, 0.7); }
        });
        if (k > 0) pn.line([[0, y], [C, y]], 0.6, 2);
        if (k === n - 1) { pn.slab(0, C, n * F - 3, n * F, 6, 0, 0.1, 1); if (out.tuft && R(110) < 0.2) out.tuft(pn.P(6 + 48 * R(111), n * F - 1, 5), 5 + 6 * R(112), pn.P(0, 0, 1).map((v, q) => v - pn.P(0, 0, 0)[q])); }
      }
      // l'appareil de pierre qui affleure, par plaques, et quelques lézardes
      if (out.lod >= 2) {
        const nB = old ? 4 : 2;
        for (let b = 0; b < nB; b++) {
          const u = R(60 + b) * 46, v = y + 4 + Math.floor(R(70 + b) * 8) * 6, len = 6 + R(80 + b) * 9;
          const hit = (old ? wins0(i, j, k, fid, face) : (hv < 0.3 ? [[5, 14], [25, 34], [45, 54]] : [[8, 20], [40, 52]])).some(([a, c3]) => u + len > a - 7 && u < c3 + 7);
          if (hit || (k === 0)) continue;
          pn.line([[u, v], [u + len, v]], 0.6, 2); pn.line([[u + len * 0.6, v], [u + len * 0.6, v + 5]], 0.6, 2); pn.line([[u + 2, v + 5], [u + len + 2, v + 5]], 0.6, 2);
        }
        if (R(90) < (old ? 0.16 : 0.05)) { let u = 3 + R(91) * 54, v = y + F - 6; const pts = [[u, v]]; for (let q = 0; q < 7; q++) { u += (R(92 + q) - 0.5) * 7; v -= 4 + R(99 + q) * 5; pts.push([Math.max(0, Math.min(C, u)), v]); } pn.line(pts, 0.8, 2); }
      }
    }
  }
  const ref2 = (pn, du, dout) => { const o = pn.P(30, 0, 0), a = pn.P(31, 0, 0), b = pn.P(30, 0, 1); return [0, 1, 2].map(q => (a[q] - o[q]) * -du + (b[q] - o[q]) * dout); };
  const wins0 = (i, j, k, fid, face) => (hash(i, j, face === 'A' ? 31 : 32, S) < 0.5 ? [25] : [11, 38]).map((x, w) => x + Math.floor(hash(i, j, k, fid, 11 + w, S) * 6) - 3).map(x => [x, x + 10]);

  const rotated = {
    at: (x, y) => city.at(city.w - 1 - x, city.h - 1 - y), kind: (x, y) => city.kind(city.w - 1 - x, city.h - 1 - y), isWater: (x, y) => city.isWater(city.w - 1 - x, city.h - 1 - y),
  };

  function building(out, i, j) {
    const n = city.at(i, j), kind = city.kind(i, j), H = n * F, old = n <= 3, x0 = i * C, z0 = j * C;
    const cor = [[x0, z0], [x0 + C, z0], [x0 + C, z0 + C], [x0, z0 + C]].map(([x, z]) => warp.fwd(x, z).slice(0, 2));
    const [NW, NE, SE, SW] = cor;
    const faces = [[SW, SE, i, j + 1, 'A', 0], [SE, NE, i + 1, j, 'B', 0], [NE, NW, i, j - 1, 'A', 1], [NW, SW, i - 1, j, 'B', 1]];
    faces.forEach(([a, b, ni, nj, face, rot], f) => {
      const nb = Math.max(0, city.at(ni, nj));
      if (nb >= n) return;
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
      const s = (a[0] + dx / 2 + nx - (NW[0] + SE[0]) / 2) * nx + (a[1] + dz / 2 + nz - (NW[1] + SE[1]) / 2) * nz > 0 ? 1 : -1;
      const pn = panel(out, (u, v, o) => [a[0] + dx * u / C + nx * o * s, v, a[1] + dz * u / C + nz * o * s], [nx * s, 0, nz * s]);
      if (rot) facade(out, pn, rotated, city.w - 1 - i, city.h - 1 - j, face, n); else facade(out, pn, city, i, j, face, n);
      // les arêtes verticales : aux angles, et entre deux maisons de hauteurs différentes
      const next = (e) => { const [px, pz] = [[1, 0], [0, -1], [-1, 0], [0, 1]][f]; return [i + px * e, j + pz * e]; };
      for (const [e, u] of [[-1, 0], [1, C]]) {
        const [qi, qj] = next(e), m = city.at(qi, qj), [oi, oj] = [qi + ni - i, qj + nj - j], front = Math.max(0, city.at(oi, oj));
        const flush = m > 0 && kind !== 'N' && city.kind(qi, qj) !== 'N' && front < m;
        if (!flush || (old && hash(Math.min(i, qi), Math.min(j, qj), 55, S) < 0.7)) pn.line([[u, nb * F], [u, H]], 1.3, 0, 0);
        else if (m < n) pn.line([[u, Math.max(m, nb) * F], [u, H]], 1.2, 0, 0);
        else if (hash(Math.min(i, qi), Math.min(j, qj), 56, S) < 0.3) pn.line([[u, nb * F], [u, H]], 0.8, 1, 0);
      }
    });
    // ─ le toit : à la Mansart, ou à deux pans sous la neige ─
    const same = (x, y) => city.at(x, y) === n && city.kind(x, y) === kind;
    const alongX = (same(i - 1, j) + same(i + 1, j)) >= (same(i, j - 1) + same(i, j + 1));
    const endA = alongX ? city.at(i - 1, j) : city.at(i, j - 1), endB = alongX ? city.at(i + 1, j) : city.at(i, j + 1);
    const V = (u, y, t) => (alongX ? G(x0 + t, H + y, z0 + u) : G(x0 + u, H + y, z0 + t));
    const e = old ? -4 : 0;                                          // un débord
    const prof = old ? [[e, -3], [30, 36], [C - e, -3]] : [[0, 0], [10, 24], [30, 35], [50, 24], [C, 0]];
    const inner = V(30, 0, 30);
    for (let q = 0; q < prof.length - 1; q++) {
      const [ua, ya] = prof[q], [ub, yb] = prof[q + 1], a = V(ua, ya, 0), b = V(ub, yb, 0), c = V(ub, yb, C), d = V(ua, ya, C);
      const steep = !old && (q === 0 || q === 3), ink = steep ? 0.42 : old ? 0.05 : 0;
      const ref = [(a[0] + b[0] + c[0] + d[0]) / 4 - inner[0], 12, (a[2] + b[2] + c[2] + d[2]) / 4 - inner[2]];
      out.tri(a, b, c, ref, ink, 3); out.tri(a, c, d, ref, ink, 3);
      if (q > 0) out.line([a, d], old || q === 2 ? 1 : 0.8);
      else if (old) out.line([a, d], 1);
      if (old && q === 1) out.line([b, c], 1);
      if (old && out.lod >= 2) for (let g = 0; g < 5; g++) {         // des tuiles qui percent la neige
        const f0 = hash(i, j, q, g, 61, S), t0 = hash(i, j, q, g, 62, S) * 50, m1 = [ua + (ub - ua) * f0, ya + (yb - ya) * f0 + 0.4];
        out.line([V(m1[0], m1[1], t0), V(m1[0], m1[1], t0 + 5 + 6 * hash(i, j, q, g, 63, S))], 0.6);
      }
    }
    for (const [has, t] of [[endA < n, 0], [endB < n, C]]) if (has) {
      const p = prof.map(([u, y]) => V(u, y, t)), ref = [V(30, 0, t)[0] - inner[0], 0, V(30, 0, t)[2] - inner[2]];
      for (let q = 1; q < p.length - 1; q++) out.tri(p[0], p[q], p[q + 1], ref, 0.06, 1);
      for (let q = 0; q < p.length - 1; q++) out.line([p[q], p[q + 1]], 1.1);
    }
    for (const side of [0, 1]) for (const al of old ? [30] : [15, 45]) {
      if (hash(i, j, 33 + side, al, S) >= (old ? 0.25 : 0.85)) continue;
      const ac = side ? C - 5 : 5, yb = H + (old ? 6 : 5), h0 = old ? 15 : 14, px = x0 + (alongX ? al : ac), pz = z0 + (alongX ? ac : al), s = side ? 1 : -1;
      gbox(out, px, yb, pz, alongX ? 11 : 8, h0, alongX ? 8 : 11, 0.04, 1, 1, 0.9);
      const w = (u, v) => (alongX ? G(px + u, yb + v, pz + s * 4.3) : G(px + s * 4.3, yb + v, pz + u));
      const q = [w(-3, 2), w(3, 2), w(3, 10.5), w(-3, 10.5)], ref = [q[0][0] - G(px, 0, pz)[0], 0, q[0][2] - G(px, 0, pz)[2]];
      out.tri(q[0], q[1], q[2], ref, 0.92, 2); out.tri(q[0], q[2], q[3], ref, 0.92, 2);
      if (out.lod >= 1) out.line([q[0], q[1], q[2], q[3], q[0]], 0.8);
    }
    const r = hash(i, j, 41, S), nCh = r < 0.25 ? 0 : r < 0.6 ? 1 : r < 0.85 ? 2 : 3;
    const slots = [10, 30, 50].sort((p, q) => hash(i, j, p, S) - hash(i, j, q, S));
    for (let c = 0; c < nCh; c++) {
      const al = slots[c], hh = 22 + Math.floor(hash(i, j, c, 44, S) * 8), px = x0 + (alongX ? al : 31), pz = z0 + (alongX ? 31 : al), y = H + 26;
      const [sx, sz] = alongX ? [7, 16] : [16, 7];
      gbox(out, px, y, pz, sx, hh, sz, 0.1, 1, 0, 1);
      if (out.lod >= 1) for (const t of [-5, 0, 5]) gbox(out, px + (alongX ? 0 : t), y + hh, pz + (alongX ? t : 0), 2.6, 6, 2.6, 0.4, 6, 1, 0.8, 0.8);
    }
  }

  // ─── Notre-Dame : le bloc du jeu, et sa façade redessinée en traits ───
  function cathedralPanels(out) {
    const cat = city.cathedral, ax = cat.facing === 'W' || cat.facing === 'E';
    const L = (ax ? cat.w : cat.d) * C - 4, D = (ax ? cat.d : cat.w) * C - 4, tw = D / 3, apR = D * 0.4, xa = L - apR, xt = tw + (xa - tw) * 0.55;
    const zn0 = D * 0.29, zn1 = D * 0.71, za0 = D * 0.1, za1 = D * 0.9, TH = 520, CH = 360, NH = 290, AH = 170;
    const ry0 = { W: 0, E: Math.PI, N: -Math.PI / 2, S: Math.PI / 2 }[cat.facing], c0 = Math.cos(ry0), s0 = Math.sin(ry0);
    const M = (x, y, z) => { const a = x - L / 2, b = z - D / 2; return G((cat.i0 + cat.w / 2) * C + a * c0 + b * s0, y, (cat.j0 + cat.d / 2) * C - a * s0 + b * c0); };
    const mk = (w, x, y, z, ry) => {
      const c = Math.cos(ry), s = Math.sin(ry);
      const P = (u, v, o) => M(x + (u - w / 2) * c + (o + 0.6) * s, y + v, z - (u - w / 2) * s + (o + 0.6) * c);
      const p0 = P(w / 2, 0, 0), p1 = P(w / 2, 0, 5);
      return panel(out, P, [p1[0] - p0[0], 0, p1[2] - p0[2]]);
    };
    const bay = (p, cx, y0, hw, hs, hp, ink = 0.92, lod = 1) => { const a = p.arch(cx, y0, hw, hs, hp); p.fan(a, ink); if (hw < 4) { p.line(a, 1, lod); p.line(p.arch(cx, y0 - 1, hw + 2.5, hs + 1, hp + 3), 0.7, 2); return; } p.mould(a, p.arch(cx, y0, hw + 1.8, hs, hp + 2), 2.6); p.mould(p.arch(cx, y0, hw + 1.8, hs, hp + 2), p.arch(cx, y0, hw + 4, hs, hp + 5), 5); };
    const band = (p, a, b, y, d = 4) => p.slab(a, b, y, y + 4, d, 0, 0.02, 0.9);
    const buttress = (p, u, y0, y1, w = 6, d = 7) => {
      p.slab(u - w / 2, u + w / 2, y0, y1, d, 1, 0.03, 0.9);
      p.line([[u - w / 2, y0], [u - w / 2, y1]], 0.9, 0, d); p.line([[u + w / 2, y0], [u + w / 2, y1]], 0.9, 0, d);
      if (out.lod >= 2) for (let y = y0 + 8; y < y1; y += 9 + 3 * hash(y, u, 7)) p.line([[u - w / 2, y], [u + w / 2, y]], 0.5, 2, d + 0.3);
    };
    const joints = (p, w, h, k0) => { if (out.lod < 2) return; for (let q = 0; q < w * h / 900; q++) { const u = hash(q, k0, 1) * (w - 14), v = Math.round(hash(q, k0, 2) * h / 8) * 8, l = 6 + 12 * hash(q, k0, 3); p.line([[u, v], [u + l, v]], 0.5, 2); if (hash(q, k0, 4) < 0.6) p.line([[u + l / 2, v], [u + l / 2, v + 8]], 0.5, 2); } };
    const circle = (cx, cy, r, m = 30) => Array.from({ length: m + 1 }, (_, k) => [cx + r * Math.cos(k / m * 6.2832), cy + r * Math.sin(k / m * 6.2832)]);
    const rose = (p, cx, cy, r) => {
      p.fan(circle(cx, cy, r), 2, 2, 0.4);
      p.mould(circle(cx, cy, r), circle(cx, cy, r * 1.09), 3); p.mould(circle(cx, cy, r * 1.09), circle(cx, cy, r * 1.2), 6); p.mould(circle(cx, cy, r * 0.53), circle(cx, cy, r * 0.58), 1.2, 0.1, 0.7, 0.4); p.mould(circle(cx, cy, r * 0.15), circle(cx, cy, r * 0.2), 1.2, 0.1, 0.7, 0.4);
      for (let k = 0; k < 24; k++) { const a = k / 24 * 6.2832, i0 = k % 2 ? 0.55 : 0.18; p.line([[cx + r * i0 * Math.cos(a), cy + r * i0 * Math.sin(a)], [cx + r * Math.cos(a), cy + r * Math.sin(a)]], 0.9, 1, 0.8); }
    };
    // la façade
    const f = mk(D, 0, 0, D / 2, -Math.PI / 2);
    for (const u of [3, tw, 2 * tw, D - 3]) buttress(f, u, 0, u === tw || u === 2 * tw ? CH : TH - 14, 8, 9);
    // un portail : quatre voussures en retrait les unes des autres, ses statues-colonnes, son tympan
    const portal = (cx, hw, hs, hp) => {
      for (let k = 0; k < 4; k++) f.mould(f.arch(cx, 0, hw + k * 2.8, hs, hp + k * 2.8), f.arch(cx, 0, hw + (k + 1) * 2.8, hs, hp + (k + 1) * 2.8), 3 + k * 4.2, 0.05 + (3 - k) * 0.05, 1);
      f.fan(f.arch(cx, 0, hw, hs, hp), 0.42, 1, 0.3); f.fan([[cx - hw, 0], [cx - hw, hs - 4], [cx + hw, hs - 4], [cx + hw, 0]], 0.95, 2, 0.6); f.slab(cx - hw, cx + hw, hs - 5, hs, 2.2, 1, 0.08);
      f.slab(cx - 1.6, cx + 1.6, 0, hs - 5, 3, 1, 0.05);
      if (out.lod >= 2) for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { const u = cx + s * (hw + k * 2.8 + 1.4), o = 3.6 + k * 4.2; f.slab(u - 1.2, u + 1.2, 12, 30, o + 1.6, 1, 0.04, 0.7); f.line(circle(u, 32.5, 1.6, 8), 0.8, 2, o + 0.8); f.slab(u - 1.6, u + 1.6, 9, 11, o + 2, 2, 0.04, 0.7); }
      if (out.lod >= 2) for (let q = -3; q <= 3; q++) { const u = cx + q * hw / 4.2, v = hs + 3; f.line([[u - 1.4, v], [u - 1, v + 7], [u, v + 9], [u + 1, v + 7], [u + 1.4, v]], 0.8, 2, 0.8); }
    };
    portal(D / 2, 20, 50, 38); portal(tw / 2, 14, 40, 28); portal(D - tw / 2, 14, 40, 28);
    band(f, 0, D, 110, 6); band(f, 0, D, 142, 6);
    for (let u = 9; u < D - 8; u += 9) bay(f, u, 116, 2.8, 16, 5, 0.85, 1);
    rose(f, D / 2, 212, 36); f.line(f.arch(D / 2, 150, 45, 70, 40, 2), 1, 1);
    for (const t of [0, 2]) for (const q of [0.3, 0.7]) bay(f, (t + q) * tw, 172, 8, 60, 16, 0.9, 0);
    band(f, 0, D, 262, 6);
    for (let u = 6; u < D - 4; u += 8) { f.line(f.arch(u, 268, 3, 26, 7), 0.8, 1); f.quad(u - 2, 268, u + 2, 296, 0.7, 2, 0.2); }
    band(f, 0, D, 304, 6);
    for (const t of [0, 2]) {
      for (const q of [0.3, 0.7]) { const cx = (t + q) * tw; bay(f, cx, 318, 9, 110, 20, 0.95, 0); if (out.lod >= 1) for (let y = 328; y < 428; y += 7) f.line([[cx - 9, y], [cx + 9, y]], 0.7, 1, 0.8); }
      band(f, t * tw, (t + 1) * tw, 474, 7); band(f, t * tw, (t + 1) * tw, TH - 5, 7);
      if (out.lod >= 1) for (let u = t * tw + 5; u < (t + 1) * tw - 3; u += 5) f.line([[u, 480], [u, TH - 6]], 0.7, 1);
    }
    joints(f, D, 300, 11);
    // les flancs des tours
    for (const [x, z, ry, q] of [[tw / 2, 0, Math.PI, 1], [tw / 2, D, 0, 2], [tw, tw / 2, Math.PI / 2, 3], [tw, D - tw / 2, Math.PI / 2, 4]]) {
      const p = mk(tw, x, 0, z, ry);
      for (const y of [110, 304, 474, TH - 5]) band(p, 0, tw, y, 6);
      buttress(p, 4, 0, TH - 14, 8, 8); buttress(p, tw - 4, 0, TH - 14, 8, 8);
      bay(p, tw / 2, 150, 7, 80, 18, 0.9, 0);
      for (const u of [0.32, 0.68]) { bay(p, tw * u, 318, 8, 110, 20, 0.95, 0); if (out.lod >= 1) for (let y = 328; y < 428; y += 7) p.line([[tw * u - 8, y], [tw * u + 8, y]], 0.7, 1, 0.8); }
      if (out.lod >= 1) for (let u = 5; u < tw - 3; u += 5) p.line([[u, 480], [u, TH - 6]], 0.7, 1);
      joints(p, tw, TH, 12 + q);
    }
    // la nef, les bas-côtés, le transept
    const La = xa - tw, nb = Math.max(3, Math.round(La / 46)), bw = La / nb;
    for (const [z, ry, zc, q] of [[za0, Math.PI, zn0, 1], [za1, 0, zn1, 2]]) {
      const p = mk(La, (tw + xa) / 2, 0, z, ry), h = mk(La, (tw + xa) / 2, AH + 52, zc, ry);
      for (let k = 0; k < nb; k++) {
        const cx = (k + 0.5) * bw; if (Math.abs((ry ? La - cx : cx) + tw - xt) < 44) continue;
        bay(p, cx, 26, 10, 66, 28, 0.9, 0); p.line([[cx, 26], [cx, 118]], 0.8, 1); p.line([[cx - 10, 78], [cx + 10, 78]], 0.7, 2);
        bay(h, cx, 6, 7, 36, 18, 0.9, 0); h.line([[cx, 6], [cx, 58]], 0.7, 1);
      }
      band(p, 0, La, AH - 6, 5); band(h, 0, La, NH - AH - 58, 5); joints(p, La, AH, 20 + q);
      const e = mk(76, xt, 0, q === 1 ? D * 0.03 : D * 0.97, ry);
      rose(e, 38, 172, 25); bay(e, 38, 0, 12, 40, 26, 0.95, 0); bay(e, 13, 14, 5, 60, 16); bay(e, 63, 14, 5, 60, 16);
      band(e, 0, 76, 112, 5); band(e, 0, 76, 206, 5); buttress(e, 3, 0, 244, 7, 7); buttress(e, 73, 0, 244, 7, 7); joints(e, 76, 240, 30 + q);
    }
    // le chevet : une lancette par pan
    for (const [r, h, y0, hs, hw] of [[apR, AH, 26, 76, 9], [apR * 0.56, NH, 216, 40, 6]]) for (let k = 0; k < 6; k++) {
      const a = (k + 0.5) * Math.PI / 6, w = 2 * r * Math.sin(Math.PI / 12), rr = r * Math.cos(Math.PI / 12), p = mk(w, xa + Math.sin(a) * rr, 0, D / 2 + Math.cos(a) * rr, a);
      bay(p, w / 2, y0, hw, hs, 20, 0.9, 0); band(p, 0, w, h - 6, 4); if (r === apR) buttress(p, 1, 0, h, 7, 9); joints(p, w, h, 40 + k);
    }
  }

  // une géométrie du jeu (Mesher) : ses triangles, et ses arêtes vives
  function solid(geo, mat, inkOf, kind, angle = 26) {
    const g = geo.clone(); if (mat) g.applyMatrix4(mat);
    const a = g.attributes.position.array, col = g.attributes.color.array, eg = new THREE.EdgesGeometry(g, angle).attributes.position.array, W = [], E = [];
    for (let k = 0; k < a.length; k += 3) W.push(G(a[k], a[k + 1], a[k + 2]));
    for (let k = 0; k < eg.length; k += 6) E.push([G(eg[k], eg[k + 1], eg[k + 2]), G(eg[k + 3], eg[k + 4], eg[k + 5])]);
    return out => {
      if (out.mesh) for (let k = 0; k < W.length; k += 3) {
        const A = W[k], B = W[k + 1], D = W[k + 2], ny = nrmY(A, B, D), [ink, kd] = inkOf(ny, col[k * 3]);
        out.tri(A, B, D, null, ink, kd ?? kind);
      }
      for (const l of E) out.line(l, 0.95);
    };
  }
  const nrmY = (a, b, c) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; return y / (Math.hypot(x, y, z) || 1); };

  // ─── Tout ce qui se dessine : { x, y, z, r, emit(out) } ───
  const items = [];
  const add = (gx, gz, r, h, emit, house = false) => {
    const o = warp.fwd(gx, gz), t = tileAt(gx / C, gz / C); items.push({ x: o[0], y: h / 2, z: o[1], r: Math.hypot(r, h / 2), emit, tile: house ? t : null });
    emit({ mesh: true, tri: triOut(house ? t.flat : t), line: nop, lod: 2 }); emit.cell = Math.floor(gx / C) + ',' + Math.floor(gz / C); if (house) t.houses.push(emit);
  };

  // le sol, l'eau, les quais
  for (let j = 0; j < city.h; j++) for (let i = 0; i < city.w; i++) {
    const k = city.kind(i, j), T = triOut(tileAt(i, j)), up = [0, 1, 0], x = i * C, z = j * C;
    const q = (y, ink, kd) => { const a = G(x, y, z), b = G(x + C, y, z), c = G(x + C, y, z + C), d = G(x, y, z + C); T(a, b, c, up, ink, kd); T(a, c, d, up, ink, kd); };
    if (k === '~' || k === '=') q(WATER_Y, 0.2, 5);
    if (k !== '~' && k !== '=') q(0, 0.02, 4);
    if (k === '=') q(-0.2, 0.02, 4);
    if (k === '~' || k === '=') continue;
    // le quai : un mur de pierre appareillée, sa tablette, son garde-corps
    const sides = [[1, 0, [x + C, z], [x + C, z + C]], [-1, 0, [x, z], [x, z + C]], [0, 1, [x, z + C], [x + C, z + C]], [0, -1, [x, z], [x + C, z]]].filter(s => city.kind(i + s[0], j + s[1]) === '~');
    if (sides.length) add(x + C / 2, z + C / 2, C, 12, out => sides.forEach(([dx, dz, a, b], s) => {
      const A = warp.fwd(...a).slice(), B = warp.fwd(...b).slice(), wx = warp.dirToWorld(x + 30, z + 30, dx, dz), l = Math.hypot(...wx), n = [wx[0] / l, wx[1] / l];
      const pn = panel(out, (u, v, o) => [A[0] + (B[0] - A[0]) * u / C + n[0] * o, v, A[1] + (B[1] - A[1]) * u / C + n[1] * o], [n[0], 0, n[1]]);
      pn.quad(0, WATER_Y, C, 0, 0.1, 1); pn.slab(0, C, -5, 1.5, 3, 0, 0.02, 1);
      pn.line([[0, WATER_Y], [C, WATER_Y]], 1, 0);
      for (let v = -14; v > WATER_Y; v -= 9) { pn.line([[0, v], [C, v]], 0.6, 2); for (let u = 14 * hash(i, j, v, s); u < C; u += 13 + 7 * hash(i, j, v, u | 0)) pn.line([[u, v], [u, v + 9]], 0.6, 2); }
      if (out.tuft) for (let q = 0; q < 3; q++) if (hash(i, j, s, q, 64) < 0.34) out.tuft(pn.P(hash(i, j, s, q, 65) * C, q ? -4 : -14 - 9 * Math.floor(hash(i, j, s, q, 66) * 5), 3), 5 + 7 * hash(i, j, q, 67), [n[0], 0, n[1]]);
      pn.line([[0, 12.4], [C, 12.4]], 1, 0, -1.5); pn.line([[0, 7], [C, 7]], 0.6, 1, -1.5);
      if (out.lod >= 1) for (let u = 3; u < C; u += out.lod >= 2 ? 6 : 12) pn.line([[u, 1.5], [u, 12.4]], u % 18 === 3 ? 1 : 0.6, 1, -1.5);
    }));
    // la bordure du trottoir, le long des maisons
    if (city.at(i, j) === 0 && k !== 'N') {
      const curb = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => city.at(i + a, j + b) > 0);
      if (curb.length) add(x + 30, z + 30, 45, 1, out => { if (out.lod < 1) return; for (const [a, b] of curb) { const e = 14; out.line(a ? [G(x + (a > 0 ? C - e : e), 0.3, z), G(x + (a > 0 ? C - e : e), 0.3, z + C)] : [G(x, 0.3, z + (b > 0 ? C - e : e)), G(x + C, 0.3, z + (b > 0 ? C - e : e))], 0.8); } });
    }
    if (city.at(i, j) > 0 && k !== 'N') add(x + C / 2, z + C / 2, 46, city.at(i, j) * F + 70, out => building(out, i, j), true);
  }
  // la campagne, au loin
  { const T = triOut(tileAt(0, 0)), R = 30000, y = WATER_Y - 3; T([-R, y, -R], [R, y, -R], [R, y, R], [0, 1, 0], 0, 4); T([-R, y, -R], [R, y, R], [-R, y, R], [0, 1, 0], 0, 4); }

  for (const br of findBridges(city)) {
    const m = createMesher(THREE); addBridge(m, br, WATER_Y);
    const [w, d] = br.axis === 'z' ? [br.wid, br.len] : [br.len, br.wid];
    const iron = br.kind === 'fonte';
    add((br.x0 + w / 2) * C, (br.y0 + d / 2) * C, Math.hypot(w, d) * C / 2, 40, solid(m.geometry(), null, ny => (ny > 0.8 ? [0.02, 4] : [iron ? 0.4 : 0.08, iron ? 6 : 1]), 1));
  }
  if (city.cathedral) {
    const c = city.cathedral, g = buildCathedral(THREE, c); g.updateMatrixWorld(true);
    let body = null; g.traverse(o => { if (!body && o.geometry?.attributes.color) body = o; });
    // (dans cathedral3d.js, la seconde tour est posée en x = D − tw/2 au lieu de tw/2 : on la ramène en façade)
    { const ax = c.facing === 'W' || c.facing === 'E', D = (ax ? c.d : c.w) * C - 4, a = body.geometry.attributes.position.array; if (Math.abs(a[36 * 3] - D) < D / 3 + 1 && a[36 * 3] > D / 2) for (let k = 36; k < 72; k++) a[k * 3] -= D * 2 / 3; }
    const cx = (c.i0 + c.w / 2) * C, cz = (c.j0 + c.d / 2) * C, r = Math.hypot(c.w, c.d) * 30 + 20;
    add(cx, cz, r, 560, solid(body.geometry, body.matrixWorld, (ny, red) => (red > 0.8 ? [0, 3] : ny > 0.15 ? [0.38, 3] : [0.05, 1]), 1));
    add(cx, cz, r, 560, cathedralPanels);
  }

  // ─── Le mobilier et les arbres nus ───
  const geos = buildPropGeometries(THREE);
  const TREES = [0, 1, 2, 3, 4, 5].map(v => limbs(v));
  for (const [type, px, py, variant, rot = 0] of city.props) {
    const o = warp.fwd(px, py).slice(), ry = type === 'bench' ? rot * Math.PI / 2 : hash(px, py, 5) * 6.2832, c = Math.cos(ry), s = Math.sin(ry);
    if (type === 'tree') {
      const L = TREES[(variant | 0) % 6], at = p => [o[0] + p[0] * c + p[2] * s, p[1], o[1] - p[0] * s + p[2] * c];
      add(px, py, 60, 125, out => { for (const b of L) {
        const a = at(b.a), e = at(b.b);
        if (out.mesh) { if (b.r > 1) tube(out, a, e, b.r, b.r * 0.72); } else if (out.lod >= 1 || b.r > 0.8) out.limb(a, e, b.r, b.r * 0.72);
      } });
      continue;
    }
    const geo = geos[type]; if (!geo) continue;
    const m4 = new THREE.Matrix4().makeRotationY(ry), g = geo.clone(); g.applyMatrix4(m4);
    const a = g.attributes.position.array, col = g.attributes.color.array, eg = new THREE.EdgesGeometry(g, 40).attributes.position.array, stone = type === 'borne' || type === 'colonne';
    add(px, py, 20, 70, out => {
      if (out.mesh) { const w = k => [o[0] + a[k], a[k + 1], o[1] + a[k + 2]]; for (let k = 0; k < a.length; k += 9) out.tri(w(k), w(k + 3), w(k + 6), null, ...(type === 'lamp' && col[k] > 0.94 && a[k + 1] < 64 ? [1.5, 2] : [stone ? 0.12 : 0.6, stone ? 1 : 6])); return; }
      if (out.lod >= 1) for (let k = 0; k < eg.length; k += 6) out.line([[o[0] + eg[k], eg[k + 1], o[1] + eg[k + 2]], [o[0] + eg[k + 3], eg[k + 4], o[1] + eg[k + 5]]], 0.7);
    });
  }
  function tube(out, a, b, r0, r1) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, u = d.map(v => v / l), h = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const x = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    let p = x(u, h); const pl = Math.hypot(...p); p = p.map(v => v / pl); const q = x(u, p), N = 5;
    for (let k = 0; k < N; k++) { const f = t => { const c = Math.cos(t), s = Math.sin(t); return [p[0] * c + q[0] * s, p[1] * c + q[1] * s, p[2] * c + q[2] * s]; }, A = f(k / N * 6.2832), B = f((k + 1) / N * 6.2832), at = (o, n, r) => [o[0] + n[0] * r, o[1] + n[1] * r, o[2] + n[2] * r], M = f((k + 0.5) / N * 6.2832); out.tri(at(a, A, r0), at(a, B, r0), at(b, B, r1), M, 0.5, 6); out.tri(at(a, A, r0), at(b, B, r1), at(b, A, r1), M, 0.5, 6); }
  }

  const lamps = city.props.filter(p => p[0] === 'lamp').map(p => { const o = warp.fwd(p[1], p[2]); return [o[0], o[1]]; });
  const vides = new Set();                                               // les cases où l'on est entré
  const geometry = t => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(t.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(t.n), 4, true));
    g.setAttribute('aM', new THREE.BufferAttribute(new Uint8Array(t.m), 2));
    g.computeBoundingSphere(); return g;
  };
  /* Les maisons existent en deux états : simples (des aplats) et fouillées (des
     embrasures, des moulures, des volets). Le second ne se bâtit que de près. */
  const list = [];
  for (const [k, t] of tiles) {
    const [i, j] = k.split(',').map(q => Math.min((+q + 0.5) * TILE, 87) * C), o = warp.fwd(i, Math.min(j, 71 * C));
    t.x = o[0]; t.z = o[1]; t.base = geometry(t); t.simple = t.houses.length ? geometry(t.flat) : null; t.p = t.n = t.m = t.flat = null;
    t.carve = () => { const f = fresh(), out = { mesh: true, fine: true, tri: triOut(f), line: nop, lod: 2 }; for (const e of t.houses) if (!vides.has(e.cell)) e(out); return geometry(f); };
    list.push(t);
  }
  // là où l'on ne peut pas mettre la caméra : dans une maison
  const inside = (x, y, z) => { const g = warp.inv(x, z), i = Math.floor(g[0] / C), j = Math.floor(g[1] / C), n = city.at(i, j); return n > 0 && y < (city.kind(i, j) === 'N' ? 380 : n * F + 40); };
  const posts = city.props.map(p => { const o = warp.fwd(p[1], p[2]); return [o[0], o[1], p[0] === 'bench' ? 17 : p[0] === 'colonne' ? 12 : 5]; });
  return { city, warp, G, posts, vides, items, tiles: list, lamps, inside, build: emit => { const f = fresh(); emit({ mesh: true, vert: (p, n, ink, kind) => { f.p.push(p[0], p[1], p[2]); f.n.push(n[0] * 127, n[1] * 127, n[2] * 127, 0); f.m.push(ink * 100, kind); }, tri: triOut(f), line: nop, lod: 2 }); return geometry(f); } };

  // les branches d'un platane (le même tirage que props3d.js)
  function limbs(variant) {
    const r = rng(1000 + variant), out = [];
    const unit = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const branch = (x, y, z, d, len, rad, depth) => {
      const e = [x + d[0] * len, y + d[1] * len, z + d[2] * len];
      out.push({ a: [x, y, z], b: e, r: rad });
      if (depth <= 0 || len < 3.4) return;
      const kids = 2 + (r() < 0.35 ? 1 : 0), p1 = unit(...cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), p2 = cross(d, p1), az0 = r() * 6.28;
      for (let k = 0; k < kids; k++) {
        const az = az0 + (k / kids) * 6.28 + (r() - 0.5) * 0.8, an = 0.45 + r() * 0.55, u = [0, 1, 2].map(q => p1[q] * Math.cos(az) + p2[q] * Math.sin(az));
        branch(...e, unit(d[0] * Math.cos(an) + u[0] * Math.sin(an), d[1] * Math.cos(an) + u[1] * Math.sin(an) + 0.18, d[2] * Math.cos(an) + u[2] * Math.sin(an)), len * (0.66 + r() * 0.14), rad * 0.64, depth - 1);
      }
    };
    branch(0, 0, 0, unit((r() - 0.5) * 0.12, 1, (r() - 0.5) * 0.12), 30 + r() * 8, 3.3, 6);
    return out;
  }
}
