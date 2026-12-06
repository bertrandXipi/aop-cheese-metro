// Plan de métro posé sur la France (piste « Ligne directe ») : chaque station à la place de son aire INAO, les lignes
// tracées en segments à 0, 45 et 90°, dans l'ordre géographique le plus court ; mer, terre et villes repères en fond.
// Sortie autonome (styles et police intégrés) : app/plan/plan-geo.svg
// Usage : node scripts/plan/geo-metro.mjs
import fs from 'node:fs';
import path from 'node:path';

const RACINE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const lire = (p) => JSON.parse(fs.readFileSync(path.join(RACINE, p), 'utf8'));
const aop = lire('donnees/aop.json').aop;
const reseau = lire('donnees/reseau.json');
const largeurs = lire('scripts/plan/largeurs-noms.json');
const france = lire('app/geo/france.min.geojson');
const police = fs.readFileSync(path.join(RACINE, 'app/polices/overpass-latin-600-normal.woff2')).toString('base64');
const police800 = fs.readFileSync(path.join(RACINE, 'app/polices/overpass-latin-800-normal.woff2')).toString('base64');

const F = 12; // taille des noms
const ECH = 108; // px par degré de longitude corrigée
const COS = Math.cos((46.5 * Math.PI) / 180);
const proj = ([lon, lat]) => [(lon + 5.4) * COS * ECH, (51.3 - lat) * ECH];
const COULEURS = { chevre: '#5c8c2e', 'pressee-non-cuite': '#c77a0a', persillee: '#2f6db5', 'croute-lavee': '#c4462c', 'croute-fleurie': '#8e6bb8', 'pressee-cuite': '#8f6214', frais: '#2b8a8c' };
const NOMS = { chevre: 'Chèvre', 'pressee-non-cuite': 'Pressée non cuite', persillee: 'Persillée', 'croute-lavee': 'Croûte lavée', 'croute-fleurie': 'Croûte fleurie', 'pressee-cuite': 'Pressée cuite', frais: 'Frais' };
const VILLES = [['PARIS', 2.35, 48.86], ['LYON', 4.84, 45.76], ['BORDEAUX', -0.58, 44.84], ['MARSEILLE', 5.37, 43.3], ['STRASBOURG', 7.75, 48.58], ['TOULOUSE', 1.44, 43.6], ['NANTES', -1.55, 47.22], ['LILLE', 3.06, 50.63], ['CLERMONT-FERRAND', 3.08, 45.78], ['BESANÇON', 6.02, 47.24], ['AJACCIO', 8.74, 41.92]];

// 1) stations à leur centroïde, écartées les unes des autres puis calées sur une grille de 6 px
const st = aop.map((a) => {
  const [x, y] = proj([a.coordonnees.valeur.lon, a.coordonnees.valeur.lat]);
  return { slug: a.slug, nom: a.nom.valeur, ligne: a.ligne.valeur, x0: x, y0: y, x, y, w: largeurs.largeurs[a.nom.valeur] * F };
}).sort((a, b) => a.slug.localeCompare(b.slug));
const ECART = 26;
for (let it = 0; it < 400; it++) {
  let bouge = false;
  for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) {
    const dx = st[j].x - st[i].x, dy = st[j].y - st[i].y, d = Math.hypot(dx, dy) || 0.01;
    if (d >= ECART) continue;
    const m = (ECART - d) / 2 / d;
    st[i].x -= dx * m; st[i].y -= dy * m; st[j].x += dx * m; st[j].y += dy * m; bouge = true;
  }
  if (!bouge) break;
}
for (const s of st) { s.x = Math.round(s.x / 6) * 6; s.y = Math.round(s.y / 6) * 6; }
const par = Object.fromEntries(st.map((s) => [s.slug, s]));

// 2) ordre des stations sur chaque ligne : le chemin géographique le plus court (exact, ≤ 15 stations)
function cheminCourt(liste) {
  const n = liste.length;
  if (n <= 2) return liste;
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const best = Array.from({ length: 1 << n }, () => new Array(n).fill(Infinity));
  const prec = Array.from({ length: 1 << n }, () => new Array(n).fill(-1));
  for (let i = 0; i < n; i++) best[1 << i][i] = 0;
  for (let m = 1; m < 1 << n; m++) for (let j = 0; j < n; j++) {
    if (best[m][j] === Infinity) continue;
    for (let k = 0; k < n; k++) {
      if (m & (1 << k)) continue;
      const v = best[m][j] + d(liste[j], liste[k]);
      if (v < best[m | (1 << k)][k]) { best[m | (1 << k)][k] = v; prec[m | (1 << k)][k] = j; }
    }
  }
  const plein = (1 << n) - 1;
  let fin = 0;
  for (let j = 1; j < n; j++) if (best[plein][j] < best[plein][fin]) fin = j;
  const o = [];
  for (let m = plein, j = fin; j !== -1;) { o.push(liste[j]); const p = prec[m][j]; m ^= 1 << j; j = p; }
  return o.reverse();
}
const lignes = reseau.lignes.map((l) => ({ id: l.id, st: cheminCourt(l.stations.map((s) => par[s])) }));

