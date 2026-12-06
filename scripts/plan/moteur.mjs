// Moteur du plan de métro : à partir de donnees/reseau.json (lignes ordonnées, correspondances) et de donnees/aop.json
// (noms, coordonnées), calcule une disposition octilinéaire (segments à 0, 45, 90, 135°) et la place des noms, puis écrit
// le SVG du plan. Recuit simulé à graine fixe : même entrée, même SVG.
//
// Usage : node scripts/plan/moteur.mjs [--sous-ensemble slug,slug,…] [--sortie app/plan/plan.svg] [--essais 4]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const RACINE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const U = 36; // pas de la grille, en px à l'échelle 1
const F = 13; // taille des noms, en px à l'échelle 1
const R = 7; // rayon d'une station
const MARGE = 18;
const ECART_NOMS = 7; // px d'air horizontal minimal entre deux noms
const ITERATIONS = 260000;

const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
// Position du nom autour de la station : décalage de l'ancre (en px) et alignement du texte
const POSITIONS = {
  E: { dx: R + 6, dy: 0, ancre: 'start', cout: 0 },
  W: { dx: -(R + 6), dy: 0, ancre: 'end', cout: 1 },
  NE: { dx: R + 2, dy: -(R + 4), ancre: 'start', cout: 3 },
  SE: { dx: R + 2, dy: R + 4, ancre: 'start', cout: 3 },
  NW: { dx: -(R + 2), dy: -(R + 4), ancre: 'end', cout: 4 },
  SW: { dx: -(R + 2), dy: R + 4, ancre: 'end', cout: 4 },
  N: { dx: 0, dy: -(R + 12), ancre: 'middle', cout: 5 },
  S: { dx: 0, dy: R + 12, ancre: 'middle', cout: 5 },
};
const NOMS_POS = Object.keys(POSITIONS);

function lireArgs() {
  const a = process.argv.slice(2);
  const o = { sortie: 'app/plan/plan.svg', essais: 4, sousEnsemble: null };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--sortie') o.sortie = a[++i];
    else if (a[i] === '--essais') o.essais = Number(a[++i]);
    else if (a[i] === '--sous-ensemble') o.sousEnsemble = a[++i].split(',');
  }
  return o;
}

function hasard(graine) {
  let s = graine >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- entrées
export function preparer({ aop, reseau, largeurs, sousEnsemble = null }) {
  const garde = sousEnsemble ? new Set(sousEnsemble) : null;
  const parSlug = Object.fromEntries(aop.map((a) => [a.slug, a]));
  const lignes = reseau.lignes
    .map((l) => ({ id: l.id, stations: l.stations.filter((s) => !garde || garde.has(s)) }))
    .filter((l) => l.stations.length);
  const stations = [];
  const index = {};
  for (const l of lignes) for (const s of l.stations) {
    index[s] = stations.length;
    const a = parSlug[s];
    const w = largeurs.largeurs[a.nom.valeur];
    if (w == null) throw new Error(`largeur inconnue pour « ${a.nom.valeur} » : relancer scripts/plan/mesurer-noms.mjs`);
    stations.push({ slug: s, ligne: l.id, nom: a.nom.valeur, w: w * F, lon: a.coordonnees.valeur.lon, lat: a.coordonnees.valeur.lat });
  }
  const corr = reseau.correspondances.filter((c) => index[c.a] != null && index[c.b] != null)
    .map((c) => ({ ...c, i: index[c.a], j: index[c.b] }));
  // cible géographique douce : la France ramenée à une grille d'environ 22 × 22 pas
  const xs = stations.map((s) => s.lon * Math.cos((46.5 * Math.PI) / 180));
  const ys = stations.map((s) => -s.lat);
  const ech = 22 / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-6);
  stations.forEach((s, k) => { s.gx = (xs[k] - Math.min(...xs)) * ech; s.gy = (ys[k] - Math.min(...ys)) * ech; });
  const haut = largeurs.boite_verticale.haut * F;
  const bas = largeurs.boite_verticale.bas * F;
  return { lignes, stations, corr, haut, bas };
}

