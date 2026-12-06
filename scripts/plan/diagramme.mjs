// Premier niveau de la carte zoomable : un vrai plan de métro, schématique mais « à peu près à sa place ».
// Les stations sont posées sur une grille, les tracés à 0, 45 et 90°, avec des interstations régulières ;
// la géographie n'est qu'un rappel (le nord reste en haut, la Corse en bas à droite).
// Recuit simulé sur la grille, puis placement des noms. Entrée et sortie : app/plan/plan-geo.json (champ « diagramme »).
// Usage : node scripts/plan/diagramme.mjs [--graine 7] [--iterations 400000]
import fs from 'node:fs';
import path from 'node:path';

const RACINE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const FICHIER = path.join(RACINE, 'app/plan/plan-geo.json');
const geo = JSON.parse(fs.readFileSync(FICHIER, 'utf8'));
const largeurs = JSON.parse(fs.readFileSync(path.join(RACINE, 'scripts/plan/largeurs-noms.json'), 'utf8'));
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
let graine = arg('graine', 7);
const hasard = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
const ITER = arg('iterations', 400000);
const ETIRE = arg('etire', 1.4);

// toile du plan, en pixels ; une case de grille = G pixels
const W = 1100, H = 800, G = 20, F = 12;
// étendue géographique représentée (Mercator), un peu plus large que la France pour donner de l'air au plan
const BORNES = [[-7.6, 40.4], [12.6, 52.0]];
const merc = ([lon, lat]) => [lon, (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
const demerc = ([x, y]) => [x, (360 / Math.PI) * Math.atan(Math.exp((y * Math.PI) / 180)) - 90];
const [mx0, my0] = merc(BORNES[0]), [mx1, my1] = merc(BORNES[1]);
const versToile = (p) => { const [x, y] = merc(p); return [((x - mx0) / (mx1 - mx0)) * W, ((my1 - y) / (my1 - my0)) * H]; };
const versGeo = ([x, y]) => demerc([mx0 + (x / W) * (mx1 - mx0), my1 - (y / H) * (my1 - my0)]).map((v) => Math.round(v * 1e5) / 1e5);

// positions de départ : la géographie réelle étirée (×ETIRE autour du centre) pour occuper la toile, calée sur la grille
const slugs = Object.keys(geo.stations);
const centre = versToile([2.6, 46.6]);
const init = {}, pos = {};
for (const s of slugs) {
  const [x, y] = versToile(geo.stations[s].reel);
  init[s] = [(centre[0] + (x - centre[0]) * ETIRE) / G, (centre[1] + (y - centre[1]) * ETIRE) / G];
  pos[s] = init[s].map(Math.round);
}
// pas deux stations sur la même case au départ
for (let tour = 0; tour < 50; tour++) {
  const vus = new Map(); let ok = true;
  for (const s of slugs) { const k = pos[s].join(','); if (vus.has(k)) { pos[s][0] += hasard() < .5 ? 1 : -1; ok = false; } else vus.set(k, s); }
  if (ok) break;
}

const lignes = geo.lignes.map((l) => l.stations);
const ligneDe = {}, voisins = {};
lignes.forEach((l, i) => l.forEach((s, k) => { ligneDe[s] = i; voisins[s] = [l[k - 1], l[k + 1]].filter(Boolean); }));
const aretes = lignes.flatMap((l, i) => l.slice(1).map((s, k) => [l[k], s, i]));
const aretesDe = {};
for (const a of aretes) for (const s of a.slice(0, 2)) (aretesDe[s] ||= []).push(a);
const corr = geo.correspondances;

// un tracé entre deux stations : diagonale puis droite (zéro ou un coude)
const coude = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], m = Math.min(Math.abs(dx), Math.abs(dy)); return [a[0] + Math.sign(dx) * m, a[1] + Math.sign(dy) * m]; };
const segs = (a, b) => { const c = coude(a, b); return (c[0] === a[0] && c[1] === a[1]) || (c[0] === b[0] && c[1] === b[1]) ? [[a, b]] : [[a, c], [c, b]]; };
const dir = (p, q) => [Math.sign(q[0] - p[0]), Math.sign(q[1] - p[1])];
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const idx = (d) => DIRS.findIndex((x) => x[0] === d[0] && x[1] === d[1]);
const virage = (d1, d2) => { const k = Math.abs(idx(d1) - idx(d2)) % 8; return Math.min(k, 8 - k); };

const ccw = (a, b, c) => (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0]);
const croise = ([p, q], [r, t]) => {
  const d1 = ccw(r, t, p), d2 = ccw(r, t, q), d3 = ccw(p, q, r), d4 = ccw(p, q, t);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
};
const distSeg = (p, [a, b]) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};

