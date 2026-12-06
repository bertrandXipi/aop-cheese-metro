#!/usr/bin/env python3
"""S4 — proximité entre fromages, ordre des stations, correspondances.

Entrées : donnees/aop.json (profil de goût 5 axes 0–4, accords, lait, ligne).
Sorties : donnees/proximite.json (1081 paires), donnees/reseau.json (7 lignes ordonnées + correspondances).
Méthode expliquée dans methode-proximite.md. Déterministe, sans réseau, bibliothèque standard seulement.

Usage : python3 scripts/proximite/calculer.py [--ponderations axes=0.7,accords=0.2,lait=0.1] [--sortie DOSSIER]
"""
import argparse
import hashlib
import itertools
import json
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
DON = RACINE / 'donnees'
VERSION = 1

AXES = ['fermete', 'lactique', 'fruite_noisette', 'affine_animal', 'piquant_sale']
NOM_AXE = {'fermete': 'fermeté', 'lactique': 'lactique', 'fruite_noisette': 'fruité-noisette',
           'affine_animal': 'affiné-animal', 'piquant_sale': 'piquant-salé'}
# axes de goût regroupés pour le motif d'une correspondance ; la fermeté porte la texture
GROUPE = {'fermete': 'texture', 'lactique': 'gout', 'fruite_noisette': 'gout', 'affine_animal': 'gout',
          'piquant_sale': 'gout', 'accords': 'accords', 'lait': 'gout'}
PONDERATIONS = {'axes': 0.70, 'accords': 0.20, 'lait': 0.10}
# correspondances en plus de l'arbre qui relie les lignes : plus proche voisin hors ligne sous ce seuil
SEUIL_VOISIN = 0.20
MAX_PAR_STATION = 2

NOM_ACCORD = {
    'biere': 'bière', 'charcuterie': 'charcuterie', 'cidre-poire': 'cidre ou poiré', 'confiture-miel': 'confiture ou miel',
    'eau-de-vie-marc': 'eau-de-vie ou marc', 'fruits-frais': 'fruits frais', 'fruits-secs-noix': 'fruits secs et noix',
    'pain-de-seigle-complet': 'pain de seigle ou complet', 'pomme-de-terre': 'pomme de terre',
    'vin-blanc-moelleux-liquoreux': 'vin blanc moelleux', 'vin-blanc-sec': 'vin blanc sec',
    'vin-doux-naturel': 'vin doux naturel', 'vin-effervescent': 'vin effervescent', 'vin-jaune-oxydatif': 'vin jaune',
    'vin-rouge-charpente': 'vin rouge charpenté', 'vin-rouge-leger': 'vin rouge léger'}


def jaccard(x, y):
    x, y = set(x), set(y)
    return len(x & y) / len(x | y) if x | y else 1.0


def contributions(a, b, w):
    """Part de chaque composante dans la distance (somme = distance, 0–1)."""
    pa, pb = a['profil_gout']['valeur'], b['profil_gout']['valeur']
    c = {ax: round(w['axes'] / len(AXES) * abs(pa[ax] - pb[ax]) / 4, 6) for ax in AXES}
    c['accords'] = round(w['accords'] * (1 - jaccard(a['accords']['valeur'], b['accords']['valeur'])), 6)
    c['lait'] = round(w['lait'] * (1 - jaccard(a['lait']['valeur'], b['lait']['valeur'])), 6)
    return c


def liste_fr(mots):
    mots = list(mots)
    return mots[0] if len(mots) == 1 else ', '.join(mots[:-1]) + ' et ' + mots[-1]