// --- disposition préalable par ressorts (positions continues) : tronçons de ligne et correspondances tirent,
// toutes les stations se repoussent, la géographie retient faiblement. Sert de point de départ au recuit.
function ressorts(P, alea) {
  const n = P.stations.length;
  const p = P.stations.map((s) => [s.gx + (alea() - 0.5) * 3, s.gy + (alea() - 0.5) * 3]);
  const liens = [];
  for (const l of P.lignes) {
    const idx = l.stations.map((s) => P.stations.findIndex((x) => x.slug === s));
    for (let k = 0; k + 1 < idx.length; k++) liens.push([idx[k], idx[k + 1], 1.4, 1]);
  }
  for (const c of P.corr) liens.push([c.i, c.j, 1.2, 2.5]);
  for (let it = 0; it < 2500; it++) {
    const pas = 0.05 * (1 - it / 2500) + 0.005;
    const f = p.map(() => [0, 0]);
    for (const [i, j, L, k] of liens) {
      const dx = p[j][0] - p[i][0], dy = p[j][1] - p[i][1];
      const d = Math.hypot(dx, dy) || 1e-6;
      const t = k * (d - L) / d;
      f[i][0] += t * dx; f[i][1] += t * dy; f[j][0] -= t * dx; f[j][1] -= t * dy;
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = p[j][0] - p[i][0], dy = p[j][1] - p[i][1];
        const d2 = dx * dx + dy * dy + 1e-3;
        if (d2 > 25) continue;
        const t = 2.2 / d2;
        f[i][0] -= t * dx; f[i][1] -= t * dy; f[j][0] += t * dx; f[j][1] += t * dy;
      }
      f[i][0] += 0.04 * (P.stations[i].gx - p[i][0]);
      f[i][1] += 0.04 * (P.stations[i].gy - p[i][1]);
    }
    for (let i = 0; i < n; i++) {
      const m = Math.hypot(f[i][0], f[i][1]);
      const lim = m > 2 ? 2 / m : 1;
      p[i][0] += pas * f[i][0] * lim * 10;
      p[i][1] += pas * f[i][1] * lim * 10;
    }
  }
  return p;
}

// --- état : par ligne, une ancre et, par tronçon, une direction (0–7) et une longueur (1–4 pas)
function etatInitial(P, alea) {
  const p = ressorts(P, alea);
  const etat = { lignes: [], pos: P.stations.map(() => 'E') };
  for (const l of P.lignes) {
    const idx = l.stations.map((s) => P.stations.findIndex((x) => x.slug === s));
    const dirs = [];
    const lens = [];
    for (let k = 0; k + 1 < idx.length; k++) {
      const dx = p[idx[k + 1]][0] - p[idx[k]][0], dy = p[idx[k + 1]][1] - p[idx[k]][1];
      const d = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
      dirs.push(d);
      lens.push(Math.max(1, Math.min(3, Math.round(Math.hypot(dx, dy) / (d % 2 ? Math.SQRT2 : 1)))));
    }
    etat.lignes.push({ idx, ax: Math.round(p[idx[0]][0]), ay: Math.round(p[idx[0]][1]), dirs, lens });
  }
  return etat;
}

function copier(e) {
  return { lignes: e.lignes.map((l) => ({ ...l, dirs: [...l.dirs], lens: [...l.lens] })), pos: [...e.pos] };
}

function positions(P, e) {
  const xy = new Array(P.stations.length);
  for (const l of e.lignes) {
    let x = l.ax;
    let y = l.ay;
    xy[l.idx[0]] = [x, y];
    for (let k = 0; k < l.dirs.length; k++) {
      x += DIRS[l.dirs[k]][0] * l.lens[k];
      y += DIRS[l.dirs[k]][1] * l.lens[k];
      xy[l.idx[k + 1]] = [x, y];
    }
  }
  return xy;
}