// 3) tracé octilinéaire entre deux stations : diagonale puis droite
const coude = (a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y, m = Math.min(Math.abs(dx), Math.abs(dy));
  return [a.x + Math.sign(dx) * m, a.y + Math.sign(dy) * m];
};
const segments = [];
for (const l of lignes) for (let k = 0; k + 1 < l.st.length; k++) {
  const a = l.st[k], b = l.st[k + 1], c = coude(a, b);
  segments.push([[a.x, a.y], c], [c, [b.x, b.y]]);
}

// 4) noms : 8 places possibles, choix glouton puis améliorations, sans chevauchement noms / stations / tracés
const H = F * (largeurs.boite_verticale.haut + largeurs.boite_verticale.bas);
const PLACES = [['E', 10, 0, 'start'], ['W', -10, 0, 'end'], ['NE', 7, -10, 'start'], ['SE', 7, 10, 'start'], ['NW', -7, -10, 'end'], ['SW', -7, 10, 'end'], ['N', 0, -14, 'middle'], ['S', 0, 14, 'middle']];
const boite = (s, p) => {
  const [, dx, dy, ancre] = p;
  const base = s.y + dy + (dy < 0 ? -2 : dy > 0 ? H - 4 : H / 2 - 4);
  const l = ancre === 'start' ? s.x + dx : ancre === 'end' ? s.x + dx - s.w : s.x + dx - s.w / 2;
  return { l: l - 2, r: l + s.w + 2, t: base - F * largeurs.boite_verticale.haut - 1, b: base + F * largeurs.boite_verticale.bas + 1, base, ax: s.x + dx, ancre };
};
const inter = (a, b) => Math.min(a.r, b.r) > Math.max(a.l, b.l) && Math.min(a.b, b.b) > Math.max(a.t, b.t);
const coupe = (b, [p, q]) => {
  for (let i = 0; i <= 16; i++) { const x = p[0] + ((q[0] - p[0]) * i) / 16, y = p[1] + ((q[1] - p[1]) * i) / 16; if (x > b.l && x < b.r && y > b.t && y < b.b) return true; }
  return false;
};
const cout = (s, p, choix) => {
  const b = boite(s, p);
  let c = PLACES.indexOf(p);
  for (const o of st) {
    if (o !== s && inter(b, { l: o.x - 7, r: o.x + 7, t: o.y - 7, b: o.y + 7 })) c += 1000;
    if (o !== s && choix[o.slug] && inter(b, boite(o, choix[o.slug]))) c += 1000;
  }
  for (const sg of segments) if (coupe(b, sg)) c += 120;
  return c;
};
const choix = {};
for (const s of [...st].sort((a, b) => a.slug.localeCompare(b.slug))) choix[s.slug] = PLACES.reduce((m, p) => (cout(s, p, choix) < cout(s, m, choix) ? p : m));
for (let tour = 0; tour < 6; tour++) for (const s of st) choix[s.slug] = PLACES.reduce((m, p) => (cout(s, p, choix) < cout(s, m, choix) ? p : m), choix[s.slug]);
const conflits = st.filter((s) => cout(s, choix[s.slug], choix) >= 1000).map((s) => s.slug);

