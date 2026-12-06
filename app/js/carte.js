// Vue géographique : départements en fond, aires INAO, un repère par AOP (son centroïde, écarté de ses voisins s'il le
// faut, avec un trait de rappel). Le repère porte data-role=aop-geo : c'est lui qu'on sélectionne, au clic comme au clavier.
const SVG = 'http://www.w3.org/2000/svg';
const K = 100;
const COS = Math.cos((46.5 * Math.PI) / 180);
// Tailles visées à l'écran, en pixels CSS, quelle que soit l'échelle d'affichage de la carte
const R_PX = 15;
const ECART_PX = 2 * R_PX + 1;
const DEPORT_MAX_PX = 34;

const proj = ([lon, lat]) => [(lon + 5.5) * COS * K, (51.6 - lat) * K];

function el(nom, attrs = {}, parent = null) {
  const e = document.createElementNS(SVG, nom);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function chemin(geom) {
  let d = '';
  for (const poly of geom.coordinates) {
    for (const anneau of poly) {
      anneau.forEach((p, i) => {
        const [x, y] = proj(p);
        d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      });
      d += 'Z';
    }
  }
  return d;
}

// Écarte les repères trop proches (relaxation déterministe), sans les éloigner de plus de DEPORT_MAX de leur centroïde.
function ecarter(points, u) {
  const ECART_MIN = ECART_PX * u;
  const DEPORT_MAX = DEPORT_MAX_PX * u;
  const p = points.map((q) => ({ ...q, x: q.x0, y: q.y0 }));
  for (let it = 0; it < 120; it++) {
    let bouge = false;
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        let dx = p[j].x - p[i].x;
        let dy = p[j].y - p[i].y;
        let d = Math.hypot(dx, dy);
        if (d >= ECART_MIN) continue;
        if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
        const m = (ECART_MIN - d) / 2 / d;
        p[i].x -= dx * m; p[i].y -= dy * m;
        p[j].x += dx * m; p[j].y += dy * m;
        bouge = true;
      }
    }
    for (const q of p) {
      const dx = q.x - q.x0;
      const dy = q.y - q.y0;
      const d = Math.hypot(dx, dy);
      if (d > DEPORT_MAX) { q.x = q.x0 + (dx * DEPORT_MAX) / d; q.y = q.y0 + (dy * DEPORT_MAX) / d; }
    }
    if (!bouge) break;
  }
  return p;
}

