// Données et dessins partagés par les dix maquettes d'accueil (une par piste d'identité)
export const APP = '../../app/';
export const C = { chevre: '#5c8c2e', 'pressee-non-cuite': '#c77a0a', persillee: '#2f6db5', 'croute-lavee': '#c4462c', 'croute-fleurie': '#8e6bb8', 'pressee-cuite': '#8f6214', frais: '#2b8a8c' };
export const N = { chevre: 'Chèvre', 'pressee-non-cuite': 'Pressée non cuite', persillee: 'Persillée', 'croute-lavee': 'Croûte lavée', 'croute-fleurie': 'Croûte fleurie', 'pressee-cuite': 'Pressée cuite', frais: 'Frais' };
export const AXES = [['fermete', 'Fermeté'], ['lactique', 'Lactique'], ['fruite_noisette', 'Fruité, noisette'], ['affine_animal', 'Affiné, animal'], ['piquant_sale', 'Piquant, salé']];
export const LAIT = { vache: 'vache', chevre: 'chèvre', brebis: 'brebis' };
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const f = (v) => v.toFixed(1);

const [donnees, reseau] = await Promise.all([`${APP}data/aop.json`, `${APP}data/reseau.json`].map((u) => fetch(u).then((r) => r.json())));
export { reseau };
export const aop = Object.fromEntries(donnees.aop.map((a) => [a.slug, a]));
export const ordre = reseau.lignes.flatMap((l) => l.stations);
export const ligneDe = (s) => aop[s].ligne.valeur;
export const nom = (s) => aop[s].nom.valeur;
export const val = (s, k) => aop[s].profil_gout.valeur[k] ?? 0;
export const intens = (s) => val(s, 'affine_animal') + val(s, 'piquant_sale');
export const lait = (s) => aop[s].lait.valeur.map((x) => LAIT[x] || x).join(', ');
export const affinage = (s) => aop[s].affinage.valeur?.duree_min_jours;
export const picto = (s) => `${APP}pictos/${s}.svg`;
export const ligne = (id) => reseau.lignes.find((l) => l.id === id);
export const correspondances = (s) => reseau.correspondances.filter((k) => k.a === s || k.b === s).map((k) => (k.a === s ? k.b : k.a));

// plus court trajet en nombre de stations (lignes + correspondances)
export function trajet(de, a) {
  const voisins = {};
  const lier = (x, y) => { (voisins[x] ||= []).push(y); (voisins[y] ||= []).push(x); };
  for (const l of reseau.lignes) l.stations.forEach((s, i) => i && lier(l.stations[i - 1], s));
  for (const k of reseau.correspondances) lier(k.a, k.b);
  const prec = { [de]: null }, file = [de];
  while (file.length) { const x = file.shift(); if (x === a) break; for (const y of voisins[x] || []) if (!(y in prec)) { prec[y] = x; file.push(y); } }
  const chemin = []; for (let x = a; x != null; x = prec[x]) chemin.unshift(x);
  const changements = chemin.slice(1).filter((s, i) => ligneDe(s) !== ligneDe(chemin[i])).length;
  return { chemin, changements };
}

// plan SVG du projet, chargé en ligne et redimensionnable
export async function plan(fichier, conteneur, regles = []) {
  conteneur.innerHTML = await fetch(`${APP}plan/${fichier}`).then((r) => r.text());
  const sv = conteneur.querySelector('svg');
  sv.removeAttribute('width'); sv.removeAttribute('height');
  if (regles.length) { const st = document.createElementNS('http://www.w3.org/2000/svg', 'style'); st.textContent = regles.join(''); sv.prepend(st); }
  return sv;
}