// 5) dessin
let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
for (const f of france.features) for (const poly of f.geometry.coordinates) for (const p of poly[0]) {
  const [x, y] = proj(p); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
}
const M = 40;
const vb = [x0 - M, y0 - M - 70, x1 - x0 + 2 * M, y1 - y0 + 2 * M + 70].map((v) => Math.round(v));
const f1 = (v) => Math.round(v * 10) / 10;
const chemin = (g) => g.coordinates.map((poly) => poly.map((r) => r.map((p, i) => `${i ? 'L' : 'M'}${proj(p).map(f1).join(' ')}`).join('') + 'Z').join('')).join('');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const corrDe = new Set(reseau.correspondances.flatMap((c) => [c.a, c.b]));
const o = [];
o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" width="${vb[2]}" height="${vb[3]}" role="img" aria-label="Plan de métro des 47 fromages AOP posé sur la carte de France">`);
o.push(`<style>@font-face{font-family:Overpass;font-weight:600;src:url(data:font/woff2;base64,${police}) format("woff2")}@font-face{font-family:Overpass;font-weight:800;src:url(data:font/woff2;base64,${police800}) format("woff2")}
.mer{fill:#dcebf1}.terre{fill:#f4efe6;stroke:#faf7f1;stroke-width:.8;stroke-linejoin:round}.trace{fill:none;stroke-width:7;stroke-linecap:round;stroke-linejoin:round}
.gout{fill:none;stroke:#1d1a16;stroke-width:1.6;stroke-dasharray:1 5;stroke-linecap:round;opacity:.75}
.st{fill:#fff;stroke-width:3}.st.c{stroke:#1d1a16}.nom{font:600 ${F}px Overpass,sans-serif;fill:#1d1a16;paint-order:stroke;stroke:#f4efe6;stroke-width:3px;stroke-linejoin:round}
.ville{font:800 10px Overpass,sans-serif;fill:#9a9284;letter-spacing:.08em}.titre{font:800 34px Overpass,sans-serif;fill:#1d1a16}.sous{font:600 15px Overpass,sans-serif;fill:#5b544b}.leg{font:600 12px Overpass,sans-serif;fill:#1d1a16}</style>`);
o.push(`<rect class="mer" x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}"/>`);
o.push(`<path class="terre" d="${france.features.map((f) => chemin(f.geometry)).join('')}"/>`);
for (const [n, lon, lat] of VILLES) {
  const [x, y] = proj([lon, lat]);
  o.push(`<rect x="${f1(x - 3)}" y="${f1(y - 3)}" width="6" height="6" fill="#b9b1a3"/><text class="ville" x="${f1(x + 6)}" y="${f1(y - 5)}">${n}</text>`);
}
for (const l of lignes) {
  let d = '';
  l.st.forEach((s, k) => {
    if (!k) { d += `M${s.x} ${s.y}`; return; }
    const c = coude(l.st[k - 1], s);
    d += `L${c.map(f1).join(' ')}L${s.x} ${s.y}`;
  });
  o.push(`<path class="trace" data-ligne="${l.id}" stroke="${COULEURS[l.id]}" d="${d}"/>`);
}
// correspondances : liaisons par le goût, en courbes pointillées (elles relient des terroirs éloignés)
for (const c of reseau.correspondances) {
  const a = par[c.a], b = par[c.b];
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
  const k = Math.min(0.28, 40 / Math.max(L, 1)) * L;
  const cxp = mx - (dy / (L || 1)) * k, cyp = my + (dx / (L || 1)) * k;
  o.push(`<path class="gout" d="M${a.x} ${a.y}Q${f1(cxp)} ${f1(cyp)} ${b.x} ${b.y}"/>`);
}
for (const s of st) {
  o.push(`<circle class="st${corrDe.has(s.slug) ? ' c' : ''}" cx="${s.x}" cy="${s.y}" r="6" stroke="${COULEURS[s.ligne]}"/>`);
  const b = boite(s, choix[s.slug]);
  o.push(`<text class="nom" x="${f1(b.ax)}" y="${f1(b.base)}" text-anchor="${b.ancre}">${esc(s.nom)}</text>`);
}
o.push(`<text class="titre" x="${vb[0] + 30}" y="${vb[1] + 52}">Le métro des fromages</text><text class="sous" x="${vb[0] + 32}" y="${vb[1] + 76}">47 fromages AOP · 7 lignes · 13 correspondances par le goût</text>`);
const lx = vb[0] + 30, ly = vb[1] + vb[3] - 30 - 8 * 20;
o.push(`<rect x="${lx - 12}" y="${ly - 24}" width="190" height="${8 * 20 + 26}" rx="6" fill="#fff" fill-opacity=".85"/>`);
o.push(`<path class="gout" d="M${lx} ${ly + 7 * 20 - 4}Q${lx + 13} ${ly + 7 * 20 - 12} ${lx + 26} ${ly + 7 * 20 - 4}"/><text class="leg" x="${lx + 36}" y="${ly + 7 * 20}">Liaison par le goût</text>`);
Object.keys(NOMS).forEach((l, i) => o.push(`<line x1="${lx}" y1="${ly + i * 20 - 4}" x2="${lx + 26}" y2="${ly + i * 20 - 4}" stroke="${COULEURS[l]}" stroke-width="6" stroke-linecap="round"/><text class="leg" x="${lx + 36}" y="${ly + i * 20}">${NOMS[l]}</text>`));
o.push('</svg>');
fs.writeFileSync(path.join(RACINE, 'app/plan/plan-geo.svg'), o.join('\n') + '\n');

// 6) même plan en coordonnées géographiques, pour la carte zoomable (passage du schéma à la vraie carte)
const deproj = ([x, y]) => [Math.round((x / (COS * ECH) - 5.4) * 1e5) / 1e5, Math.round((51.3 - y / ECH) * 1e5) / 1e5];
const reel = Object.fromEntries(aop.map((a) => [a.slug, [a.coordonnees.valeur.lon, a.coordonnees.valeur.lat]]));
fs.writeFileSync(path.join(RACINE, 'app/plan/plan-geo.json'), JSON.stringify({
  note: 'schema = position sur le plan (écartée, calée sur la grille) ; reel = centroïde de l\'aire INAO ; place = position du nom sur le plan',
  lignes: lignes.map((l) => ({ id: l.id, couleur: COULEURS[l.id], stations: l.st.map((s) => s.slug), coudes: l.st.slice(1).map((s, k) => deproj(coude(l.st[k], s))) })),
  stations: Object.fromEntries(st.map((s) => [s.slug, { nom: s.nom, ligne: s.ligne, schema: deproj([s.x, s.y]), reel: reel[s.slug], place: choix[s.slug][0] }])),
  correspondances: reseau.correspondances.map((c) => [c.a, c.b]),
}, null, 1) + '\n');
console.log(`plan-geo.svg ${vb[2]}×${vb[3]}, noms en conflit : ${conflits.length ? conflits.join(', ') : 'aucun'}`);
