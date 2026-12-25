/* Paris 1871 : la caméra, les réglages, les lieux, les personnages, et le passage de
   l'esquisse (pendant qu'on bouge) à la gravure (dès qu'on s'arrête). */
import { loadThree } from './three-lib.js?v=1.1.1';
import { makeVille } from './ville.js?v=1.1.1';
import { makeGraveur } from './gravure.js?v=1.1.1';
import { makePlan } from './plan.js?v=1.1.1';
import { NOMS_POSES } from './passants.js?v=1.1.1';
import { piece, nef, adresse } from './interieurs.js?v=1.1.1';
import { TEMPS } from './meteo.js?v=1.1.1';
import { startUpdateCheck, loadChangelog } from './app-update.js?v=1.1.1';

const $ = id => document.getElementById(id), DPI = 300, WAIT = 200;
const icon = d => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

// Les points de vue : où l'on est, ce qu'on regarde (en cases de la grille ; hauteurs en pixels du jeu)
const SPOTS = [
  { name: 'Le chevet', at: [54.5, 30, 49.5], to: [47, 200, 41.5], sunA: 230, sunH: 38 },
  { name: 'Le parvis', at: [38, 34, 44.2], to: [46, 210, 41], fov: 64, sunA: 230, sunH: 38 },
  { name: 'Au ras de la Seine', at: [6, -40, 36], to: [15, -14, 35.5], sunA: 230, sunH: 38 },
  { name: 'Boulevard, la nuit', at: [37, 28, 47.5], to: [36, 70, 58], night: true },
  { name: 'Les toits', at: [33.3, 420, 58], to: [44, 180, 42], sunA: 230, sunH: 38 },
  { name: 'Les bouquinistes', at: [43.6, 36, 39.1], to: [48.5, 40, 38.2], sunA: 330, sunH: 34 },
  { name: 'La barricade', at: [57.6, 34, 57.7], to: [62.5, 46, 56.2], sunA: 230, sunH: 38 },
  { name: 'La charrette', at: [24.6, 32, 22.6], to: [21.5, 64, 26.6], sunA: 40, sunH: 42 },
  { name: 'Le bateau-lavoir', at: [62, -34, 34.6], to: [66.2, -14, 36.6], sunA: 230, sunH: 38 },
  { name: 'Le vieux Marais', at: [50, 34, 11.5], to: [70, 80, 10.5], sunA: 230, sunH: 38 },
];
const RATIOS = [['4:3', 4 / 3], ['3:4', 3 / 4], ['Carré', 1], ['16:9', 16 / 9], ['Bandeau', 2.6]];
const v = { pos: [0, 30, 0], yaw: 0, pitch: 0, fov: 55, ratio: 4 / 3, mm: 180, sunA: 230, sunH: 38, night: false, dark: 0.5, fine: 0.5, tremble: 1, trame: false, things: 0.6, folk: 0.35, meteo: 'clair', force: 0.6, vent: 0.3, seed: 1, cast: [], gone: [] };
const CLE = 'paris-1871';
try { const s = JSON.parse(localStorage.getItem(CLE)); for (const k of ['things', 'folk', 'mm', 'dark', 'fine', 'tremble', 'trame', 'ratio', 'meteo', 'force', 'vent']) if (typeof s?.[k] === typeof v[k]) v[k] = s[k]; if (Array.isArray(s?.cast)) v.cast = s.cast; if (Array.isArray(s?.gone)) v.gone = s.gone; } catch { /* rien de gardé */ }
const tempsConnu = () => { if (!TEMPS.some(t => t[0] === v.meteo)) v.meteo = 'clair'; }; tempsConnu();
const garde = () => ({ things: v.things, folk: v.folk, mm: v.mm, dark: v.dark, fine: v.fine, tremble: v.tremble, trame: v.trame, ratio: v.ratio, meteo: v.meteo, force: v.force, vent: v.vent, cast: v.cast, gone: v.gone });
const keep = () => { try { localStorage.setItem(CLE, JSON.stringify(garde())); } catch { /* plein */ } };