// étiquette ronde de boîte à fromage
export function etiquette(slug, { encre = '#1d1a16', papier = '#fbf4e2' } = {}) {
  const a = aop[slug], c = C[ligneDe(slug)], id = `e-${slug}-${Math.random().toString(36).slice(2, 7)}`;
  return `<svg viewBox="0 0 200 200" role="img" aria-label="Étiquette ${esc(a.nom.valeur)}">
   <defs><path id="${id}" d="M30 100a70 70 0 1 1 140 0"/><path id="${id}b" d="M26 102a74 74 0 0 0 148 0"/></defs>
   <circle cx="100" cy="100" r="96" fill="${c}"/><circle cx="100" cy="100" r="88" fill="${papier}" stroke="${encre}" stroke-width="1.5"/>
   <circle cx="100" cy="100" r="58" fill="none" stroke="${c}" stroke-width="1.5" stroke-dasharray="2 3"/>
   <text font-family="Overpass" font-weight="800" font-size="${a.nom.valeur.length > 18 ? 12 : 15}" letter-spacing="1.5" fill="${encre}"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${esc(a.nom.valeur.toUpperCase())}</textPath></text>
   <text font-family="Overpass" font-weight="800" font-size="9.5" letter-spacing="1.6" fill="${c}"><textPath href="#${id}b" startOffset="50%" text-anchor="middle">LAIT DE ${esc(lait(slug).toUpperCase())} · AOP</textPath></text>
   <image href="${picto(slug)}" x="60" y="56" width="80" height="67"/>
   <text x="100" y="140" text-anchor="middle" font-family="Overpass" font-weight="800" font-size="11" letter-spacing="1" fill="${encre}">N° ${ordre.indexOf(slug) + 1} / 47</text></svg>`;
}

// tampon de passeport, à l'encre de la ligne
export function tampon(slug, rot = 0) {
  const a = aop[slug], c = C[ligneDe(slug)], id = `t-${slug}-${Math.random().toString(36).slice(2, 7)}`, j = affinage(slug);
  return `<svg viewBox="0 0 200 200" role="img" aria-label="Tampon ${esc(a.nom.valeur)}"><g transform="rotate(${rot} 100 100)" fill="none" stroke="${c}" opacity=".88">
   <defs><path id="${id}" d="M28 100a72 72 0 1 1 144 0"/><path id="${id}b" d="M24 100a76 76 0 0 0 152 0"/></defs>
   <circle cx="100" cy="100" r="90" stroke-width="4"/><circle cx="100" cy="100" r="82" stroke-width="1.5"/><circle cx="100" cy="100" r="50" stroke-width="1.5"/>
   <text fill="${c}" stroke="none" font-family="Overpass" font-weight="800" font-size="${a.nom.valeur.length > 18 ? 11 : 14}" letter-spacing="1.5"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${esc(a.nom.valeur.toUpperCase())}</textPath></text>
   <text fill="${c}" stroke="none" font-family="Overpass" font-weight="800" font-size="10" letter-spacing="2"><textPath href="#${id}b" startOffset="50%" text-anchor="middle">LIGNE ${esc(N[ligneDe(slug)].toUpperCase())}</textPath></text>
   <text x="100" y="92" fill="${c}" stroke="none" text-anchor="middle" font-family="Overpass" font-weight="800" font-size="12">${esc(lait(slug).toUpperCase())}</text>
   <text x="100" y="112" fill="${c}" stroke="none" text-anchor="middle" font-family="Overpass" font-weight="800" font-size="${j ? 15 : 12}">${j ? `${j} J MINI` : 'AOP'}</text>
   <text x="100" y="128" fill="${c}" stroke="none" text-anchor="middle" font-family="Overpass" font-weight="600" font-size="8" letter-spacing="1">AFFINAGE</text></g></svg>`;
}

