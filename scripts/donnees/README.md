# Données des 47 AOP — commandes

Régénérer `donnees/` (sans réseau, depuis les entrées versionnées) :

```bash
python3 scripts/donnees/construire.py   # aop.json, lignes.json, sources.json, producteurs/, taux-sources.json
python3 scripts/donnees/verifier.py     # auto-contrôle du contrat + deux constructions -> mêmes empreintes
```

Étapes amont, à ne relancer que pour rafraîchir les sources :

```bash
python3 scripts/donnees/copier_sources.py   # lit ~/Sites/carte-aop-fromages/data (lecture seule) -> donnees/sources-copiees/, donnees/origine.json
python3 scripts/donnees/collecter.py        # réseau : geo.api.gouv.fr + fiches produit INAO + cahiers des charges (BO agri)
```

- `collecter.py` : une requête à la fois, 6 s entre deux requêtes, robots.txt lu pour chaque hôte, agent identifié,
  cache local `donnees/.cache/` (non versionné). Journal : `donnees/sources-copiees/journal-requetes.json`.
  Texte des cahiers des charges : `donnees/sources-copiees/cdc/<slug>.txt` (pdftotext), index et empreintes des PDF
  dans `donnees/sources-copiees/cdc/index.json`.
- Saisies relues par `construire.py` :
  - `donnees/saisie/cdc-extraits.json` : faits relevés dans les cahiers des charges (lait, affinage, saison
    réglementaire, description) avec citation exacte ; une citation absente du texte du cahier arrête la construction ;
  - `donnees/saisie/interpretations.json` : avis du projet (profil de goût, accords, saison conseillée), statut
    « interprété », avec la base de chaque avis.
- `prenoms.txt` : liste servant à masquer les noms de personnes dans les noms de producteurs (`copier_sources.py`).