let ville, graveur, plan = null, room = null, sel = null, job = null, timer = 0, dirty = true, done = false, spot = 0;
const stage = $('stage'), plate = $('plate'), sketch = $('sketch'), proof = $('proof'), ink = document.createElement('canvas'), ctx = ink.getContext('2d', { willReadFrequently: true });
const say = t => { $('status').textContent = t; };
const plateSize = () => { const w = Math.round(v.mm / 25.4 * DPI); return [w, Math.round(w / v.ratio)]; };

function layout() {
  const split = stage.classList.contains('split'), x0 = split ? stage.clientWidth / 2 : 0, W = stage.clientWidth - x0, H = stage.clientHeight, m = W < 600 ? 10 : 28, foot = 60, w = Math.max(40, Math.min(W - m * 2, (H - m - foot) * v.ratio)), h = w / v.ratio;
  Object.assign(plate.style, { width: w + 'px', height: h + 'px', left: x0 + (W - w) / 2 + 'px', top: m + (H - m - foot - h) / 2 + 'px' });
}
// Quelque chose a changé : l'esquisse tout de suite, la gravure dès que ça se calme
function touch() {
  plan?.draw(); dirty = true; done = false; job = null; graveur?.arreter(); proof.hidden = true; $('save').disabled = true; $('bar').style.width = '0';
  clearTimeout(timer); timer = setTimeout(engrave, WAIT);
}
function engrave() {
  if (held.size || drag) { timer = setTimeout(engrave, WAIT); return; }
  const [w, h] = plateSize(); ink.width = w; ink.height = h;
  job = graveur.graver({ ...v, pos: [...v.pos] }, ctx, w, h, DPI); say('Gravure…');
}
// L'épreuve : la planche (300 dpi) réduite proprement à la taille de l'écran, sans moiré
let shown = 0;
function print() {
  const k = Math.min(devicePixelRatio || 1, 3), w = Math.round(plate.clientWidth * k), h = Math.round(plate.clientHeight * k);
  let src = ink, sw = ink.width, sh = ink.height;
  while (sw > w * 2) { const c = document.createElement('canvas'); c.width = sw >> 1; c.height = sh >> 1; const g = c.getContext('2d'); g.drawImage(src, 0, 0, c.width, c.height); src = c; sw = c.width; sh = c.height; }
  proof.width = w; proof.height = h; const g = proof.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h); proof.hidden = false;
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (held.size) move(dt);
  if (dirty) { dirty = false; const k = Math.min(devicePixelRatio || 1, 2), w = Math.max(2, Math.round(plate.clientWidth * k)), h = Math.max(2, Math.round(plate.clientHeight * k)); graveur.esquisse(v, w, h); if (!job) say('Esquisse'); }
  else if (job) {
    const r = job.next();
    if (r.done) { job = null; done = true; print(); $('save').disabled = false; $('bar').style.width = '0'; say(`${r.value.toLocaleString('fr-FR')} traits`); }
    else { if (now - shown > 110 && r.value > 0.07) { shown = now; print(); } $('bar').style.width = r.value * 100 + '%'; }
  }
  requestAnimationFrame(frame);
}