// carte à jouer : famille, rang dans la ligne, dessin, 5 notes de goût sur 4
export function carte(slug, { surligne = null } = {}) {
  const a = aop[slug], id = ligneDe(slug), c = C[id], l = ligne(id), rang = l.stations.indexOf(slug) + 1;
  let s = `<svg viewBox="0 0 250 350" role="img" aria-label="Carte ${esc(a.nom.valeur)}"><rect x="1" y="1" width="248" height="348" rx="16" fill="#fbf7ee" stroke="#1d1a16" stroke-width="2"/>`;
  s += `<rect x="10" y="10" width="230" height="44" rx="9" fill="${c}"/><text x="22" y="30" fill="#fff" font-family="Overpass" font-weight="800" font-size="10" letter-spacing="1.5">FAMILLE</text><text x="22" y="46" fill="#fff" font-family="Overpass" font-weight="800" font-size="15">${esc(N[id])}</text><text x="228" y="42" text-anchor="end" fill="#fff" font-family="Overpass" font-weight="800" font-size="18">${rang}/${l.stations.length}</text>`;
  s += `<rect x="10" y="62" width="230" height="122" rx="8" fill="${c}" opacity=".12"/><image href="${picto(slug)}" x="55" y="66" width="140" height="116"/>`;
  s += `<text x="125" y="210" text-anchor="middle" font-family="Overpass" font-weight="800" font-size="${a.nom.valeur.length > 18 ? 15 : 19}" fill="#1d1a16">${esc(a.nom.valeur)}</text>`;
  AXES.forEach(([k, t], i) => {
    const y = 234 + i * 21, v = val(slug, k);
    if (k === surligne) s += `<rect x="10" y="${y - 4}" width="230" height="19" rx="5" fill="${c}" opacity=".15"/>`;
    s += `<text x="18" y="${y + 9}" font-family="Overpass" font-weight="${k === surligne ? 800 : 600}" font-size="11" fill="#1d1a16">${t}</text>${[0, 1, 2, 3].map((n) => `<rect x="${150 + n * 21}" y="${y}" width="17" height="11" rx="3" fill="${n < v ? c : '#e6dccb'}"/>`).join('')}`;
  });
  return s + '</svg>';
}

// bandeau de ligne : dessins au-dessus des stations, noms coupés en deux lignes si longs
const coupe = (t) => { if (t.length < 14) return [t]; const m = t.split(' '); let best = [t], ecart = 1e9; for (let i = 1; i < m.length; i++) { const a = m.slice(0, i).join(' '), b = m.slice(i).join(' '), e = Math.abs(a.length - b.length); if (e < ecart) { ecart = e; best = [a, b]; } } return best; };
export function bandeau(id, { actif = null, encre = '#1d1a16' } = {}) {
  const l = ligne(id), c = C[id], n = l.stations.length, W = Math.max(1000, n * 110), pas = (W - 160) / Math.max(1, n - 1);
  const corr = new Set(reseau.correspondances.flatMap((k) => [k.a, k.b]));
  let s = `<svg viewBox="0 0 ${W} 200" role="img" aria-label="Bandeau de la ligne ${N[id]}"><line x1="80" y1="120" x2="${80 + pas * (n - 1)}" y2="120" stroke="${c}" stroke-width="10" stroke-linecap="round"/>`;
  l.stations.forEach((st, k) => {
    const x = 80 + k * pas, on = st === actif;
    s += `<g data-slug="${st}" style="cursor:pointer"><rect x="${x - pas / 2}" y="20" width="${pas}" height="175" fill="transparent"/><image href="${picto(st)}" x="${x - 36}" y="${on ? 30 : 40}" width="72" height="60"/><circle cx="${x}" cy="120" r="${on ? 13 : 9}" fill="${on ? c : '#fff'}" stroke="${corr.has(st) ? encre : c}" stroke-width="4"/><text x="${x}" y="150" text-anchor="middle" font-family="Overpass" font-weight="${on ? 800 : 600}" font-size="12" fill="${encre}">${coupe(nom(st)).map((t, i) => `<tspan x="${x}" dy="${i ? 14 : 0}">${esc(t)}</tspan>`).join('')}</text></g>`;
  });
  return s + '</svg>';
}

