#!/usr/bin/env python3
"""Collecte réseau (ponctuelle) des sources factuelles qui ne sont pas dans carte-aop-fromages.

1. geo.api.gouv.fr : départements et régions (Code officiel géographique) -> sources-copiees/geo/ ;
2. INAO : fiche produit de chacune des 47 AOP (www.inao.gouv.fr/produit/<nom>-<idproduit>), lien « Accéder au
   cahier des charges » ; téléchargement du cahier des charges (BO agri) et conversion en texte (pdftotext)
   -> sources-copiees/cdc/<slug>.txt + sources-copiees/cdc/index.json.
3. Journal de toutes les requêtes (URL, date, statut HTTP, octets, robots.txt) -> sources-copiees/journal-requetes.json.

Politesse : une requête à la fois, PAUSE secondes entre deux requêtes, robots.txt lu et respecté pour chaque hôte,
agent identifié. Cache local dans donnees/.cache/ (non versionné) : une requête déjà faite n'est pas refaite.
Rien n'est écrit hors de donnees/. Usage : python3 scripts/donnees/collecter.py [slug …]
"""
import csv
import datetime
import hashlib
import html
import json
import re
import ssl
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
DON = RACINE / 'donnees'
COP = DON / 'sources-copiees'
CACHE = DON / '.cache'
JOURNAL = COP / 'journal-requetes.json'
AGENT = 'metro-des-fromages/0.1 (collecte ponctuelle de cahiers des charges AOP, projet local non publie)'
PAUSE = 6
AUJOURDHUI = datetime.date.today().isoformat()
PDFTOTEXT = '/opt/homebrew/bin/pdftotext'

_robots = {}


def curl(url, timeout):
    """(statut HTTP, corps, type de contenu) via curl système (le Python de python.org n'a pas le magasin de
    certificats du trousseau macOS, nécessaire pour info.agriculture.gouv.fr)."""
    CACHE.mkdir(parents=True, exist_ok=True)
    tmp = CACHE / '_reponse'
    r = subprocess.run(['curl', '-sS', '-L', '--max-time', str(timeout), '-A', AGENT, '-H', 'Accept-Language: fr',
                        '-o', str(tmp), '-w', '%{http_code} %{content_type}', url], capture_output=True, text=True)
    if r.returncode != 0:
        raise OSError(r.stderr.strip())
    code, _, ct = r.stdout.partition(' ')
    corps = tmp.read_bytes()
    tmp.unlink()
    return int(code), corps, ct
_derniere = [0.0]
journal = json.loads(JOURNAL.read_text(encoding='utf-8')) if JOURNAL.exists() else []


