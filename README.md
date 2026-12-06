# The AOP Cheese Metro

**Live demo: https://bertrandxipi.github.io/aop-cheese-metro/** · the ten identity routes: [/identite/maquettes/](https://bertrandxipi.github.io/aop-cheese-metro/identite/maquettes/)

![The 47 French AOP cheeses as a metro map](docs/hero.png)

France's 47 protected-origin (AOP) cheeses, drawn as a metro map. One line per cheese family (goat, bloomy rind,
washed rind, fresh, blue, cooked pressed, uncooked pressed), dotted transfers between cheeses that are close in
taste, texture or pairings. Zoom in and the schematic plan lands on the real map of France, each cheese on its
official INAO appellation area. *(The interface is in French: it is made for a French audience.)*

## Human idea, AI hands

This is the kind of project I use to show how I work with AI. AI on its own produces something average and
generic. What makes this one work came from decisions a model would not take for you:

| Step | What AI did | What I decided |
|---|---|---|
| Concept | — | Cheese families as metro lines, taste proximity as transfers, the schematic plan that "lands" on real geography |
| Data | Read the INAO specifications and official registers, wrote the scripts, sourced every value | Every field carries a status: `sourced`, `interpreted` or `unverified`. Taste profiles and pairings are flagged as *our* interpretation, never passed off as official |
| Proximity | Computed 1,081 cheese pairs from the data | Kept only 13 transfers that a cheese lover would agree with; documented the one expected relation the model does not find instead of forcing it ([method](methode-proximite.md)) |
| Map engine | Wrote an octilinear layout engine (45°/90° segments, label collision) and ran many layouts | Picked the readable one; rejected the 3D "France-shaped cheese" view: spectacular, not useful |
| Identity | Benchmarked 13 cases, produced **10 complete homepage routes** on the real data | Chose route 1, **"Ligne directe"**: transport signage, sober, the map is the hero |

![Ten identity routes, one decision](docs/ten-routes.png)

The rejected routes stay in the repo on purpose ([identite/maquettes](identite/maquettes/)): labels to collect, a
school wall map, a platform display, a passport, posters, a live map… Exploring wide fast is what AI is good at.
Choosing is the job.

## What the app does

- **Plan**: 47 stations, 7 lines, 13 taste transfers, a key. Readable on phones.
- **Cheese card**: milk, regions, ripening, regulatory season, number of listed producers, 5-axis taste profile,
  best season, pairings, explained transfers, sources.
- **Route** from one cheese to another, explaining each transfer.
- **Filters** by season, milk, region; keyboard search; **map of France** with the INAO areas.

Static HTML, CSS and JavaScript, no framework, no build step to view it.

## Layout

| Folder | Content |
|---|---|
| `app/` | the app (HTML, CSS, dependency-free JS), computed plan, map data |
| `identite/` | identity routes and the ten homepage mockups |
| `variantes/` | three earlier visual treatments and the comparison board |
| `donnees/` | 47 sourced AOPs, lines, sources, taste proximity, network |
| `scripts/` | data build, proximity, metro layout engine, GeoJSON, share kit |
| `kit-partage/` | share images and an 8 s animation |
| `licences.json` | every font, icon, dependency and dataset with its licence and source |

Run locally: `python3 -m http.server` at the root, then open `/identite/maquettes/01-ligne-directe.html`.

Producer lists (names and addresses collected from cheese unions' websites) are **not** redistributed here: their
reuse terms were not verified. The app only shows how many producers are listed per AOP, so
`scripts/donnees/construire.py` needs that private input to rebuild from scratch.

## Licence

Code: MIT. Data: under their own licences (mostly Licence Ouverte Etalab 2.0, ODbL for OpenStreetMap), see
[licences.json](licences.json). Base map © OpenFreeMap, OpenMapTiles, OpenStreetMap contributors.

---
Made by [Bertrand Vernot](https://github.com/bertrandXipi), web developer since 2015, with AI as the hands.