// plan rond : secteur = famille, anneau = intensité ; « jusque » estompe les stations plus corsées
export function meule({ noms = true, jusque = 9, taille = 8.5 } = {}) {
  const W = 640, cx = W / 2, cy = W / 2, R0 = 58, pas = 30;
  let a0 = -Math.PI / 2, s = `<svg viewBox="0 0 ${W} ${W}" role="img" aria-label="Plan rond des 47 fromages, du plus doux au centre au plus corsé sur le bord">`;
  s += `<circle cx="${cx}" cy="${cy}" r="306" fill="#d9a441"/><circle cx="${cx}" cy="${cy}" r="292" fill="#fbecc4"/>`;
  if (jusque < 9) s += `<circle cx="${cx}" cy="${cy}" r="${R0 + 12 + jusque * pas + 14}" fill="#fff6dc"/>`;
  for (let k = 1; k <= 8; k++) s += `<circle cx="${cx}" cy="${cy}" r="${R0 + k * pas}" fill="none" stroke="#e3cf9f" stroke-width="1" ${k % 2 ? 'stroke-dasharray="3 4"' : ''}/>`;
  const pos = {};
  for (const l of reseau.lignes) {
    const span = (2 * Math.PI * l.stations.length) / 47, c = C[l.id];
    const tri = [...l.stations].sort((x, y) => intens(x) - intens(y));
    s += `<line x1="${cx}" y1="${cy}" x2="${f(cx + 292 * Math.cos(a0))}" y2="${f(cy + 292 * Math.sin(a0))}" stroke="#e3cf9f" stroke-width="1.5"/>`;
    const pts = tri.map((st, k) => { const a = a0 + span * (k + .5) / tri.length, r = R0 + 12 + intens(st) * pas; return pos[st] = [cx + r * Math.cos(a), cy + r * Math.sin(a), a]; });
    s += `<path d="M${cx} ${cy}L${pts.map((p) => f(p[0]) + ' ' + f(p[1])).join('L')}" fill="none" stroke="${c}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>`;
    const am = a0 + span / 2, lx = cx + 278 * Math.cos(am), ly = cy + 278 * Math.sin(am);
    if (noms) s += `<text x="${f(lx)}" y="${f(ly)}" text-anchor="middle" dominant-baseline="middle" font-family="Overpass" font-weight="800" font-size="11" letter-spacing="1" fill="${c}" transform="rotate(${f(am * 180 / Math.PI + 90 + (Math.sin(am) > 0 ? 180 : 0))} ${f(lx)} ${f(ly)})">${esc(N[l.id].toUpperCase())}</text>`;
    a0 += span;
  }
  for (const [st, [x, y, a]] of Object.entries(pos)) {
    const loin = intens(st) > jusque;
    s += `<g data-slug="${st}" opacity="${loin ? .22 : 1}"><circle cx="${f(x)}" cy="${f(y)}" r="5" fill="#fff" stroke="#1d1a16" stroke-width="2"/>`;
    if (noms) { const d = Math.cos(a) >= 0, deg = a * 180 / Math.PI + (d ? 0 : 180); s += `<text x="${f(x)}" y="${f(y)}" dx="${d ? 8 : -8}" dominant-baseline="middle" text-anchor="${d ? 'start' : 'end'}" font-family="Overpass" font-weight="600" font-size="${taille}" fill="#1d1a16" transform="rotate(${f(deg)} ${f(x)} ${f(y)})">${esc(nom(st))}</text>`; }
    s += '</g>';
  }
  s += `<circle cx="${cx}" cy="${cy}" r="30" fill="#1d1a16"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" font-family="Overpass" font-weight="800" font-size="12" fill="#fbecc4">DOUX</text>`;
  return s + '</svg>';
}