// boîte du nom en px (repère : grille × U)
function boiteNom(P, k, x, y, pos) {
  const p = POSITIONS[pos];
  const s = P.stations[k];
  const ax = x * U + p.dx;
  const by = y * U + p.dy + (pos === 'N' || pos === 'NE' || pos === 'NW' ? -P.bas : pos === 'S' || pos === 'SE' || pos === 'SW' ? P.haut : (P.haut - P.bas) / 2);
  const l = p.ancre === 'start' ? ax : p.ancre === 'end' ? ax - s.w : ax - s.w / 2;
  return { l: l - 1, r: l + s.w + 1, t: by - P.haut - 1, b: by + P.bas + 1, base: by, ax };
}

// même boîte élargie : deux noms ne doivent pas seulement ne pas se toucher, ils doivent se lire séparément
function elargie(b) {
  return { l: b.l - ECART_NOMS, r: b.r + ECART_NOMS, t: b.t - 2, b: b.b + 2 };
}

const chevauche = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0;

function segCoupe(p1, p2, p3, p4) {
  const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function distPointSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const n = dx * dx + dy * dy;
  const t = n ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function segBoite(a, b, bx) {
  // segment (px) qui traverse une boîte : test des 4 côtés + extrémité dedans
  const dedans = (p) => p[0] > bx.l && p[0] < bx.r && p[1] > bx.t && p[1] < bx.b;
  if (dedans(a) || dedans(b)) return true;
  const c = [[bx.l, bx.t], [bx.r, bx.t], [bx.r, bx.b], [bx.l, bx.b]];
  for (let i = 0; i < 4; i++) if (segCoupe(a, b, c[i], c[(i + 1) % 4])) return true;
  return false;
}

function cheminCorr(a, b) {
  // liaison de correspondance octilinéaire : diagonale puis droite (ou droite seule)
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const m = Math.min(Math.abs(dx), Math.abs(dy));
  const coude = [a[0] + Math.sign(dx) * m, a[1] + Math.sign(dy) * m];
  return (coude[0] === a[0] && coude[1] === a[1]) || (coude[0] === b[0] && coude[1] === b[1]) ? [a, b] : [a, coude, b];
}

export function energie(P, e, detail = false) {
  const xy = positions(P, e);
  const n = xy.length;
  const D = detail ? {} : null;
  let E = 0;
  const ajoute = (cle, v) => { E += v; if (D) D[cle] = (D[cle] || 0) + v; };
  // segments de lignes (grille) et liaisons de correspondance
  const segs = [];
  for (const l of e.lignes) {
    for (let k = 0; k + 1 < l.idx.length; k++) segs.push({ a: xy[l.idx[k]], b: xy[l.idx[k + 1]], i: l.idx[k], j: l.idx[k + 1], ligne: l });
    for (let k = 0; k + 1 < l.dirs.length; k++) {
      const t = Math.abs(l.dirs[k] - l.dirs[k + 1]);
      const v = Math.min(t, 8 - t);
      ajoute('coudes', [0, 2, 8, 400, 6000][v]);
    }
    for (const len of l.lens) ajoute('longueurs', (len - 1) * 2.5);
  }
  const liaisons = P.corr.map((c) => ({ c, pts: cheminCorr(xy[c.i], xy[c.j]) }));
  // stations
  for (let i = 0; i < n; i++) {
    ajoute('geographie', 0.35 * Math.hypot(xy[i][0] - P.stations[i].gx, xy[i][1] - P.stations[i].gy));
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(xy[i][0] - xy[j][0], xy[i][1] - xy[j][1]);
      if (d < 0.99) ajoute('collisions', 5000);
    }
  }
  // croisements de segments, segments sur une station
  for (let s = 0; s < segs.length; s++) {
    const A = segs[s];
    for (let t = s + 1; t < segs.length; t++) {
      const B = segs[t];
      if (A.i === B.i || A.i === B.j || A.j === B.i || A.j === B.j) continue;
      if (segCoupe(A.a, A.b, B.a, B.b)) ajoute('croisements', A.ligne === B.ligne ? 3000 : 90);
      else if (distPointSeg(B.a, A.a, A.b) < 0.3 || distPointSeg(B.b, A.a, A.b) < 0.3 || distPointSeg(A.a, B.a, B.b) < 0.3) ajoute('superpositions', 3000);
    }
    for (let k = 0; k < n; k++) {
      if (k === A.i || k === A.j) continue;
      if (distPointSeg(xy[k], A.a, A.b) < 0.55) ajoute('station_sur_ligne', 3000);
    }
  }
  // correspondances : stations voisines, liaison courte
  for (const { c, pts } of liaisons) {
    const d = Math.hypot(xy[c.i][0] - xy[c.j][0], xy[c.i][1] - xy[c.j][1]);
    ajoute('correspondances', 60 * Math.max(0, d - 1.5) ** 2 + 14 * Math.max(0, d - 1));
    for (const S of segs) {
      const touche = S.i === c.i || S.j === c.i || S.i === c.j || S.j === c.j;
      for (let m = 0; m + 1 < pts.length; m++) {
        const milieu = [(pts[m][0] + pts[m + 1][0]) / 2, (pts[m][1] + pts[m + 1][1]) / 2];
        // une liaison qui emprunte le tracé d'une ligne, même depuis une station commune
        if (distPointSeg(milieu, S.a, S.b) < 0.3) { ajoute('liaison_longe_ligne', 3000); continue; }
        if (touche) continue;
        if (segCoupe(pts[m], pts[m + 1], S.a, S.b)) ajoute('liaison_croise_ligne', 25);
        else if (distPointSeg(S.a, pts[m], pts[m + 1]) < 0.3 || distPointSeg(pts[m], S.a, S.b) < 0.3) ajoute('liaison_longe_ligne', 3000);
      }
    }
    for (let k = 0; k < n; k++) {
      if (k === c.i || k === c.j) continue;
      for (let m = 0; m + 1 < pts.length; m++) if (distPointSeg(xy[k], pts[m], pts[m + 1]) < 0.5) ajoute('station_sur_liaison', 400);
    }
  }
  // encombrement
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of xy) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const W = x1 - x0 + 1, H = y1 - y0 + 1;
  ajoute('encombrement', 1.2 * (W + H) + 25 * Math.abs(Math.log((W + 4) / (H + 1) / 1.45)));
  // noms : contre noms, stations, tracés, liaisons
  const boites = xy.map(([x, y], k) => boiteNom(P, k, x, y, e.pos[k]));
  for (let k = 0; k < n; k++) {
    ajoute('place_noms', POSITIONS[e.pos[k]].cout);
    const b = boites[k];
    for (let j = k + 1; j < n; j++) {
      if (chevauche(b, boites[j])) ajoute('noms_noms', 4000);
      else if (chevauche(elargie(b), boites[j])) ajoute('noms_serres', 600);
    }
    for (let j = 0; j < n; j++) {
      const sx = xy[j][0] * U, sy = xy[j][1] * U;
      if (chevauche(b, { l: sx - R - 2, r: sx + R + 2, t: sy - R - 2, b: sy + R + 2 })) ajoute('noms_stations', 4000);
    }
    for (const S of segs) if (segBoite([S.a[0] * U, S.a[1] * U], [S.b[0] * U, S.b[1] * U], b)) ajoute('noms_lignes', 1500);
    for (const { pts } of liaisons) {
      for (let m = 0; m + 1 < pts.length; m++) if (segBoite([pts[m][0] * U, pts[m][1] * U], [pts[m + 1][0] * U, pts[m + 1][1] * U], b)) ajoute('noms_liaisons', 1500);
    }
  }
  return D ? { E, detail: D } : E;
}

