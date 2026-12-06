"""Grille d'altitudes de la France (pas de 0,2°) pour la maquette « croûte en relief ».

Points dans le contour de app/geo/hexagone.min.geojson, altitude EU-DEM 25 m via api.opentopodata.org
(100 points par requête, 1 requête par seconde). Hors de France : 0.
Sortie : app/data/relief.json  {lon0, lat0, pas, nx, ny, z: [ligne par ligne, du sud au nord]}
Usage : python3 scripts/geo/relief.py
"""
import json
import subprocess
import time
from pathlib import Path

RACINE = Path(__file__).resolve().parents[2]
PAS, LON0, LAT0, LON1, LAT1 = 0.2, -5.2, 41.3, 9.6, 51.2
API = "https://api.opentopodata.org/v1/eudem25m?locations="


def dedans(x, y, anneau):
    r = False
    for i in range(len(anneau)):
        (x1, y1), (x2, y2) = anneau[i], anneau[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            r = not r
    return r


geom = json.loads((RACINE / "app/geo/hexagone.min.geojson").read_text())["features"][0]["geometry"]
anneaux = [p[0] for p in geom["coordinates"]]
nx, ny = round((LON1 - LON0) / PAS) + 1, round((LAT1 - LAT0) / PAS) + 1
z = [[0] * nx for _ in range(ny)]
pts = [(i, j) for j in range(ny) for i in range(nx) if any(dedans(LON0 + i * PAS, LAT0 + j * PAS, a) for a in anneaux)]
print(f"{len(pts)} points dans la France, {len(pts) // 100 + 1} requêtes")
for k in range(0, len(pts), 100):
    lot = pts[k:k + 100]
    q = "|".join(f"{LAT0 + j * PAS:.3f},{LON0 + i * PAS:.3f}" for i, j in lot)
    rep = json.loads(subprocess.run(["curl", "-s", "--max-time", "60", API + q], capture_output=True, text=True, check=True).stdout)
    for (i, j), r in zip(lot, rep["results"]):
        z[j][i] = max(0, round(r["elevation"] or 0))
    time.sleep(1.1)
(RACINE / "app/data/relief.json").write_text(json.dumps({"source": "EU-DEM 25 m via api.opentopodata.org, un point tous les 0,2°", "lon0": LON0, "lat0": LAT0, "pas": PAS, "nx": nx, "ny": ny, "z": z}) + "\n")
print("ok")
