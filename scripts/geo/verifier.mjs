// Auto-contrôle de S5 (vue carte), en complément du banc (G1 comptage, G6 console, G7 Lighthouse) :
// mise en évidence de 3 AOP par lien profond (dont une corse) à 390 et 1440 px, activation au clavier,
// poids transféré au premier affichage, domaines tiers. Code 1 au premier écart.
// Usage : source banc/env.sh && node scripts/geo/verifier.mjs
import { chromium } from 'playwright';
import { demarrerServeur } from '../../banc/serveur.mjs';

const RACINE = new URL('../../', import.meta.url).pathname;
const BUDGET_KO = 450;
const SLUGS = ['brocciu', 'comte', 'ossau-iraty'];
const ecarts = [];
const serveur = await demarrerServeur({ racine: RACINE, port: 0, gzip: true });
const hote = new URL(serveur.url).host;
const navigateur = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const mesures = { poids: {}, tiers: [] };

async function page(largeur) {
  const contexte = await navigateur.newContext({ viewport: { width: largeur, height: largeur < 600 ? 844 : 900 } });
  const p = await contexte.newPage();
  p.erreurs = [];
  p.on('pageerror', (e) => p.erreurs.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && p.erreurs.push(m.text()));
  return { contexte, p };
}

for (const largeur of [390, 1440]) {
  for (const slug of SLUGS) {
    const { contexte, p } = await page(largeur);
    await p.goto(`${serveur.url}/app/index.html?vue=carte&aop=${slug}`, { waitUntil: 'load' });
    await p.waitForLoadState('networkidle').catch(() => {});
    const etat = await p.evaluate((s) => {
      const g = document.querySelector(`[data-role=aop-geo][data-slug="${s}"]`);
      if (!g) return { trouve: false };
      const r = g.querySelector('.repere').getBoundingClientRect();
      const vv = window.visualViewport;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dessus = document.elementFromPoint(cx, cy)?.closest('[data-role=aop-geo]')?.dataset.slug;
      return {
        trouve: true, selectionne: g.dataset.selectionne === 'true',
        autres: document.querySelectorAll('[data-role=aop-geo][data-selectionne=true]').length,
        dansFenetre: cx >= 0 && cx <= vv.width && cy >= 0 && cy <= vv.height,
        etiquette: getComputedStyle(g.querySelector('.etiquette')).visibility, dessus,
        zone: document.querySelector(`[data-zone="${s}"]`)?.classList.contains('zone-active'),
      };
    }, slug);
    const ok = etat.trouve && etat.selectionne && etat.autres === 1 && etat.dansFenetre && etat.etiquette === 'visible'
      && etat.dessus === slug && etat.zone && !p.erreurs.length;
    if (!ok) ecarts.push(`${slug} à ${largeur} px : ${JSON.stringify({ ...etat, erreurs: p.erreurs })}`);
    await contexte.close();
  }
}

// clavier : Tab jusqu'à un repère, Entrée le sélectionne et met à jour l'URL
{
  const { contexte, p } = await page(1440);
  await p.goto(`${serveur.url}/app/index.html?vue=carte`, { waitUntil: 'load' });
  await p.waitForLoadState('networkidle').catch(() => {});
  let slug = null;
  for (let i = 0; i < 10 && !slug; i++) {
    await p.keyboard.press('Tab');
    slug = await p.evaluate(() => document.activeElement?.closest('[data-role=aop-geo]')?.dataset.slug || null);
  }
  if (!slug) ecarts.push('aucun repère atteint en 10 tabulations');
  else {
    await p.keyboard.press('Enter');
    const r = await p.evaluate((s) => ({
      sel: document.querySelector(`[data-role=aop-geo][data-slug="${s}"]`).dataset.selectionne,
      url: location.search,
      focusVisible: document.activeElement.matches(':focus-visible'),
    }), slug);
    if (r.sel !== 'true' || !r.url.includes(`aop=${slug}`) || !r.focusVisible) ecarts.push(`clavier sur ${slug} : ${JSON.stringify(r)}`);
    mesures.clavier = { slug, ...r };
  }
  await contexte.close();
}

// poids transféré au premier affichage (cache vide), domaines tiers
{
  const { contexte, p } = await page(390);
  const cdp = await contexte.newCDPSession(p);
  await cdp.send('Network.enable');
  let total = 0;
  cdp.on('Network.loadingFinished', (e) => { total += e.encodedDataLength; });
  p.on('request', (r) => { const h = new URL(r.url()).host; if (h && h !== hote) mesures.tiers.push(r.url()); });
  await p.goto(`${serveur.url}/app/index.html?vue=carte`, { waitUntil: 'load' });
  await p.waitForLoadState('networkidle').catch(() => {});
  mesures.poids = { transfere_ko: Math.round(total / 102.4) / 10, budget_ko: BUDGET_KO };
  if (total / 1024 > BUDGET_KO) ecarts.push(`poids ${mesures.poids.transfere_ko} Ko > ${BUDGET_KO} Ko`);
  if (mesures.tiers.length) ecarts.push(`requêtes tierces : ${mesures.tiers.join(', ')}`);
  await contexte.close();
}

await navigateur.close();
await serveur.fermer();
console.log(ecarts.length ? JSON.stringify({ ecarts, mesures }, null, 1)
  : `OK — ${SLUGS.join(', ')} mis en évidence et visibles à 390 et 1440 px ; clavier : ${mesures.clavier.slug} ; `
    + `${mesures.poids.transfere_ko} Ko transférés (budget ${BUDGET_KO}) ; 0 requête tierce`);
process.exit(ecarts.length ? 1 : 0);
