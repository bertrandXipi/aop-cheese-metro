"""Altitude moyenne de chaque aire AOP, pour la meule en 3D (piste « Ligne directe », premier niveau).

Pour chaque aire (app/geo/zones-aop.min.geojson), une grille d'au plus 100 points tirés à l'intérieur du contour,
interrogée sur le modèle numérique de terrain EU-DEM 25 m via l'API publique OpenTopoData (1 requête par seconde).
Sortie : app/data/altitudes.json (moyenne, médiane, min, max, nombre de points). Valeurs calculées, pas officielles.
Usage : python3 scripts/geo/altitudes.py
"""
import json
import math
import statistics
import time
import subprocess
from datetime import date
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
ZONES = RACINE / "app/geo/zones-aop.min.geojson"
SORTIE = RACINE / "app/data/altitudes.json"
API = "https://api.opentopodata.org/v1/eudem25m?locations="
POINTS = 100


def dedans(x, y, anneau):
    res = False
    for i in range(len(anneau)):
        x1, y1 = anneau[i]
        x2, y2 = anneau[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            res = not res
    return res


def dans_zone(x, y, geom):
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    return any(dedans(x, y, p[0]) and not any(dedans(x, y, t) for t in p[1:]) for p in polys)


def echantillon(geom):
    pts = [p for poly in (geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]) for p in poly[0]]
    x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
    y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
    # grille de plus en plus fine jusqu'à avoir assez de points dans le contour
    for n in range(6, 60, 2):
        g = [(x0 + (x1 - x0) * (i + .5) / n, y0 + (y1 - y0) * (j + .5) / n) for i in range(n) for j in range(n)]
        dans = [p for p in g if dans_zone(p[0], p[1], geom)]
        if len(dans) >= POINTS:
            pas = len(dans) / POINTS
            return [dans[int(k * pas)] for k in range(POINTS)]
    return dans or [((x0 + x1) / 2, (y0 + y1) / 2)]


def altitudes(points):
    q = "|".join(f"{y:.5f},{x:.5f}" for x, y in points)
    # curl plutôt qu'urllib : le Python de macOS n'a pas toujours ses certificats racine installés
    rep = json.loads(subprocess.run(["curl", "-s", "--max-time", "60", API + q], capture_output=True, text=True, check=True).stdout)
    return [res["elevation"] for res in rep["results"] if res["elevation"] is not None]


def main():
    zones = json.loads(ZONES.read_text())
    out = {}
    for f in zones["features"]:
        slug = f["properties"]["slug"]
        pts = echantillon(f["geometry"])
        alt = altitudes(pts)
        time.sleep(1.1)
        out[slug] = {"moyenne": round(statistics.mean(alt)), "mediane": round(statistics.median(alt)), "min": round(min(alt)), "max": round(max(alt)), "points": len(alt)}
        print(f"{slug:32} {out[slug]['moyenne']:5} m  ({out[slug]['min']}–{out[slug]['max']}, {len(alt)} points)")
    SORTIE.write_text(json.dumps({
        "date": date.today().isoformat(),
        "source": "EU-DEM 25 m (Copernicus) via api.opentopodata.org, échantillon d'au plus 100 points dans chaque aire INAO simplifiée",
        "statut": "calculé par le projet, non officiel",
        "altitudes": out,
    }, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
