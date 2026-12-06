#!/usr/bin/env python3
"""Copie dans donnees/sources-copiees/ ce qui sert de ~/Sites/carte-aop-fromages/data (LECTURE SEULE).

- copies intégrales : aop.json -> aop-inao.json, zones-aop.geojson, sans-source.json ;
- extraits (seuls les champs utiles) :
    ref-produits-siqo.csv  -> ref-siqo-fromages-aop.csv (47 lignes AOP / classe « Fromages », toutes colonnes) ;
    communes-aires-ao.csv  -> communes-aires-fromages-aop.csv (communes des 47 aires : CI, Département, Commune, Aire) ;
    producteurs-*.json     -> producteurs-extrait.json (nom d'exploitation, type, commune, code postal, lat, lon,
                              précision, site ; SANS téléphone, courriel, adresse, horaires, description, image ;
                              tout nom qui contient un nom de personne est masqué ici, avant toute écriture).
- donnees/origine.json : chemin source, chemin copie, date de copie, sha256 de la source (et de la copie).

Rien n'est écrit hors de donnees/. La date de copie est conservée tant que l'empreinte de la source ne change pas,
ce qui rend la commande rejouable sans faire varier les fichiers.
Usage : python3 scripts/donnees/copier_sources.py
"""
import csv
import datetime
import glob
import hashlib
import io
import json
import os
import re
import unicodedata
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
SRC = Path.home() / 'Sites' / 'carte-aop-fromages' / 'data'
DEST = RACINE / 'donnees' / 'sources-copiees'
ORIGINE = RACINE / 'donnees' / 'origine.json'
AUJOURDHUI = datetime.date.today().isoformat()

INTERDITS = ('deploy', 'latrace', '.env', 'credential')


