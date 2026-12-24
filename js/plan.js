/* Le plan : la ville (ou la pièce) vue de dessus, pour placer les personnages et
   l'objectif. Toucher le sol pose quelqu'un ; toucher quelqu'un le choisit ; le faire
   glisser le déplace ; sa poignée le tourne ; toucher un immeuble propose d'y entrer.
   Tout est en coordonnées du monde (grille déformée comprise). */
import { CELL as C } from './ville/scale.js?v=1.0.1';

export function makePlan(canvas, { ville, etat, foule, objets, poser, choisir, adopter, bouger, objectif, immeuble, dire }) {
  const g = canvas.getContext('2d'), { city, warp } = ville; let cx = 0, cz = 0, k = 1, W = 1, H = 1, dpr = 1, live = false;
  const P = (x, z) => { const o = warp.fwd(x, z); return [o[0], o[1]]; }, X = x => (x - cx) * k + W / 2, Y = z => (z - cz) * k + H / 2, inv = (x, y) => [(x - W / 2) / k + cx, (y - H / 2) / k + cz];
  const cells = []; for (let j = 0; j < city.h; j++) for (let i = 0; i < city.w; i++) { const t = city.kind(i, j), n = city.at(i, j); cells.push({ i, j, t, n, q: [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => P(a * C, b * C)) }); }
  const arbres = city.props.filter(p => p[0] === 'tree').map(p => P(p[1], p[2])), lampes = city.props.filter(p => p[0] === 'lamp').map(p => P(p[1], p[2]));
  const poly = q => { g.beginPath(); q.forEach((p, m) => (m ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.closePath(); };
  const taille = p => Math.max(6, 9 * k);

  function draw() {
    if (!live) return; const { v, room, sel } = etat(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#efece3'; g.fillRect(0, 0, W, H); g.lineJoin = 'round';
    if (room?.type !== 'nef') {
      for (const c of cells) {
        const x = X(c.q[0][0]), y = Y(c.q[0][1]), m = C * k * 2.4; if (x < -m || y < -m || x > W + m || y > H + m) continue;
        const col = c.t === '~' ? '#c9d2d4' : c.t === 'N' ? '#55514a' : c.n > 0 ? (c.t === 'P' ? '#cbc5b8' : ['#b9b3a6', '#b2ac9f', '#a9a396', '#9f998c', '#968f83', '#8d877b', '#857f74'][Math.min(6, c.n - 1)]) : c.t === 'B' ? '#e8e4d8' : null; if (!col) continue;
        poly(c.q); g.fillStyle = col; g.fill(); g.strokeStyle = c.n > 0 && k > 0.35 && c.t !== 'N' ? 'rgba(255,255,255,.28)' : col; g.lineWidth = 0.7; g.stroke();
      }
      g.strokeStyle = 'rgba(80,95,70,.7)'; g.lineWidth = 1; if (k > 0.25) for (const a of arbres) { const x = X(a[0]), y = Y(a[1]); if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue; g.beginPath(); g.arc(x, y, Math.max(1.6, 13 * k), 0, 7); g.stroke(); }
      g.fillStyle = '#6b675e'; if (k > 0.4) for (const a of lampes) { g.beginPath(); g.arc(X(a[0]), Y(a[1]), Math.max(1.2, 2.4 * k), 0, 7); g.fill(); }
      g.strokeStyle = '#8a5a3a'; g.lineWidth = 1.3; if (k > 0.3) for (const t of objets()) { const x = X(t.x), y = Y(t.z); if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue; const L = Math.min(t.r, 75) * 0.7 * k, c = Math.cos(t.ry), s = Math.sin(t.ry), d = L * 0.42; g.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]) g.lineTo(x + a * L * c + b * d * s, y - a * L * s + b * d * c); g.stroke(); }
    }
    if (room) { if (room.type !== 'nef') { g.fillStyle = 'rgba(239,236,227,.55)'; g.fillRect(0, 0, W, H); } poly(room.plan.sol); g.fillStyle = '#fbfaf6'; g.fill(); g.strokeStyle = '#2b2926'; g.lineWidth = 3; g.stroke(); g.lineWidth = 1.2; for (const f of room.plan.foot) { poly(f); g.fillStyle = '#ddd6c8'; g.fill(); g.strokeStyle = '#8a8375'; g.stroke(); } if (room.porte) { g.strokeStyle = '#8a8375'; } }
    // l'objectif et son champ
    { const x = X(v.pos[0]), y = Y(v.pos[2]), h = Math.atan(Math.tan(v.fov * Math.PI / 360) * v.ratio), L = Math.max(90, 420 * k), a = v.yaw - Math.PI / 2; g.beginPath(); g.moveTo(x, y); g.arc(x, y, L, a - h, a + h); g.closePath(); g.fillStyle = 'rgba(192,57,43,.13)'; g.fill(); g.strokeStyle = 'rgba(192,57,43,.6)'; g.lineWidth = 1; g.stroke(); g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#C0392B'; g.fillRect(-10, -7, 14, 14); g.beginPath(); g.moveTo(4, 0); g.lineTo(11, -6); g.lineTo(11, 6); g.fill(); g.restore(); }
    for (const p of foule()) {
      const x = X(p.x), y = Y(p.z); if (x < -30 || y < -30 || x > W + 30 || y > H + 30 || (!p.cast && k < 0.22)) continue;
      const s = taille(p), on = p.cast && p.id === sel; g.save(); g.translate(x, y); g.rotate(-p.a); g.fillStyle = p.cast ? '#1C1C1E' : 'rgba(60,57,50,.5)'; g.beginPath(); g.ellipse(0, 0, s, s * 0.55, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(-s * 0.4, s * 0.4); g.lineTo(0, s * 1.25); g.lineTo(s * 0.4, s * 0.4); g.fill(); g.fillStyle = p.cast ? '#fff' : '#efece3'; g.beginPath(); g.arc(0, 0, s * 0.3, 0, 7); g.fill();
      if (on) { g.strokeStyle = '#C0392B'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, s * 1.6 + 4, 0, 7); g.stroke(); g.beginPath(); g.moveTo(0, s * 1.6 + 4); g.lineTo(0, s * 1.6 + 20); g.stroke(); g.fillStyle = '#C0392B'; g.beginPath(); g.arc(0, s * 1.6 + 26, 8, 0, 7); g.fill(); } g.restore();
    }
  }
  function cadrer() { const { v, room } = etat(); if (room) { const q = room.plan.sol, x = q.map(p => p[0]), z = q.map(p => p[1]), a = Math.min(...x), b = Math.max(...x), c = Math.min(...z), d = Math.max(...z); cx = (a + b) / 2; cz = (c + d) / 2; k = Math.min(W / (b - a), H / (d - c)) * 0.82; if (room.type === 'nef' && W > H * 0.8) { /* longue nef : on la voit entière */ } } else { cx = v.pos[0] + Math.sin(v.yaw) * 160; cz = v.pos[2] - Math.cos(v.yaw) * 160; k = Math.max(0.5, Math.min(W, H) / 620); } draw(); }
  function taillez() { W = canvas.clientWidth; H = canvas.clientHeight; dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); draw(); }

  // ─── Les gestes ───
  const pts = new Map(); let act = null;
  const at = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const touche = (x, y) => {
    const { v, sel } = etat(), F = foule(), s = F.find(p => p.cast && p.id === sel); if (s) { const l = taille(s) * 1.6 + 26, hx = X(s.x) + Math.sin(s.a) * l, hy = Y(s.z) + Math.cos(s.a) * l; if (Math.hypot(hx - x, hy - y) < 20) return { t: 'tourne', p: s }; }
    let b = null, bd = 22; for (const p of F) { if (!p.cast && k < 0.22) continue; const d = Math.hypot(X(p.x) - x, Y(p.z) - y) - (p.cast ? 4 : 0); if (d < bd) { bd = d; b = p; } } if (Math.hypot(X(v.pos[0]) - x, Y(v.pos[2]) - y) < Math.min(20, bd)) return { t: 'objectif' }; return b ? { t: 'perso', p: b } : { t: 'fond' };
  };
  const pair = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); const p = at(e); pts.set(e.pointerId, p); if (pts.size === 2) { act = { t: 'pince', ...pair(), moved: true }; return; } act = { ...touche(...p), x0: p[0], y0: p[1], x: p[0], y: p[1], moved: false }; });
  canvas.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId) || !act) return; const p = at(e); pts.set(e.pointerId, p);
    if (act.t === 'pince') { if (pts.size < 2) return; const q = pair(), w = inv(act.x, act.y); k = Math.max(0.05, Math.min(6, k * q.d / act.d)); cx = w[0] - (q.x - W / 2) / k; cz = w[1] - (q.y - H / 2) / k; Object.assign(act, q); draw(); return; }
    if (!act.moved && Math.hypot(p[0] - act.x0, p[1] - act.y0) < 6) return; if (!act.moved && act.t === 'perso' && !act.p.cast) act.p = adopter(act.p); act.moved = true; const w = inv(...p);
    if (act.t === 'fond') { cx -= (p[0] - act.x) / k; cz -= (p[1] - act.y) / k; } else if (act.t === 'perso') bouger(act.p.id, { x: w[0], z: w[1] }, false); else if (act.t === 'tourne') bouger(act.p.id, { a: Math.atan2(w[0] - act.p.x, w[1] - act.p.z) }, false); else if (act.t === 'objectif') objectif(w);
    act.x = p[0]; act.y = p[1]; draw();
  });
  const fin = e => {
    if (!pts.delete(e.pointerId) || !act) return; const a = act; if (pts.size) { act = { t: 'rien', moved: true }; return; } act = null; if (e.type === 'pointercancel') return;
    if (a.moved) { if (a.t === 'perso' || a.t === 'tourne') bouger(a.p.id, {}, true); return; }
    if (a.t === 'perso') choisir(a.p.cast ? a.p : adopter(a.p)); else if (a.t === 'fond') { const w = inv(a.x0, a.y0), { room } = etat(); if (room && room.dedans(w[0], room.sol + 20, w[1], 0)) poser(w); else if (room?.type === 'nef') dire('Touche le sol de la nef'); else { const q = warp.inv(w[0], w[1]), i = Math.floor(q[0] / C), j = Math.floor(q[1] / C), n = city.at(i, j); if (n > 0) immeuble(i, j, n, a.x0, a.y0); else if (city.walk(i, j)) poser(w); else dire('Personne ne marche sur la Seine'); } }
    draw();
  };
  canvas.addEventListener('pointerup', fin); canvas.addEventListener('pointercancel', fin);
  canvas.addEventListener('wheel', e => { e.preventDefault(); const p = at(e), w = inv(...p); k = Math.max(0.05, Math.min(6, k * Math.exp(-e.deltaY * 0.0014))); cx = w[0] - (p[0] - W / 2) / k; cz = w[1] - (p[1] - H / 2) / k; draw(); }, { passive: false });
  return { draw, cadrer, taille: taillez, zoom: f => { k = Math.max(0.05, Math.min(6, k * f)); draw(); }, ouvrir(b) { live = b; if (b) { taillez(); cadrer(); } } };
}