function voisin(P, e, alea) {
  const f = copier(e);
  const r = alea();
  const l = f.lignes[Math.floor(alea() * f.lignes.length)];
  const nd = l.dirs.length;
  if (r < 0.34) {
    f.pos[Math.floor(alea() * f.pos.length)] = NOMS_POS[Math.floor(alea() * NOMS_POS.length)];
  } else if (r < 0.52 && nd) {
    const k = Math.floor(alea() * nd);
    const pas = [1, -1, 1, -1, 2, -2][Math.floor(alea() * 6)];
    l.dirs[k] = (l.dirs[k] + pas + 8) % 8;
  } else if (r < 0.66 && nd) {
    const k = Math.floor(alea() * nd);
    l.lens[k] = Math.max(1, Math.min(4, l.lens[k] + (alea() < 0.5 ? 1 : -1)));
  } else if (r < 0.80 && nd > 1) {
    // déplace une seule station : échange de deux tronçons consécutifs
    const k = Math.floor(alea() * (nd - 1));
    [l.dirs[k], l.dirs[k + 1]] = [l.dirs[k + 1], l.dirs[k]];
    [l.lens[k], l.lens[k + 1]] = [l.lens[k + 1], l.lens[k]];
  } else {
    const d = DIRS[Math.floor(alea() * 8)];
    l.ax += d[0];
    l.ay += d[1];
  }
  return f;
}

