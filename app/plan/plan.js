// Vue plan : insère le SVG calculé par le moteur (scripts/plan/moteur.mjs), la légende, et gère sélection et échelle.
// Aucune dépendance. L'échelle ne descend jamais sous celle qui garde les noms lisibles : au-delà, le plan défile.
const F = 13;
const MIN_PX = { etroit: 11.5, large: 12.5 };

export async function rendrePlan(conteneur, { lignes, nomLigne, onSelection }) {
  const texte = await fetch('plan/plan.svg').then((r) => r.text());
  conteneur.innerHTML = `<div class="plan-cadre" data-role="plan" tabindex="-1">${texte}</div><ul class="legende" aria-label="Lignes"></ul>`;
  const cadre = conteneur.querySelector('.plan-cadre');
  const svg = cadre.querySelector('svg');
  const legende = conteneur.querySelector('.legende');
  const comptes = {};
  for (const g of svg.querySelectorAll('[data-role=station]')) comptes[g.dataset.ligne] = (comptes[g.dataset.ligne] || 0) + 1;
  legende.innerHTML = lignes.map((l) => `<li data-ligne="${l.id}"><span class="pastille" aria-hidden="true"></span>${nomLigne(l.id)} <span class="compte">${comptes[l.id] || 0}</span></li>`).join('');

  const W = svg.viewBox.baseVal.width;
  const H = svg.viewBox.baseVal.height;
  function dimensionner() {
    const dispo = cadre.clientWidth;
    if (!dispo) return;
    const min = (window.innerWidth < 700 ? MIN_PX.etroit : MIN_PX.large) / F;
    const e = Math.max(min, Math.min(dispo / W, 1.5));
    svg.setAttribute('width', Math.round(W * e));
    svg.setAttribute('height', Math.round(H * e));
    cadre.classList.toggle('plan-defile', W * e > dispo + 1);
  }
  dimensionner();
  new ResizeObserver(dimensionner).observe(cadre);
  // plan plus large que l'écran : on l'ouvre sur son centre
  cadre.scrollLeft = (cadre.scrollWidth - cadre.clientWidth) / 2;
  cadre.scrollTop = (cadre.scrollHeight - cadre.clientHeight) / 2;

  const stations = Object.fromEntries([...svg.querySelectorAll('[data-role=station]')].map((g) => [g.dataset.slug, g]));
  for (const [slug, g] of Object.entries(stations)) {
    g.addEventListener('click', () => onSelection(slug));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelection(slug); }
    });
  }

  return {
    selectionner(slug, { defiler = true } = {}) {
      for (const [s, g] of Object.entries(stations)) {
        if (s === slug) g.setAttribute('data-selectionne', 'true');
        else g.removeAttribute('data-selectionne');
        g.setAttribute('aria-pressed', String(s === slug));
      }
      if (slug && defiler && stations[slug]) stations[slug].scrollIntoView({ block: 'center', inline: 'center' });
    },
    focaliser(slug) {
      stations[slug]?.focus({ preventScroll: true });
    },
    // stations retenues par les filtres (null = toutes)
    filtrer(retenus) {
      for (const [s, g] of Object.entries(stations)) g.setAttribute('data-filtre', !retenus || retenus.has(s) ? 'actif' : 'inactif');
      svg.classList.toggle('filtre-en-cours', !!retenus);
    },
    // itinéraire : stations du trajet mises en avant, le reste estompé
    parcours(slugs) {
      const dans = new Set(slugs || []);
      for (const [s, g] of Object.entries(stations)) g.classList.toggle('sur-parcours', dans.has(s));
      svg.classList.toggle('parcours-en-cours', !!slugs);
      if (slugs?.length) stations[slugs[0]].scrollIntoView({ block: 'center', inline: 'center' });
    },
  };
}
