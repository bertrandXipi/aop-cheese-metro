#!/usr/bin/env python3
"""Auto-contrôle de S4 — complète banc/controles/proximite.py (attentes, antériorité, sections de la méthode).

Vérifie : 1081 paires, distance 0–1 = somme des contributions, 2 ou 3 raisons ; chaque AOP sur exactement une ligne,
celle de sa famille ; ordre des stations = celui que recalcule l'algorithme ; correspondances entre lignes différentes,
motif et justification présents, total = meta ; parcours existant pour chacune des 47 × 46 paires ordonnées ;
empreinte de donnees/aop.json ; déterminisme (deux calculs -> mêmes empreintes que donnees/). Code 1 au premier écart.
Usage : python3 scripts/proximite/verifier.py
"""
import hashlib
import itertools
import json
import subprocess
import sys
import tempfile
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
DON = RACINE / 'donnees'
CALCUL = RACINE / 'scripts' / 'proximite' / 'calculer.py'
FICHIERS = ['proximite.json', 'reseau.json']
ecarts = []


def ko(msg):
    ecarts.append(msg)


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main():
    aop = json.loads((DON / 'aop.json').read_text(encoding='utf-8'))['aop']
    prox = json.loads((DON / 'proximite.json').read_text(encoding='utf-8'))
    res = json.loads((DON / 'reseau.json').read_text(encoding='utf-8'))
    slugs = sorted(a['slug'] for a in aop)
    famille = {a['slug']: a['ligne']['valeur'] for a in aop}

    paires = {(p['a'], p['b']): p for p in prox['paires']}
    if set(paires) != set(itertools.combinations(slugs, 2)):
        ko(f"{len(paires)} paires, attendu les {len(slugs) * (len(slugs) - 1) // 2} paires a < b")
    for (a, b), p in paires.items():
        if not 0 <= p['distance'] <= 1:
            ko(f'{a}/{b} : distance hors 0–1')
        if abs(sum(p['contributions'].values()) - p['distance']) > 1e-5:
            ko(f'{a}/{b} : contributions ≠ distance')
        if not 2 <= len(p['raisons']) <= 3:
            ko(f'{a}/{b} : {len(p["raisons"])} raisons')

    place = {}
    for l in res['lignes']:
        for s in l['stations']:
            place.setdefault(s, []).append(l['id'])
    for s in slugs:
        if place.get(s) != [famille[s]]:
            ko(f'{s} : lignes {place.get(s)} au lieu de [{famille[s]}]')

    sys.path.insert(0, str(CALCUL.parent))
    import calculer
    d = {}
    for (a, b), p in paires.items():
        d[a, b] = d[b, a] = p['distance']
    for l in res['lignes']:
        if l['stations'] != calculer.chemin_minimal(sorted(l['stations']), d):
            ko(f"ligne {l['id']} : ordre différent de celui de l'algorithme")

    voisins = {s: set() for s in slugs}
    for l in res['lignes']:
        for x, y in zip(l['stations'], l['stations'][1:]):
            voisins[x].add(y)
            voisins[y].add(x)
    for c in res['correspondances']:
        if famille[c['a']] == famille[c['b']]:
            ko(f"{c['id']} : même ligne")
        if c['motif'] not in ('gout', 'texture', 'accords') or not c['justification'].strip():
            ko(f"{c['id']} : motif ou justification")
        voisins[c['a']].add(c['b'])
        voisins[c['b']].add(c['a'])
    if res['meta']['nb_correspondances'] != len(res['correspondances']):
        ko('meta.nb_correspondances faux')
    sans_parcours = 0
    for depart in slugs:
        vus, pile = set(), [depart]
        while pile:
            s = pile.pop()
            if s not in vus:
                vus.add(s)
                pile.extend(voisins[s] - vus)
        sans_parcours += len(slugs) - len(vus)
    if sans_parcours:
        ko(f'{sans_parcours} paires ordonnées sans parcours')
    if res['empreinte_entrees'] != sha(DON / 'aop.json'):
        ko('empreinte_entrees ≠ sha256(donnees/aop.json)')

    ref = {f: sha(DON / f) for f in FICHIERS}
    for _ in range(2):
        with tempfile.TemporaryDirectory() as t:
            subprocess.run([sys.executable, str(CALCUL), '--sortie', t], check=True, capture_output=True)
            if {f: sha(Path(t) / f) for f in FICHIERS} != ref:
                ko('calcul non déterministe ou donnees/ pas à jour')

    if ecarts:
        print(json.dumps({'ecarts': ecarts}, ensure_ascii=False, indent=1))
    else:
        print(f"OK — {len(paires)} paires, {len(res['correspondances'])} correspondances, "
              f"{len(slugs) * (len(slugs) - 1)} parcours, sorties identiques sur deux calculs")
    sys.exit(1 if ecarts else 0)


if __name__ == '__main__':
    main()
