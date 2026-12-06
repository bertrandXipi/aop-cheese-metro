// Panneau latéral (fiche, itinéraire, filtres), recherche et info-bulle. Rendu en HTML simple, sans dépendance.
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const SAISONS = { printemps: [3, 4, 5], été: [6, 7, 8], automne: [9, 10, 11], hiver: [12, 1, 2] };
const AXES = [['fermete', 'Fermeté'], ['lactique', 'Lactique'], ['fruite_noisette', 'Fruité, noisette'], ['affine_animal', 'Affiné, animal'], ['piquant_sale', 'Piquant, salé']];
const ACCORDS = {
  biere: 'Bière', charcuterie: 'Charcuterie', 'cidre-poire': 'Cidre ou poiré', 'confiture-miel': 'Confiture, miel',
  'eau-de-vie-marc': 'Eau-de-vie, marc', 'fruits-frais': 'Fruits frais', 'fruits-secs-noix': 'Fruits secs, noix',
  'pain-de-seigle-complet': 'Pain de seigle', 'pomme-de-terre': 'Pomme de terre', 'vin-blanc-moelleux-liquoreux': 'Blanc moelleux',
  'vin-blanc-sec': 'Blanc sec', 'vin-doux-naturel': 'Vin doux naturel', 'vin-effervescent': 'Effervescent',
  'vin-jaune-oxydatif': 'Vin jaune', 'vin-rouge-charpente': 'Rouge charpenté', 'vin-rouge-leger': 'Rouge léger',
};
const LAITS = ['vache', 'chèvre', 'brebis'];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const sansAccent = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const statut = (v) => (v.statut === 'sourcé' ? '' : `<span class="statut statut-${v.statut === 'interprété' ? 'interprete' : 'nv'}" title="${esc(v.raison || '')}">${esc(v.statut)}</span>`);

