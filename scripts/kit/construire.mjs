// Kit de partage : SVG autonome (styles et police intégrés), images PNG du plan pour les réseaux,
// et une courte animation (les lignes se tracent, puis les noms apparaissent) en MP4.
// Usage : source banc/env.sh && node scripts/kit/construire.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const RACINE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const KIT = path.join(RACINE, 'kit-partage');
const lire = (p) => fs.readFileSync(path.join(RACINE, p));
const svg = lire('app/plan/plan.svg').toString();
const police = lire('app/polices/overpass-latin-600-normal.woff2').toString('base64');
const police800 = lire('app/polices/overpass-latin-800-normal.woff2').toString('base64');
const couleurs = {
  chevre: '#5c8c2e', 'pressee-non-cuite': '#c77a0a', persillee: '#2f6db5', 'croute-lavee': '#c4462c',
  'croute-fleurie': '#8e6bb8', 'pressee-cuite': '#8f6214', frais: '#2b8a8c',
};
const NOMS = { chevre: 'Chèvre', 'pressee-non-cuite': 'Pressée non cuite', persillee: 'Persillée', 'croute-lavee': 'Croûte lavée', 'croute-fleurie': 'Croûte fleurie', 'pressee-cuite': 'Pressée cuite', frais: 'Frais' };
const style = `@font-face{font-family:Overpass;font-weight:600;src:url(data:font/woff2;base64,${police}) format("woff2")}
${Object.entries(couleurs).map(([l, c]) => `[data-ligne="${l}"]{--c:${c}}`).join('')}
.trace{fill:none;stroke:var(--c);stroke-width:8;stroke-linecap:round;stroke-linejoin:round}
.liaison{fill:none;stroke:#1d1a16;stroke-width:7;stroke-linecap:round;stroke-linejoin:round}
.liaison-interieur{fill:none;stroke:#fbf7ee;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
.repere{fill:#fff;stroke:var(--c);stroke-width:3.5}[data-correspondance=oui] .repere{stroke:#1d1a16}
.nom{font-family:Overpass,sans-serif;font-weight:600;fill:#1d1a16;paint-order:stroke;stroke:#fbf7ee;stroke-width:3px;stroke-linejoin:round}`;

// 1) SVG autonome, utilisable comme image
const autonome = svg.replace(/<svg ([^>]*)>/, `<svg $1><style>${style}</style><rect width="100%" height="100%" fill="#fbf7ee"/>`)
  .replace(/ tabindex="0" role="button"/g, '');
fs.mkdirSync(KIT, { recursive: true });
fs.writeFileSync(path.join(KIT, 'plan.svg'), autonome);
fs.writeFileSync(path.join(RACINE, 'app/plan/plan-autonome.svg'), autonome);

// 2) affiches PNG : titre, plan, légende
const legende = Object.entries(NOMS).map(([l, n]) => `<li><i style="background:${couleurs[l]}"></i>${n}</li>`).join('');
const affiche = (w, h, anim = false) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Overpass;font-weight:600;src:url(data:font/woff2;base64,${police}) format("woff2")}
@font-face{font-family:Overpass;font-weight:800;src:url(data:font/woff2;base64,${police800}) format("woff2")}
html,body{margin:0;width:${w}px;height:${h}px;background:#fbf7ee;color:#1d1a16;font-family:Overpass,sans-serif;overflow:hidden}
.page{box-sizing:border-box;width:100%;height:100%;padding:${Math.round(w * 0.05)}px;display:flex;flex-direction:column;gap:${Math.round(w * 0.02)}px}
h1{margin:0;font-weight:800;font-size:${Math.round(w * 0.06)}px;line-height:1;letter-spacing:-.02em}
p{margin:.3em 0 0;font-weight:600;font-size:${Math.round(w * 0.022)}px;color:#5b544b}
.plan{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}
.plan svg{width:100%;height:100%}
ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px 22px;font-weight:600;font-size:${Math.round(w * 0.017)}px}
li{display:flex;align-items:center;gap:8px}li i{display:block;width:30px;height:8px;border-radius:9px}
${anim ? `.trace,.liaison,.liaison-interieur{stroke-dasharray:var(--l);stroke-dashoffset:var(--l)}
.dessine .trace{animation:trace 2.6s ease-in-out forwards}
.dessine .liaison,.dessine .liaison-interieur{animation:trace .8s ease-out 2.6s forwards}
[data-role=station]{opacity:0}.dessine [data-role=station]{animation:apparait .5s ease-out forwards;animation-delay:calc(2.9s + var(--i) * 40ms)}
@keyframes trace{to{stroke-dashoffset:0}}@keyframes apparait{to{opacity:1}}` : ''}
</style></head><body><div class="page"><div><h1>Le métro des fromages</h1><p>47 fromages AOP · 7 lignes · 13 correspondances par le goût</p></div>
<div class="plan">${autonome}</div><ul>${legende}</ul></div></body></html>`;

const nav = await chromium.launch({ executablePath: process.env.CHROME_PATH });
for (const [w, h, nom] of [[1200, 1200, 'plan-1200x1200.png'], [1080, 1350, 'plan-1080x1350.png'], [1200, 627, 'plan-1200x627.png']]) {
  const p = await nav.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await p.setContent(affiche(w, h));
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(KIT, nom) });
  await p.close();
}

// 3) animation : 1080 × 1080, 8 s à 30 images/s ; chaque image est figée à son instant (animations CSS mises en pause),
//    puis ffmpeg assemble la séquence en MP4
const tmp = path.join(RACINE, '.outils', 'kit-video');
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
const p = await nav.newPage({ viewport: { width: 1080, height: 1080 } });
await p.setContent(affiche(1080, 1080, true));
await p.evaluate(() => document.fonts.ready);
await p.evaluate(() => {
  document.querySelectorAll('.trace,.liaison,.liaison-interieur').forEach((e) => e.style.setProperty('--l', Math.ceil(e.getTotalLength())));
  document.querySelectorAll('[data-role=station]').forEach((e, i) => e.style.setProperty('--i', i));
  document.body.classList.add('dessine');
  document.getAnimations().forEach((a) => a.pause());
});
const IMAGES = 240;
for (let k = 0; k < IMAGES; k++) {
  const t = Math.max(0, k / 30 - 0.4) * 1000;
  await p.evaluate((t) => document.getAnimations().forEach((a) => { a.currentTime = t; }), t);
  await p.screenshot({ path: path.join(tmp, `i${String(k).padStart(4, '0')}.png`) });
}
await nav.close();
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(tmp, 'i%04d.png'), '-vf', 'format=yuv420p', '-c:v', 'libx264', '-crf', '20', '-movflags', '+faststart', path.join(KIT, 'animation-plan-1080.mp4')]);
fs.rmSync(tmp, { recursive: true, force: true });
for (const f of fs.readdirSync(KIT)) console.log(f, Math.round(fs.statSync(path.join(KIT, f)).size / 1024), 'Ko');
