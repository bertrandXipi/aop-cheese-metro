// Auto-contrôle de S6 (moteur de plan), en complément du banc (G4 chevauchement, G5 angles, G20 poids) :
//  - plan rendu : 47 stations, 7 lignes de couleurs distinctes, toutes les correspondances de donnees/reseau.json ;
//  - contrastes : noms ≥ 4,5:1, tracés ≥ 3:1 sur le fond ; légende de 7 lignes visible ; pas de défilement
//    horizontal de la page à 390 px ;
//  - jeu réduit : le moteur rend un sous-ensemble de 20 stations, mesuré dans Chrome sans chevauchement de noms ;
//  - déterminisme : deux rendus du jeu réduit donnent le même SVG.
// Usage : source banc/env.sh && node scripts/plan/verifier.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { demarrerServeur } from '../../banc/serveur.mjs';

const RACINE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const TMP = path.join(RACINE, '.outils', 'plan-verif');
const reseau = JSON.parse(fs.readFileSync(path.join(RACINE, 'donnees/reseau.json'), 'utf8'));
const ecarts = [];
const mesures = {};

// jeu réduit : une station sur deux de chaque ligne, puis on complète jusqu'à 20 dans l'ordre alphabétique
const tous = reseau.lignes.flatMap((l) => l.stations);
const reduit = new Set(reseau.lignes.flatMap((l) => l.stations.filter((_, k) => k % 2 === 0)));
for (const s of [...tous].sort()) if (reduit.size < 20) reduit.add(s);
fs.mkdirSync(TMP, { recursive: true });
const empreintes = [];
for (const n of [1, 2]) {
  const sortie = path.join(TMP, `reduit-${n}.svg`);
  try {
    execFileSync('node', [path.join(RACINE, 'scripts/plan/moteur.mjs'), '--sous-ensemble', [...reduit].join(','), '--essais', '1', '--sortie', sortie], { stdio: 'pipe' });
  } catch (e) {
    ecarts.push(`jeu réduit : le moteur signale des défauts (${String(e.stdout).slice(0, 300)})`);
  }
  empreintes.push(fs.existsSync(sortie) ? crypto.createHash('sha256').update(fs.readFileSync(sortie)).digest('hex') : null);
}
mesures.jeu_reduit = { stations: reduit.size, empreintes };
if (!empreintes[0] || empreintes[0] !== empreintes[1]) ecarts.push('jeu réduit : deux rendus différents (moteur non déterministe)');

const serveur = await demarrerServeur({ racine: RACINE, port: 0 });
const nav = await chromium.launch({ executablePath: process.env.CHROME_PATH });

function dansLaPage() {
  const lum = (rgb) => {
    const c = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => {
      const x = Number(v) / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x); return (h + 0.05) / (l + 0.05); };
  const fond = getComputedStyle(document.body).backgroundColor;
  const traces = [...document.querySelectorAll('[data-role=segment]')].map((p) => ({ ligne: p.dataset.ligne, couleur: getComputedStyle(p).stroke }));
  const noms = [...document.querySelectorAll('[data-role=station-nom]')].map((t) => ratio(getComputedStyle(t).fill, fond));
  const legende = [...document.querySelectorAll('.legende li')].filter((li) => li.getBoundingClientRect().width > 0 && getComputedStyle(li).visibility === 'visible');
  return {
    stations: document.querySelectorAll('[data-role=station][data-slug]').length,
    correspondances: [...document.querySelectorAll('[data-role=correspondance]')].map((c) => [c.dataset.a, c.dataset.b].sort().join('|')),
    traces: traces.map((t) => ({ ...t, contraste: Math.round(ratio(t.couleur, fond) * 100) / 100 })),
    nom_contraste_min: Math.round(Math.min(...noms) * 100) / 100,
    legende: legende.length,
    defilement_horizontal: document.documentElement.scrollWidth > window.innerWidth,
  };
}