export function creerInterface({ aop, reseau, sources, nomLigne, actions }) {
  const parSlug = Object.fromEntries(aop.map((a) => [a.slug, a]));
  const nom = (s) => parSlug[s].nom.valeur;
  const source = Object.fromEntries(sources.map((s) => [s.id, s]));
  const panneau = document.getElementById('panneau');
  const contenu = panneau.querySelector('[data-role=panneau-contenu]');
  let mode = null;
  let retourFocus = null;

  // graphe du réseau : voisins sur la ligne et correspondances
  const voisins = Object.fromEntries(aop.map((a) => [a.slug, []]));
  for (const l of reseau.lignes) l.stations.forEach((s, k) => {
    if (k) { voisins[s].push({ s: l.stations[k - 1], ligne: l.id }); voisins[l.stations[k - 1]].push({ s, ligne: l.id }); }
  });
  for (const c of reseau.correspondances) {
    voisins[c.a].push({ s: c.b, corr: c });
    voisins[c.b].push({ s: c.a, corr: c });
  }

  function ouvrir(m, html) {
    mode = m;
    if (panneau.hidden) retourFocus = document.activeElement;
    contenu.innerHTML = html;
    panneau.hidden = false;
    panneau.scrollTop = 0;
    panneau.dataset.mode = m;
    document.body.classList.add('panneau-ouvert');
  }
  function fermer() {
    if (panneau.hidden) return;
    panneau.hidden = true;
    mode = null;
    document.body.classList.remove('panneau-ouvert');
    actions.parcours(null);
    if (retourFocus && document.contains(retourFocus)) retourFocus.focus({ preventScroll: true });
  }
  panneau.querySelector('[data-action=fermer-panneau]').addEventListener('click', fermer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panneau.hidden && !document.activeElement?.closest('.recherche')) fermer();
  });

  // ---- fiche
  function fiche(slug) {
    const a = parSlug[slug];
    const l = a.ligne.valeur;
    const ligne = reseau.lignes.find((x) => x.id === l).stations;
    const k = ligne.indexOf(slug);
    const corr = reseau.correspondances.filter((c) => c.a === slug || c.b === slug);
    const mois = new Set(a.saison_conseillee.valeur);
    const periodes = a.saison_reglementaire.valeur.periodes || [];
    const sr = periodes.length
      ? periodes.map((p) => `${esc(p.objet)} du ${esc(p.du)} au ${esc(p.au)}${p.portee ? ` <span class="note">(${esc(p.portee)})</span>` : ''}`).join('<br>')
      : 'aucune période imposée';
    const prod = a.producteurs.valeur;
    const html = `
<article data-role="fiche" data-slug="${slug}" aria-labelledby="fiche-titre" data-ligne="${l}">
 <p class="fiche-ligne"><span class="pastille" aria-hidden="true"></span>Ligne ${esc(nomLigne(l))}</p>
 <img class="fiche-fromage" src="pictos/${slug}.svg" width="240" height="200" alt="">
 <h2 id="fiche-titre" class="fiche-titre" tabindex="-1">${esc(a.nom.valeur)}</h2>
 <p class="fiche-voisins">${k > 0 ? `← ${esc(nom(ligne[k - 1]))}` : ''}${k > 0 && k < ligne.length - 1 ? ' · ' : ''}${k < ligne.length - 1 ? `${esc(nom(ligne[k + 1]))} →` : ''}</p>
 <dl class="fiche-faits">
  <div data-champ="lait" data-statut="${a.lait.statut}"><dt>Lait</dt><dd>${a.lait.valeur.map(esc).join(' et ')} ${statut(a.lait)}</dd></div>
  <div data-champ="regions" data-statut="${a.regions.statut}"><dt>Région${a.regions.valeur.length > 1 ? 's' : ''}</dt><dd>${a.regions.valeur.map((r) => esc(r.nom)).join(', ')} ${statut(a.regions)}</dd></div>
  <div data-champ="affinage" data-statut="${a.affinage.statut}"><dt>Affinage</dt><dd>${a.affinage.valeur?.texte ? esc(a.affinage.valeur.texte) : '—'} ${statut(a.affinage)}</dd></div>
  <div data-champ="saison_reglementaire" data-statut="${a.saison_reglementaire.statut}"><dt>Saison imposée</dt><dd>${sr} ${statut(a.saison_reglementaire)}</dd></div>
  <div data-champ="producteurs" data-statut="${a.producteurs.statut}"><dt>Producteurs</dt><dd>${prod?.nombre != null ? `${prod.nombre} recensés${prod.couverture && prod.couverture !== 'complète' ? ` (liste ${esc(prod.couverture)})` : ''}` : 'pas de liste publique'} ${statut(a.producteurs)}</dd></div>
 </dl>
 <section class="fiche-bloc" data-champ="profil_gout" data-statut="${a.profil_gout.statut}">
  <h3>Profil de goût ${statut(a.profil_gout)}</h3>
  <ul class="jauges">${AXES.map(([c, t]) => `<li><span>${t}</span><span class="jauge" role="img" aria-label="${t} : ${a.profil_gout.valeur[c]} sur 4">${[1, 2, 3, 4].map((n) => `<i${n <= a.profil_gout.valeur[c] ? ' class="plein"' : ''}></i>`).join('')}</span></li>`).join('')}</ul>
 </section>
 <section class="fiche-bloc" data-champ="saison_conseillee" data-statut="${a.saison_conseillee.statut}">
  <h3>Meilleure saison ${statut(a.saison_conseillee)}</h3>
  <ol class="mois">${MOIS.map((m, i) => `<li${mois.has(i + 1) ? ' class="oui"' : ''}><span>${m}</span></li>`).join('')}</ol>
 </section>
 <section class="fiche-bloc" data-champ="accords" data-statut="${a.accords.statut}">
  <h3>Accords ${statut(a.accords)}</h3>
  <ul class="puces">${a.accords.valeur.map((x) => `<li>${esc(ACCORDS[x] || x)}</li>`).join('')}</ul>
 </section>
 ${corr.length ? `<section class="fiche-bloc" data-champ="correspondances"><h3>Correspondances</h3><ul class="correspondances">${corr.map((c) => {
    const autre = c.a === slug ? c.b : c.a;
    return `<li><button type="button" class="lien" data-aller="${autre}"><span class="pastille" data-ligne="${parSlug[autre].ligne.valeur}" aria-hidden="true"></span>${esc(nom(autre))}</button><p class="note">Proches par ${c.motif === 'gout' ? 'le goût' : c.motif === 'texture' ? 'la texture' : 'les accords'}. ${esc(c.justification.split(' : ').slice(1).join(' : ').replace(/^[^.]*\. /, ''))}</p></li>`;
  }).join('')}</ul></section>` : ''}
 <div class="fiche-actions">
  <button type="button" class="bouton" data-action="fiche-carte">${actions.vueCourante() === 'carte' ? 'Voir sur le plan' : 'Voir sur la carte'}</button>
  <button type="button" class="bouton" data-action="fiche-parcours">Itinéraire depuis ici</button>
 </div>
 <details class="fiche-sources" data-champ="sources" data-statut="sourcé"><summary>Sources (${a.sources.length})</summary>
  <ul>${a.sources.map((id) => source[id]).filter(Boolean).map((s) => `<li><a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.titre)}</a> <span class="note">${esc(s.editeur)}</span></li>`).join('')}</ul>
 </details>
</article>`;
    ouvrir('fiche', html);
    contenu.querySelector('[data-champ=lait]')?.setAttribute('data-statut', a.lait.statut);
    contenu.querySelectorAll('[data-aller]').forEach((b) => b.addEventListener('click', () => actions.selectionner(b.dataset.aller, { fiche: true })));
    contenu.querySelector('[data-action=fiche-carte]').addEventListener('click', () => actions.basculer());
    contenu.querySelector('[data-action=fiche-parcours]').addEventListener('click', () => itineraire(slug, null));
    contenu.querySelector('#fiche-titre').focus({ preventScroll: true });
  }

  // ---- itinéraire : plus court chemin en nombre de stations, à égalité celui qui change le moins
  function chemin(de, a) {
    const dist = { [de]: [0, 0] };
    const prec = {};
    const file = [[de, null]];
    const fini = new Set();
    while (file.length) {
      file.sort((x, y) => dist[x[0]][0] - dist[y[0]][0] || dist[x[0]][1] - dist[y[0]][1]);
      const [s] = file.shift();
      if (fini.has(s)) continue;
      fini.add(s);
      if (s === a) break;
      for (const v of voisins[s]) {
        const d = [dist[s][0] + 1, dist[s][1] + (v.corr ? 1 : 0)];
        const o = dist[v.s];
        if (!o || d[0] < o[0] || (d[0] === o[0] && d[1] < o[1])) { dist[v.s] = d; prec[v.s] = { s, v }; file.push([v.s]); }
      }
    }
    if (!(a in dist)) return null;
    const etapes = [];
    for (let s = a; s !== de; s = prec[s].s) etapes.unshift({ s, via: prec[s].v });
    etapes.unshift({ s: de, via: null });
    return etapes;
  }

  function itineraire(depart = null, arrivee = null) {
    const options = (sel) => `<option value="">Choisir…</option>${[...aop].sort((x, y) => x.nom.valeur.localeCompare(y.nom.valeur, 'fr')).map((x) => `<option value="${x.slug}"${x.slug === sel ? ' selected' : ''}>${esc(x.nom.valeur)}</option>`).join('')}`;
    ouvrir('parcours', `
<h2 class="panneau-titre" tabindex="-1">D'un fromage à l'autre</h2>
<p class="note">Le trajet suit les lignes (même famille) et passe par les correspondances (fromages proches).</p>
<div class="champs-parcours">
 <label>Départ<select data-role="parcours-depart">${options(depart)}</select></label>
 <button type="button" class="bouton inverser" data-action="parcours-inverser" aria-label="Inverser départ et arrivée">⇅</button>
 <label>Arrivée<select data-role="parcours-arrivee">${options(arrivee)}</select></label>
</div>
<div data-role="parcours" aria-live="polite"></div>`);
    const d = contenu.querySelector('[data-role=parcours-depart]');
    const r = contenu.querySelector('[data-role=parcours-arrivee]');
    const sortie = contenu.querySelector('[data-role=parcours]');
    const calculer = () => {
      if (!d.value || !r.value) { sortie.innerHTML = ''; actions.parcours(null); return; }
      const et = chemin(d.value, r.value);
      if (!et) { sortie.innerHTML = '<p>Aucun trajet.</p>'; return; }
      const chg = et.filter((e) => e.via?.corr).length;
      sortie.innerHTML = `<p class="resume">${et.length - 1} station${et.length > 2 ? 's' : ''}, ${chg} correspondance${chg > 1 ? 's' : ''}</p><ol class="etapes">${et.map((e) => {
        const a = parSlug[e.s];
        const changement = e.via?.corr ? `<p class="changement">Correspondance : ${esc(e.via.corr.justification.split(' : ').slice(1).join(' : ').replace(/^[^.]*\. /, ''))}</p>` : '';
        return `<li data-role="parcours-etape" data-slug="${e.s}" data-ligne="${a.ligne.valeur}">${changement}<button type="button" class="lien" data-aller="${e.s}"><span class="pastille" aria-hidden="true"></span>${esc(a.nom.valeur)}</button> <span class="note">${esc(nomLigne(a.ligne.valeur))}</span></li>`;
      }).join('')}</ol>`;
      sortie.querySelectorAll('[data-aller]').forEach((b) => b.addEventListener('click', () => actions.selectionner(b.dataset.aller, { fiche: true })));
      actions.parcours(et.map((e) => e.s));
    };
    d.addEventListener('change', calculer);
    r.addEventListener('change', calculer);
    contenu.querySelector('[data-action=parcours-inverser]').addEventListener('click', () => { [d.value, r.value] = [r.value, d.value]; calculer(); });
    calculer();
    (depart ? r : d).focus();
  }

  // ---- filtres : OU dans un type, ET entre types
  const filtres = { saison: new Set(), lait: new Set(), region: new Set() };
  const regions = [...new Map(aop.flatMap((a) => a.regions.valeur.map((r) => [r.code_insee, r.nom]))).entries()].sort((x, y) => x[1].localeCompare(y[1], 'fr'));
  function retenus() {
    return new Set(aop.filter((a) => {
      if (filtres.saison.size && ![...filtres.saison].some((s) => SAISONS[s].some((m) => a.saison_conseillee.valeur.includes(m)))) return false;
      if (filtres.lait.size && !a.lait.valeur.some((l) => filtres.lait.has(l))) return false;
      if (filtres.region.size && !a.regions.valeur.some((r) => filtres.region.has(r.code_insee))) return false;
      return true;
    }).map((a) => a.slug));
  }
  function appliquerFiltres() {
    const r = retenus();
    actions.filtrer(r);
    const n = filtres.saison.size + filtres.lait.size + filtres.region.size;
    const pastille = document.querySelector('[data-role=compte-filtres]');
    pastille.hidden = !n;
    pastille.textContent = n;
    const compte = contenu.querySelector('[data-role=compte-retenus]');
    if (compte) compte.textContent = `${r.size} fromage${r.size > 1 ? 's' : ''} sur ${aop.length}`;
  }
  function panneauFiltres() {
    const groupe = (type, titre, valeurs) => `<fieldset class="filtres-groupe"><legend>${titre}</legend><div class="puces">${valeurs.map(([v, t]) => `<button type="button" class="puce" data-role="filtre" data-filtre-type="${type}" data-valeur="${esc(v)}" aria-pressed="${filtres[type].has(v)}">${esc(t)}</button>`).join('')}</div></fieldset>`;
    ouvrir('filtres', `
<h2 class="panneau-titre" tabindex="-1">Filtrer les stations</h2>
<p class="resume" data-role="compte-retenus"></p>
${groupe('saison', 'Meilleure saison', Object.keys(SAISONS).map((s) => [s, s[0].toUpperCase() + s.slice(1)]))}
${groupe('lait', 'Lait', LAITS.map((l) => [l, l[0].toUpperCase() + l.slice(1)]))}
${groupe('region', 'Région', regions)}
<button type="button" class="bouton" data-action="filtres-reinitialiser">Tout afficher</button>`);
    contenu.querySelectorAll('[data-role=filtre]').forEach((b) => b.addEventListener('click', () => {
      const set = filtres[b.dataset.filtreType];
      if (set.has(b.dataset.valeur)) set.delete(b.dataset.valeur); else set.add(b.dataset.valeur);
      b.setAttribute('aria-pressed', String(set.has(b.dataset.valeur)));
      appliquerFiltres();
    }));
    contenu.querySelector('[data-action=filtres-reinitialiser]').addEventListener('click', () => {
      Object.values(filtres).forEach((s) => s.clear());
      contenu.querySelectorAll('[data-role=filtre]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      appliquerFiltres();
    });
    appliquerFiltres();
    contenu.querySelector('.panneau-titre').focus({ preventScroll: true });
  }

  document.querySelector('[data-action=ouvrir-parcours]').addEventListener('click', () => itineraire(actions.selection(), null));
  document.querySelector('[data-action=ouvrir-filtres]').addEventListener('click', panneauFiltres);

  // ---- recherche
  const champ = document.querySelector('[data-role=recherche]');
  const liste = document.getElementById('resultats-recherche');
  let actif = -1;
  function majResultats() {
    const q = sansAccent(champ.value.trim());
    const res = q ? aop.filter((a) => sansAccent(a.nom.valeur).includes(q)).slice(0, 8) : [];
    liste.innerHTML = res.map((a, i) => `<li role="option" id="res-${i}" data-role="resultat" data-slug="${a.slug}" data-ligne="${a.ligne.valeur}" tabindex="-1"><span class="pastille" aria-hidden="true"></span>${esc(a.nom.valeur)} <span class="note">${esc(nomLigne(a.ligne.valeur))}</span></li>`).join('')
      || (q ? '<li class="vide" role="option" aria-disabled="true">Aucun fromage</li>' : '');
    liste.hidden = !q;
    champ.setAttribute('aria-expanded', String(!!q));
    actif = -1;
  }
  function choisir(slug) {
    champ.value = '';
    majResultats();
    actions.selectionner(slug, { fiche: true });
  }
  champ.addEventListener('input', majResultats);
  champ.addEventListener('keydown', (e) => {
    const items = [...liste.querySelectorAll('[data-role=resultat]')];
    if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); actif = 0; items[0].focus(); }
    else if (e.key === 'Enter' && items.length) { e.preventDefault(); choisir(items[0].dataset.slug); }
    else if (e.key === 'Escape') { champ.value = ''; majResultats(); }
  });
  liste.addEventListener('keydown', (e) => {
    const items = [...liste.querySelectorAll('[data-role=resultat]')];
    if (e.key === 'ArrowDown') { e.preventDefault(); actif = Math.min(items.length - 1, actif + 1); items[actif].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); actif -= 1; if (actif < 0) champ.focus(); else items[actif].focus(); }
    else if (e.key === 'Enter') { e.preventDefault(); choisir(document.activeElement.dataset.slug); }
    else if (e.key === 'Escape') { champ.value = ''; majResultats(); champ.focus(); }
  });
  liste.addEventListener('click', (e) => { const li = e.target.closest('[data-role=resultat]'); if (li) choisir(li.dataset.slug); });
  champ.addEventListener('blur', () => setTimeout(() => { if (!liste.contains(document.activeElement)) { liste.hidden = true; champ.setAttribute('aria-expanded', 'false'); } }, 150));

  // ---- info-bulle au survol et au focus des stations
  const bulle = document.querySelector('[data-role=info-bulle]');
  function montrer(cible) {
    const g = cible.closest('[data-role=station],[data-role=aop-geo]');
    if (!g) return;
    const a = parSlug[g.dataset.slug];
    bulle.innerHTML = `<img src="pictos/${a.slug}.svg" width="72" height="60" alt=""><strong>${esc(a.nom.valeur)}</strong><span>${esc(nomLigne(a.ligne.valeur))} · lait de ${a.lait.valeur.map(esc).join(' et ')}</span>`;
    const r = (g.querySelector('[data-role=station-repere], .repere') || g).getBoundingClientRect();
    bulle.hidden = false;
    const w = bulle.offsetWidth;
    bulle.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    bulle.style.top = `${Math.max(8, r.top - bulle.offsetHeight - 10)}px`;
  }
  const cacher = () => { bulle.hidden = true; };
  for (const ev of ['pointerover', 'focusin']) document.addEventListener(ev, (e) => { if (e.pointerType === 'touch') return; if (e.target.closest?.('[data-role=station],[data-role=aop-geo]')) montrer(e.target); });
  for (const ev of ['pointerout', 'focusout']) document.addEventListener(ev, (e) => { if (e.target.closest?.('[data-role=station],[data-role=aop-geo]')) cacher(); });
  window.addEventListener('scroll', cacher, true);

  return {
    fiche,
    mode: () => mode,
    fermer,
    rafraichir() { actions.filtrer(retenus()); },
  };
}
