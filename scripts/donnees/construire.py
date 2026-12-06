#!/usr/bin/env python3
"""Construit donnees/ à partir des seules entrées versionnées du projet (aucun accès réseau, rien lu hors du projet) :

  donnees/sources-copiees/   copies de carte-aop-fromages (copier_sources.py) et collecte réseau (collecter.py)
  donnees/saisie/cdc-extraits.json      faits relevés dans les cahiers des charges, avec citation exacte
  donnees/saisie/interpretations.json   avis du projet (goût, accords, saison conseillée) avec leur base

Sorties : donnees/aop.json, donnees/lignes.json, donnees/sources.json, donnees/producteurs/<slug>.json,
donnees/taux-sources.json. Déterministe : mêmes entrées -> mêmes octets (tri, pas d'horodatage d'exécution).
Chaque citation de cdc-extraits.json est recherchée dans le texte du cahier des charges : une citation introuvable
arrête la construction.
Usage : python3 scripts/donnees/construire.py
"""
import csv
import json
import math
import re
import unicodedata
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
DON = RACINE / 'donnees'
COP = DON / 'sources-copiees'
SAISIE = DON / 'saisie'
VERSION = '1.0.0'

LIGNES = [  # catégorie INAO -> ligne (correspondance 1:1, contrat S1)
    ('chevre', 'Chèvre', 'Chèvre'),
    ('pressee-non-cuite', 'Pâte pressée non cuite', 'Pâte pressée non cuite'),
    ('persillee', 'Pâte persillée', 'Pâte persillée'),
    ('croute-lavee', 'Pâte molle à croûte lavée', 'Pâte molle et croûte lavée'),
    ('croute-fleurie', 'Pâte molle à croûte fleurie', 'Pâte molle et croûte fleurie'),
    ('pressee-cuite', 'Pâte pressée cuite', 'Pâte pressée cuite'),
    ('frais', 'Fromage frais', 'autres fromages (frais, blanc, fondu...)'),
]
LAITS = {'vache', 'chèvre', 'brebis'}
AXES = ['fermete', 'lactique', 'fruite_noisette', 'affine_animal', 'piquant_sale']
ACCORDS = {'vin-blanc-sec', 'vin-blanc-moelleux-liquoreux', 'vin-jaune-oxydatif', 'vin-rouge-leger', 'vin-rouge-charpente',
           'vin-effervescent', 'vin-doux-naturel', 'cidre-poire', 'biere', 'eau-de-vie-marc', 'fruits-frais',
           'fruits-secs-noix', 'confiture-miel', 'pain-de-seigle-complet', 'charcuterie', 'pomme-de-terre'}
MOIS = {'janvier': 1, 'février': 2, 'fevrier': 2, 'mars': 3, 'avril': 4, 'mai': 5, 'juin': 6, 'juillet': 7, 'août': 8,
        'aout': 8, 'septembre': 9, 'octobre': 10, 'novembre': 11, 'décembre': 12, 'decembre': 12}
# Remarque de couverture tirée de la section « Limites connues » du README de carte-aop-fromages
LISTE_LIEUX_PUBLICS = {'comte', 'roquefort', 'reblochon', 'saint-nectaire'}


def lire(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def ecrire(p, obj):
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


def compact(s):
    """Normalisation de comparaison : sans accents, casse, espaces, tirets ni ponctuation typographique."""
    s = unicodedata.normalize('NFKD', s.replace('œ', 'oe').replace('Œ', 'OE'))
    s = s.encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9%]', '', s)


def date_fr(texte):
    """« 13 septembre 2018 » / « 1er mars 2019 » -> 2018-09-13 ; None sinon."""
    m = re.search(r'(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(\d{4})', texte, flags=re.I)
    if not m or m.group(2).lower() not in MOIS:
        return None
    return f'{int(m.group(3)):04d}-{MOIS[m.group(2).lower()]:02d}-{int(m.group(1)):02d}'


