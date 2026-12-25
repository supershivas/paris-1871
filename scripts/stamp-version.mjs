// Estampille les imports et les feuilles de style avec la version (?v=1.0.0) : GitHub Pages
// garde dix minutes de cache, sans cela anciens et nouveaux modules se mélangent.
// À lancer après chaque changement de version.json : node scripts/stamp-version.mjs
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), v = `?v=${JSON.parse(readFileSync(join(root, 'version.json'), 'utf8')).version}`; let changed = 0;
const stamp = (file, res) => { const p = join(root, file), a = readFileSync(p, 'utf8'); let s = a; for (const re of res) s = s.replace(re, (_, x, url, y) => `${x}${url}${v}${y}`); if (s !== a) { writeFileSync(p, s); changed++; } };
for (const d of ['js', 'js/ville']) for (const f of readdirSync(join(root, d)).filter(f => f.endsWith('.js') && f !== 'app-update.js')) stamp(`${d}/${f}`, [/((?:from\s+|new URL\()')(\.{1,2}\/(?!vendor\/)[^'?]+\.js)(?:\?v=[^']*)?(')/g]);
stamp('index.html', [/(<script type="module" src=")([^"?]+\.js)(?:\?v=[^"]*)?(")/g, /(<link rel="stylesheet" href=")((?!https?:)[^"?]+\.css)(?:\?v=[^"]*)?(")/g]);
console.log(`${v} : ${changed} fichier(s) estampillé(s)`);
