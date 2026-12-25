/* Un ouvrier : il garde le dernier relevé et les dernières valeurs reçus, et fait ce
   qu'on lui demande. Le même code sert dans la page quand il n'y a pas d'ouvriers. */
import { bande, finir } from './valeurs.js?v=1.1.1';
import { tailler } from './tailles.js?v=1.1.1';

let b = null, T = null, toile = null;
export function faire(m, feuille) {
  if (m.b) b = m.b; if (m.T) T = m.T;
  if (m.fais === 'bande') return bande(b, m.o, m.y0, m.y1);
  if (m.fais === 'finir') return { T: finir(b, m.o, T) };
  const { W, H } = m.p, c = feuille(W, H), g = c.getContext('2d', { willReadFrequently: true }); if (!g) throw new Error('pas de dessin ici');
  g.fillStyle = '#000'; const traits = tailler(g, b, T, m.L, m.p);
  return { image: c, traits };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = ({ data: m }) => {
  try {
    const r = faire(m, (W, H) => (toile?.width === W && toile.height === H ? toile : toile = new OffscreenCanvas(W, H)));
    if (r.image) r.image = r.image.transferToImageBitmap();
    // les valeurs finies restent aussi ici : on en envoie une copie
    if (m.fais === 'finir') { r.T = r.T.slice(); }
    self.postMessage({ n: m.n, ...r }, [r.T?.buffer, r.dedans?.buffer, r.image].filter(Boolean));
  } catch (e) { self.postMessage({ n: m.n, rate: String(e) }); }
};