export async function rendreCarte(conteneur, { aop, nomLigne, onSelection }) {
  const [france, zones] = await Promise.all(
    ['geo/france.min.geojson', 'geo/zones-aop.min.geojson'].map((u) => fetch(u).then((r) => r.json())),
  );
  const svg = el('svg', { class: 'carte', role: 'group', 'aria-label': 'Carte de France des 47 AOP' });
  const fond = el('g', { class: 'carte-fond', 'aria-hidden': 'true' }, svg);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const f of france.features) {
    for (const poly of f.geometry.coordinates) for (const [lon, lat] of poly[0]) {
      const [x, y] = proj([lon, lat]);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  el('path', { d: france.features.map((f) => chemin(f.geometry)).join(''), class: 'departements' }, fond);
  const m = 12;
  svg.setAttribute('viewBox', `${(minX - m).toFixed(0)} ${(minY - m).toFixed(0)} ${(maxX - minX + 2 * m).toFixed(0)} ${(maxY - minY + 2 * m).toFixed(0)}`);

  const coucheZones = el('g', { class: 'carte-zones', 'aria-hidden': 'true' }, svg);
  const zoneDe = {};
  for (const f of zones.features) {
    const a = aop.find((x) => x.slug === f.properties.slug);
    zoneDe[a.slug] = el('path', { d: chemin(f.geometry), class: 'zone', 'data-zone': a.slug, 'data-ligne': a.ligne.valeur }, coucheZones);
  }
  const coucheRappels = el('g', { class: 'carte-rappels', 'aria-hidden': 'true' }, svg);
  const coucheReperes = el('g', { class: 'carte-reperes' }, svg);

  const repereDe = {};
  for (const a of aop) {
    const regions = a.regions.valeur.map((r) => r.nom).join(', ');
    const g = el('g', {
      'data-role': 'aop-geo', 'data-slug': a.slug, 'data-ligne': a.ligne.valeur, tabindex: '0', role: 'button',
      'aria-pressed': 'false', 'aria-label': `${a.nom.valeur}, ligne ${nomLigne(a.ligne.valeur)}, ${regions}`,
    }, coucheReperes);
    el('circle', { r: R_PX, class: 'repere' }, g);
    el('image', { href: `pictos/${a.slug}.svg`, x: -12, y: -10, width: 24, height: 20, class: 'repere-fromage' }, g);
    const t = el('text', { class: 'etiquette', x: R_PX + 5, y: 4 }, g);
    t.textContent = a.nom.valeur;
    el('title', {}, g).textContent = a.nom.valeur;
    repereDe[a.slug] = g;
    const choisir = () => onSelection(a.slug);
    g.addEventListener('click', choisir);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choisir(); }
    });
  }
  const origines = aop.map((a) => {
    const [x0, y0] = proj([a.coordonnees.valeur.lon, a.coordonnees.valeur.lat]);
    return { a, x0, y0 };
  });
  let uCourant = 0;
  // u = unités de la carte par pixel CSS : les repères gardent la même taille à l'écran, et on les réécarte
  function placer() {
    const largeur = svg.getBoundingClientRect().width;
    if (!largeur) return;
    const u = svg.viewBox.baseVal.width / largeur;
    if (Math.abs(u - uCourant) < 0.01 * u) return;
    uCourant = u;
    svg.style.setProperty('--u', u.toFixed(4));
    coucheRappels.replaceChildren();
    for (const { a, x, y, x0, y0 } of ecarter(origines, u)) {
      if (Math.hypot(x - x0, y - y0) > 0.5 * u) el('line', { x1: x0.toFixed(1), y1: y0.toFixed(1), x2: x.toFixed(1), y2: y.toFixed(1), class: 'rappel' }, coucheRappels);
      repereDe[a.slug].setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${u.toFixed(4)})`);
    }
  }
  conteneur.replaceChildren(svg);
  placer();
  new ResizeObserver(() => placer()).observe(svg);

  return {
    selectionner(slug, { defiler = true } = {}) {
      for (const [s, g] of Object.entries(repereDe)) {
        const oui = s === slug;
        if (oui) g.setAttribute('data-selectionne', 'true');
        else g.removeAttribute('data-selectionne');
        g.setAttribute('aria-pressed', String(oui));
        zoneDe[s].classList.toggle('zone-active', oui);
      }
      if (!slug || !repereDe[slug]) return;
      // passer au premier plan déplace le nœud : on lui rend le focus s'il l'avait
      const avaitFocus = document.activeElement === repereDe[slug];
      coucheReperes.appendChild(repereDe[slug]);
      if (avaitFocus) repereDe[slug].focus({ preventScroll: true });
      coucheZones.appendChild(zoneDe[slug]);
      if (defiler) repereDe[slug].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    focaliser(slug) {
      repereDe[slug]?.focus({ preventScroll: false });
    },
    filtrer(retenus) {
      for (const [s, g] of Object.entries(repereDe)) g.setAttribute('data-filtre', !retenus || retenus.has(s) ? 'actif' : 'inactif');
      svg.classList.toggle('filtre-en-cours', !!retenus);
    },
    parcours(slugs) {
      const dans = new Set(slugs || []);
      for (const [s, g] of Object.entries(repereDe)) g.classList.toggle('sur-parcours', dans.has(s));
      svg.classList.toggle('parcours-en-cours', !!slugs);
    },
  };
}