// coût d'une arête : pas de coude, longueur régulière (3 cases), jamais trop courte
function coutArete([a, b]) {
  const pa = pos[a], pb = pos[b], dx = Math.abs(pb[0] - pa[0]), dy = Math.abs(pb[1] - pa[1]);
  const L = Math.max(dx, dy);
  let c = (dx && dy && dx !== dy) ? 4 : 0;
  c += L < 2 ? (2 - L) * 40 : L > 3 ? .15 * (L - 3) : 0;
  return c;
}
// coût d'un virage en station : on préfère filer droit
function coutVirage(s) {
  const v = voisins[s]; if (v.length < 2) return 0;
  const sa = segs(pos[v[0]], pos[s]), sb = segs(pos[s], pos[v[1]]);
  const d1 = dir(...sa[sa.length - 1]), d2 = dir(...sb[0]);
  return [0, 1.5, 5, 25, 60][virage(d1, d2)];
}
const tousSegs = () => aretes.flatMap((a) => segs(pos[a[0]], pos[a[1]]).map((sg) => [sg, a]));

// coût local de la station s : tout ce qui change quand elle bouge
function coutLocal(s, SG) {
  let c = 0;
  const p = pos[s];
  const dg = Math.hypot(p[0] - init[s][0], p[1] - init[s][1]);
  c += .6 * dg + .4 * Math.max(0, dg - 2.5) ** 2;
  for (const o of slugs) if (o !== s) { const q = pos[o]; if (Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) < 2) c += 80; }
  const miennes = aretesDe[s];
  for (const a of miennes) c += coutArete(a);
  c += coutVirage(s); for (const v of voisins[s]) c += coutVirage(v);
  // mes tracés contre les autres tracés et les autres stations
  for (const a of miennes) for (const sg of segs(pos[a[0]], pos[a[1]])) {
    for (const [sg2, a2] of SG) {
      if (a2 === a || a2[0] === a[0] || a2[0] === a[1] || a2[1] === a[0] || a2[1] === a[1]) continue;
      if (croise(sg, sg2)) c += a2[2] === a[2] ? 30 : 6;
    }
    for (const o of slugs) if (o !== a[0] && o !== a[1] && distSeg(pos[o], sg) < .7) c += 40;
  }
  // ma station contre les tracés des autres
  for (const [sg2, a2] of SG) if (a2[0] !== s && a2[1] !== s && distSeg(p, sg2) < .7) c += 40;
  // place pour le nom : à droite ou à gauche, une bande libre de la largeur du nom
  const lg = (largeurs.largeurs[geo.stations[s].nom] * F) / G + .8;
  let dr = 0, ga = 0;
  for (const o of slugs) if (o !== s) { const q = pos[o]; if (Math.abs(q[1] - p[1]) < 1.2) { if (q[0] > p[0] && q[0] - p[0] < lg) dr++; if (q[0] < p[0] && p[0] - q[0] < lg) ga++; } }
  c += 6 * Math.min(dr, ga);
  for (const o of slugs) if (o !== s) { const q = pos[o], lo = (largeurs.largeurs[geo.stations[o].nom] * F) / G + .8; if (Math.abs(q[1] - p[1]) < 1.2 && p[0] > q[0] && p[0] - q[0] < lo) c += 1.5; }
  for (const [x, y] of corr) if (x === s || y === s) { const o = x === s ? y : x; c += .04 * Math.hypot(p[0] - pos[o][0], p[1] - pos[o][1]); }
  return c;
}

// recuit simulé
let T = 3;
for (let it = 0; it < ITER; it++) {
  const s = slugs[Math.floor(hasard() * slugs.length)];
  const SG = tousSegs();
  const avant = coutLocal(s, SG), ancien = pos[s];
  pos[s] = [ancien[0] + Math.floor(hasard() * 5) - 2, ancien[1] + Math.floor(hasard() * 5) - 2];
  if (pos[s][0] < 2 || pos[s][1] < 2 || pos[s][0] > W / G - 2 || pos[s][1] > H / G - 2) { pos[s] = ancien; continue; }
  const delta = coutLocal(s, tousSegs()) - avant;
  if (delta > 0 && hasard() > Math.exp(-delta / T)) pos[s] = ancien;
  T = Math.max(.02, T * 0.99998);
  if (it % 50000 === 0) process.stdout.write(`.`);
}

