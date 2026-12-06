# Data for the 47 PDO cheeses — commands

Rebuild `donnees/` (no network, from the versioned inputs):

```bash
python3 scripts/donnees/construire.py   # aop.json, lignes.json, sources.json, producteurs/, taux-sources.json
python3 scripts/donnees/verifier.py     # contract self-check + two builds -> identical hashes
```

Upstream steps, to re-run only when refreshing the sources:

```bash
python3 scripts/donnees/copier_sources.py   # reads ~/Sites/carte-aop-fromages/data (read-only) -> donnees/sources-copiees/, donnees/origine.json
python3 scripts/donnees/collecter.py        # network: geo.api.gouv.fr + INAO product pages + specifications (BO agri)
```

- `collecter.py`: one request at a time, 6 s between requests, robots.txt read for each host, identified user agent,
  local cache `donnees/.cache/` (not versioned). Log: `donnees/sources-copiees/journal-requetes.json`.
  Specification text (cahiers des charges): `donnees/sources-copiees/cdc/<slug>.txt` (pdftotext), PDF index and hashes
  in `donnees/sources-copiees/cdc/index.json`.
- Manual inputs read by `construire.py`:
  - `donnees/saisie/cdc-extraits.json`: facts taken from the specifications (milk, ripening, regulatory season,
    description) with an exact quote; a quote missing from the specification text stops the build;
  - `donnees/saisie/interpretations.json`: the project's own opinions (taste profile, pairings, recommended season),
    with status "interprété" (interpreted) and the basis for each opinion.
- `prenoms.txt`: list of first names used to mask personal names inside producer names (`copier_sources.py`).