export function disposer(P, graine) {
  const alea = hasard(graine);
  let e = etatInitial(P, alea);
  let E = energie(P, e);
  let meilleur = e, Emeilleur = E;
  const T0 = 150, T1 = 0.3;
  for (let it = 0; it < ITERATIONS; it++) {
    const T = T0 * (T1 / T0) ** (it / ITERATIONS);
    const f = voisin(P, e, alea);
    const Ef = energie(P, f);
    if (Ef <= E || alea() < Math.exp((E - Ef) / T)) {
      e = f; E = Ef;
      if (E < Emeilleur) { meilleur = e; Emeilleur = E; }
    }
  }
  return descente(P, meilleur);
}

// tous les petits changements possibles d'un état : place d'un nom, direction ou longueur d'un tronçon,
// échange de deux tronçons consécutifs, déplacement d'une ligne entière
function* voisinage(e) {
  for (let k = 0; k < e.pos.length; k++) {
    for (const p of NOMS_POS) {
      if (p === e.pos[k]) continue;
      const f = copier(e);
      f.pos[k] = p;
      yield f;
    }
  }
  for (let i = 0; i < e.lignes.length; i++) {
    const l = e.lignes[i];
    for (let k = 0; k < l.dirs.length; k++) {
      for (const pas of [1, -1]) {
        const f = copier(e);
        f.lignes[i].dirs[k] = (l.dirs[k] + pas + 8) % 8;
        yield f;
        const g = copier(e);
        g.lignes[i].lens[k] = l.lens[k] + pas;
        if (g.lignes[i].lens[k] >= 1 && g.lignes[i].lens[k] <= 4) yield g;
      }
      if (k + 1 < l.dirs.length) {
        const f = copier(e);
        const m = f.lignes[i];
        [m.dirs[k], m.dirs[k + 1]] = [m.dirs[k + 1], m.dirs[k]];
        [m.lens[k], m.lens[k + 1]] = [m.lens[k + 1], m.lens[k]];
        yield f;
      }
    }
    for (const [dx, dy] of DIRS) {
      const f = copier(e);
      f.lignes[i].ax += dx;
      f.lignes[i].ay += dy;
      yield f;
    }
  }
}

// stations dont le nom gêne : chevauche ou frôle un autre nom, touche une station, une ligne ou une liaison
function nomsEnDefaut(P, e) {
  const xy = positions(P, e);
  const boites = xy.map(([x, y], k) => boiteNom(P, k, x, y, e.pos[k]));
  const paires = [];
  const seuls = new Set();
  for (let k = 0; k < xy.length; k++) {
    for (let j = k + 1; j < xy.length; j++) if (chevauche(elargie(boites[k]), boites[j])) paires.push([k, j]);
    for (let j = 0; j < xy.length; j++) {
      const sx = xy[j][0] * U, sy = xy[j][1] * U;
      if (chevauche(boites[k], { l: sx - R - 2, r: sx + R + 2, t: sy - R - 2, b: sy + R + 2 })) seuls.add(k);
    }
    for (const l of e.lignes) for (let m = 0; m + 1 < l.idx.length; m++) {
      const a = xy[l.idx[m]], b = xy[l.idx[m + 1]];
      if (segBoite([a[0] * U, a[1] * U], [b[0] * U, b[1] * U], boites[k])) seuls.add(k);
    }
    for (const c of P.corr) {
      const pts = cheminCorr(xy[c.i], xy[c.j]);
      for (let m = 0; m + 1 < pts.length; m++) if (segBoite([pts[m][0] * U, pts[m][1] * U], [pts[m + 1][0] * U, pts[m + 1][1] * U], boites[k])) seuls.add(k);
    }
  }
  for (const [k, j] of paires) { seuls.add(k); seuls.add(j); }
  return { paires, stations: [...seuls] };
}