// ─── La caméra ───
const held = new Set(), KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', KeyR: 'u', PageUp: 'u', KeyF: 'd', PageDown: 'd' };
function step(f, r, u) {                                                 // devant, à droite, vers le haut (pixels du jeu)
  const s = Math.sin(v.yaw), c = Math.cos(v.yaw), bas = room ? room.sol + 5 : -58, haut = room ? room.haut - 4 : 1600, p = [v.pos[0] + s * f + c * r, Math.max(bas, Math.min(haut, v.pos[1] + u)), v.pos[2] - c * f + s * r];
  // on longe les murs, on ne les traverse pas
  const mur = q => (room ? !room.dedans(...q) : ville.inside(...q)), free = q => !mur(q) || mur(v.pos);
  if (free(p)) v.pos = p; else if (free([p[0], p[1], v.pos[2]])) v.pos = [p[0], p[1], v.pos[2]]; else if (free([v.pos[0], p[1], p[2]])) v.pos = [v.pos[0], p[1], p[2]]; else return;
  mark(-1); touch();
}
function move(dt) { const k = (room ? (room.type === 'nef' ? 170 : 60) : 130 + Math.max(0, v.pos[1]) * 0.7) * dt, h = q => (held.has(q) ? 1 : 0); step((h('f') - h('b')) * k, (h('r') - h('l')) * k, (h('u') - h('d')) * k); }
function look(dx, dy) { const k = v.fov * Math.PI / 180 / plate.clientHeight; v.yaw -= dx * k; v.pitch = Math.max(-1.3, Math.min(1.3, v.pitch + dy * k)); mark(-1); touch(); }
let drag = null; const pts = new Map();
const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
stage.addEventListener('pointerdown', e => { if (e.target.closest('.rp-pad, .rp-plan, .rp-tools') || !graveur) return; stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); drag = pts.size === 2 ? two() : { x: e.clientX, y: e.clientY }; });
stage.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 1) { look(e.clientX - drag.x, e.clientY - drag.y); drag = { x: e.clientX, y: e.clientY }; }
  else if (pts.size === 2) { const t = two(); step((t.d - drag.d) * 1.4, (drag.x - t.x) * 0.8, (t.y - drag.y) * 0.8); drag = t; }
});
const up = e => { if (!pts.delete(e.pointerId)) return; drag = pts.size ? { ...[...pts.values()][0] } : null; };
stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
stage.addEventListener('wheel', e => { if (e.target.closest('.rp-plan')) return; e.preventDefault(); if (graveur) step(-Math.max(-120, Math.min(120, e.deltaY)) * 0.5, 0, 0); }, { passive: false });
addEventListener('keydown', e => { if (e.target.matches('select, input[type=text]') || document.querySelector('dialog[open]')) return; const k = KEYS[e.code]; if (!k || !graveur || e.ctrlKey || e.metaKey || e.altKey || (e.target.matches('input, button, a, select') && e.code.startsWith('Arrow'))) return; e.preventDefault(); held.add(k); });
addEventListener('keyup', e => held.delete(KEYS[e.code])); addEventListener('blur', () => held.clear());

