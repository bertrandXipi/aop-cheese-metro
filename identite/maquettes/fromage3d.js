// Quatre façons de montrer le métro des fromages en 3D (planche fromage-3d.html).
// Données : plan posé sur la France (app/plan/plan-geo.json), altitude moyenne des aires (app/data/altitudes.json),
// grille d'altitudes (app/data/relief.json), contour de la France (app/geo/hexagone.min.geojson).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const APP = '../../app/';
const C = { chevre: '#5c8c2e', 'pressee-non-cuite': '#c77a0a', persillee: '#2f6db5', 'croute-lavee': '#c4462c', 'croute-fleurie': '#8e6bb8', 'pressee-cuite': '#8f6214', frais: '#2b8a8c' };
const [geo, alts, relief, hexa] = await Promise.all(['plan/plan-geo.json', 'data/altitudes.json', 'data/relief.json', 'geo/hexagone.min.geojson'].map((u) => fetch(APP + u).then((r) => r.json())));
const ALT = alts.altitudes;
const ST = geo.stations;
const CONNUS = ['beaufort', 'roquefort', 'camembert-de-normandie', 'brocciu', 'sainte-maure-de-touraine', 'cantal', 'maroilles'];
const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;

// projection : Mercator, 46 unités par degré, centrée sur la France ; z vers le haut
const S = 46, CENTRE = [2.5, 46.6];
const merc = (lat) => (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const XY = ([lon, lat]) => [(lon - CENTRE[0]) * S, (merc(lat) - merc(CENTRE[1])) * S];
const LONLAT = ([x, y]) => [x / S + CENTRE[0], (360 / Math.PI) * Math.atan(Math.exp(((y / S + merc(CENTRE[1])) * Math.PI) / 180)) - 90];

// contour de la France, adouci (Chaikin) pour un bord de fromage
const chaikin = (r, n) => { for (let k = 0; k < n; k++) r = r.flatMap((p, i) => { const q = r[(i + 1) % r.length]; return [[.75 * p[0] + .25 * q[0], .75 * p[1] + .25 * q[1]], [.25 * p[0] + .75 * q[0], .25 * p[1] + .75 * q[1]]]; }); return r; };
const ANNEAUX = hexa.features[0].geometry.coordinates.map((p) => chaikin(p[0].slice(0, -1).map(XY), 2));
const dansPoly = ([x, y], poly) => { let r = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r; } return r; };
const enFrance = (p) => ANNEAUX.some((a) => dansPoly(p, a));
const forme = (poly) => { let v = poly.map(([x, y]) => new THREE.Vector2(x, y)); if (THREE.ShapeUtils.isClockWise(v)) v = v.reverse(); return new THREE.Shape(v); };

