// Premier niveau en 3D : un fromage en forme de France, une part coupée, et les lignes de métro qui passent
// à l'intérieur de la pâte, chaque station à la hauteur de l'altitude moyenne de son aire AOP.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const S = 46; // unités par degré
const ALT = 0.045; // unités par mètre d'altitude (relief exagéré)
const BAS = -14; // la pâte descend un peu sous le niveau de la mer
const HAUT = 2150 * ALT + 12;
const CENTRE = [2.5, 46.6];
const merc = (lat) => (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const XY = ([lon, lat]) => [(lon - CENTRE[0]) * S, (merc(lat) - merc(CENTRE[1])) * S];

// découpe d'un polygone par un demi-plan (Sutherland-Hodgman) ; garde le côté où f(p) >= 0
function couper(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}
const dansPoly = ([x, y], poly) => { let r = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r; } return r; };

export async function creer(conteneur, { geo, altitudes, couleurs, noms, connus, picto, surClic }) {
  const france = await fetch('../../app/geo/hexagone.min.geojson').then((r) => r.json());
  // contours : continent et Corse (union des départements, simplifiée)
  const anneaux = france.features.flatMap((f) => (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]).map((p) => p[0]))
    .map((r) => r.slice(0, -1).map(XY));

  // la part : un coin pris entre deux rayons partant du centre, vers le sud (face à la caméra)
  const a1 = (-112 * Math.PI) / 180, a2 = (-62 * Math.PI) / 180, O = [12, -30];
  const cote = (a) => (p) => Math.cos(a) * (p[1] - O[1]) - Math.sin(a) * (p[0] - O[0]);
  const h1 = cote(a1), h2 = (p) => -cote(a2)(p);
  const dansPart = (p) => h1(p) >= 0 && h2(p) >= 0;
  const bis = (a1 + a2) / 2, SORTIE = 115, decal = [Math.cos(bis) * SORTIE, Math.sin(bis) * SORTIE];

  const scene = new THREE.Scene();
  const rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  rendu.setPixelRatio(Math.min(2, devicePixelRatio));
  conteneur.append(rendu.domElement);
  const etiquettes = new CSS2DRenderer();
  etiquettes.domElement.className = 'etiquettes3d';
  conteneur.append(etiquettes.domElement);
  const camera = new THREE.PerspectiveCamera(32, 1, 10, 6000);
  camera.up.set(0, 0, 1);
  const DEPART = new THREE.Vector3(80, -980, 1080);
  camera.position.copy(DEPART);
  const controles = new OrbitControls(camera, etiquettes.domElement);
  controles.enableDamping = true; controles.enableZoom = false; controles.enablePan = false;
  controles.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches; controles.autoRotateSpeed = .5;
  controles.minPolarAngle = .2; controles.maxPolarAngle = 1.35;
  controles.target.set(0, -10, 40);

  scene.add(new THREE.HemisphereLight(0xfff6e0, 0x8a7350, 1.6));
  const soleil = new THREE.DirectionalLight(0xffffff, 1.4); soleil.position.set(-500, -700, 900); scene.add(soleil);

  const monde = new THREE.Group(); scene.add(monde);
  const piecePart = new THREE.Group(); piecePart.position.set(decal[0], decal[1], 0); monde.add(piecePart);

  // la pâte et la croûte : extrusion translucide, les lignes se voient au travers
  // dessus et dessous : pâte translucide, on voit les lignes au travers ; côtés : croûte pleine, pâte sur les coupes
  const dessus = new THREE.MeshStandardMaterial({ color: 0xf6dc96, roughness: .8, transparent: true, opacity: .32, depthWrite: false });
  const cotes = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 });
  const PATE = new THREE.Color(0xf1d07f), CROUTE = new THREE.Color(0xc98d34);
  const surCoupe = (x, y) => (Math.abs(h1([x, y])) < .6 && y < O[1] + 1) || (Math.abs(h2([x, y])) < .6 && y < O[1] + 1);
  const extruder = (poly, groupe) => {
    if (poly.length < 3) return;
    // sens trigonométrique, sinon les faces latérales sont retournées
    let v = poly.map(([x, y]) => new THREE.Vector2(x, y));
    if (THREE.ShapeUtils.isClockWise(v)) v = v.reverse();
    const forme = new THREE.Shape(v);
    const g = new THREE.ExtrudeGeometry(forme, { depth: HAUT - BAS, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, BAS);
    // couleur par face latérale : pâte si les deux sommets du bas sont sur une ligne de coupe
    const P = g.attributes.position, col = new Float32Array(P.count * 3);
    const cote = g.groups[1];
    for (let i = 0; i < P.count; i++) (PATE).toArray(col, i * 3);
    for (let f = cote.start; f < cote.start + cote.count; f += 3) {
      const coupe = [0, 1, 2].every((k) => surCoupe(P.getX(f + k), P.getY(f + k)));
      for (let k = 0; k < 3; k++) (coupe ? PATE : CROUTE).toArray(col, (f + k) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, [dessus, cotes]); m.renderOrder = 2; groupe.add(m);
  };
  for (const r of anneaux) {
    extruder(couper(r, (p) => -h1(p)), monde);
    extruder(couper(couper(r, h1), (p) => -h2(p)), monde);
    extruder(couper(couper(r, h1), h2), piecePart);
  }
  // les yeux de la pâte
  const oeil = new THREE.MeshStandardMaterial({ color: 0xe3b25a, transparent: true, opacity: .45, depthWrite: false });
  let graine = 5; const h = () => (graine = (graine * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 90; n++) {
    const p = [(h() - .5) * 900, (h() - .5) * 900];
    if (!anneaux.some((r) => dansPoly(p, r))) continue;
    const s = new THREE.Mesh(new THREE.SphereGeometry(3 + h() * 6, 14, 10), oeil);
    s.position.set(p[0], p[1], BAS + 10 + h() * (HAUT - BAS - 25)); s.renderOrder = 1;
    (dansPart(p) ? piecePart : monde).add(s);
  }

  // les stations, à l'altitude moyenne de leur aire, et un fil jusqu'au socle
  const ST = geo.stations;
  const pos3 = (s) => { const [x, y] = XY(ST[s].schema); return new THREE.Vector3(x, y, (altitudes[s]?.moyenne ?? 0) * ALT); };
  const local = (v) => (dansPart([v.x, v.y]) ? v.clone().add(new THREE.Vector3(decal[0], decal[1], 0)) : v);
  const spheres = [];
  for (const s of Object.keys(ST)) {
    const c = new THREE.Color(couleurs[ST[s].ligne]), p = local(pos3(s));
    const boule = new THREE.Mesh(new THREE.SphereGeometry(6.5, 20, 14), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x333333 }));
    boule.position.copy(p); boule.userData.slug = s; monde.add(boule); spheres.push(boule);
    const anneau = new THREE.Mesh(new THREE.TorusGeometry(7, 1.8, 8, 24), new THREE.MeshStandardMaterial({ color: c }));
    anneau.position.copy(p); anneau.lookAt(camera.position); boule.userData.anneau = anneau; monde.add(anneau);
    const fil = new THREE.Line(new THREE.BufferGeometry().setFromPoints([p, new THREE.Vector3(p.x, p.y, BAS)]), new THREE.LineDashedMaterial({ color: c, dashSize: 4, gapSize: 4, transparent: true, opacity: .6 }));
    fil.computeLineDistances(); monde.add(fil);
    const el = document.createElement('div');
    el.className = 'nom3d'; el.innerHTML = `<b>${noms(s)}</b><small>${(altitudes[s]?.moyenne ?? 0).toLocaleString('fr-FR')} m</small>`;
    el.hidden = !connus.includes(s);
    const lab = new CSS2DObject(el); lab.position.copy(p).add(new THREE.Vector3(0, 0, 12)); monde.add(lab);
    boule.userData.etiquette = el;
  }
  // les lignes : tubes en segments à 45°, à l'intérieur de la pâte
  for (const l of geo.lignes) {
    const chemin = new THREE.CurvePath();
    let prec = local(pos3(l.stations[0]));
    l.stations.slice(1).forEach((s, k) => {
      const b = local(pos3(s)), [cx, cy] = XY(l.coudes[k]);
      const cz = (pos3(l.stations[k]).z + pos3(s).z) / 2;
      let c = new THREE.Vector3(cx, cy, cz);
      c = dansPart([cx, cy]) ? c.add(new THREE.Vector3(decal[0], decal[1], 0)) : c;
      chemin.add(new THREE.LineCurve3(prec, c)); chemin.add(new THREE.LineCurve3(c, b)); prec = b;
    });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(chemin, l.stations.length * 24, 3.4, 8, false), new THREE.MeshStandardMaterial({ color: new THREE.Color(couleurs[l.id]), roughness: .5 }));
    monde.add(tube);
  }
  // les liaisons par le goût : pointillés
  for (const [a, b] of geo.correspondances) {
    const ligne = new THREE.Line(new THREE.BufferGeometry().setFromPoints([local(pos3(a)), local(pos3(b))]), new THREE.LineDashedMaterial({ color: 0x15171a, dashSize: 3, gapSize: 6, transparent: true, opacity: .5 }));
    ligne.computeLineDistances(); monde.add(ligne);
  }

  // survol : le nom et l'altitude de la station
  const rayon = new THREE.Raycaster(), souris = new THREE.Vector2();
  let survol = null;
  etiquettes.domElement.addEventListener('pointermove', (e) => {
    const r = etiquettes.domElement.getBoundingClientRect();
    souris.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    rayon.setFromCamera(souris, camera);
    const touche = rayon.intersectObjects(spheres)[0]?.object ?? null;
    if (survol && survol !== touche && !connus.includes(survol.userData.slug)) survol.userData.etiquette.hidden = true;
    survol = touche; if (survol) survol.userData.etiquette.hidden = false;
    etiquettes.domElement.style.cursor = survol ? 'pointer' : 'grab';
  });
  // un clic (sans glisser) ou un cran de molette : on passe à la carte
  let x0 = 0, y0 = 0;
  etiquettes.domElement.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; });
  etiquettes.domElement.addEventListener('pointerup', (e) => { if (Math.hypot(e.clientX - x0, e.clientY - y0) < 5) surClic(); });
  etiquettes.domElement.addEventListener('wheel', (e) => { e.preventDefault(); if (e.deltaY < 0) surClic(); }, { passive: false });

  const taille = () => { const w = conteneur.clientWidth, hh = conteneur.clientHeight; rendu.setSize(w, hh); etiquettes.setSize(w, hh); camera.aspect = w / hh; camera.updateProjectionMatrix(); };
  taille(); addEventListener('resize', taille);
  let actif = true;
  const boucle = () => { if (actif) { controles.update(); for (const b of spheres) b.userData.anneau.lookAt(camera.position); rendu.render(scene, camera); etiquettes.render(scene, camera); } requestAnimationFrame(boucle); };
  boucle();

  // aplatir vers la vue du dessus, puis s'effacer (et l'inverse)
  const DUREE = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1300;
  const lisse = (t) => t * t * (3 - 2 * t);
  function animer(versCarte) {
    return new Promise((fin) => {
      const t0 = performance.now(), cam0 = camera.position.clone(), z0 = monde.scale.z, part0 = piecePart.position.clone();
      const camFin = versCarte ? new THREE.Vector3(0, -1, 1500) : DEPART, zFin = versCarte ? .02 : 1, partFin = versCarte ? new THREE.Vector3() : new THREE.Vector3(decal[0], decal[1], 0);
      controles.autoRotate = false; actif = true; conteneur.hidden = false;
      const pas = (now) => {
        const k = DUREE ? Math.min(1, (now - t0) / DUREE) : 1, e = lisse(k);
        camera.position.lerpVectors(cam0, camFin, e); controles.target.set(0, 0, 60 * (1 - (versCarte ? e : 1 - e)));
        monde.scale.z = z0 + (zFin - z0) * e; piecePart.position.lerpVectors(part0, partFin, e);
        conteneur.style.opacity = versCarte ? String(1 - Math.max(0, (k - .6) / .4)) : String(Math.min(1, k * 2.5));
        if (k < 1) requestAnimationFrame(pas);
        else { if (versCarte) { conteneur.hidden = true; actif = false; } else controles.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches; fin(); }
      };
      requestAnimationFrame(pas);
    });
  }
  return { versCarte: () => animer(true), revenir: () => animer(false), visible: () => !conteneur.hidden };
}