const PAD = [['u', 'Monter', '<path d="M12 20V6M7 11l5-5 5 5M5 3h14"/>'], ['f', 'Avancer', '<path d="M12 19V5M6 11l6-6 6 6"/>'], ['d', 'Descendre', '<path d="M12 4v14M7 13l5 5 5-5M5 21h14"/>'], ['l', 'À gauche', '<path d="M19 12H5M11 6l-6 6 6 6"/>'], ['b', 'Reculer', '<path d="M12 5v14M6 13l6 6 6-6"/>'], ['r', 'À droite', '<path d="M5 12h14M13 6l6 6-6 6"/>']];
$('pad').innerHTML = PAD.map(([k, t, d]) => `<button type="button" data-k="${k}" aria-label="${t}" title="${t}">${icon(d)}</button>`).join('');
for (const b of $('pad').children) {
  b.addEventListener('pointerdown', e => { e.preventDefault(); if (!graveur) return; b.setPointerCapture(e.pointerId); held.add(b.dataset.k); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => held.delete(b.dataset.k));
  b.addEventListener('click', e => { if (e.detail === 0 && graveur) { held.add(b.dataset.k); move(0.2); held.delete(b.dataset.k); } });
  b.addEventListener('contextmenu', e => e.preventDefault());
}

// ─── Les réglages ───
const chips = (id, list, on, pick) => { $(id).innerHTML = list.map((t, k) => `<button type="button" aria-pressed="${on(k)}">${t}</button>`).join(''); [...$(id).children].forEach((b, k) => b.addEventListener('click', () => { if (!graveur) return; pick(k); [...$(id).children].forEach((q, j) => q.setAttribute('aria-pressed', on(j))); })); };
const mark = (k, l = null) => { spot = k; [...$('lieux').children].forEach(b => b.setAttribute('aria-pressed', !!room && b.dataset.l === (l || room.type))); [...$('spots').children].forEach((b, j) => b.setAttribute('aria-pressed', j === k)); };
const pct = x => Math.round(x * 100) + ' %', souffle = x => (Math.abs(x) < 0.03 ? 'calme' : `${pct(Math.abs(x))} vers la ${x > 0 ? 'droite' : 'gauche'}`), SHOW = { force: pct, vent: souffle, things: pct, folk: pct, mm: x => `${x} mm`, sunA: x => `${x}°`, sunH: x => `${x}°`, dark: pct, fine: pct, tremble: pct, fov: x => `${x}°` };
function sync() {
  for (const k in SHOW) { $(k).value = v[k]; $('o-' + k).textContent = SHOW[k](v[k]); }
  $('trame').checked = v.trame; $('sunA').disabled = $('sunH').disabled = v.night;
  [...$('time').children].forEach((b, k) => b.setAttribute('aria-pressed', v.night === !!k));
  [...$('temps').children].forEach((b, k) => b.setAttribute('aria-pressed', v.meteo === TEMPS[k][0])); $('l-force').hidden = v.meteo === 'clair'; $('l-vent').hidden = v.meteo !== 'pluie' && v.meteo !== 'neige';
  const [w, h] = plateSize(); $('size').textContent = `${w} × ${h} px, soit ${v.mm} × ${Math.round(v.mm / v.ratio)} mm à 300 dpi. Dans Fusain : « Image tramée… », méthode « Seuil », « Remplir la case », avec une case de la même largeur pour garder les traits nets.`;
}
function goTo(k) {
  if (room) sortir(false);
  const s = SPOTS[k], a = ville.G(s.at[0] * 60, s.at[1], s.at[2] * 60), b = ville.G(s.to[0] * 60, s.to[1], s.to[2] * 60), d = b.map((x, q) => x - a[q]);
  Object.assign(v, { pos: a, yaw: Math.atan2(d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])), fov: s.fov || 55, seed: 1, night: !!s.night, sunA: s.sunA ?? v.sunA, sunH: s.sunH ?? v.sunH });
  mark(k); sync(); touch();
}
chips('spots', SPOTS.map(s => s.name), k => k === spot, goTo);
chips('ratios', RATIOS.map(r => r[0]), k => Math.abs(RATIOS[k][1] - v.ratio) < 0.01, k => { v.ratio = RATIOS[k][1]; layout(); sync(); keep(); touch(); });
chips('time', ['Jour', 'Nuit'], k => v.night === !!k, k => { v.night = !!k; sync(); touch(); });
chips('temps', TEMPS.map(t => t[1]), k => v.meteo === TEMPS[k][0], k => { v.meteo = TEMPS[k][0]; sync(); keep(); touch(); });
for (const k in SHOW) $(k).addEventListener('input', () => { v[k] = +$(k).value; sync(); keep(); if (graveur) touch(); });
$('again').addEventListener('click', () => { if (!graveur) return; v.seed++; touch(); });
// d'une silhouette à l'autre ; passer d'« en pied » à « gros plan » garde la même
const met = new Set(); let who = null, tight = null;
const meet = serre => { if (!graveur) return; if (who !== null && tight === serre) met.add(who); let t = graveur.viser(v, serre, met); if (!t && met.size) { met.clear(); t = graveur.viser(v, serre, met); } if (!t) { say('Personne à portée : monte le curseur Passants'); return; } who = t.sd; tight = serre; Object.assign(v, { pos: t.pos, yaw: t.yaw, pitch: t.pitch, fov: t.fov }); mark(-1); sync(); touch(); };
$('full').addEventListener('click', () => meet(false)); $('close').addEventListener('click', () => meet(true));
$('trame').addEventListener('change', () => { v.trame = $('trame').checked; keep(); if (graveur) touch(); });

