#!/usr/bin/env python3
"""Auto-contrôle de donnees/ (S3) — ne remplace pas le banc (banc/controles/donnees.py) ni l'evaluator.

Vérifie : 47 AOP et slugs = référentiel copié ; répartition 15/8/7/7/5/3/2 ; champs du contrat et forme
{valeur, statut, source, date, raison} ; vocabulaire de statut ; « sourcé » => source résolue + date ISO <= aujourd'hui ;
« non vérifié » => raison ; avis jamais « sourcé » ; lait, ligne, régions 100 % sourcés ; profil 5 axes 0–4 ;
accords 2–6 du vocabulaire ; fichiers producteurs sans téléphone, courriel, adresse ni prénom ; empreintes des
fichiers sources de carte-aop-fromages inchangées depuis la copie ; déterminisme (deux constructions -> mêmes
empreintes). Code de sortie 1 au premier écart.
Usage : python3 scripts/donnees/verifier.py
"""
import datetime
import hashlib
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
DON = RACINE / 'donnees'
ecarts = []


def ko(msg):
    ecarts.append(msg)


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def norm(s):
    return unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()


def sorties():
    fichiers = sorted([DON / 'aop.json', DON / 'lignes.json', DON / 'sources.json', DON / 'taux-sources.json',
                       *(DON / 'producteurs').glob('*.json')])
    return {str(f.relative_to(RACINE)): sha(f) for f in fichiers}


