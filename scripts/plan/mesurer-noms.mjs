// Largeur réelle de chaque nom de station dans la police du plan (Overpass 600), mesurée dans Chrome,
// en fraction de la taille de police. Le moteur de plan lit ce tableau : il place les noms sans navigateur.
// Usage : source banc/env.sh && node scripts/plan/mesurer-noms.mjs
import fs from 'node:fs';
import { chromium } from 'playwright';
import { demarrerServeur } from '../../banc/serveur.mjs';

const RACINE = new URL('../../', import.meta.url).pathname;
const aop = JSON.parse(fs.readFileSync(`${RACINE}donnees/aop.json`, 'utf8')).aop;
const textes = [...new Set(aop.map((a) => a.nom.valeur))].sort();
const serveur = await demarrerServeur({ racine: RACINE, port: 0 });
const nav = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await nav.newPage();
await page.goto(`${serveur.url}/app/index.html?vue=carte`);
const { boite, largeurs } = await page.evaluate(async ({ textes, url }) => {
  const f = new FontFace('Overpass', `url(${url})`, { weight: '600' });
  await f.load();
  document.fonts.add(f);
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '600 100px Overpass';
  // boîte verticale d'un texte SVG (ce que mesure le banc) : haut et bas par rapport à la ligne de base
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('y', '200');
  t.setAttribute('style', 'font: 600 100px Overpass');
  t.textContent = 'Éèçg';
  svg.appendChild(t);
  document.body.appendChild(svg);
  const b = t.getBBox();
  const boite = { haut: Math.round((200 - b.y) * 10) / 1000, bas: Math.round((b.y + b.height - 200) * 10) / 1000 };
  svg.remove();
  return { boite, largeurs: Object.fromEntries(textes.map((x) => [x, Math.round(ctx.measureText(x).width * 10) / 1000])) };
}, { textes, url: `${serveur.url}/app/polices/overpass-latin-600-normal.woff2` });
await nav.close();
await serveur.fermer();
fs.writeFileSync(`${RACINE}scripts/plan/largeurs-noms.json`, JSON.stringify({
  police: 'Overpass 600 (app/polices/overpass-latin-600-normal.woff2)', unite: 'fraction de la taille de police',
  boite_verticale: boite, largeurs,
}, null, 1) + '\n');
console.log(`${textes.length} noms mesurés ; le plus long : ${Object.entries(largeurs).sort((a, b) => b[1] - a[1])[0].join(' = ')}`);