for (const largeur of [390, 1440]) {
  const ctx = await nav.newContext({ viewport: { width: largeur, height: largeur < 600 ? 844 : 900 } });
  const p = await ctx.newPage();
  const erreurs = [];
  p.on('pageerror', (e) => erreurs.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && erreurs.push(m.text()));
  await p.goto(`${serveur.url}/app/index.html?vue=plan`, { waitUntil: 'load' });
  await p.waitForLoadState('networkidle').catch(() => {});
  await p.evaluate(() => document.fonts.ready);
  const m = await p.evaluate(dansLaPage);
  mesures[largeur] = { ...m, correspondances: m.correspondances.length, erreurs };
  const attendues = reseau.correspondances.map((c) => [c.a, c.b].sort().join('|')).sort();
  if (m.stations !== 47) ecarts.push(`${largeur} px : ${m.stations} stations`);
  if (m.traces.length !== 7 || new Set(m.traces.map((t) => t.couleur)).size !== 7) ecarts.push(`${largeur} px : ${m.traces.length} tracés, ${new Set(m.traces.map((t) => t.couleur)).size} couleurs`);
  if (JSON.stringify([...m.correspondances].sort()) !== JSON.stringify(attendues)) ecarts.push(`${largeur} px : correspondances dessinées ≠ réseau`);
  for (const t of m.traces) if (t.contraste < 3) ecarts.push(`${largeur} px : tracé ${t.ligne} à ${t.contraste}:1`);
  if (m.nom_contraste_min < 4.5) ecarts.push(`${largeur} px : noms à ${m.nom_contraste_min}:1`);
  if (m.legende !== 7) ecarts.push(`${largeur} px : légende de ${m.legende} lignes visibles`);
  if (m.defilement_horizontal) ecarts.push(`${largeur} px : défilement horizontal de la page`);
  if (erreurs.length) ecarts.push(`${largeur} px : erreurs ${erreurs.join(' ; ')}`);

  if (largeur === 1440) {
    // jeu réduit rendu dans la même page (mêmes styles, même police) : boîtes réelles des noms
    const svgReduit = fs.readFileSync(path.join(TMP, 'reduit-1.svg'), 'utf8');
    const r = await p.evaluate((texte) => {
      const cadre = document.querySelector('.plan-cadre');
      cadre.innerHTML = texte;
      const noms = [...cadre.querySelectorAll('[data-role=station-nom]')].map((t) => t.getBoundingClientRect());
      const reperes = [...cadre.querySelectorAll('[data-role=station-repere]')].map((t) => t.getBoundingClientRect());
      const inter = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      let nn = 0, nr = 0;
      for (let i = 0; i < noms.length; i++) {
        for (let j = i + 1; j < noms.length; j++) if (inter(noms[i], noms[j])) nn++;
        for (const r of reperes) if (inter(noms[i], r)) nr++;
      }
      return { noms: noms.length, nom_nom: nn, nom_repere: nr };
    }, svgReduit);
    mesures.jeu_reduit.rendu = r;
    if (r.noms !== reduit.size || r.nom_nom || r.nom_repere) ecarts.push(`jeu réduit rendu : ${JSON.stringify(r)}`);
  }
  await ctx.close();
}
await nav.close();
await serveur.fermer();
console.log(ecarts.length ? JSON.stringify({ ecarts, mesures }, null, 1)
  : `OK — 47 stations, 7 couleurs, ${reseau.correspondances.length} correspondances, tracés ≥ ${Math.min(...mesures[1440].traces.map((t) => t.contraste))}:1, `
    + `noms ${mesures[1440].nom_contraste_min}:1, légende 7/7, pas de défilement horizontal ; jeu réduit de ${reduit.size} stations sans chevauchement, `
    + `rendu identique deux fois (${empreintes[0].slice(0, 12)})`);
process.exit(ecarts.length ? 1 : 0);
