// Orchestration de l'app : données, vue courante (plan ou carte), sélection conservée entre les vues,
// liens profonds ?vue=plan|carte&aop=<slug>, fiche, itinéraire, filtres et recherche (js/interface.js).
import { creerInterface } from './interface.js';

const NOMS_LIGNES = {
  chevre: 'Chèvre', 'pressee-non-cuite': 'Pressée non cuite', persillee: 'Persillée', 'croute-lavee': 'Croûte lavée',
  'croute-fleurie': 'Croûte fleurie', 'pressee-cuite': 'Pressée cuite', frais: 'Frais',
};
const nomLigne = (id) => NOMS_LIGNES[id] || id;

const etat = { vue: 'plan', selection: null, aop: [], reseau: null, vues: {}, retenus: null, parcours: null, ui: null };
const libelle = document.querySelector('[data-libelle-vue]');
const bascule = document.querySelector('[data-action=basculer-vue]');
const credits = document.querySelector('[data-role=credits-carte]');

function lireUrl() {
  const p = new URLSearchParams(location.search);
  etat.vue = p.get('vue') === 'carte' ? 'carte' : 'plan';
  const s = p.get('aop');
  etat.selection = etat.aop.some((a) => a.slug === s) ? s : null;
}

function ecrireUrl() {
  const p = new URLSearchParams();
  p.set('vue', etat.vue);
  if (etat.selection) p.set('aop', etat.selection);
  try { history.replaceState(null, '', `${location.pathname}?${p}`); } catch { /* cadre sans historique */ }
}

async function vue(nom) {
  if (!etat.vues[nom]) {
    const conteneur = document.getElementById(`vue-${nom}`);
    const quandChoisi = (slug) => selectionner(slug, { fiche: true });
    if (nom === 'carte') {
      const { rendreCarte } = await import('./carte.js');
      etat.vues.carte = await rendreCarte(conteneur, { aop: etat.aop, nomLigne, onSelection: quandChoisi });
    } else {
      const { rendrePlan } = await import('../plan/plan.js');
      etat.vues.plan = await rendrePlan(conteneur, { lignes: etat.reseau.lignes, nomLigne, onSelection: quandChoisi });
    }
  }
  return etat.vues[nom];
}

// applique l'état courant (sélection, filtres, itinéraire) à une vue
function appliquer(v, { defiler = true } = {}) {
  v.filtrer(etat.retenus);
  v.parcours(etat.parcours);
  v.selectionner(etat.selection, { defiler });
}

function selectionner(slug, { fiche = false } = {}) {
  etat.selection = slug;
  etat.vues[etat.vue]?.selectionner(slug);
  if (fiche && slug) etat.ui.fiche(slug);
  ecrireUrl();
}

async function afficher(nom, { focus = false } = {}) {
  etat.vue = nom;
  const v = await vue(nom);
  for (const s of document.querySelectorAll('.vue')) s.hidden = s.dataset.vue !== nom;
  credits.hidden = nom !== 'carte';
  const court = window.matchMedia('(max-width: 760px)').matches;
  libelle.textContent = nom === 'carte' ? (court ? 'Plan' : 'Voir le plan du métro') : (court ? 'Carte' : 'Voir la carte de France');
  bascule.setAttribute('aria-label', nom === 'carte' ? 'Voir le plan du métro' : 'Voir la carte de France');
  appliquer(v);
  if (focus && etat.selection) v.focaliser(etat.selection);
  if (etat.ui?.mode() === 'fiche' && etat.selection) etat.ui.fiche(etat.selection);
  ecrireUrl();
}

async function demarrer() {
  const [donnees, reseau, sources] = await Promise.all(['data/aop.json', 'data/reseau.json', 'data/sources.json'].map((u) => fetch(u).then((r) => r.json())));
  etat.aop = donnees.aop;
  etat.reseau = reseau;
  lireUrl();
  etat.ui = creerInterface({
    aop: etat.aop, reseau, sources, nomLigne,
    actions: {
      selectionner,
      selection: () => etat.selection,
      vueCourante: () => etat.vue,
      basculer: () => afficher(etat.vue === 'plan' ? 'carte' : 'plan', { focus: true }),
      filtrer(retenus) { etat.retenus = retenus.size === etat.aop.length ? null : retenus; etat.vues[etat.vue]?.filtrer(etat.retenus); },
      parcours(slugs) { etat.parcours = slugs; etat.vues[etat.vue]?.parcours(slugs); },
    },
  });
  bascule.addEventListener('click', () => afficher(etat.vue === 'plan' ? 'carte' : 'plan', { focus: true }));
  await afficher(etat.vue);
  if (etat.selection) etat.ui.fiche(etat.selection);
}

demarrer();