def slugify(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def robots_ok(url):
    p = urllib.parse.urlsplit(url)
    hote = f'{p.scheme}://{p.netloc}'
    if hote not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        attendre()
        code, corps, ct = curl(hote + '/robots.txt', 60)
        texte = corps.decode('utf-8', 'replace')
        # un robots.txt absent ou servi en HTML (page d'erreur) = aucune restriction
        valide = code == 200 and 'text/plain' in ct
        rp.parse(texte.splitlines() if valide else [])
        noter(hote + '/robots.txt', code, len(corps), True, 'robots.txt' + ('' if valide else ' absent (aucune restriction)'))
        _robots[hote] = rp
    return _robots[hote].can_fetch(AGENT, url)


def attendre():
    dt = time.time() - _derniere[0]
    if dt < PAUSE:
        time.sleep(PAUSE - dt)
    _derniere[0] = time.time()


def noter(url, statut, octets, robots, objet):
    journal.append({'url': url, 'date': AUJOURDHUI, 'statut_http': statut, 'octets': octets,
                    'robots_txt_respecte': robots, 'objet': objet})


def obtenir(url, objet, essais=2):
    """Contenu (octets) de url, depuis le cache ou le réseau ; None si refusé ou en échec."""
    CACHE.mkdir(parents=True, exist_ok=True)
    fichier = CACHE / hashlib.sha1(url.encode()).hexdigest()
    if fichier.exists():
        return fichier.read_bytes()
    if not robots_ok(url):
        noter(url, None, 0, True, objet + ' — NON demandé : interdit par robots.txt')
        return None
    for essai in range(essais):
        attendre()
        try:
            code, corps, _ = curl(url, 150)
        except OSError as e:  # délai dépassé, coupure
            noter(url, None, 0, True, f'{objet} — échec : {e}')
        else:
            noter(url, code, len(corps), True, objet)
            if code == 200:
                fichier.write_bytes(corps)
                return corps
            if code in (403, 404, 410):
                return None
        time.sleep(30)
    return None


def liens(fragment):
    return [(html.unescape(h), re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', t))).strip())
            for h, t in re.findall(r'<a[^>]*href="([^"]+)"[^>]*>(.*?)</a>', fragment, flags=re.S)]


def section_cdc(page):
    i = page.find('id="accordion-cdc"')
    if i < 0:
        return None
    j = page.find('id="accordion-textreg"', i)
    return page[i:j if j > 0 else i + 20000]


def texte_docx(octets):
    """Texte d'un document Word (.docx), ou None si ce n'en est pas un."""
    import io
    import zipfile
    try:
        with zipfile.ZipFile(io.BytesIO(octets)) as z:
            xml = z.read('word/document.xml').decode('utf-8')
    except (zipfile.BadZipFile, KeyError):
        return None
    paras = []
    for p in re.findall(r'<w:p[ >].*?</w:p>', xml, flags=re.S):
        paras.append(html.unescape(''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', p))))
    return '\n'.join(paras) + '\n'


def texte_fiche(page):
    """Texte de présentation de la fiche produit INAO (« Le produit », « Arômes et saveurs », « Un produit, un
    territoire », « Un produit reconnu », « Le saviez-vous »), sans la partie réglementaire."""
    t = re.sub(r'<script.*?</script>|<style.*?</style>', ' ', page, flags=re.S)
    t = html.unescape(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', t)))
    i = t.find('Le produit ')
    j = t.find('Informations techniques Cahier des charges', i + 1)
    j = t.find('Informations techniques Cahier des charges', j + 1) if j > 0 and t.find('Informations techniques Cahier des charges', j + 1) > 0 else j
    if i < 0 or j < 0:
        return None
    return re.sub(r'\s+', ' ', t[i:j]).strip()


def collecter_geo():
    dest = COP / 'geo'
    dest.mkdir(parents=True, exist_ok=True)
    for nom, url in [('departements.json', 'https://geo.api.gouv.fr/departements?fields=nom,code,codeRegion'),
                     ('regions.json', 'https://geo.api.gouv.fr/regions?fields=nom,code')]:
        corps = obtenir(url, f'Code officiel géographique ({nom})')
        assert corps, url
        donnees = sorted(json.loads(corps), key=lambda x: x['code'])
        (dest / nom).write_text(json.dumps({'source': url, 'date_consultation': AUJOURDHUI if not (dest / nom).exists() else json.loads((dest / nom).read_text())['date_consultation'],
                                            'donnees': donnees}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


def collecter_cdc(filtre):
    dest = COP / 'cdc'
    dest.mkdir(parents=True, exist_ok=True)
    index_f = dest / 'index.json'
    index = json.loads(index_f.read_text(encoding='utf-8')) if index_f.exists() else {}
    aop = json.loads((COP / 'aop-inao.json').read_text(encoding='utf-8'))['aop']
    ref = {r['id_denomination_geo']: r for r in csv.DictReader((COP / 'ref-siqo-fromages-aop.csv').open(encoding='utf-8'))}
    for a in aop:
        slug = a['slug']
        if filtre and slug not in filtre:
            continue
        if slug in index and index[slug].get('texte') and index[slug].get('texte_fiche'):
            continue
        r = ref[str(a['id_denomination'])]
        ent = {'slug': slug, 'idproduit': r['idproduit'], 'date_consultation': AUJOURDHUI}
        page_url = f"https://www.inao.gouv.fr/produit/{slugify(r['produit'])}-{r['idproduit']}"
        page = obtenir(page_url, f'fiche produit INAO {slug}')
        if page is None:
            q = urllib.parse.urlencode({'search_api_fulltext': r['denomination'].strip()})
            res = obtenir(f'https://www.inao.gouv.fr/rechercher-un-produit?{q}', f'recherche INAO {slug}')
            res = (res or b'').decode('utf-8', 'replace')
            # même idproduit, sinon fiche dont le nom est exactement celui du produit (l'INAO renumérote parfois)
            m = re.search(r'href="(/produit/[^"]*-' + r['idproduit'] + r')"', res) \
                or re.search(r'href="(/produit/' + re.escape(slugify(r['produit'])) + r'-\d+)"', res) \
                or re.search(r'href="(/produit/' + re.escape(slugify(re.sub(r"['’]", '', r['produit']))) + r'-\d+)"', res)
            if m:
                page_url = 'https://www.inao.gouv.fr' + m.group(1)
                page = obtenir(page_url, f'fiche produit INAO {slug}')
        ent['page_inao'] = page_url
        if page is not None:
            fiche = texte_fiche(page.decode('utf-8', 'replace'))
            if fiche:
                (COP / 'fiches-inao').mkdir(parents=True, exist_ok=True)
                (COP / 'fiches-inao' / f'{slug}.txt').write_text(fiche + '\n', encoding='utf-8')
                ent['texte_fiche'] = f'donnees/sources-copiees/fiches-inao/{slug}.txt'
        if page is None:
            ent['erreur'] = 'fiche produit INAO inaccessible (voir journal-requetes.json)'
            index[slug] = ent
            continue
        sec = section_cdc(page.decode('utf-8', 'replace'))
        # une modification temporaire (sécheresse, déficit fourrager) n'est pas le cahier des charges
        cands = [(h, t) for h, t in liens(sec or '') if 'temporaire' not in t.lower()]
        ent['liens_section_cdc'] = [{'url': h, 'libelle': t} for h, t in cands]
        # candidats : téléchargements BO agri (« Cahier des charges… » d'abord), puis paquet agriculture.gouv.fr
        bo = [(h, l) for h, l in cands if 'telechargement' in h]
        bo.sort(key=lambda x: not x[1].lower().startswith('cahier des charges'))
        bo += [(h, l) for h, l in cands if 'agriculture.gouv.fr/telecharger' in h]
        if not bo:
            ent['erreur'] = ('aucun téléchargement BO agri dans la section « Cahier des charges » de la fiche INAO'
                             + (' ; le lien mène à Légifrance, protégé par un défi anti-robot (Cloudflare) et donc inaccessible à un script'
                                if any('legifrance' in h for h, _ in cands) else ''))
            index[slug] = ent
            continue
        pdf = None
        for url, libelle in bo:
            pdf = obtenir(url, f'cahier des charges {slug}')
            if pdf and (pdf.startswith(b'%PDF') or texte_docx(pdf)):
                break
            pdf = None
        if not pdf:
            ent['erreur'] = 'téléchargement du cahier des charges en échec ou fichier non PDF (tous les liens BO agri essayés)'
            index[slug] = ent
            continue
        ent.update({'url_cdc': url, 'libelle_cdc': libelle})
        if pdf.startswith(b'%PDF'):
            tmp = CACHE / f'{slug}.pdf'
            tmp.write_bytes(pdf)
            txt = subprocess.run([PDFTOTEXT, '-enc', 'UTF-8', str(tmp), '-'], capture_output=True, check=True).stdout.decode('utf-8')
            extraction = 'pdftotext (poppler) -enc UTF-8, sans mise en page'
        else:
            txt = texte_docx(pdf)
            extraction = 'document Word (docx) : texte des paragraphes de word/document.xml (zipfile, bibliothèque standard)'
        # l'annexe des périodes transitoires liste des opérateurs nommément (noms de personnes, SIRET) : non reprise
        m = re.search(r"(Liste des bénéficiaires des périodes transitoires|Annexe : tableau des périodes transitoires)", txt)
        if m:
            txt = txt[:m.start()] + '[annexe des périodes transitoires (liste nominative d\'opérateurs) non reprise]\n'
            extraction += ' ; annexe nominative des périodes transitoires retirée'
        # coordonnées de contact (ODG, services) : masquées, elles ne servent à aucune donnée et peuvent être nominatives
        txt = re.sub(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[courriel masqué]', txt)
        txt = re.sub(r'(\+33\s?|\b0)[1-9]([ .-]?\d{2}){4}\b', '[téléphone masqué]', txt)
        extraction += ' ; courriels et téléphones masqués'
        (dest / f'{slug}.txt').write_text(txt, encoding='utf-8')
        ent.update({'sha256_pdf': hashlib.sha256(pdf).hexdigest(), 'octets_pdf': len(pdf), 'texte': f'donnees/sources-copiees/cdc/{slug}.txt',
                    'extraction': extraction})
        index[slug] = ent
        index_f.write_text(json.dumps(index, ensure_ascii=False, indent=1, sort_keys=True) + '\n', encoding='utf-8')
        JOURNAL.write_text(json.dumps(journal, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        print(slug, 'ok', libelle, flush=True)
    index_f.write_text(json.dumps(index, ensure_ascii=False, indent=1, sort_keys=True) + '\n', encoding='utf-8')


def main():
    (DON / '.gitignore').write_text('.cache/\n', encoding='utf-8')
    try:
        collecter_geo()
        collecter_cdc(set(sys.argv[1:]))
    finally:
        JOURNAL.write_text(json.dumps(journal, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