def sha256(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return s.lower()


def slugify(s):
    return re.sub(r'[^a-z0-9]+', '-', norm(s)).strip('-')


def ecrire(chemin, texte):
    chemin.parent.mkdir(parents=True, exist_ok=True)
    chemin.write_text(texte, encoding='utf-8')


# ---------------------------------------------------------------- masquage des noms de personnes
PRENOMS = set()
for ligne in (Path(__file__).parent / 'prenoms.txt').read_text(encoding='utf-8').splitlines():
    if ligne.strip() and not ligne.startswith('#'):
        PRENOMS.update(norm(m) for m in ligne.split())

MARQUEURS = {  # formes juridiques et mots d'exploitation : un nom qui en contient un est un nom d'exploitation
    'gaec', 'earl', 'scea', 'sarl', 'sas', 'sasu', 'eurl', 'sa', 's.a.', 'sca', 'scl', 'sica', 'ets', 'esat', 'e.a.r.l',
    'ferme', 'fermes', 'fromagerie', 'fromageries', 'fromagers', 'fromager', 'fromages', 'fromage', 'fruitiere',
    'cooperative', 'cooperatives', 'laiterie', 'laitiere', 'cave', 'caves', 'domaine', 'bergerie', 'chevrerie',
    'maison', 'societe', 'compagnie', 'entreprise', 'association', 'chalet', 'mas', 'moulin', 'grange', 'alpage',
    'village', 'route', 'cab', 'ecurie', 'lycee', 'enil', 'enilea', 'abbaye', 'union', 'groupement', 'atelier',
    'roquefort', 'monts', 'auberge', 'magasin', 'ventes', 'centre', 'elevage', 'chevrerie', 'scaf', 'snc', 'gie', 'sasu', 'ei', 'cat', 'distral', 'terroir', 'terroirs', 'affinage', 'affineur', 'boutique', 'boite', 'clos', 'bergers',
}
ARTICLES = {'le', 'la', 'les', "l'", 'l', 'e', 'u', 'a', 'i', 'di', 'de', 'du', 'des', 'au', 'aux', 'lou', 'lo', 'los'}
CIVILITES = re.compile(r"(?i)(^|\s)(m\.|mme\.?|mlle|madame|monsieur|mr\.?)(\s|$)")
INITIALE = re.compile(r"(^|\s)[A-Z]\.(\s|$)")
TYPES = {'fermier': 'Producteur fermier', 'ferme': 'Ferme', 'cooperative': 'Coopérative',
         'fromager': 'Fromager', 'affineur': 'Affineur'}


def motif_personne(nom):
    """Renvoie la raison du masquage si le nom contient (probablement) un nom de personne, sinon None."""
    if CIVILITES.search(nom):
        return 'civilité'
    if INITIALE.search(nom):
        return 'initiale de prénom'
    jetons = re.split(r"[\s’'()\",;:/]+", nom.strip())
    jetons = [j for j in jetons if j]
    precedent = ''
    for j in jetons:
        n = norm(j)
        if n in ('saint', 'sainte', 'st', 'ste'):
            precedent = n
            continue
        if re.match(r'^(saint|sainte|st|ste)-', n):
            precedent = ''
            continue
        if precedent in ('saint', 'sainte', 'st', 'ste'):
            precedent = ''
            continue
        for partie in n.split('-'):
            if partie in PRENOMS:
                return f'prénom « {partie} »'
        precedent = n
    # « Prénom NOM » ou « NOM Prénom » (capitales + mot à initiale capitale), hors formes juridiques et articles
    for x, y in zip(jetons, jetons[1:]):
        nx, ny = norm(x).strip('.'), norm(y).strip('.')
        if nx in MARQUEURS or ny in MARQUEURS or nx in ARTICLES or ny in ARTICLES:
            continue
        if x.istitle() and len(y) >= 2 and y.isupper() and y.isalpha():
            return 'forme « Prénom NOM »'
        if x.isupper() and len(x) >= 2 and x.isalpha() and y.istitle() and y.isalpha():
            return 'forme « NOM Prénom »'
    if re.match(r"^[A-ZÀ-Ý]{2,}\s*/", nom.strip()):
        return 'nom de famille avant « / »'
    if re.search(r"\b[A-ZÀ-Ý][a-zà-ÿ]+ et [A-ZÀ-Ý][a-zà-ÿ]+\b", nom):
        return 'deux prénoms coordonnés'
    mots = {norm(j).strip('.') for j in jetons}
    if not (mots & MARQUEURS) and not (norm(jetons[0]) in ARTICLES if jetons else False):
        # ni forme juridique, ni mot d'exploitation, ni article : nom de famille seul (« CONUS ») ou nom propre
        if len(jetons) <= 2 and all(j.isupper() or j.istitle() for j in jetons):
            return 'nom propre seul, sans mot d\'exploitation'
    return None


# ---------------------------------------------------------------- copies
def main():
    assert SRC.is_dir(), f'source absente : {SRC}'
    DEST.mkdir(parents=True, exist_ok=True)
    ancien = {}
    if ORIGINE.exists():
        for e in json.loads(ORIGINE.read_text(encoding='utf-8')):
            ancien[(e['chemin_source'], e['chemin_copie'])] = e
    entrees = []

    def consigner(source, copie, nature, filtre):
        rel_src = str(Path(source).resolve())
        assert not any(i in rel_src.lower() for i in INTERDITS), rel_src
        rel_copie = str(copie.relative_to(RACINE))
        h_src, h_copie = sha256(source), sha256(copie)
        prec = ancien.get((rel_src, rel_copie))
        date = prec['date_copie'] if prec and prec['sha256'] == h_src and prec['sha256_copie'] == h_copie else AUJOURDHUI
        entrees.append({'chemin_source': rel_src, 'chemin_copie': rel_copie, 'date_copie': date, 'sha256': h_src,
                        'sha256_copie': h_copie, 'nature': nature, 'filtre': filtre})

    # 1. copies intégrales
    for nom_src, nom_copie in [('aop.json', 'aop-inao.json'), ('zones-aop.geojson', 'zones-aop.geojson'),
                               ('sans-source.json', 'sans-source.json')]:
        s, c = SRC / nom_src, DEST / nom_copie
        c.write_bytes(s.read_bytes())
        consigner(s, c, 'copie intégrale', None)

    aop = json.loads((SRC / 'aop.json').read_text(encoding='utf-8'))['aop']
    ids = {str(a['id_denomination']) for a in aop}
    appellations = {a['appellation'] for a in aop}

    # 2. extrait du référentiel SIQO : les 47 AOP fromagères
    s = SRC / 'sources' / 'inao' / 'ref-produits-siqo.csv'
    lignes = list(csv.DictReader(s.open(encoding='utf-8-sig')))
    garde = [r for r in lignes if r['signe_ue'].strip() == 'AOP' and r['classe_ue'] == 'Fromages']
    assert len(garde) == 47 and {r['id_denomination_geo'] for r in garde} == ids, len(garde)
    garde.sort(key=lambda r: r['id_denomination_geo'])
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(lignes[0].keys()), lineterminator='\n')
    w.writeheader()
    w.writerows(garde)
    c = DEST / 'ref-siqo-fromages-aop.csv'
    ecrire(c, buf.getvalue())
    consigner(s, c, 'extrait', "lignes signe_ue = AOP et classe_ue = Fromages (47), toutes colonnes, triées par id_denomination_geo")

    # 3. extrait des communes des aires : seulement les 47 aires fromagères
    s = SRC / 'sources' / 'inao' / 'communes-aires-ao.csv'
    noms_aire = set()
    for a in appellations:
        noms_aire.update([a, *a.split(' ou ')])
    garde = []
    for r in csv.DictReader(s.open(encoding='latin-1'), delimiter=';'):
        aire = r['Aire géographique'].strip()
        if aire in noms_aire:
            garde.append({'CI': r['CI'], 'Departement': r['Département'], 'Commune': r['Commune'],
                          'Art': r['Art'], 'Aire': aire, 'IDA': r['IDA']})
    garde.sort(key=lambda r: (r['Aire'], r['CI'], r['Commune']))
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=['CI', 'Departement', 'Commune', 'Art', 'Aire', 'IDA'], lineterminator='\n')
    w.writeheader()
    w.writerows(garde)
    c = DEST / 'communes-aires-fromages-aop.csv'
    ecrire(c, buf.getvalue())
    consigner(s, c, 'extrait', "lignes dont l'« Aire géographique » est l'une des 47 appellations fromagères (ou l'une de ses formes « X ou Y »), colonnes CI, Département, Commune, Art, Aire, IDA ; converti en UTF-8")

    # 4. extrait des producteurs, sans données personnelles
    extrait = {}
    masques = []
    for f in sorted(glob.glob(str(SRC / 'producteurs-*.json'))):
        d = json.loads(Path(f).read_text(encoding='utf-8'))
        slug = d['aop']
        liste = []
        for i, p in enumerate(d['producteurs'], 1):
            raison = motif_personne(p['nom'])
            commune = p['commune'].strip()
            # champ commune parfois pollué par des courriels ou des téléphones à la source : on ne garde que la commune
            commune = re.sub(r'(\+33\s?|0)[1-9]([ .-]?\d{2}){4}', ' ', commune).strip()
            if '@' in commune:
                commune = re.split(r'[,;]', commune)[0].strip()
            assert '@' not in commune and not re.search(r'\d{2}[ .]\d{2}[ .]\d{2}', commune), commune
            if raison:
                nom = f"{TYPES.get(p['type'], 'Producteur')} à {commune}" if commune else TYPES.get(p['type'], 'Producteur')
                masques.append({'aop': slug, 'rang': i, 'raison': raison})
            else:
                nom = re.sub(r'\s+', ' ', p['nom']).strip()
            liste.append({'id': f'{slug}-{i:03d}', 'nom_structure': nom, 'nom_masque': bool(raison), 'type': p['type'],
                          'commune': commune, 'code_postal': p['code_postal'], 'lat': p['lat'], 'lon': p['lon'],
                          'precision': p['precision'], 'site': '' if '@' in p['site'] or p['site'].startswith('mailto:') else p['site'],
                          'source_libelle': p['source']})
        extrait[slug] = {'slug': slug, 'source': d['source'], 'date': d['date'], 'producteurs': liste}
    c = DEST / 'producteurs-extrait.json'
    ecrire(c, json.dumps({'note': "Extrait des fichiers producteurs-<slug>.json de carte-aop-fromages : champs nom (masqué s'il contient un nom de personne), type, commune, code postal, lat, lon, precision, site, source. Téléphone, courriel, adresse, horaires, description, image, url_boutique non repris.",
                          'masquage': {'regle': "nom remplacé par « <type> à <commune> » s'il contient une civilité, une initiale de prénom, un prénom de scripts/donnees/prenoms.txt (hors « Saint X »), ou s'il n'est qu'un nom propre sans mot d'exploitation",
                                       'nombre': len(masques)},
                          'aop': extrait}, ensure_ascii=False, indent=1, sort_keys=True) + '\n')
    for f in sorted(glob.glob(str(SRC / 'producteurs-*.json'))):
        consigner(Path(f), c, 'extrait', 'champs utiles seulement, sans données personnelles (voir note de producteurs-extrait.json)')

    entrees.sort(key=lambda e: (e['chemin_copie'], e['chemin_source']))
    # liste (forme du contrat) ; sha256 = empreinte de la source à la copie, sha256_copie = fichier du projet
    ecrire(ORIGINE, json.dumps(entrees, ensure_ascii=False, indent=1) + '\n')
    print(f'{len(entrees)} entrées dans {ORIGINE.relative_to(RACINE)} ; producteurs masqués : {len(masques)}')


if __name__ == '__main__':
    main()