// noms : 8 places, choix glouton puis améliorations, sans chevauchement noms / stations / tracés
const PX = (s) => pos[s].map((v) => v * G);
const HB = F * largeurs.boite_verticale.haut, BB = F * largeurs.boite_verticale.bas;
const PLACES = [['E', 11, 0, 'start'], ['W', -11, 0, 'end'], ['NE', 7, -14, 'start'], ['SE', 7, 14, 'start'], ['NW', -7, -14, 'end'], ['SW', -7, 14, 'end'], ['N', 0, -18, 'middle'], ['S', 0, 18, 'middle']];
const boite = (s, p) => {
  const [x, y] = PX(s), w = largeurs.largeurs[geo.stations[s].nom] * F, [, dx, dy, a] = p;
  const l = a === 'start' ? x + dx : a === 'end' ? x + dx - w : x + dx - w / 2, base = y + dy + HB / 2 - 1;
  return { l: l - 2, r: l + w + 2, t: base - HB - 1, b: base + BB + 1 };
};
const inter = (a, b) => Math.min(a.r, b.r) > Math.max(a.l, b.l) && Math.min(a.b, b.b) > Math.max(a.t, b.t);
const SGpx = tousSegs().map(([sg]) => sg.map((p) => p.map((v) => v * G)));
const touche = (b, [p, q]) => { for (let i = 0; i <= 20; i++) { const x = p[0] + ((q[0] - p[0]) * i) / 20, y = p[1] + ((q[1] - p[1]) * i) / 20; if (x > b.l - 3 && x < b.r + 3 && y > b.t - 3 && y < b.b + 3) return true; } return false; };
const coutNom = (s, p, choix) => {
  const b = boite(s, p); let c = PLACES.indexOf(p) * .5;
  if (b.l < 4 || b.r > W - 4 || b.t < 4 || b.b > H - 4) c += 500;
  for (const o of slugs) {
    if (o === s) continue;
    const [x, y] = PX(o); if (inter(b, { l: x - 8, r: x + 8, t: y - 8, b: y + 8 })) c += 1000;
    if (choix[o] && inter(b, boite(o, choix[o]))) c += 1000;
  }
  for (const sg of SGpx) if (touche(b, sg)) c += 60;
  return c;
};
const choix = {};
for (const s of slugs) choix[s] = PLACES.reduce((m, p) => (coutNom(s, p, choix) < coutNom(s, m, choix) ? p : m));
for (let t = 0; t < 8; t++) for (const s of slugs) choix[s] = PLACES.reduce((m, p) => (coutNom(s, p, choix) < coutNom(s, m, choix) ? p : m), choix[s]);
const conflits = slugs.filter((s) => coutNom(s, choix[s], choix) >= 1000);

// contour de l'Hexagone, schématisé lui aussi (repères côtiers calés sur la grille, tracé à 45°)
const REPERES = [[2.37, 51.05], [4.2, 49.95], [8.2, 48.95], [7.55, 47.55], [6.85, 46.4], [7.0, 45.2], [7.5, 43.78], [6.2, 43.1], [4.6, 43.4], [3.1, 43.1], [3.15, 42.45], [1.7, 42.5], [-1.78, 43.37], [-1.25, 44.65], [-1.15, 46.2], [-2.2, 47.2], [-4.75, 48.0], [-4.6, 48.6], [-3.0, 48.8], [-1.6, 48.65], [-1.9, 49.7], [0.2, 49.5], [1.6, 50.2]];
const CORSE = [[9.35, 43.0], [9.55, 42.1], [9.2, 41.38], [8.6, 41.75], [8.6, 42.6]];
const hexa = (pts) => {
  const g = pts.map((p) => { const [x, y] = versToile(p); return [Math.round((centre[0] + (x - centre[0]) * ETIRE) / G), Math.round((centre[1] + (y - centre[1]) * ETIRE) / G)]; });
  const out = [];
  g.forEach((p, i) => { const q = g[(i + 1) % g.length]; out.push(p, coude(p, q)); });
  return out.map((p) => versGeo(p.map((v) => v * G)));
};

geo.diagramme = {
  note: 'premier niveau : plan schématique sur grille ; positions en lon/lat (Mercator) pour la carte zoomable',
  bornes: BORNES,
  stations: Object.fromEntries(slugs.map((s) => [s, { pos: versGeo(PX(s)), place: choix[s][0] }])),
  coudes: geo.lignes.map((l) => l.stations.slice(1).map((s, k) => versGeo(coude(pos[l.stations[k]], pos[s]).map((v) => v * G)))),
  hexagone: hexa(REPERES),
  corse: hexa(CORSE),
};
fs.writeFileSync(FICHIER, JSON.stringify(geo, null, 1) + '\n');
const SGf = tousSegs();
let croisements = 0, coudes = 0;
for (let i = 0; i < SGf.length; i++) for (let j = i + 1; j < SGf.length; j++) if (SGf[i][1] !== SGf[j][1] && croise(SGf[i][0], SGf[j][0])) croisements++;
for (const a of aretes) { const dx = Math.abs(pos[a[1]][0] - pos[a[0]][0]), dy = Math.abs(pos[a[1]][1] - pos[a[0]][1]); if (dx && dy && dx !== dy) coudes++; }
console.log(`\ndiagramme : ${croisements} croisements, ${coudes} interstations coudées sur ${aretes.length}, noms en conflit : ${conflits.length ? conflits.join(', ') : 'aucun'}`);
