// Dessins vectoriels des 47 fromages AOP, générés depuis donnees/saisie/formes.json (forme et dimensions citées des
// cahiers des charges, couleurs interprétées). Vue de trois quarts, une part coupée montre la pâte.
// Un seul modèle géométrique : un prisme (rond, carré) dont le rayon peut varier du haut vers le bas (tronc de cône,
// pyramide, bombé), plus quelques cas à part (cœur, bûche, cornet, feuilles de châtaignier).
// Sorties : app/pictos/<slug>.svg et app/pictos/sprite.svg (<symbol id="fromage-<slug>">).
// Usage : node scripts/pictos/dessiner.mjs
import fs from 'node:fs';
import path from 'node:path';

const RACINE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const SORTIE = path.join(RACINE, 'app/pictos');
const { fromages } = JSON.parse(fs.readFileSync(path.join(RACINE, 'donnees/saisie/formes.json'), 'utf8'));

const W = 120, H = 100, K = 0.36; // cadre, aplatissement de l'ellipse (vue plongeante)
const TRAIT = '#2a241d';
const CROUTE = {
  meule: '#c99a52', fleurie: '#f2eee3', fleurie_brune: '#eadcbd', lavee: '#d9843a', lavee_claire: '#e7b27b',
  lavee_rose: '#e5b293', lavee_ondulee: '#d89a57', naturelle: '#b39b72', naturelle_orangee: '#cf9150', chevre: '#efe8d5',
  chevre_affine: '#d9cdb0', chevre_bleute: '#cdd2cb', chevre_orangee: '#e2b47b', cendree: '#85847e', bleue: '#e4d8ba',
  orangee: '#d9a35a', nue: '#eee4cb', brebis: '#d7b37a', tomme: '#9d907b', tomme_fleurie: '#b9a688', panier: '#e9ddbf',
  fraiche: '#fbf8f0', feuilles: '#7b5a31',
};
const PATE = { ivoire: '#f4e6c0', paille: '#f2d68d', jaune: '#eec65c', blanche: '#fbf8f0', creme: '#f7ecd0' };