// ─── L'export ───
$('save').innerHTML = icon('<path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 11l5 5 5-5M12 4v12"/>') + '<span>Exporter en PNG</span>';
let native = null; window.claude?.use?.('downloads').then(d => { native = d; }, () => {});
$('save').addEventListener('click', async () => {
  if (!done) return;
  let c = ink;
  if ($('clear').checked) { c = document.createElement('canvas'); c.width = ink.width; c.height = ink.height; const g = c.getContext('2d'), im = ctx.getImageData(0, 0, c.width, c.height), p = im.data; for (let k = 0; k < p.length; k += 4) if (p[k]) p[k + 3] = 0; g.putImageData(im, 0, 0); }
  const blob = await new Promise(r => c.toBlob(r, 'image/png')), t = new Date(), z = n => String(n).padStart(2, '0');
  const filename = `paris-1871-${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}-${z(t.getHours())}${z(t.getMinutes())}${z(t.getSeconds())}.png`;
  try {
    if (native) await native.save({ filename, data: blob });
    else if (window.claude) { say("L'export n'est pas disponible dans cette vue"); return; }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    say('Planche exportée');
  } catch { say('Export annulé'); }
});

// ─── Les intérieurs ───
const LIEUX = [['nef', 'Notre-Dame'], ['salon', 'Un salon'], ['chambre', 'Une chambre'], ['mansarde', 'Une mansarde'], ['librairie', 'La librairie'], ['cafe', 'Le café'], ['boucherie', 'La boucherie'], ['apothicaire', "L'apothicaire"]];
let dehors = null;
function entrer(p) {
  if (!p) { say('On ne peut pas entrer ici'); return; }
  if (!room) dehors = { pos: v.pos, yaw: v.yaw, pitch: v.pitch, fov: v.fov, sunA: v.sunA, sunH: v.sunH }; room = p; graveur.entrer(p); const a = p.vue.pos, d = p.vue.to.map((x, q) => x - a[q]);
  Object.assign(v, { pos: [...a], yaw: Math.atan2(d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])), fov: p.vue.fov, sunA: p.vue.sunA, sunH: p.vue.sunH }); choisir(null); mark(-1); sync(); $('sortir').hidden = false; plan?.cadrer(); touch();
}
function sortir(revenir = true) { if (!room) return; room = null; graveur.entrer(null); if (revenir && dehors) Object.assign(v, dehors); $('sortir').hidden = true; choisir(null); mark(-1); sync(); plan?.cadrer(); touch(); }
$('lieux').innerHTML = LIEUX.map(([l, t]) => `<button type="button" data-l="${l}" aria-pressed="false">${t}</button>`).join('');
$('lieux').addEventListener('click', e => { const l = e.target.closest('button')?.dataset.l; if (!l || !graveur) return; say('On pousse la porte…'); setTimeout(() => entrer(l === 'nef' ? nef(ville) : piece(ville, ...adresse(ville, l), l)), 20); });
$('sortir').addEventListener('click', () => sortir());