// changements ciblés sur les noms en défaut : deux noms déplacés ensemble, ou un tronçon voisin modifié
// en même temps que le nom de la station
function* reparations(P, e) {
  const { paires, stations } = nomsEnDefaut(P, e);
  for (const [k, j] of paires) {
    for (const a of NOMS_POS) for (const b of NOMS_POS) {
      const f = copier(e);
      f.pos[k] = a;
      f.pos[j] = b;
      yield f;
    }
  }
  for (const k of stations) {
    for (let i = 0; i < e.lignes.length; i++) {
      const l = e.lignes[i];
      const m = l.idx.indexOf(k);
      if (m < 0) continue;
      for (const t of [m - 1, m]) {
        if (t < 0 || t >= l.dirs.length) continue;
        for (const [quoi, pas] of [['dirs', 1], ['dirs', -1], ['lens', 1], ['lens', -1]]) {
          const v = quoi === 'dirs' ? (l.dirs[t] + pas + 8) % 8 : l.lens[t] + pas;
          if (quoi === 'lens' && (v < 1 || v > 4)) continue;
          for (const p of NOMS_POS) {
            const f = copier(e);
            f.lignes[i][quoi][t] = v;
            f.pos[k] = p;
            yield f;
          }
        }
      }
    }
  }
}

// descente : on applique le meilleur petit changement tant qu'il en existe un qui améliore
function descente(P, e) {
  let E = energie(P, e);
  for (let tour = 0; tour < 200; tour++) {
    let mieux = null, Emieux = E;
    for (const f of [...voisinage(e), ...reparations(P, e)]) {
      const Ef = energie(P, f);
      if (Ef < Emieux - 1e-9) { mieux = f; Emieux = Ef; }
    }
    if (!mieux) break;
    e = mieux; E = Emieux;
  }
  return { etat: e, E };
}