// altitude du relief en un point (interpolation bilinéaire de la grille)
function altitude([lon, lat]) {
  const fx = (lon - relief.lon0) / relief.pas, fy = (lat - relief.lat0) / relief.pas;
  const i = Math.max(0, Math.min(relief.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(relief.ny - 2, Math.floor(fy)));
  const tx = Math.min(1, Math.max(0, fx - i)), ty = Math.min(1, Math.max(0, fy - j)), z = relief.z;
  return (z[j][i] * (1 - tx) + z[j][i + 1] * tx) * (1 - ty) + (z[j + 1][i] * (1 - tx) + z[j + 1][i + 1] * tx) * ty;
}

// une scène : rendu, caméra en orbite lente, noms en HTML
function scene(conteneur, { camera: cam = [60, -900, 820], cible = [0, -20, 30], fov = 32 } = {}) {
  const sc = new THREE.Scene();
  const rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  rendu.setPixelRatio(Math.min(2, devicePixelRatio));
  conteneur.append(rendu.domElement);
  const noms = new CSS2DRenderer(); noms.domElement.className = 'noms3d'; conteneur.append(noms.domElement);
  const camera = new THREE.PerspectiveCamera(fov, 1, 10, 8000); camera.up.set(0, 0, 1); camera.position.set(...cam);
  const ctl = new OrbitControls(camera, noms.domElement);
  Object.assign(ctl, { enableDamping: true, enableZoom: false, enablePan: false, autoRotate: !calme, autoRotateSpeed: .45, minPolarAngle: .15, maxPolarAngle: 1.35 });
  ctl.target.set(...cible);
  sc.add(new THREE.HemisphereLight(0xfff7e6, 0x7d6545, 1.7));
  const soleil = new THREE.DirectionalLight(0xffffff, 1.5); soleil.position.set(-600, -500, 1000); sc.add(soleil);
  const taille = () => { const w = conteneur.clientWidth, h = conteneur.clientHeight; rendu.setSize(w, h); noms.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  taille(); addEventListener('resize', taille);
  // ne dessiner que quand la scène est à l'écran
  let visible = false;
  new IntersectionObserver((e) => { visible = e[0].isIntersecting; }).observe(conteneur);
  const boucle = () => { if (visible) { ctl.update(); rendu.render(sc, camera); noms.render(sc, camera); } requestAnimationFrame(boucle); };
  boucle();
  const nom = (pos, s, parent = sc) => {
    const el = document.createElement('div'); el.className = 'nom3d';
    el.innerHTML = `<b>${ST[s].nom}</b><small>${(ALT[s]?.moyenne ?? 0).toLocaleString('fr-FR')} m</small>`;
    const o = new CSS2DObject(el); o.position.copy(pos); parent.add(o);
  };
  return { sc, nom };
}

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .8, ...o });
const station = (groupe, p, ligne, r = 6) => {
  const b = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat(0xffffff, { emissive: 0x222222 })); b.position.copy(p); groupe.add(b);
  const a = new THREE.Mesh(new THREE.TorusGeometry(r + .6, r * .28, 8, 24), mat(C[ligne])); a.position.copy(p); groupe.add(a);
  return a;
};
// tube le long d'une suite de points
const tube = (groupe, pts, couleur, r = 3.4) => {
  const ch = new THREE.CurvePath(); for (let i = 1; i < pts.length; i++) ch.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
  groupe.add(new THREE.Mesh(new THREE.TubeGeometry(ch, Math.max(8, pts.length * 6), r, 8, false), mat(couleur, { roughness: .45 })));
};
// les points d'une ligne (stations et coudes à 45°), dans le plan
const tracePlan = (l) => { const out = [XY(ST[l.stations[0]].schema)]; l.stations.slice(1).forEach((s, k) => out.push(XY(l.coudes[k]), XY(ST[s].schema))); return out; };

