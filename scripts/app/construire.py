#!/usr/bin/env python3
"""Données servies par l'app (app/data/), tirées de donnees/ : JSON compacts, rien d'autre que ce que l'app lit.

Sorties : app/data/aop.json, app/data/reseau.json, app/data/sources.json (sources citées, sans les pages consultées).
Usage : python3 scripts/app/construire.py
"""
import json
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
DON = RACINE / 'donnees'
SORTIE = RACINE / 'app' / 'data'
CHAMPS = ['nom', 'ligne', 'regions', 'lait', 'affinage', 'saison_reglementaire', 'saison_conseillee',
          'profil_gout', 'accords', 'producteurs', 'coordonnees']


def lire(n):
    return json.loads((DON / n).read_text(encoding='utf-8'))


def ecrire(n, obj):
    (SORTIE / n).write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def main():
    SORTIE.mkdir(parents=True, exist_ok=True)
    aop = lire('aop.json')
    sortie = []
    for a in aop['aop']:
        x = {'slug': a['slug']}
        for c in CHAMPS:
            v = dict(a[c])
            v.pop('date', None)
            x[c] = v
        x['producteurs']['valeur'] = {k: v for k, v in x['producteurs']['valeur'].items() if k != 'fichier'}
        x['sources'] = a['sources']
        sortie.append(x)
    ecrire('aop.json', {'version': aop['version'], 'date': aop['date'], 'aop': sortie})
    reseau = lire('reseau.json')
    ecrire('reseau.json', {k: reseau[k] for k in ('version', 'lignes', 'correspondances', 'meta')})
    cites = {s for a in aop['aop'] for s in a['sources']} | {a[c]['source'] for a in aop['aop'] for c in CHAMPS if a[c].get('source')}
    ecrire('sources.json', [{k: s[k] for k in ('id', 'titre', 'editeur', 'url', 'reference', 'date_publication', 'date_consultation')}
                            for s in lire('sources.json') if s['id'] in cites])
    for n in ('aop.json', 'reseau.json', 'sources.json'):
        print(n, (SORTIE / n).stat().st_size // 1024, 'Ko')


if __name__ == '__main__':
    main()
