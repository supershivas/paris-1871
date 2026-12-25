/* L'équipe : quelques ouvriers (un par cœur libre) qui se partagent les valeurs, par
   bandes, puis les cinq passes de hachures. Si le navigateur n'en veut pas, la page
   fait le même travail elle-même, une tâche par image. */
import { faire } from './ouvrier.js?v=1.1.1';
import { PASSES } from './tailles.js?v=1.1.1';

export function equipe() {
  const gens = []; let seul = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined', file = [], tour = 0, num = 0, serie = 0;
  const combien = Math.max(1, Math.min(navigator.maxTouchPoints > 1 ? 3 : 4, (navigator.hardwareConcurrency || 2) - 1));
  const renoncer = e => { if (seul) return; console.warn('Gravure sans ouvriers :', e); seul = true; for (const g of gens) { g.w.terminate(); if (g.t) file.unshift(g.t); } gens.length = 0; };
  if (!seul) try {
    for (let k = 0; k < combien; k++) {
      const g = { w: new Worker(new URL('./ouvrier.js?v=1.1.1', import.meta.url), { type: 'module' }), t: null, b: 0, T: 0 }; gens.push(g);
      g.w.onmessage = ({ data }) => { const t = g.t; if (data.rate) { renoncer(data.rate); return; } g.t = null; if (t.tour === tour) t.fini(data); else data.image?.close(); donner(); };
      g.w.onerror = e => { e.preventDefault?.(); renoncer(e.message || 'chargement'); };
    }
  } catch (e) { renoncer(e); }
  // on n'envoie le relevé et les valeurs qu'à ceux qui ne les ont pas encore
  function donner() {
    if (seul) return;
    for (const g of gens) {
      if (g.t || !file.length) continue; const t = g.t = file.shift(), m = { ...t.m, n: ++num };
      if (g.b !== t.b.id) { g.b = t.b.id; m.b = t.b; } if (t.T && g.T !== t.nT) { g.T = t.nT; m.T = t.T; }
      try { g.w.postMessage(m); } catch (e) { renoncer(e); return; }
    }
  }
  const arreter = () => { tour++; file = []; };
  let garde = null;                                                      // les dernières valeurs, si seule la main a changé
  function lancer(b, o, p, dessine) {
    arreter(); const s = { T: null, dedans: null, reste: PASSES, traits: 0 }, cle = b.id + JSON.stringify([o.night, o.dark, o.force, o.meteo]), ajoute = (m, fini, T, nT) => file.push({ m, b, T, nT, tour, fini });
    const tailles = () => { for (const L of [1, 0, 2, 3, 4]) ajoute({ fais: 'tailler', L, p }, r => { dessine(r.image); r.image.close?.(); s.traits += r.traits; s.reste--; }, s.T, garde.nT); donner(); };
    if (garde?.cle === cle) { s.T = garde.T; s.dedans = garde.dedans; tailles(); return s; }
    const n = seul ? 8 : Math.max(2, gens.length * 2), T = new Float32Array(b.w * b.h), dedans = new Uint8Array(b.w * b.h); let faites = 0;
    for (let k = 0; k < n; k++) {
      const y0 = Math.round(b.h * k / n), y1 = Math.round(b.h * (k + 1) / n);
      ajoute({ fais: 'bande', o, y0, y1 }, r => {
        T.set(r.T, y0 * b.w); dedans.set(r.dedans, y0 * b.w); if (++faites < n) return;
        ajoute({ fais: 'finir', o }, q => { garde = { cle, T: q.T, dedans, nT: ++serie }; s.T = q.T; s.dedans = dedans; tailles(); }, T, ++serie); donner();
      });
    }
    donner(); return s;
  }
  // sans ouvriers : une tâche à la fois, appelée par la page à chaque image
  function avancer() { if (!seul) return; const t = file.shift(); if (t) t.fini(faire({ ...t.m, b: t.b, T: t.T }, (W, H) => Object.assign(document.createElement('canvas'), { width: W, height: H }))); }
  return { lancer, avancer, arreter };
}