// texture de pâte avec ses trous, pour les faces coupées
function texturePate(fond = '#f1d07f', trou = '#dcae55') {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512; const g = cv.getContext('2d');
  g.fillStyle = fond; g.fillRect(0, 0, 512, 512);
  let n = 11; const h = () => (n = (n * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 26; k++) { g.fillStyle = trou; g.beginPath(); g.ellipse(h() * 512, h() * 512, 6 + h() * 22, 5 + h() * 16, 0, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// 1. La meule gravée : une vraie meule ronde, le plan imprimé sur le dessus, une part coupée ; des épingles montent à l'altitude
export function meule(conteneur) {
  const { sc, nom } = scene(conteneur, { camera: [40, -1250, 1150], cible: [0, -60, 40] });
  const R = 420, H = 110, A0 = -Math.PI / 2 - .42, A1 = -Math.PI / 2 + .42, SORT = 110;
  // le plan dessiné dans le cercle
  const pts = Object.values(ST).map((d) => XY(d.schema)), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const k = (R * .78 * 2) / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const dansMeule = ([x, y]) => [(x - cx) * k, (y - cy) * k];
  const cv = document.createElement('canvas'); cv.width = cv.height = 2048; const g = cv.getContext('2d');
  const P = ([x, y]) => [(x / R * .5 + .5) * 2048, (.5 - y / R * .5) * 2048];
  g.fillStyle = '#f6e2a6'; g.fillRect(0, 0, 2048, 2048);
  g.strokeStyle = '#c9952f'; g.lineWidth = 40; g.beginPath(); g.arc(1024, 1024, 1004, 0, 7); g.stroke();
  g.strokeStyle = '#e2c27a'; g.lineWidth = 3; g.beginPath(); g.arc(1024, 1024, 950, 0, 7); g.stroke();
  // l'Hexagone en filigrane
  g.fillStyle = '#efd496';
  for (const a of ANNEAUX) { g.beginPath(); a.forEach((p, i) => { const [x, y] = P(dansMeule(p)); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.fill(); }
  g.lineCap = g.lineJoin = 'round';
  g.setLineDash([2, 14]); g.strokeStyle = 'rgba(29,26,22,.6)'; g.lineWidth = 5;
  for (const [a, b] of geo.correspondances) { g.beginPath(); g.moveTo(...P(dansMeule(XY(ST[a].schema)))); g.lineTo(...P(dansMeule(XY(ST[b].schema)))); g.stroke(); }
  g.setLineDash([]);
  for (const l of geo.lignes) { g.strokeStyle = C[l.id]; g.lineWidth = 28; g.beginPath(); tracePlan(l).forEach((p, i) => { const [x, y] = P(dansMeule(p)); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
  g.font = '800 27px Overpass, sans-serif'; g.textBaseline = 'middle';
  const PL = { E: [22, 0, 'left'], W: [-22, 0, 'right'], NE: [14, -22, 'left'], SE: [14, 22, 'left'], NW: [-14, -22, 'right'], SW: [-14, 22, 'right'], N: [0, -30, 'center'], S: [0, 30, 'center'] };
  for (const [s, d] of Object.entries(ST)) {
    const [x, y] = P(dansMeule(XY(d.schema)));
    g.fillStyle = '#fff'; g.strokeStyle = C[d.ligne]; g.lineWidth = 9; g.beginPath(); g.arc(x, y, 15, 0, 7); g.fill(); g.stroke();
    const [dx, dy, al] = PL[d.place]; g.textAlign = al; g.lineWidth = 7; g.strokeStyle = '#f6e2a6'; g.strokeText(d.nom, x + dx, y + dy); g.fillStyle = '#1d1a16'; g.fillText(d.nom, x + dx, y + dy);
  }
  g.font = '800 44px Overpass, sans-serif'; g.fillStyle = '#9b6a22'; g.textAlign = 'center';
  'LE MÉTRO DES FROMAGES · 47 AOP · 7 LIGNES · '.split('').forEach((c, i, t) => { const a = -Math.PI / 2 + (i / t.length) * Math.PI * 2; g.save(); g.translate(1024 + Math.cos(a) * 905, 1024 + Math.sin(a) * 905); g.rotate(a + Math.PI / 2); g.fillText(c, 0, 0); g.restore(); });
  const dessus = new THREE.CanvasTexture(cv); dessus.colorSpace = THREE.SRGBColorSpace; dessus.anisotropy = 8;
  const croute = mat(0xc98d34, { roughness: .95 }), pate = new THREE.MeshStandardMaterial({ map: texturePate(), side: THREE.DoubleSide, roughness: .9 });
  const piece = (a0, a1, groupe) => {
    const haut = new THREE.Mesh(new THREE.CircleGeometry(R, 128, a0, a1 - a0), new THREE.MeshStandardMaterial({ map: dessus, roughness: .85 }));
    haut.position.z = H; groupe.add(haut);
    const cote = new THREE.CylinderGeometry(R, R, H, 128, 1, true, a0 + Math.PI / 2, a1 - a0); cote.rotateX(Math.PI / 2); cote.translate(0, 0, H / 2);
    groupe.add(new THREE.Mesh(cote, croute));
    for (const a of [a0, a1]) {
      const q = new THREE.BufferGeometry(); const c = Math.cos(a) * R, s2 = Math.sin(a) * R;
      q.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, c, s2, 0, c, s2, H, 0, 0, H], 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, .3, 0, .3], 2)); q.setIndex([0, 1, 2, 0, 2, 3]); q.computeVertexNormals();
      groupe.add(new THREE.Mesh(q, pate));
    }
  };
  const tout = new THREE.Group(), part = new THREE.Group(); sc.add(tout); sc.add(part);
  piece(A1, A0 + Math.PI * 2, tout); piece(A0, A1, part);
  const bis = (A0 + A1) / 2; part.position.set(Math.cos(bis) * SORT, Math.sin(bis) * SORT, 0);
  // épingles : hauteur = altitude moyenne de l'aire
  for (const [s, d] of Object.entries(ST)) {
    const [x, y] = dansMeule(XY(d.schema)), a = Math.atan2(y, x), dansPart = (a >= A0 && a <= A1) || (a + Math.PI * 2 >= A0 && a + Math.PI * 2 <= A1);
    const grp = dansPart ? part : tout, hz = (ALT[s]?.moyenne ?? 0) * .075;
    const tige = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, hz, 6), mat(0x3a3128)); tige.rotateX(Math.PI / 2); tige.position.set(x, y, H + hz / 2); grp.add(tige);
    const tete = new THREE.Mesh(new THREE.SphereGeometry(5.5, 16, 12), mat(C[d.ligne])); tete.position.set(x, y, H + hz); grp.add(tete);
    if (CONNUS.includes(s)) nom(new THREE.Vector3(x, y, H + hz + 8), s, grp);
  }
}

// 2. Le bleu : un bloc translucide en forme de France ; les lignes sont les veines, à l'altitude de chaque aire
export function bleu(conteneur) {
  const { sc, nom } = scene(conteneur, { camera: [60, -880, 900], cible: [0, -10, 40] });
  const BAS = -10, HAUT = 2150 * .055 + 14;
  const pate = new THREE.MeshStandardMaterial({ color: 0xf5eedb, roughness: .6, transparent: true, opacity: .3, depthWrite: false });
  const cotes = new THREE.MeshStandardMaterial({ color: 0xe2d6b6, roughness: .9, transparent: true, opacity: .4, depthWrite: false });
  for (const a of ANNEAUX) {
    const g = new THREE.ExtrudeGeometry(forme(a), { depth: HAUT - BAS, bevelEnabled: true, bevelThickness: 10, bevelSize: 10, bevelSegments: 4, curveSegments: 2 });
    g.translate(0, 0, BAS); const m = new THREE.Mesh(g, [pate, cotes]); m.renderOrder = 3; sc.add(m);
  }
  // le persillé : petits points bleu-vert dans la pâte
  const veine = new THREE.MeshStandardMaterial({ color: 0x4f7486, transparent: true, opacity: .55, depthWrite: false });
  let n = 3; const h = () => (n = (n * 16807) % 2147483647) / 2147483647;
  const geomP = new THREE.SphereGeometry(1, 6, 4);
  for (let i = 0; i < 900; i++) { const p = [(h() - .5) * 760, (h() - .5) * 760]; if (!enFrance(p)) continue; const m = new THREE.Mesh(geomP, veine); m.scale.setScalar(1.5 + h() * 3.5); m.position.set(p[0], p[1], BAS + 4 + h() * (HAUT - BAS - 8)); m.renderOrder = 2; sc.add(m); }
  const z = (s) => (ALT[s]?.moyenne ?? 0) * .055;
  for (const l of geo.lignes) {
    const pts = [new THREE.Vector3(...XY(ST[l.stations[0]].schema), z(l.stations[0]))];
    l.stations.slice(1).forEach((s, k) => { pts.push(new THREE.Vector3(...XY(l.coudes[k]), (z(l.stations[k]) + z(s)) / 2), new THREE.Vector3(...XY(ST[s].schema), z(s))); });
    tube(sc, pts, C[l.id], 4.2);
  }
  for (const [s, d] of Object.entries(ST)) { const p = new THREE.Vector3(...XY(d.schema), z(s)); station(sc, p, d.ligne, 6.5); if (CONNUS.includes(s)) nom(p.clone().add(new THREE.Vector3(0, 0, 10)), s); }
}

// 3. Le Morbier en strates : la France en gradins par tranches d'altitude, une raie de cendre entre chaque tranche
export function strates(conteneur) {
  const { sc, nom } = scene(conteneur, { camera: [80, -900, 860], cible: [0, -10, 20] });
  const SEUILS = [0, 250, 500, 800, 1200, 1700], EP = 22, RAIE = 3;
  const bande = (m) => SEUILS.reduce((k, s, i) => (m >= s ? i : k), 0);
  const zDe = (b) => (b + 1) * (EP + RAIE);  // dessus de la tranche b
  const pas = relief.pas, tons = [0xf3d68b, 0xefcd7c, 0xebc36d, 0xe6b960, 0xe0ae55, 0xd9a24b];
  const boite = new THREE.BoxGeometry(1, 1, 1);
  const cellules = [];
  for (let j = 0; j < relief.ny; j++) for (let i = 0; i < relief.nx; i++) {
    const lon = relief.lon0 + i * pas, lat = relief.lat0 + j * pas, [x, y] = XY([lon, lat]);
    if (!enFrance([x, y])) continue;
    const [x2, y2] = XY([lon + pas, lat + pas]);
    cellules.push({ x, y, w: x2 - x + 1, h: y2 - y + 1, b: bande(relief.z[j][i]) });
  }
  // chaque cellule : une colonne de tranches jusqu'à sa bande, une raie sombre au-dessus de chaque tranche
  for (let b = 0; b < SEUILS.length; b++) {
    const lst = cellules.filter((c) => c.b >= b);
    const im = new THREE.InstancedMesh(boite, mat(tons[b], { roughness: .9 }), lst.length), raie = new THREE.InstancedMesh(boite, mat(0x3b3631, { roughness: 1 }), lst.length);
    const m4 = new THREE.Matrix4();
    lst.forEach((c, i) => {
      m4.compose(new THREE.Vector3(c.x + c.w / 2, c.y + c.h / 2, b * (EP + RAIE) + EP / 2 + RAIE / 2), new THREE.Quaternion(), new THREE.Vector3(c.w, c.h, EP)); im.setMatrixAt(i, m4);
      m4.compose(new THREE.Vector3(c.x + c.w / 2, c.y + c.h / 2, b * (EP + RAIE) - RAIE / 2), new THREE.Quaternion(), new THREE.Vector3(c.w, c.h, b ? RAIE : 0.01)); raie.setMatrixAt(i, m4);
    });
    sc.add(im); sc.add(raie);
  }
  // stations posées sur la tranche de leur altitude ; les lignes montent et descendent de gradin en gradin
  const z = (s) => zDe(bande(ALT[s]?.moyenne ?? 0)) + 6;
  for (const l of geo.lignes) {
    const pts = [new THREE.Vector3(...XY(ST[l.stations[0]].schema), z(l.stations[0]))];
    l.stations.slice(1).forEach((s, k) => { const za = z(l.stations[k]), zb = z(s); pts.push(new THREE.Vector3(...XY(l.coudes[k]), Math.max(za, zb)), new THREE.Vector3(...XY(ST[s].schema), zb)); });
    tube(sc, pts, C[l.id], 3.6);
  }
  for (const [s, d] of Object.entries(ST)) { const p = new THREE.Vector3(...XY(d.schema), z(s)); station(sc, p, d.ligne, 6); if (CONNUS.includes(s)) nom(p.clone().add(new THREE.Vector3(0, 0, 10)), s); }
}

// 4. La croûte en relief : le dessus du fromage est le vrai relief de la France, les lignes courent dessus
export function croute(conteneur) {
  const { sc, nom } = scene(conteneur, { camera: [60, -900, 760], cible: [0, -20, 30] });
  const SOCLE = 40, EXA = .045;
  for (const a of ANNEAUX) {
    const g = new THREE.ExtrudeGeometry(forme(a), { depth: SOCLE, bevelEnabled: true, bevelThickness: 6, bevelSize: 6, bevelSegments: 3, curveSegments: 2 });
    g.translate(0, 0, -SOCLE); sc.add(new THREE.Mesh(g, [mat(0xf2d283), mat(0xc58a33, { roughness: .95 })]));
  }
  // la surface : une grille fine dans la France, la hauteur suit le relief, la couleur va de la pâte à la croûte
  const pas = 6, xs = [], verts = [], cols = [], idx = [], id = new Map();
  const bas = new THREE.Color(0xf2d283), haut = new THREE.Color(0x9a6326), neige = new THREE.Color(0xf7efe0);
  for (let y = -460; y <= 420; y += pas) for (let x = -420; x <= 440; x += pas) {
    if (!enFrance([x, y])) continue;
    const m = Math.min(2600, altitude(LONLAT([x, y])));
    id.set(`${x},${y}`, verts.length / 3); verts.push(x, y, m * EXA + .5);
    const c = m > 2000 ? haut.clone().lerp(neige, Math.min(1, (m - 2000) / 800)) : bas.clone().lerp(haut, Math.min(1, m / 2000)); cols.push(c.r, c.g, c.b);
  }
  for (let y = -460; y < 420; y += pas) for (let x = -420; x < 440; x += pas) {
    const a = id.get(`${x},${y}`), b = id.get(`${x + pas},${y}`), c = id.get(`${x + pas},${y + pas}`), d = id.get(`${x},${y + pas}`);
    if ([a, b, c, d].every((v) => v !== undefined)) idx.push(a, b, c, a, c, d);
  }
  const surf = new THREE.BufferGeometry(); surf.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); surf.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); surf.setIndex(idx); surf.computeVertexNormals();
  sc.add(new THREE.Mesh(surf, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: false })));
  // lignes drapées sur le relief, légèrement au-dessus
  const zSur = (x, y) => Math.min(2600, altitude(LONLAT([x, y]))) * EXA + 5;
  for (const l of geo.lignes) {
    const pl = tracePlan(l), pts = [];
    for (let i = 1; i < pl.length; i++) { const [a, b] = [pl[i - 1], pl[i]], n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5)); for (let k = i === 1 ? 0 : 1; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n; pts.push(new THREE.Vector3(x, y, zSur(x, y))); } }
    tube(sc, pts, C[l.id], 3);
  }
  for (const [s, d] of Object.entries(ST)) { const [x, y] = XY(d.schema), p = new THREE.Vector3(x, y, zSur(x, y) + 3); station(sc, p, d.ligne, 5.5); if (CONNUS.includes(s)) nom(p.clone().add(new THREE.Vector3(0, 0, 10)), s); }
}