// ─── Les personnages ───
const NOM = n => n[0].toUpperCase() + n.slice(1), hasard = () => Math.floor(Math.random() * 1e9), moi = () => v.cast.find(p => p.id === sel);
$('pose').innerHTML = NOMS_POSES.map((n, k) => [n, k]).sort((a, b) => a[0].localeCompare(b[0], 'fr')).map(([n, k]) => `<option value="${k}">${NOM(n)}</option>`).join('');
function choisir(p) { sel = p?.id ?? null; const m = moi(); $('perso').hidden = !m; $('nobody').hidden = !!m; if (m) { $('pose').value = m.pose; $('cap').value = Math.round(((m.a * 180 / Math.PI) % 360 + 360) % 360 / 5) * 5 % 360; $('o-cap').textContent = $('cap').value + '°'; } $('combien').textContent = v.cast.length ? `${v.cast.length} placé${v.cast.length > 1 ? 's' : ''}` : ''; $('vider').hidden = !v.cast.length; plan?.draw(); }
function poser(w) { const a = Math.atan2(v.pos[0] - w[0], v.pos[2] - w[1]), p = { id: hasard(), sd: hasard(), x: w[0], z: w[1], y: room ? room.sol : 0, a, pose: Math.floor(Math.random() * NOMS_POSES.length), lieu: room?.id || '' }; while (['lanterne haute', 'lanterne basse'].includes(NOMS_POSES[p.pose]) && !v.night) p.pose = Math.floor(Math.random() * NOMS_POSES.length); v.cast.push(p); choisir(p); keep(); touch(); }
// un passant du hasard devient un personnage placé
function adopter(p) { const q = { id: hasard(), sd: p.sd, x: p.x, z: p.z, y: p.y || 0, a: p.a, pose: poseDe(p), lieu: room && p.y !== undefined ? room.id : '' }; v.gone.push(p.sd); v.cast.push(q); choisir(q); keep(); touch(); return { ...q, cast: true }; }
const poseDe = p => (typeof p.pose === 'number' ? p.pose : p.pose ? NOMS_POSES.indexOf(p.pose) : NOMS_POSES.indexOf(graveur.poseDe(p.sd, v.night)));
function bouger(id, d, fini) { const p = v.cast.find(q => q.id === id); if (!p) return; Object.assign(p, d); if (fini) { choisir(p); keep(); touch(); } }
$('pose').addEventListener('change', () => { const m = moi(); if (m) { m.pose = +$('pose').value; keep(); touch(); } });
$('cap').addEventListener('input', () => { const m = moi(); if (m) { m.a = +$('cap').value * Math.PI / 180; $('o-cap').textContent = $('cap').value + '°'; keep(); touch(); } });
$('regarde').addEventListener('click', () => { const m = moi(); if (m) { m.a = Math.atan2(v.pos[0] - m.x, v.pos[2] - m.z); choisir(m); keep(); touch(); } });
$('autre').addEventListener('click', () => { const m = moi(); if (m) { m.sd = hasard(); keep(); touch(); } });
$('voir').addEventListener('click', () => { const m = moi(), t = m && graveur.viser(v, false, met, m.sd); if (!t) { say("Pas de recul pour le cadrer d'ici"); return; } Object.assign(v, { pos: t.pos, yaw: t.yaw, pitch: t.pitch, fov: t.fov }); mark(-1); sync(); touch(); });
$('retirer').addEventListener('click', () => { v.cast = v.cast.filter(p => p.id !== sel); choisir(null); keep(); touch(); });
let sur = 0; $('vider').addEventListener('click', () => { if (Date.now() - sur > 3000) { sur = Date.now(); $('vider').textContent = 'Toucher encore pour confirmer'; setTimeout(() => { $('vider').textContent = 'Retirer tous les personnages placés'; }, 3000); return; } sur = 0; v.cast = []; v.gone = []; choisir(null); keep(); touch(); });

// ─── Le plan ───
const large = matchMedia('(min-width: 1000px)');
function ouvrirPlan(b) { $('plan').hidden = !b; stage.classList.toggle('split', b && large.matches); $('voirplan').setAttribute('aria-pressed', b); $('voirplan').querySelector('span').textContent = b ? 'Fermer le plan' : 'Plan'; $('menu').hidden = true; layout(); plan?.ouvrir(b); dirty = true; if (done) print(); }
$('voirplan').addEventListener('click', () => { if (graveur) ouvrirPlan($('plan').hidden); }); $('ouvreplan').addEventListener('click', () => { if (graveur) { ouvrirPlan(true); stage.scrollIntoView({ block: 'nearest' }); } });
large.addEventListener('change', () => { if (!$('plan').hidden) ouvrirPlan(true); });
$('zplus').addEventListener('click', () => plan.zoom(1.4)); $('zmoins').addEventListener('click', () => plan.zoom(1 / 1.4)); $('zici').addEventListener('click', () => plan.cadrer());
// entrer dans l'immeuble qu'on touche : la liste de ses étages
function immeuble(i, j, n, x, y) { const m = $('menu'), nd = ville.city.kind(i, j) === 'N', noms = nd ? [['nef', 'Notre-Dame']] : [[0, 'Rez-de-chaussée'], ...Array.from({ length: n - 1 }, (_, q) => [q + 1, q ? `${q + 1}e étage` : '1er étage']), [n, 'Les combles']]; m.innerHTML = `<p>Entrer</p>` + noms.map(([q, t]) => `<button type="button" data-q="${q}">${t}</button>`).join(''); m.hidden = false; const W = $('plan').clientWidth, H = $('plan').clientHeight; m.style.left = Math.max(8, Math.min(W - m.offsetWidth - 8, x + 8)) + 'px'; m.style.top = Math.max(8, Math.min(H - m.offsetHeight - 8, y + 8)) + 'px'; m.onclick = e => { const q = e.target.closest('button')?.dataset.q; if (!q) return; m.hidden = true; entrer(q === 'nef' ? nef(ville) : piece(ville, i, j, +q)); }; }
$('plancanvas').addEventListener('pointerdown', () => { $('menu').hidden = true; });