def main():
    aujourdhui = datetime.date.today().isoformat()
    aop = json.loads((DON / 'aop.json').read_text(encoding='utf-8'))
    ref = json.loads((DON / 'sources-copiees' / 'aop-inao.json').read_text(encoding='utf-8'))['aop']
    sources = {s['id']: s for s in json.loads((DON / 'sources.json').read_text(encoding='utf-8'))}
    lignes = json.loads((DON / 'lignes.json').read_text(encoding='utf-8'))
    L = aop['aop']
    if len(L) != 47:
        ko(f'{len(L)} AOP au lieu de 47')
    if {a['slug'] for a in L} != {a['slug'] for a in ref}:
        ko('slugs différents du référentiel copié')
    attendu = {'chevre': 15, 'pressee-non-cuite': 8, 'persillee': 7, 'croute-lavee': 7, 'croute-fleurie': 5, 'pressee-cuite': 3, 'frais': 2}
    reel = {}
    for a in L:
        reel[a['ligne']['valeur']] = reel.get(a['ligne']['valeur'], 0) + 1
    if reel != attendu:
        ko(f'répartition {reel}')
    if {l['id']: l['nombre_stations'] for l in lignes} != attendu:
        ko('lignes.json : nombres de stations')
    frais = sorted(a['slug'] for a in L if a['ligne']['valeur'] == 'frais')
    if frais != ['brocciu', 'brousse-du-rove']:
        ko(f'ligne frais : {frais}')
    champs = ['nom', 'ligne', 'regions', 'lait', 'affinage', 'saison_reglementaire', 'saison_conseillee', 'profil_gout', 'accords', 'producteurs']
    facultatifs = ['id_denomination', 'traitement_lait', 'coordonnees']
    avis = {'saison_conseillee', 'profil_gout', 'accords'}
    for a in L:
        s = a['slug']
        if not re.match(r'^[a-z0-9]+(-[a-z0-9]+)*$', s):
            ko(f'{s} : slug')
        cites = set()
        for ch in champs + [f for f in facultatifs if f in a]:
            if ch not in a:
                ko(f'{s}.{ch} absent')
                continue
            x = a[ch]
            if set(x) != {'valeur', 'statut', 'source', 'date', 'raison'}:
                ko(f'{s}.{ch} : forme {sorted(x)}')
                continue
            st = x['statut']
            if st not in ('sourcé', 'interprété', 'non vérifié'):
                ko(f'{s}.{ch} : statut {st}')
            if x['source'] is not None:
                cites.add(x['source'])
                if x['source'] not in sources:
                    ko(f'{s}.{ch} : source {x["source"]} absente de sources.json')
            if not (isinstance(x['date'], str) and re.match(r'^\d{4}-\d{2}-\d{2}$', x['date']) and x['date'] <= aujourdhui):
                ko(f'{s}.{ch} : date {x["date"]}')
            if st == 'sourcé' and not x['source']:
                ko(f'{s}.{ch} : sourcé sans source')
            if st in ('non vérifié', 'interprété') and not (x['raison'] or '').strip():
                ko(f'{s}.{ch} : {st} sans raison')
            vide = x['valeur'] in (None, '', [], {})
            if vide and st != 'non vérifié':
                ko(f'{s}.{ch} : valeur vide sans statut non vérifié')
            if ch in avis and st == 'sourcé':
                ko(f'{s}.{ch} : avis marqué sourcé')
            if ch in ('lait', 'ligne', 'regions', 'nom') and st != 'sourcé':
                ko(f'{s}.{ch} : {st} (100 % sourcé attendu)')
        if set(a['lait']['valeur']) - {'vache', 'chèvre', 'brebis'} or not a['lait']['valeur']:
            ko(f'{s}.lait : {a["lait"]["valeur"]}')
        if not a['regions']['valeur'] or any(set(r) != {'code_insee', 'nom'} for r in a['regions']['valeur']):
            ko(f'{s}.regions')
        pg = a['profil_gout']['valeur']
        if set(pg) != {'fermete', 'lactique', 'fruite_noisette', 'affine_animal', 'piquant_sale'} or any(not isinstance(v, int) or not 0 <= v <= 4 for v in pg.values()):
            ko(f'{s}.profil_gout')
        if not 2 <= len(a['accords']['valeur']) <= 6:
            ko(f'{s}.accords')
        if not all(isinstance(m, int) and 1 <= m <= 12 for m in a['saison_conseillee']['valeur']):
            ko(f'{s}.saison_conseillee')
        if a['affinage']['statut'] == 'sourcé':
            af = a['affinage']['valeur']
            if set(af) != {'duree_min_jours', 'texte'} or not (af['duree_min_jours'] is None or isinstance(af['duree_min_jours'], int)):
                ko(f'{s}.affinage forme')
        if a['saison_reglementaire']['statut'] == 'sourcé':
            for p in a['saison_reglementaire']['valeur']['periodes']:
                if p['objet'] not in ('fabrication', 'commercialisation', 'estive'):
                    ko(f'{s}.saison_reglementaire objet')
        # l'index contient au moins toutes les sources citées dans un champ (et celles citées dans une raison)
        if not cites <= set(a['sources']) or any(x not in sources for x in a['sources']):
            ko(f'{s}.sources : index {sorted(a["sources"])} incomplet ou non résolu (cités {sorted(cites)})')
        pr = a['producteurs']['valeur']
        if pr['couverture'] not in ('complète', 'partielle', 'aucune liste publique'):
            ko(f'{s}.producteurs couverture')
        if pr['fichier']:
            f = RACINE / pr['fichier']
            d = json.loads(f.read_text(encoding='utf-8'))
            if len(d['producteurs']) != pr['nombre']:
                ko(f'{s} : nombre de producteurs')
            for p in d['producteurs']:
                if set(p) & {'telephone', 'email', 'adresse', 'courriel', 'horaires', 'description', 'image'}:
                    ko(f'{s} : champ personnel dans {f.name}')
                    break
            texte = f.read_text(encoding='utf-8')
            if re.search(r'@[a-z0-9-]+\.[a-z]{2,}|(?:\+33|\b0)[1-9](?:[ .-]?\d{2}){4}\b', texte):
                ko(f'{s} : courriel ou téléphone dans {f.name}')
    # prénoms résiduels dans les noms publiés
    sys.path.insert(0, str(Path(__file__).parent))
    import copier_sources as cs
    for f in sorted((DON / 'producteurs').glob('*.json')):
        for p in json.loads(f.read_text(encoding='utf-8'))['producteurs']:
            if not p['nom_masque'] and cs.motif_personne(p['nom_structure']):
                ko(f'{f.name} : nom non masqué suspect')
    # sources
    for sid, so in sources.items():
        for k in ('id', 'titre', 'editeur', 'url', 'reference', 'date_publication', 'date_consultation'):
            if k not in so:
                ko(f'sources.json {sid} : {k} absent')
        if so['date_consultation'] and so['date_consultation'] > aujourdhui:
            ko(f'sources.json {sid} : date future')
        if sid.startswith('cdc-') and not (so.get('date_publication') and so.get('reference')
                                           and not so['reference'].startswith('Accéder')):
            ko(f'sources.json {sid} : cahier des charges sans référence ou date de publication')
    # empreintes des sources lues
    for e in json.loads((DON / 'origine.json').read_text(encoding='utf-8')):
        p = Path(e['chemin_source'])
        if not p.exists() or sha(p) != e['sha256']:
            ko(f'empreinte modifiée ou source absente : {p}')
        if sha(RACINE / e['chemin_copie']) != e['sha256_copie']:
            ko(f'copie modifiée : {e["chemin_copie"]}')
    # déterminisme : deux constructions -> mêmes empreintes
    avant = sorties()
    for _ in range(2):
        subprocess.run([sys.executable, str(Path(__file__).parent / 'construire.py')], check=True, capture_output=True)
        if sorties() != avant:
            ko('construction non déterministe (empreintes différentes)')
    print(json.dumps({'ecarts': ecarts, 'empreintes_sorties': avant}, ensure_ascii=False, indent=1) if ecarts else
          f'OK — 47 AOP, {reel}, {len(avant)} fichiers de sortie identiques sur deux constructions')
    sys.exit(1 if ecarts else 0)


if __name__ == '__main__':
    main()
