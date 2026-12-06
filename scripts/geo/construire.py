#!/usr/bin/env python3
"""S5 — géojson simplifiés servis par la vue carte.

Entrées : donnees/sources-copiees/zones-aop.geojson (aires INAO, Licence Ouverte 2.0),
          donnees/sources-copiees/geo/departements-1000m.geojson (contours Etalab, ODbL, © contributeurs OpenStreetMap),
          donnees/aop.json (slug ↔ id_denomination).
Sorties : app/geo/zones-aop.min.geojson (47 aires, properties.slug), app/geo/france.min.geojson (départements de métropole).
Simplification Douglas-Peucker en degrés, coordonnées arrondies. Déterministe, sans réseau.
Usage : python3 scripts/geo/construire.py
"""
import json
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
COP = RACINE / 'donnees' / 'sources-copiees'
SORTIE = RACINE / 'app' / 'geo'
TOL_ZONES = 0.012
TOL_FRANCE = 0.02
DECIMALES = 3
AIRE_MIN = 0.0004  # en degrés² : îlots plus petits retirés (sauf le plus grand anneau de chaque aire)


def dp(points, tol):
    """Douglas-Peucker itératif sur une liste de [lon, lat]."""
    if len(points) < 3:
        return points
    garder = [False] * len(points)
    garder[0] = garder[-1] = True
    pile = [(0, len(points) - 1)]
    while pile:
        i, j = pile.pop()
        (x1, y1), (x2, y2) = points[i], points[j]
        dx, dy = x2 - x1, y2 - y1
        n2 = dx * dx + dy * dy
        pire, k_pire = -1.0, -1
        for k in range(i + 1, j):
            x, y = points[k]
            if n2 == 0:
                dist = (x - x1) ** 2 + (y - y1) ** 2
            else:
                t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / n2))
                dist = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if dist > pire:
                pire, k_pire = dist, k
        if k_pire >= 0 and pire > tol * tol:
            garder[k_pire] = True
            pile.extend([(i, k_pire), (k_pire, j)])
    return [p for p, g in zip(points, garder) if g]


def aire(anneau):
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(anneau, anneau[1:]))) / 2


def anneau(r, tol):
    s = dp(r, tol)
    s = [[round(x, DECIMALES), round(y, DECIMALES)] for x, y in s]
    dedup = [p for i, p in enumerate(s) if i == 0 or p != s[i - 1]]
    if dedup[0] != dedup[-1]:
        dedup.append(dedup[0])
    return dedup if len(dedup) >= 4 else None


def simplifier(geom, tol):
    polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
    sortie = []
    for poly in polys:
        ext = anneau(poly[0], tol)
        if ext:
            sortie.append([ext] + [t for t in (anneau(h, tol) for h in poly[1:]) if t and aire(t) >= AIRE_MIN])
    if not sortie:
        return None
    plus_grand = max(sortie, key=lambda p: aire(p[0]))
    sortie = [p for p in sortie if p is plus_grand or aire(p[0]) >= AIRE_MIN]
    return {'type': 'MultiPolygon', 'coordinates': sortie}


def ecrire(p, obj):
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def main():
    aop = json.loads((RACINE / 'donnees' / 'aop.json').read_text(encoding='utf-8'))['aop']
    slug_de = {a['id_denomination']['valeur']: a['slug'] for a in aop}
    zones = json.loads((COP / 'zones-aop.geojson').read_text(encoding='utf-8'))['features']
    feats = []
    for f in sorted(zones, key=lambda f: slug_de[f['properties']['id_denom']]):
        g = simplifier(f['geometry'], TOL_ZONES)
        feats.append({'type': 'Feature', 'properties': {'slug': slug_de[f['properties']['id_denom']]}, 'geometry': g})
    deps = json.loads((COP / 'geo' / 'departements-1000m.geojson').read_text(encoding='utf-8'))['features']
    fr = []
    for f in sorted(deps, key=lambda f: f['properties']['code']):
        if f['properties']['code'].startswith(('97', '98')):  # outre-mer : aucune AOP fromagère
            continue
        g = simplifier(f['geometry'], TOL_FRANCE)
        if g:
            fr.append({'type': 'Feature', 'properties': {'code': f['properties']['code']}, 'geometry': g})
    SORTIE.mkdir(parents=True, exist_ok=True)
    ecrire(SORTIE / 'zones-aop.min.geojson', {
        'type': 'FeatureCollection',
        'source': "INAO, Délimitation des aires géographiques des SIQO (data.gouv.fr, Licence Ouverte 2.0), simplifié",
        'features': feats})
    ecrire(SORTIE / 'france.min.geojson', {
        'type': 'FeatureCollection',
        'source': "Etalab, Contours administratifs 2025 (data.gouv.fr), © contributeurs OpenStreetMap, ODbL ; simplifié, base dérivée sous ODbL",
        'features': fr})
    for n in ('zones-aop.min.geojson', 'france.min.geojson'):
        print(n, (SORTIE / n).stat().st_size // 1024, 'Ko')


if __name__ == '__main__':
    main()