// ─── Les réglages de l'app ───
const dlg = $('reglages'), auSite = !window.claude && location.protocol.startsWith('http');
$('gear').addEventListener('click', async () => { dlg.showModal(); if (!auSite) return; try { const { version } = await (await fetch('version.json', { cache: 'no-store' })).json(); $('version').textContent = 'v' + version; const L = await loadChangelog(); $('log').replaceChildren(...L.flatMap(e => { const h = document.createElement('h3'), u = document.createElement('ul'); h.textContent = `${e.version} — ${e.date}`; u.append(...(e.changes || []).map(c => { const l = document.createElement('li'); l.textContent = c; return l; })); return [h, u]; })); } catch { /* hors ligne */ } });
$('fermer').addEventListener('click', () => dlg.close()); dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
const donner = async (blob, filename) => { if (native) return native.save({ filename, data: blob }); if (window.claude) throw new Error('indisponible'); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
$('json').addEventListener('click', () => donner(new Blob([JSON.stringify({ app: 'paris-1871', schemaVersion: 1, ...garde() }, null, 2)], { type: 'application/json' }), 'paris-1871.json').catch(() => say('Export annulé')));
$('lire').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const d = JSON.parse(await f.text()); if (d.app !== 'paris-1871' || !Array.isArray(d.cast)) throw 0; for (const k of ['things', 'folk', 'mm', 'dark', 'fine', 'tremble', 'trame', 'ratio', 'meteo', 'force', 'vent']) if (typeof d[k] === typeof v[k]) v[k] = d[k]; tempsConnu(); v.cast = d.cast.filter(p => [p.x, p.z, p.a, p.sd, p.pose].every(Number.isFinite)); v.gone = (d.gone || []).filter(Number.isFinite); choisir(null); layout(); sync(); keep(); touch(); dlg.close(); say('Données importées'); } catch { $('version').textContent = "Ce fichier n'est pas un export de Paris 1871"; } });
function toast(t) { const d = document.createElement('div'); d.className = 'rp-toast'; d.setAttribute('role', 'status'); d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 3500); }
if (auSite) startUpdateCheck({ onUpdated: n => toast(`Mis à jour en v${n}`) });

// ─── C'est parti ───
sync(); layout();
new ResizeObserver(() => { layout(); if (!$('plan').hidden) plan?.taille(); if (graveur) { dirty = true; if (done) print(); } }).observe(stage);
setTimeout(async () => {
  try {
    const THREE = await loadThree(), data = window.__VILLE__ || await (await fetch('data/ville.json')).json();
    ville = makeVille(THREE, data); graveur = makeGraveur(THREE, ville, sketch);
    plan = makePlan($('plancanvas'), { ville, etat: () => ({ v, room, sel }), foule: () => graveur.foule(v), objets: () => graveur.objets(), poser, choisir, adopter, bouger, objectif: w => { const y = v.pos[1], p = [w[0], y, w[1]]; if (room ? room.dedans(...p) : !ville.inside(...p)) { v.pos = p; mark(-1); touch(); } }, immeuble, dire: say }); choisir(null);
    goTo(0); requestAnimationFrame(frame); requestAnimationFrame(() => requestAnimationFrame(() => $('load').remove()));
  } catch (e) { console.error(e); $('load').classList.add('rate'); $('loadmsg').textContent = ville ? "La 3D n'est pas disponible dans ce navigateur." : 'Le chargement a échoué. Vérifie la connexion, puis recharge la page.'; }
}, 30);
