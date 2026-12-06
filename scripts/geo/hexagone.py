"""Contour d'ensemble de la France (union des départements de app/geo/france.min.geojson), simplifié,
pour le fromage en 3D du premier niveau. Sortie : app/geo/hexagone.min.geojson
Usage : python3 scripts/geo/hexagone.py   (demande shapely)
"""
import json
from pathlib import Path

from shapely.geometry import mapping, shape
from shapely.ops import unary_union

RACINE = Path(__file__).resolve().parents[2]
deps = json.loads((RACINE / "app/geo/france.min.geojson").read_text())["features"]
# petit tampon pour refermer les interstices entre départements simplifiés séparément
union = unary_union([shape(f["geometry"]).buffer(0.01) for f in deps]).buffer(-0.01)
union = union.simplify(0.03, preserve_topology=True)
polys = [p for p in getattr(union, "geoms", [union]) if p.area > 0.05]
geom = {"type": "MultiPolygon", "coordinates": [mapping(p)["coordinates"][:1] for p in polys]}
arrondi = lambda c: [[[round(x, 3), round(y, 3)] for x, y in anneau] for anneau in c]
geom["coordinates"] = [arrondi(p) for p in geom["coordinates"]]
(RACINE / "app/geo/hexagone.min.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"source": "union des départements, Etalab / © contributeurs OpenStreetMap (ODbL)"}, "geometry": geom}]}) + "\n")
print(f"{len(polys)} polygones, {sum(len(p.exterior.coords) for p in polys)} points")