def raisons(a, b):
    pa, pb = a['profil_gout']['valeur'], b['profil_gout']['valeur']
    ecart = sum(abs(pa[ax] - pb[ax]) for ax in AXES)
    r = []
    if ecart <= 2:
        r.append(f"Profils de goût très proches : {ecart} point{'s' if ecart > 1 else ''} d'écart sur 20.")
    else:
        pire = max(AXES, key=lambda ax: (abs(pa[ax] - pb[ax]), -AXES.index(ax)))
        r.append(f"Profils de goût à {ecart} points d'écart sur 20, surtout en {NOM_AXE[pire]} ({pa[pire]} contre {pb[pire]}).")
    communs = sorted(set(a['accords']['valeur']) & set(b['accords']['valeur']))
    if communs:
        r.append(f"Accords partagés : {liste_fr(NOM_ACCORD[x] for x in communs[:3])}.")
    else:
        r.append("Aucun accord en commun.")
    la, lb = a['lait']['valeur'], b['lait']['valeur']
    if set(la) & set(lb):
        r.append(f"Lait de {liste_fr(sorted(set(la) & set(lb)))} des deux côtés.")
    else:
        r.append(f"Laits différents : {liste_fr(la)} et {liste_fr(lb)}.")
    return r


def motif(contrib, w):
    """Composante où les deux fromages se ressemblent le plus (écart relatif le plus faible)."""
    poids = {'texture': w['axes'] / len(AXES), 'gout': w['axes'] * 4 / len(AXES) + w['lait'], 'accords': w['accords']}
    somme = {g: 0.0 for g in poids}
    for k, v in contrib.items():
        somme[GROUPE[k]] += v
    return min(poids, key=lambda g: (somme[g] / poids[g], ['gout', 'texture', 'accords'].index(g)))


def chemin_minimal(stations, d):
    """Chemin hamiltonien de longueur totale minimale (programmation dynamique exacte, ≤ 15 stations).
    Égalités départagées par l'ordre alphabétique ; sens choisi pour commencer par le plus petit slug d'extrémité."""
    n = len(stations)
    if n <= 2:
        return list(stations)
    INF = float('inf')
    meilleur = [[INF] * n for _ in range(1 << n)]
    prec = [[-1] * n for _ in range(1 << n)]
    for i in range(n):
        meilleur[1 << i][i] = 0.0
    for masque in range(1 << n):
        for j in range(n):
            cout = meilleur[masque][j]
            if cout == INF:
                continue
            for k in range(n):
                if masque & (1 << k):
                    continue
                m2 = masque | (1 << k)
                c2 = round(cout + d[stations[j], stations[k]], 9)
                if c2 < meilleur[m2][k]:
                    meilleur[m2][k] = c2
                    prec[m2][k] = j
    plein = (1 << n) - 1
    fin = min(range(n), key=lambda j: (meilleur[plein][j], j))
    ordre, masque = [], plein
    while fin != -1:
        ordre.append(stations[fin])
        fin, masque = prec[masque][fin], masque ^ (1 << fin)
    ordre.reverse()
    return ordre if ordre[0] <= ordre[-1] else ordre[::-1]