const f1 = (v) => Math.round(v * 10) / 10;
const pts = (a) => a.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ');
function ombre(hex, t) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * (1 - t)))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function hasard(graine) {
  let s = [...graine].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---- prisme générique : n côtés (0 = rond), rayon r(t) avec t de 0 (haut) à 1 (bas)
function prisme({ cx, yH, haut, r, n = 0, theta0 = 0, profil }) {
  const rho = (th) => {
    if (!n) return 1;
    const pas = (2 * Math.PI) / n;
    const u = ((((th - theta0) % pas) + pas) % pas) - pas / 2;
    return Math.cos(Math.PI / n) / Math.cos(u);
  };
  const P = (th, t) => {
    const R = r * profil(t) * rho(th);
    return [cx + R * Math.cos(th), yH + t * haut + K * R * Math.sin(th)];
  };
  return { P, cx, yH, yB: yH + haut };
}
const arc = (P, a, b, t, pas = 40) => Array.from({ length: pas + 1 }, (_, i) => P(a + ((b - a) * i) / pas, t));
const montant = (P, th, de, a, pas = 12) => Array.from({ length: pas + 1 }, (_, i) => P(th, de + ((a - de) * i) / pas));

function fromageRond(f, slug) {
  const croute = CROUTE[f.croute] || '#ddd';
  const pate = PATE[f.pate];
  const al = hasard(slug);
  // échelle : on garde la silhouette (hauteur / diamètre) et on remplit le cadre
  const rapport = Math.min(1.6, f.h / f.d);
  const n = f.forme === 'carre' || f.forme === 'pyramide' ? 4 : 0;
  const rt = f.rt || 1;
  const bomb = f.bombe ? 0.07 : 0;
  const profil = (t) => (rt + (1 - rt) * t) * (1 + bomb * Math.sin(Math.PI * t));
  // rayon le plus grand qui tient dans le cadre : hauteur + deux demi-ellipses ≤ 86, largeur ≤ 92
  const r = Math.min(46, 86 / (2 * rapport + 2 * K));
  const haut = 2 * r * rapport;
  const cx = W / 2;
  const yH = (H - haut - 2 * K * r) / 2 + K * r;
  const { P } = prisme({ cx, yH, haut, r, n, theta0: n ? 0 : 0, profil });
  const coupe = !(f.forme === 'pyramide');
  const a1 = n ? Math.PI * 0.25 : Math.PI * 0.3;
  const a2 = n ? Math.PI * 0.75 : Math.PI * 0.62;
  const o = [];
  const flanc = ombre(croute, 0.12);
  // dessous : feuille de châtaignier
  if (f.feuille) {
    const fl = [];
    for (let i = 0; i <= 60; i++) {
      const th = (2 * Math.PI * i) / 60;
      const R = r * 1.28 * (1 + 0.07 * Math.sin(11 * th));
      fl.push([cx + R * Math.cos(th), yH + haut + 2 + K * R * Math.sin(th)]);
    }
    o.push(`<polygon points="${pts(fl)}" fill="#6f7a35" stroke="${TRAIT}" stroke-width="1.2"/>`);
  }
  // flanc visible (moitié avant), interrompu par la part coupée
  const morceaux = coupe ? [[0, a1], [a2, Math.PI]] : [[0, Math.PI]];
  for (const [a, b] of morceaux) {
    const p = [...arc(P, a, b, 0), ...montant(P, b, 0, 1), ...arc(P, b, a, 1), ...montant(P, a, 1, 0)];
    o.push(`<polygon points="${pts(p)}" fill="${f.boite ? '#c9a46a' : flanc}" stroke="${TRAIT}" stroke-width="1.4" stroke-linejoin="round"/>`);
  }
  // dessus
  const dessus = coupe ? [[cx, yH], ...arc(P, a2, a1 + 2 * Math.PI, 0, 80)] : arc(P, 0, 2 * Math.PI, 0, 80);
  o.push(`<polygon points="${pts(dessus)}" fill="${croute}" stroke="${TRAIT}" stroke-width="1.4" stroke-linejoin="round"/>`);
  // textures du dessus
  if (f.croute === 'lavee_ondulee') {
    for (let i = 1; i <= 3; i++) {
      const p = arc((th, t) => { const q = P(th, t); return [cx + (q[0] - cx) * i / 4, yH + (q[1] - yH) * i / 4 + Math.sin(th * 6) * 1.2]; }, coupe ? a1 + 0.2 : 0, coupe ? a2 + 2 * Math.PI - 0.2 : 2 * Math.PI, 0, 50);
      o.push(`<polyline points="${pts(p)}" fill="none" stroke="${ombre(croute, 0.25)}" stroke-width="1.1"/>`);
    }
  }
  if (['fleurie', 'fleurie_brune', 'cendree', 'chevre_bleute', 'tomme_fleurie'].includes(f.croute)) {
    const tache = f.croute === 'cendree' ? '#b6b5ae' : f.croute === 'fleurie_brune' ? '#b98b4f' : ombre(croute, 0.1);
    for (let i = 0; i < 22; i++) {
      const th = a2 + al() * (a1 + 2 * Math.PI - a2), m = 0.15 + 0.75 * al();
      const q = P(th, 0);
      o.push(`<circle cx="${f1(cx + (q[0] - cx) * m)}" cy="${f1(yH + (q[1] - yH) * m)}" r="${f1(0.8 + al() * 1.4)}" fill="${tache}"/>`);
    }
  }
  if (f.fontaine) {
    const p = arc((th, t) => { const q = P(th, t); return [cx + (q[0] - cx) * 0.45, yH + (q[1] - yH) * 0.45]; }, 0, 2 * Math.PI, 0, 40);
    o.push(`<polygon points="${pts(p)}" fill="${ombre(croute, 0.22)}" stroke="${TRAIT}" stroke-width="1"/>`);
  }
  if (f.croute === 'meule' || f.croute === 'naturelle') {
    // empreinte de la toile / plaque de caséine
    const q = P(Math.PI * 1.35, 0);
    o.push(`<ellipse cx="${f1(cx + (q[0] - cx) * 0.4)}" cy="${f1(yH + (q[1] - yH) * 0.4)}" rx="${f1(r * 0.13)}" ry="${f1(r * 0.13 * K)}" fill="none" stroke="${ombre(croute, 0.3)}" stroke-width="1"/>`);
  }
  // part coupée : deux faces de pâte
  if (coupe) {
    for (const [th, t] of [[a2, 0.08], [a1, 0]]) {
      const face = [[cx, yH], ...montant(P, th, 0, 0).slice(0, 1), ...montant(P, th, 0, 1), [cx, yH + haut]];
      o.push(`<polygon points="${pts(face)}" fill="${ombre(pate, t)}" stroke="${TRAIT}" stroke-width="1.4" stroke-linejoin="round"/>`);
      // liseré de croûte le long du bord
      o.push(`<polyline points="${pts(montant((a, u) => { const q = P(a, u); return [cx + (q[0] - cx) * 0.94, q[1] - (q[1] - (yH + u * haut)) * 0.06]; }, th, 0.02, 0.98))}" fill="none" stroke="${flanc}" stroke-width="2.2"/>`);
      const dans = (u, v) => { const q = P(th, v); return [cx + (q[0] - cx) * u, yH + v * haut + (q[1] - (yH + v * haut)) * u]; };
      if (f.persille) {
        for (let i = 0; i < 26; i++) {
          const [x, y] = dans(0.12 + 0.75 * al(), 0.1 + 0.8 * al());
          o.push(`<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(0.9 + al() * 1.8)}" ry="${f1(0.7 + al() * 1.1)}" fill="${al() > 0.5 ? '#5f7f78' : '#3f5e63'}"/>`);
        }
      }
      if (f.raie) o.push(`<polyline points="${pts([dans(0.02, 0.5), dans(0.95, 0.5)])}" fill="none" stroke="#2b2b2b" stroke-width="1.8"/>`);
      if (f.pate === 'jaune' || f.pate === 'paille') {
        if (f.d > 25) for (let i = 0; i < 3; i++) { const [x, y] = dans(0.25 + 0.6 * al(), 0.25 + 0.5 * al()); o.push(`<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(0.8 + al())}" fill="${ombre(pate, 0.18)}"/>`); }
      }
    }
  }
  // flanc : laîches du Livarot, boîte du Mont d'Or, vannerie du Brocciu
  if (f.laiches) {
    for (const t of [0.25, 0.5, 0.75]) {
      for (const [a, b] of morceaux) o.push(`<polyline points="${pts(arc(P, a, b, t, 20))}" fill="none" stroke="#e8e0b8" stroke-width="2.2"/>`);
    }
  }
  if (f.croute === 'panier') {
    for (let i = 1; i < 8; i++) {
      const th = (Math.PI * i) / 8;
      if (th > a1 && th < a2) continue;
      o.push(`<polyline points="${pts(montant(P, th, 0, 1))}" fill="none" stroke="${ombre(croute, 0.2)}" stroke-width="1"/>`);
    }
  }
  if (f.boite) {
    for (const [a, b] of morceaux) o.push(`<polyline points="${pts(arc(P, a, b, 0.05, 20))}" fill="none" stroke="#9c7742" stroke-width="1"/>`);
  }
  return o.join('');
}

function fromageCoeur(f) {
  const croute = CROUTE[f.croute];
  const pate = PATE[f.pate];
  const cx = W / 2, yH = 34, haut = 18, s = 2.6;
  // cœur vu de trois quarts : la courbe classique, aplatie par K
  const c = (t, dy) => {
    const x = 16 * Math.sin(t) ** 3;
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    return [cx + x * s, yH + dy + (y * s) * 0.55];
  };
  const N = 80;
  const haut0 = Array.from({ length: N + 1 }, (_, i) => c((2 * Math.PI * i) / N, 0));
  const bas0 = Array.from({ length: N + 1 }, (_, i) => c((2 * Math.PI * i) / N, haut));
  const o = [];
  o.push(`<polygon points="${pts(bas0)}" fill="${ombre(croute, 0.14)}" stroke="${TRAIT}" stroke-width="1.4"/>`);
  // flanc : relier le contour du haut à celui du bas (bande visible vers l'avant)
  for (let i = 0; i < N; i++) {
    const q = [haut0[i], haut0[i + 1], bas0[i + 1], bas0[i]];
    o.push(`<polygon points="${pts(q)}" fill="${ombre(croute, 0.14)}" stroke="${ombre(croute, 0.14)}" stroke-width="0.6"/>`);
  }
  o.push(`<polygon points="${pts(haut0)}" fill="${croute}" stroke="${TRAIT}" stroke-width="1.4" stroke-linejoin="round"/>`);
  const al = hasard('neufchatel');
  for (let i = 0; i < 18; i++) o.push(`<circle cx="${f1(cx - 26 + al() * 52)}" cy="${f1(yH - 10 + al() * 22)}" r="${f1(0.8 + al() * 1.3)}" fill="${ombre(croute, 0.1)}"/>`);
  o.push(`<polyline points="${pts(Array.from({ length: 41 }, (_, i) => c(Math.PI * 0.55 + (Math.PI * 0.9 * i) / 40, haut)))}" fill="none" stroke="${TRAIT}" stroke-width="1.4"/>`);
  void pate;
  return o.join('');
}

function fromageBuche(f) {
  const croute = CROUTE[f.croute];
  const pate = PATE[f.pate];
  const x0 = 14, x1 = 104, ry = 18, rx = ry * 0.42, y = 52;
  const r0 = ry * (f.rt || 1);
  const o = [];
  o.push(`<polygon points="${pts([[x0, y - r0], [x1, y - ry], [x1, y + ry], [x0, y + r0]])}" fill="${croute}" stroke="${TRAIT}" stroke-width="1.4" stroke-linejoin="round"/>`);
  o.push(`<ellipse cx="${x0}" cy="${y}" rx="${f1(rx * (f.rt || 1))}" ry="${f1(r0)}" fill="${ombre(croute, 0.15)}" stroke="${TRAIT}" stroke-width="1.4"/>`);
  const al = hasard('buche');
  for (let i = 0; i < 30; i++) o.push(`<circle cx="${f1(x0 + 6 + al() * (x1 - x0 - 8))}" cy="${f1(y - ry * 0.8 + al() * ry * 1.6)}" r="${f1(0.8 + al() * 1.4)}" fill="#b6b5ae"/>`);
  o.push(`<ellipse cx="${x1}" cy="${y}" rx="${f1(rx)}" ry="${ry}" fill="${pate}" stroke="${TRAIT}" stroke-width="1.4"/>`);
  o.push(`<ellipse cx="${x1}" cy="${y}" rx="${f1(rx - 2)}" ry="${ry - 2}" fill="none" stroke="${croute}" stroke-width="1.6"/>`);
  if (f.paille) o.push(`<line x1="${x1 - 1}" y1="${y}" x2="${x1 + 9}" y2="${y + 1}" stroke="#d9b54a" stroke-width="2.2" stroke-linecap="round"/>`);
  return o.join('');
}

function fromageCornet(f) {
  const pate = PATE[f.pate];
  const cx = W / 2, yH = 18, yB = 86, rH = 17, rB = 6;
  const o = [];
  o.push(`<polygon points="${pts([[cx - rH, yH], [cx + rH, yH], [cx + rB, yB], [cx - rB, yB]])}" fill="#f1ede3" stroke="${TRAIT}" stroke-width="1.4" stroke-linejoin="round"/>`);
  for (const dy of [0.33, 0.66]) {
    const yy = yH + (yB - yH) * dy, rr = rH + (rB - rH) * dy;
    o.push(`<path d="M${f1(cx - rr)} ${f1(yy)}Q${cx} ${f1(yy + rr * K * 1.6)} ${f1(cx + rr)} ${f1(yy)}" fill="none" stroke="#d8d1c0" stroke-width="1.2"/>`);
  }
  o.push(`<ellipse cx="${cx}" cy="${yH}" rx="${rH}" ry="${f1(rH * K)}" fill="${pate}" stroke="${TRAIT}" stroke-width="1.4"/>`);
  o.push(`<ellipse cx="${cx}" cy="${yH - 1}" rx="${rH - 5}" ry="${f1((rH - 5) * K)}" fill="#ffffff" opacity=".7"/>`);
  return o.join('');
}

function fromageFeuilles(f) {
  // Banon : palet enveloppé de feuilles de châtaignier, plis et lien de raphia
  const cx = W / 2, yH = 40, r = 40, haut = 26;
  const P = (th, t) => [cx + r * (1 - 0.15 * (1 - t)) * Math.cos(th), yH + t * haut + K * r * (1 - 0.15 * (1 - t)) * Math.sin(th)];
  const o = [];
  const flanc = [...arc(P, 0, Math.PI, 0), ...montant(P, Math.PI, 0, 1), ...arc(P, Math.PI, 0, 1), ...montant(P, 0, 1, 0)];
  o.push(`<polygon points="${pts(flanc)}" fill="#6a4b27" stroke="${TRAIT}" stroke-width="1.4" stroke-linejoin="round"/>`);
  o.push(`<polygon points="${pts(arc(P, 0, 2 * Math.PI, 0, 60))}" fill="${CROUTE.feuilles}" stroke="${TRAIT}" stroke-width="1.4"/>`);
  for (let i = 0; i < 9; i++) {
    const th = (2 * Math.PI * i) / 9 + 0.2;
    const q = P(th, 0);
    o.push(`<line x1="${cx}" y1="${yH}" x2="${f1(q[0])}" y2="${f1(q[1])}" stroke="#5a3e1f" stroke-width="1.2"/>`);
  }
  for (const th of [0.4, 1.3, 2.2, 2.9]) o.push(`<polyline points="${pts(montant(P, th, 0, 1, 6))}" fill="none" stroke="#5a3e1f" stroke-width="1"/>`);
  o.push(`<polyline points="${pts(arc(P, 0, 2 * Math.PI, 0.02, 60).map(([x, y]) => [cx + (x - cx) * 0.35, yH + (y - yH) * 0.35]))}" fill="none" stroke="#e6d2a0" stroke-width="2.4"/>`);
  o.push(`<line x1="${cx - 30}" y1="${yH - 2}" x2="${cx + 30}" y2="${yH + 2}" stroke="#e6d2a0" stroke-width="2.4"/><line x1="${cx - 4}" y1="${yH - 13}" x2="${cx + 4}" y2="${yH + 13}" stroke="#e6d2a0" stroke-width="2.4"/>`);
  void f;
  return o.join('');
}

function dessin(slug, f) {
  if (f.forme === 'coeur') return fromageCoeur(f);
  if (f.forme === 'buche') return fromageBuche(f);
  if (f.forme === 'cornet') return fromageCornet(f);
  if (f.forme === 'feuilles') return fromageFeuilles(f);
  return fromageRond(f, slug);
}

fs.mkdirSync(SORTIE, { recursive: true });
const symboles = [];
for (const [slug, f] of Object.entries(fromages).sort()) {
  const corps = dessin(slug, f);
  fs.writeFileSync(path.join(SORTIE, `${slug}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${corps}</svg>\n`);
  symboles.push(`<symbol id="fromage-${slug}" viewBox="0 0 ${W} ${H}">${corps}</symbol>`);
}
fs.writeFileSync(path.join(SORTIE, 'sprite.svg'), `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n${symboles.join('\n')}\n</svg>\n`);
console.log(`${symboles.length} fromages → app/pictos/ (sprite ${Math.round(fs.statSync(path.join(SORTIE, 'sprite.svg')).size / 1024)} Ko)`);