// affiches de voyage en aplats : un paysage par ligne
const PAYSAGES = {
  'pressee-cuite': { titre: 'ALPAGES', ciel: ['#f3d9a4', '#f6e4bd'], p: 'beaufort', d: `<polygon points="0,250 70,120 130,220 185,105 260,215 300,170 300,320 0,320" fill="#5b7fa6"/><polygon points="70,120 88,154 58,150" fill="#fff"/><polygon points="185,105 207,145 168,140" fill="#fff"/><path d="M0 262 Q80 232 160 258 T300 248 V320 H0Z" fill="#7aa64a"/><path d="M0 290 Q120 266 300 288 V320 H0Z" fill="#4f7f2f"/><g><rect x="210" y="262" width="34" height="20" fill="#8f6214"/><polygon points="204,264 227,246 250,264" fill="#5e3a19"/></g>` },
  persillee: { titre: 'CAUSSES', ciel: ['#a9c9dc', '#c8dce6'], p: 'roquefort', d: `<polygon points="0,168 120,160 150,172 300,166 300,320 0,320" fill="#b9a37a"/><polygon points="0,168 120,160 150,172 300,166 300,184 0,186" fill="#9c8660"/><g stroke="#8a7350" stroke-width="2">${[20, 55, 95, 140, 190, 235, 275].map((x) => `<line x1="${x}" y1="186" x2="${x + 6}" y2="262"/>`).join('')}</g><path d="M0 262 Q150 236 300 266 V320 H0Z" fill="#6f8a55"/><path d="M40 262 a22 26 0 0 1 44 0z" fill="#3b2a1a"/>` },
  chevre: { titre: 'VAL DE LOIRE', ciel: ['#f2c9a9', '#f7dcc4'], p: 'crottin-de-chavignol', d: `<path d="M0 220 Q90 196 180 214 T300 206 V320 H0Z" fill="#a9b86a"/><g fill="#55703a">${[30, 52, 250, 272].map((x) => `<ellipse cx="${x}" cy="196" rx="7" ry="24"/>`).join('')}</g><g fill="#e9dcc3"><rect x="120" y="178" width="70" height="30"/><rect x="112" y="160" width="14" height="48"/><rect x="184" y="160" width="14" height="48"/><polygon points="112,160 119,142 126,160" fill="#4a5a73"/><polygon points="184,160 191,142 198,160" fill="#4a5a73"/><polygon points="120,178 155,160 190,178" fill="#4a5a73"/></g><path d="M0 252 Q150 230 300 256 L300 276 Q150 252 0 274Z" fill="#7fb0c9"/><path d="M0 280 Q150 262 300 284 V320 H0Z" fill="#6f8f3f"/>` },
  'pressee-non-cuite': { titre: 'VOLCANS', ciel: ['#cfd9b8', '#e1e7cc'], p: 'saint-nectaire', d: `<path d="M-20 260 Q40 150 100 240 Q150 130 210 236 Q260 170 320 250 V320 H-20Z" fill="#6b7f4a"/><path d="M88 182 q12 -12 24 0" fill="none" stroke="#4d5c35" stroke-width="3"/><path d="M198 172 q12 -12 24 0" fill="none" stroke="#4d5c35" stroke-width="3"/><path d="M0 270 Q150 240 300 268 V320 H0Z" fill="#8aa35a"/><path d="M0 296 Q150 278 300 298 V320 H0Z" fill="#5d7a35"/>` },
  'croute-lavee': { titre: 'VALLÉES', ciel: ['#c9d3dc', '#dde3e8'], p: 'munster', d: `<path d="M0 230 Q60 170 130 222 Q200 160 300 224 V320 H0Z" fill="#53704f"/><g fill="#3e5a3b">${[20, 40, 60, 230, 250, 270].map((x) => `<polygon points="${x},226 ${x + 8},196 ${x + 16},226"/>`).join('')}</g><path d="M0 262 Q150 238 300 262 V320 H0Z" fill="#8db060"/><g><rect x="150" y="238" width="60" height="30" fill="#b5523b"/><polygon points="144,240 180,214 216,240" fill="#5b3a2a"/><rect x="172" y="250" width="12" height="18" fill="#3b2a1a"/></g>` },
  'croute-fleurie': { titre: 'BOCAGE', ciel: ['#e3d6ea', '#eee6f2'], p: 'camembert-de-normandie', d: `<path d="M0 200 H300 V320 H0Z" fill="#9fbf6a"/><g fill="none" stroke="#4f7a35" stroke-width="7" stroke-linecap="round"><path d="M0 214 H300"/><path d="M0 246 Q150 236 300 250"/><path d="M90 200 L70 320"/><path d="M210 200 L236 320"/></g><path d="M0 282 Q150 268 300 286 V320 H0Z" fill="#6f9a45"/><g><rect x="244" y="182" width="6" height="34" fill="#6b4a2a"/><circle cx="247" cy="176" r="20" fill="#5e8a3c"/>${[[238, 170], [256, 178], [244, 186]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#c4462c"/>`).join('')}</g>` },
  frais: { titre: 'MAQUIS', ciel: ['#f2d3a2', '#f7e2bf'], p: 'brocciu', d: `<path d="M0 200 H300 V320 H0Z" fill="#3f8aa6"/><path d="M0 214 H300" stroke="#9fd0df" stroke-width="2" stroke-dasharray="10 14"/><path d="M120 320 Q150 220 220 200 Q270 190 300 210 V320Z" fill="#a08356"/><path d="M150 320 Q180 250 240 236 Q280 230 300 240 V320Z" fill="#5e7a3e"/><g fill="#4a6532">${[190, 214, 238, 262, 284].map((x) => `<circle cx="${x}" cy="${248 - (x - 180) / 6}" r="9"/>`).join('')}</g>` },
};
export const titreAffiche = (id) => PAYSAGES[id].titre;
export function affiche(id) {
  const l = ligne(id), c = C[id], P = PAYSAGES[id], n = l.stations.length, pas = 264 / Math.max(1, n - 1), t = P.titre;
  let s = `<svg viewBox="0 0 300 420" role="img" aria-label="Affiche ${esc(t)}, ligne ${esc(N[id])}"><rect width="300" height="420" fill="${P.ciel[0]}"/><rect y="70" width="300" height="80" fill="${P.ciel[1]}"/><circle cx="222" cy="98" r="26" fill="#fff4cf"/>`;
  s += P.d + `<image href="${picto(P.p)}" x="${id === 'persillee' || id === 'chevre' ? 160 : 26}" y="226" width="116" height="96"/>`;
  s += `<rect y="318" width="300" height="102" fill="#1d1a16"/><text x="18" y="52" fill="#1d1a16" font-family="Overpass" font-weight="800" font-size="${t.length > 9 ? 31 : 40}" letter-spacing="-1">${esc(t)}</text>`;
  s += `<text x="18" y="344" fill="#fbf7ee" font-family="Overpass" font-weight="800" font-size="11" letter-spacing="2">LIGNE ${esc(N[id].toUpperCase())} · ${n} STATION${n > 1 ? 'S' : ''}</text>`;
  s += `<line x1="18" y1="372" x2="${18 + pas * (n - 1)}" y2="372" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`;
  l.stations.forEach((st, k) => { s += `<circle cx="${18 + k * pas}" cy="372" r="4.5" fill="#fff" stroke="${c}" stroke-width="2.5"/>`; });
  s += `<text x="18" y="400" fill="#fbf7ee" opacity=".75" font-family="Overpass" font-weight="600" font-size="9.5">${esc(l.stations.map(nom).reduce((t2, x) => (t2.length + x.length < 42 ? (t2 ? t2 + ' · ' : '') + x : t2), ''))}${n > 3 || l.stations.map(nom).join(' · ').length >= 42 ? ' …' : ''}</text>`;
  return s + '</svg>';
}

export const POLICES = `@font-face { font-family: Overpass; src: url(${APP}polices/overpass-latin-600-normal.woff2) format("woff2"); font-weight: 600; }
@font-face { font-family: Overpass; src: url(${APP}polices/overpass-latin-800-normal.woff2) format("woff2"); font-weight: 800; }`;

// ruban de navigation entre maquettes (hors maquette)
export const PISTES = ['Ligne directe', 'Étiquettes', 'Carte murale', 'Bandeau de ligne', 'Ta station', 'La meule', 'Passeport', 'Sept familles', 'Affiche de voyage', 'Plan vivant'];
export const FICHIERS = ['01-ligne-directe', '02-etiquettes', '03-carte-murale', '04-bandeau', '05-ta-station', '06-meule', '07-passeport', '08-sept-familles', '09-affiches', '10-plan-vivant'];
export function ruban(n) {
  if (window.self !== window.top) return;
  const r = document.createElement('nav');
  r.className = 'ruban-maquette';
  r.setAttribute('aria-label', 'Maquettes');
  const lien = (i, t) => `<a href="${FICHIERS[(i + 10) % 10]}.html">${t}</a>`;
  r.innerHTML = `${lien(n - 2, '←')}<span>Maquette ${n}/10 · ${PISTES[n - 1]}</span>${lien(n, '→')}<a href="index.html">Toutes</a>`;
  document.body.prepend(r);
}