def calculer(aop, w):
    par_slug = {a['slug']: a for a in aop}
    slugs = sorted(par_slug)
    paires, d = [], {}
    for x, y in itertools.combinations(slugs, 2):
        c = contributions(par_slug[x], par_slug[y], w)
        dist = round(sum(c.values()), 6)
        d[x, y] = d[y, x] = dist
        paires.append({'a': x, 'b': y, 'distance': dist, 'contributions': c, 'raisons': raisons(par_slug[x], par_slug[y])})
    ligne_de = {s: par_slug[s]['ligne']['valeur'] for s in slugs}
    ids_lignes = sorted(set(ligne_de.values()))
    lignes = [{'id': l, 'stations': chemin_minimal([s for s in slugs if ligne_de[s] == l], d)} for l in ids_lignes]

    # 1) arbre couvrant minimal des lignes (Kruskal) : la meilleure paire entre deux lignes, tant qu'elle relie deux groupes
    croisees = sorted(((d[x, y], x, y) for x, y in itertools.combinations(slugs, 2) if ligne_de[x] != ligne_de[y]))
    groupe = {l: l for l in ids_lignes}

    def racine(l):
        while groupe[l] != l:
            l = groupe[l]
        return l

    choisies, usage = [], {s: 0 for s in slugs}
    for dist, x, y in croisees:
        rx, ry = racine(ligne_de[x]), racine(ligne_de[y])
        if rx != ry:
            groupe[ry] = rx
            choisies.append((x, y, 'arbre'))
            usage[x] += 1
            usage[y] += 1
    # 2) pour chaque station, son plus proche voisin hors de sa ligne, sous le seuil, des plus proches aux moins proches,
    #    sans dépasser MAX_PAR_STATION correspondances par station
    voisin = {s: min((t for t in slugs if ligne_de[t] != ligne_de[s]), key=lambda t: (d[s, t], t)) for s in slugs}
    deja = {tuple(sorted((x, y))) for x, y, _ in choisies}
    for dist, x, y in croisees:
        if dist > SEUIL_VOISIN:
            break
        if (voisin[x] == y or voisin[y] == x) and (x, y) not in deja \
                and usage[x] < MAX_PAR_STATION and usage[y] < MAX_PAR_STATION:
            choisies.append((x, y, 'voisins'))
            deja.add((x, y))
            usage[x] += 1
            usage[y] += 1

    index = {(p['a'], p['b']): p for p in paires}
    corr = []
    for i, (x, y, regle) in enumerate(sorted(choisies, key=lambda t: (d[t[0], t[1]], t[0], t[1])), 1):
        a, b = sorted((x, y))
        p = index[a, b]
        quoi = ("plus courte liaison entre la ligne " + ligne_de[a] + " et la ligne " + ligne_de[b]
                + " encore séparées") if regle == 'arbre' else "l'un est le plus proche voisin de l'autre hors de sa ligne"
        corr.append({'id': f'C{i:02d}', 'a': a, 'b': b, 'distance': p['distance'], 'motif': motif(p['contributions'], w),
                     'regle': regle, 'justification': f"{par_slug[a]['nom']} – {par_slug[b]['nom']} : {quoi}. " + ' '.join(p['raisons'])})
    return paires, lignes, corr, d


def connexe(slugs, lignes, corr):
    voisins = {s: set() for s in slugs}
    for l in lignes:
        for x, y in zip(l['stations'], l['stations'][1:]):
            voisins[x].add(y)
            voisins[y].add(x)
    for c in corr:
        voisins[c['a']].add(c['b'])
        voisins[c['b']].add(c['a'])
    vus, pile = set(), [slugs[0]]
    while pile:
        s = pile.pop()
        if s not in vus:
            vus.add(s)
            pile.extend(voisins[s] - vus)
    return len(vus) == len(slugs)


def ecrire(p, obj):
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ponderations', help='ex. axes=0.6,accords=0.3,lait=0.1')
    ap.add_argument('--sortie', default=str(DON))
    args = ap.parse_args()
    w = dict(PONDERATIONS)
    if args.ponderations:
        for kv in args.ponderations.split(','):
            k, v = kv.split('=')
            w[k] = float(v)
    brut = (DON / 'aop.json').read_bytes()
    aop = json.loads(brut)['aop']
    paires, lignes, corr, _ = calculer(aop, w)
    slugs = sorted(a['slug'] for a in aop)
    sortie = Path(args.sortie)
    sortie.mkdir(parents=True, exist_ok=True)
    ecrire(sortie / 'proximite.json', {'version': VERSION, 'ponderations': w, 'paires': paires})
    ecrire(sortie / 'reseau.json', {
        'version': VERSION, 'empreinte_entrees': hashlib.sha256(brut).hexdigest(), 'ponderations': w,
        'lignes': lignes, 'correspondances': corr,
        'meta': {'nb_correspondances': len(corr), 'dont_arbre': sum(c['regle'] == 'arbre' for c in corr),
                 'dont_voisins': sum(c['regle'] == 'voisins' for c in corr), 'seuil_voisins': SEUIL_VOISIN,
                 'max_par_station': MAX_PAR_STATION, 'connexe': connexe(slugs, lignes, corr)}})
    print(f"{len(paires)} paires, {len(corr)} correspondances -> {sortie}")


if __name__ == '__main__':
    main()