def v(valeur, statut, source, date, raison=None):
    assert statut in ('sourcé', 'interprété', 'non vérifié')
    if statut == 'sourcé':
        assert source and date, (valeur, source)
    else:
        assert raison, (valeur, statut)
    return {'valeur': valeur, 'statut': statut, 'source': source, 'date': date, 'raison': raison}


def centroide(geom):
    """Centroïde surfacique (formule de l'aire signée, en degrés) des anneaux extérieurs moins les trous."""
    polys = geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]
    A = cx = cy = 0.0
    for poly in polys:
        for k, anneau in enumerate(poly):
            a = x = y = 0.0
            for (x0, y0), (x1, y1) in zip(anneau, anneau[1:]):
                c = x0 * y1 - x1 * y0
                a += c
                x += (x0 + x1) * c
                y += (y0 + y1) * c
            # anneau extérieur compté positivement, trous négativement, quel que soit le sens de parcours
            signe = 1 if k == 0 else -1
            s = signe * (1 if a > 0 else -1)
            A += s * a / 2
            cx += s * x / 6
            cy += s * y / 6
    return {'lat': round(cy / A, 4), 'lon': round(cx / A, 4)}


def main():
    aop_inao = lire(COP / 'aop-inao.json')['aop']
    ref = {r['id_denomination_geo']: r for r in csv.DictReader((COP / 'ref-siqo-fromages-aop.csv').open(encoding='utf-8'))}
    origine = {e['chemin_copie'] + '|' + e['chemin_source']: e for e in lire(DON / 'origine.json')}
    cdc_index = lire(COP / 'cdc' / 'index.json')
    extraits = lire(SAISIE / 'cdc-extraits.json')
    interp = lire(SAISIE / 'interpretations.json')
    sans_source = lire(COP / 'sans-source.json')
    prod_ext = lire(COP / 'producteurs-extrait.json')['aop']
    geo_dep = lire(COP / 'geo' / 'departements.json')
    geo_reg = lire(COP / 'geo' / 'regions.json')
    dep_region = {d['code']: d['codeRegion'] for d in geo_dep['donnees']}
    nom_region = {r['code']: r['nom'] for r in geo_reg['donnees']}
    zones = {f['properties']['id_denom']: f for f in lire(COP / 'zones-aop.geojson')['features']}
    journal = lire(COP / 'journal-requetes.json')

    def date_copie(nom_copie):
        return sorted(e['date_copie'] for k, e in origine.items() if k.startswith(f'donnees/sources-copiees/{nom_copie}|'))[-1]

    # ------------------------------------------------------------------ sources
    sources = {}

    def source(id_, **kw):
        base = {'id': id_, 'nature': 'source', 'titre': None, 'editeur': None, 'url': None, 'reference': None,
                'date_publication': None, 'date_consultation': None}
        base.update(kw)
        sources[id_] = base
        return id_

    ref_date = sorted({r['date_extraction'] for r in ref.values()})[-1]
    S_REF = source('inao-referentiel-siqo', titre='Référentiel des produits sous signe officiel d\'identification de la qualité et de l\'origine (SIQO)',
                   editeur='INAO (data.gouv.fr)', url=lire(COP / 'aop-inao.json')['source'],
                   reference=f'extraction du {ref_date} ; lignes AOP de la classe UE « Fromages » (47)', date_publication=ref_date,
                   date_consultation=date_copie('ref-siqo-fromages-aop.csv'))
    S_COM = source('inao-communes-aires', titre='Aires géographiques des AOC/AOP — liste des communes par aire',
                   editeur='INAO (data.gouv.fr)', url='https://static.data.gouv.fr/resources/aires-geographiques-des-aoc-aop/20251009-122320/2025-10-09-comagri-communes-aires-ao.csv',
                   reference='fichier du 2025-10-09 (communes-aires-ao.csv)', date_publication='2025-10-09',
                   date_consultation=date_copie('communes-aires-fromages-aop.csv'))
    S_ZON = source('inao-delimitation-aires', titre='Délimitation des aires géographiques des SIQO (contours)',
                   editeur='INAO (data.gouv.fr)', url='https://static.data.gouv.fr/resources/delimitation-des-aires-geographiques-des-siqo/20261019-213522/2026-10-19-delim-aire-geographique-shp.zip',
                   reference='fichier du 2026-10-19, dissous par id_denom et simplifié par carte-aop-fromages (zones-aop.geojson)',
                   date_publication='2026-10-19', date_consultation=date_copie('zones-aop.geojson'))
    S_COG = source('cog-geo-api', titre='API Découpage administratif — départements et régions (Code officiel géographique)',
                   editeur='geo.api.gouv.fr (DINUM, données INSEE)', url='https://geo.api.gouv.fr/departements?fields=nom,code,codeRegion',
                   reference='régions administratives en vigueur (découpage 2016)', date_publication=None,
                   date_consultation=geo_dep['date_consultation'])
    S_SANS = source('carte-aop-sans-source', titre='AOP sans liste publique de producteurs ou à source partielle (sans-source.json)',
                    editeur='projet carte-aop-fromages (relevé du 2026-10-26)', url=None,
                    reference='~/Sites/carte-aop-fromages/data/sans-source.json, copié dans donnees/sources-copiees/sans-source.json',
                    date_publication=sans_source['date'], date_consultation=date_copie('sans-source.json'))

    lignes_cat = {cat: (lid, nom) for lid, nom, cat in LIGNES}
    sortie, producteurs_ecrits = [], {}
    for a in sorted(aop_inao, key=lambda a: a['slug']):
        slug = a['slug']
        r = ref[str(a['id_denomination'])]
        utilisees = []
        def use(s):
            if s and s not in utilisees:
                utilisees.append(s)
            return s

        # --- nom, ligne
        nom = v(a['nom'], 'sourcé', use(S_REF), ref_date,
                None if a['nom'] == r['appellation'].strip() else f"forme de la dénomination « {r['appellation'].strip()} » du référentiel")
        lid, _ = lignes_cat[r['categorie']]
        ligne = v(lid, 'sourcé', S_REF, ref_date, f"catégorie INAO « {r['categorie']} »")

        # --- cahier des charges
        ci = cdc_index.get(slug, {})
        ex = extraits.get(slug, {})
        S_CDC = S_FICHE = None
        textes = {}
        dates = {}
        if ci.get('texte'):
            libelle = ci['libelle_cdc']
            ref_bo = re.search(r'(B\.?\s?O\.?.*)$', libelle)
            brut = (COP / 'cdc' / f'{slug}.txt').read_text(encoding='utf-8')
            # libellé sans référence ni date (ex. « Accéder au cahier des charges ») : décret d'homologation en tête du texte
            decret = re.search(r'homologu\S* par (?:le )?(décret n°\s?[\d-]+ du \d{1,2}(?:er)? \w+ \d{4})', ' '.join(brut.split()[:80]))
            ref_cdc = ref_bo.group(1).strip() if ref_bo else (decret.group(1) if decret else libelle)
            S_CDC = source(f'cdc-{slug}', titre=libelle if ref_bo or not decret else f"Cahier des charges homologué par {decret.group(1)}",
                           editeur='Ministère de l\'Agriculture — Bulletin officiel (lien de la fiche produit INAO)',
                           url=ci['url_cdc'], reference=ref_cdc + f" ; fiche INAO {ci['page_inao']} ; PDF sha256 {ci['sha256_pdf']}",
                           date_publication=date_fr(libelle.split(' - ')[-1]) or date_fr(libelle) or (date_fr(decret.group(1)) if decret else None),
                           date_consultation=ci['date_consultation'])
            textes['cdc'] = compact(brut)
            dates['cdc'] = ci['date_consultation']
        if ci.get('texte_fiche'):
            S_FICHE = source(f'fiche-inao-{slug}', titre=f"Fiche produit INAO « {a['nom']} » (Le produit, Arômes et saveurs)", editeur='INAO',
                             url=ci['page_inao'], reference='texte de présentation de la fiche (donnees/sources-copiees/fiches-inao/' + slug + '.txt)',
                             date_publication=None, date_consultation=ci['date_consultation'])
            textes['fiche'] = compact((COP / 'fiches-inao' / f'{slug}.txt').read_text(encoding='utf-8'))
            dates['fiche'] = ci['date_consultation']
        sid = {'cdc': S_CDC, 'fiche': S_FICHE}
        libelle_doc = {'cdc': 'cahier des charges', 'fiche': 'fiche produit INAO'}

        def cite(champ):
            """(saisie, citations, document) ; document = 'cdc' (défaut) ou 'fiche'. Citation absente -> arrêt."""
            c = ex.get(champ, {})
            doc = c.get('document', 'cdc')
            cits = c.get('citations') or ([c['citation']] if c.get('citation') else [])
            for cit in cits:
                assert doc in textes and compact(cit) in textes[doc], f'{slug}.{champ} : citation introuvable ({doc}) : {cit[:80]}'
            return c, cits, doc

        # --- lait
        c, cits, doc = cite('lait')
        if cits:
            assert set(c['valeur']) <= LAITS and c['valeur']
            lait = v(sorted(c['valeur'], key=['vache', 'chèvre', 'brebis'].index), 'sourcé', use(sid[doc]), dates[doc],
                     f'{libelle_doc[doc]} : ' + ' ; '.join(f'« {x} »' for x in cits))
        else:
            raise SystemExit(f'{slug} : lait sans citation')

        # --- régions (aire INAO x COG)
        regions = regions_par_aop[slug]
        reg = v([{'code_insee': c_, 'nom': nom_region[c_]} for c_ in sorted(regions)], 'sourcé', use(S_COM),
                sources[S_COM]['date_consultation'],
                f"départements des {regions_nb_communes[slug]} communes de l'aire INAO ({', '.join(sorted(regions_deps[slug]))}) rapportés à leur région par le Code officiel géographique ({S_COG})")
        use(S_COG)

        # --- affinage
        c, cits, doc = cite('affinage')
        if cits:
            aff = v({'duree_min_jours': c['duree_min_jours'], 'texte': c['texte']}, 'sourcé', use(sid[doc]), dates[doc], c.get('note'))
        else:
            aff = v(None, 'non vérifié', None, ci.get('date_consultation', sources[S_REF]['date_consultation']),
                    c.get('non_verifie') or ci.get('erreur') or 'cahier des charges non relevé')

        # --- saison réglementaire (absence de période : sourcée seulement si le cahier des charges a été lu)
        c, cits, doc = cite('saison_reglementaire')
        if 'periodes' in c and (cits or (doc == 'cdc' and 'cdc' in textes)):
            for p in c['periodes']:
                assert p['objet'] in ('fabrication', 'commercialisation', 'estive') and re.match(r'^\d\d-\d\d$', p['du']) and re.match(r'^\d\d-\d\d$', p['au']), p
            sr = v({'periodes': c['periodes']}, 'sourcé', use(sid[doc]), dates[doc], c.get('note'))
        else:
            sr = v(None, 'non vérifié', None, ci.get('date_consultation', sources[S_REF]['date_consultation']),
                   c.get('non_verifie') or ci.get('erreur') or 'cahier des charges non relevé')

        # --- avis (interprété)
        it = interp['aop'][slug]
        d_int = interp['date']
        c_desc, desc, doc_desc = cite('description')
        S_INT = sid.get(doc_desc) if desc else None
        if S_INT:
            use(S_INT)
        assert set(it['profil_gout']) == set(AXES) and all(isinstance(x, int) and 0 <= x <= 4 for x in it['profil_gout'].values()), slug
        assert 2 <= len(it['accords']) <= 6 and set(it['accords']) <= ACCORDS, slug
        assert it['saison_conseillee'] and all(1 <= m <= 12 for m in it['saison_conseillee']), slug
        famille = dict((l[0], l[1]) for l in LIGNES)[lid]
        aff_txt = aff['valeur']['texte'] if aff['statut'] == 'sourcé' else 'durée d\'affinage non vérifiée'
        appuis = [f'famille « {famille} »', f'affinage : {aff_txt}']
        if desc:
            appuis.append(f'description ({libelle_doc[doc_desc]}) : ' + ' ; '.join(f'« {c_} »' for c_ in desc))
        base_profil = (f"Avis du projet (échelle 0–4, ancrages du contrat S1) : {it['note_profil']}. Appuis : " + ' ; '.join(appuis) + '.')
        base_accords = f"Avis du projet, vocabulaire fermé d'accords : {it['note_accords']}."
        sr_txt = ('saison réglementaire : ' + ', '.join(f"{p['objet']} du {p['du']} au {p['au']}" + (f" ({p['portee']})" if p.get('portee') else '') for p in sr['valeur']['periodes'])
                  if sr['statut'] == 'sourcé' and sr['valeur']['periodes'] else 'pas de saison réglementaire' if sr['statut'] == 'sourcé' else 'saison réglementaire non vérifiée')
        base_saison = f"Avis du projet : {it['note_saison']}. Appuis : lait {', '.join(lait['valeur'])} ; {sr_txt} ; affinage : {aff_txt}."
        profil = v({k: it['profil_gout'][k] for k in AXES}, 'interprété', S_INT, d_int, base_profil)
        accords = v(sorted(it['accords']), 'interprété', S_INT, d_int, base_accords)
        saison_c = v(sorted(set(it['saison_conseillee'])), 'interprété', S_INT, d_int, base_saison)

        # --- producteurs
        if slug in prod_ext:
            pe = prod_ext[slug]
            couverture = 'partielle' if slug in sans_source['partielles'] else 'complète'
            S_P = source(f'producteurs-{slug}', titre=pe['producteurs'][0]['source_libelle'] if pe['producteurs'] else pe['source'],
                         editeur='site de la source (syndicat, interprofession ou organisme), collecté par carte-aop-fromages',
                         url=pe['source'], reference=f'liste copiée de ~/Sites/carte-aop-fromages/data/producteurs-{slug}.json',
                         date_publication=None, date_consultation=pe['date'])
            raison = None
            if couverture == 'partielle':
                raison = 'source partielle : ' + sans_source['partielles'][slug]
            elif slug in LISTE_LIEUX_PUBLICS:
                raison = 'la source ne liste que les producteurs qui reçoivent du public (README de carte-aop-fromages, « Limites connues »)'
            fichier = f'donnees/producteurs/{slug}.json'
            prod = v({'nombre': len(pe['producteurs']), 'fichier': fichier, 'couverture': couverture}, 'sourcé', use(S_P), pe['date'], raison)
            producteurs_ecrits[slug] = {
                'slug': slug, 'source': pe['source'], 'source_libelle': sources[S_P]['titre'], 'date': pe['date'], 'couverture': couverture,
                'note': 'sans téléphone, courriel, adresse ni nom de personne ; un nom d\'exploitation qui contient un nom de personne est remplacé par « <type> à <commune> » (nom_masque = true)',
                'producteurs': [{k: p[k] for k in ('id', 'nom_structure', 'nom_masque', 'type', 'commune', 'code_postal', 'lat', 'lon', 'precision', 'site')}
                                for p in pe['producteurs']]}
        else:
            ss = sans_source['sans_source'][slug]
            prod = v({'nombre': None, 'fichier': None, 'couverture': 'aucune liste publique'}, 'non vérifié', use(S_SANS),
                     sans_source['date'], ss['raison'])

        # --- facultatifs
        z = zones[a['id_denomination']]
        coord = v(centroide(z['geometry']), 'sourcé', use(S_ZON), sources[S_ZON]['date_consultation'],
                  'centroïde surfacique (aire signée) des polygones de l\'aire INAO, en degrés WGS84, arrondi à 4 décimales')
        id_den = v(a['id_denomination'], 'sourcé', S_REF, ref_date)

        sortie.append({
            'slug': slug, 'nom': nom, 'ligne': ligne, 'regions': reg, 'lait': lait, 'affinage': aff,
            'saison_reglementaire': sr, 'saison_conseillee': saison_c, 'profil_gout': profil, 'accords': accords,
            'producteurs': prod, 'id_denomination': id_den, 'coordonnees': coord, 'sources': sorted(utilisees),
        })

    assert len(sortie) == 47
    # pages web consultées (journal de collecte), dans la même liste que les sources
    pages = {}
    for e in journal:
        pages.setdefault(e['url'], e)
    toutes = sorted(sources.values(), key=lambda s: s['id'])
    for i, (url, e) in enumerate(sorted(pages.items())):
        toutes.append({'id': f'page-{i + 1:03d}', 'nature': 'page consultée', 'titre': e['objet'], 'editeur': re.sub(r'^https?://([^/]+).*$', r'\1', url),
                       'url': url, 'reference': f"HTTP {e['statut_http']} ; robots.txt respecté", 'date_publication': None,
                       'date_consultation': e['date']})
    date_donnees = max(s['date_consultation'] for s in sources.values() if s['date_consultation'])
    ecrire(DON / 'aop.json', {'version': VERSION, 'date': date_donnees, 'aop': sortie})
    ecrire(DON / 'sources.json', toutes)
    compte = {lid: sum(1 for x in sortie if x['ligne']['valeur'] == lid) for lid, _, _ in LIGNES}
    ecrire(DON / 'lignes.json', [{'id': lid, 'nom': nom, 'categorie_inao': cat, 'nombre_stations': compte[lid]} for lid, nom, cat in LIGNES])
    for slug, p in producteurs_ecrits.items():
        ecrire(DON / 'producteurs' / f'{slug}.json', p)
    # taux par champ
    champs = ['nom', 'ligne', 'regions', 'lait', 'affinage', 'saison_reglementaire', 'saison_conseillee', 'profil_gout',
              'accords', 'producteurs', 'id_denomination', 'coordonnees']
    taux = {}
    for ch in champs:
        n = {'sourcé': 0, 'interprété': 0, 'non vérifié': 0}
        for x in sortie:
            n[x[ch]['statut']] += 1
        taux[ch] = {k.replace(' ', '_'): {'nombre': c_, 'pourcentage': round(100 * c_ / len(sortie), 1)} for k, c_ in n.items()}
    ecrire(DON / 'taux-sources.json', {'date': date_donnees, 'total_aop': len(sortie), 'champs': taux})
    print('47 AOP ;', ', '.join(f'{k} {c_}' for k, c_ in compte.items()))


# ---------------------------------------------------------------- régions : pré-calcul (une lecture du CSV)
def _regions():
    aop_inao = lire(COP / 'aop-inao.json')['aop']
    dep_region = {d['code']: d['codeRegion'] for d in lire(COP / 'geo' / 'departements.json')['donnees']}
    lignes = list(csv.DictReader((COP / 'communes-aires-fromages-aop.csv').open(encoding='utf-8')))
    par_aire = {}
    for row in lignes:
        par_aire.setdefault(row['Aire'], set()).add(row['CI'])
    regs, deps, nb = {}, {}, {}
    for a in aop_inao:
        formes = [a['appellation'], *a['appellation'].split(' ou ')]
        communes = next(par_aire[f] for f in formes if f in par_aire)
        assert len(communes) == a['communes'], (a['slug'], len(communes), a['communes'])
        d = {ci[:3] if ci.startswith('97') else ci[:2] for ci in communes}
        assert d <= set(dep_region), (a['slug'], d - set(dep_region))
        deps[a['slug']] = d
        regs[a['slug']] = {dep_region[x] for x in d}
        nb[a['slug']] = len(communes)
    return regs, deps, nb


regions_par_aop, regions_deps, regions_nb_communes = _regions()

if __name__ == '__main__':
    main()