// défauts bloquants : ce que le plan ne doit jamais montrer
export function defauts(P, e) {
  const { detail } = energie(P, e, true);
  return Object.fromEntries(['collisions', 'superpositions', 'station_sur_ligne', 'noms_noms', 'noms_serres', 'noms_stations',
    'noms_lignes', 'noms_liaisons', 'liaison_longe_ligne']
    .filter((k) => detail[k]).map((k) => [k, detail[k]]));
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const r1 = (v) => Math.round(v * 10) / 10;

export function svg(P, e, { noms, nomsLignes }) {
  const xy = positions(P, e);
  const boites = xy.map(([x, y], k) => boiteNom(P, k, x, y, e.pos[k]));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  xy.forEach(([x, y], k) => {
    const b = boites[k];
    x0 = Math.min(x0, x * U - R - 4, b.l); x1 = Math.max(x1, x * U + R + 4, b.r);
    y0 = Math.min(y0, y * U - R - 4, b.t); y1 = Math.max(y1, y * U + R + 4, b.b);
  });
  const ox = MARGE - x0, oy = MARGE - y0;
  const W = Math.ceil(x1 - x0 + 2 * MARGE), H = Math.ceil(y1 - y0 + 2 * MARGE);
  const px = ([x, y]) => [r1(x * U + ox), r1(y * U + oy)];
  const corrDe = {};
  for (const c of P.corr) {
    (corrDe[c.i] ||= []).push(c.j);
    (corrDe[c.j] ||= []).push(c.i);
  }
  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="plan" data-role="plan-svg" role="group" aria-label="Plan du métro des fromages : ${P.stations.length} stations, ${P.lignes.length} lignes, ${P.corr.length} correspondances">`);
  o.push('<g class="plan-lignes" aria-hidden="true">');
  for (const l of e.lignes) {
    const d = l.idx.map((k, m) => `${m ? 'L' : 'M'}${px(xy[k]).join(' ')}`).join('');
    if (l.idx.length > 1) o.push(`<path data-role="segment" data-ligne="${l.idx.length && P.stations[l.idx[0]].ligne}" class="trace" d="${d}"/>`);
  }
  o.push('</g><g class="plan-correspondances" aria-hidden="true">');
  for (const c of P.corr) {
    const pts = cheminCorr(xy[c.i], xy[c.j]).map(px);
    const d = pts.map((p, m) => `${m ? 'L' : 'M'}${p.join(' ')}`).join('');
    o.push(`<path data-role="correspondance" data-a="${c.a}" data-b="${c.b}" data-motif="${c.motif}" class="liaison" d="${d}"/><path class="liaison-interieur" d="${d}"/>`);
  }
  o.push('</g><g class="plan-stations">');
  P.stations.forEach((s, k) => {
    const [cx, cy] = px(xy[k]);
    const b = boites[k];
    const ancre = POSITIONS[e.pos[k]].ancre;
    const avec = (corrDe[k] || []).map((j) => noms[P.stations[j].slug]);
    const label = `${s.nom}, ligne ${nomsLignes[s.ligne]}${avec.length ? `, correspondance avec ${avec.join(' et ')}` : ''}`;
    o.push(`<g data-role="station" data-slug="${s.slug}" data-ligne="${s.ligne}"${avec.length ? ' data-correspondance="oui"' : ''} tabindex="0" role="button" aria-label="${esc(label)}">`
      + `<circle data-role="station-repere" class="repere" cx="${cx}" cy="${cy}" r="${R}"/>`
      + `<text data-role="station-nom" class="nom" x="${r1(b.ax + ox)}" y="${r1(b.base + oy)}" text-anchor="${ancre}" font-size="${F}">${esc(s.nom)}</text></g>`);
  });
  o.push('</g></svg>');
  return o.join('\n') + '\n';
}

async function principal() {
  const args = lireArgs();
  const lire = (p) => JSON.parse(fs.readFileSync(path.join(RACINE, p), 'utf8'));
  const aop = lire('donnees/aop.json').aop;
  const reseau = lire('donnees/reseau.json');
  const largeurs = lire('scripts/plan/largeurs-noms.json');
  const P = preparer({ aop, reseau, largeurs, sousEnsemble: args.sousEnsemble });
  let meilleur = null;
  for (let g = 1; g <= args.essais; g++) {
    const r = disposer(P, 20261027 + g);
    const d = defauts(P, r.etat);
    const ok = !Object.keys(d).length;
    console.error(`essai ${g} : énergie ${r.E.toFixed(1)}${ok ? '' : ` — défauts ${JSON.stringify(d)}`}`);
    if (!meilleur || (ok && !meilleur.ok) || (ok === meilleur.ok && r.E < meilleur.E)) meilleur = { ...r, ok, d };
  }
  const noms = Object.fromEntries(aop.map((a) => [a.slug, a.nom.valeur]));
  const nomsLignes = Object.fromEntries(lire('donnees/lignes.json').map((l) => [l.id, l.nom]));
  const texte = svg(P, meilleur.etat, { noms, nomsLignes });
  const sortie = path.resolve(RACINE, args.sortie);
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, texte);
  const { detail } = energie(P, meilleur.etat, true);
  console.log(JSON.stringify({
    sortie: path.relative(RACINE, sortie), stations: P.stations.length, lignes: P.lignes.length, correspondances: P.corr.length,
    energie: Math.round(meilleur.E * 10) / 10, detail: Object.fromEntries(Object.entries(detail).map(([k, v]) => [k, Math.round(v * 10) / 10])),
    sans_defaut: meilleur.ok, sha256: crypto.createHash('sha256').update(texte).digest('hex'),
  }, null, 1));
  if (!meilleur.ok) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) principal();
