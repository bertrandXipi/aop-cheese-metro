# Méthode de proximité entre fromages

Comment le plan décide que deux fromages sont « voisins », dans quel ordre il place les stations sur une ligne et pourquoi il crée une correspondance. Tout est calculé par `scripts/proximite/calculer.py` à partir de `donnees/aop.json`, sans rien écrire à la main.

## Entrées

Pour chacune des 47 AOP, quatre informations, toutes lues dans `donnees/aop.json` :

| Entrée | Forme | Statut |
|---|---|---|
| Profil de goût | 5 notes de 0 à 4 : fermeté, lactique, fruité-noisette, affiné-animal, piquant-salé | **interprété** (avis du projet) |
| Accords | 2 à 6 accords pris dans une liste fermée de 16 (vin blanc sec, pomme de terre, cidre…) | **interprété** |
| Lait | vache, chèvre, brebis (le Brocciu en a deux) | sourcé (cahier des charges) |
| Ligne | la famille INAO : chèvre, pressée non cuite, persillée, croûte lavée, croûte fleurie, pressée cuite, frais | sourcé (référentiel INAO) |

La fermeté porte la texture ; les quatre autres axes portent le goût.

## Pondérations

La distance entre deux fromages mélange trois choses, avec ces poids :

- **goût et texture : 70 %**, répartis à parts égales sur les 5 axes (14 % chacun) ;
- **accords : 20 %** ;
- **lait : 10 %**.

Le goût domine parce que c'est ce que le visiteur ressent. Les accords comptent un peu, parce que deux fromages qu'on sert avec les mêmes choses se ressemblent souvent à table. Le lait compte peu : beaucoup de fromages très différents sont au lait de vache, et un même lait ne suffit pas à rapprocher un Roquefort d'un Ossau-Iraty.

## Distance

Pour deux fromages A et B, la distance va de 0 (identiques) à 1 (tout les sépare) :

- pour chaque axe de goût : 14 % × (écart des deux notes ÷ 4) ;
- accords : 20 % × (part des accords qui ne sont pas communs) ; ce qui est partagé est rapporté à tous les accords des deux fromages ;
- lait : 10 % × (part des laits qui ne sont pas communs).

La distance est la somme de ces sept morceaux. Chaque paire garde le détail de ces morceaux (`contributions` dans `donnees/proximite.json`) et deux ou trois phrases lisibles, par exemple pour Mont d'Or et Reblochon (distance 0,185) :

> Profils de goût à 3 points d'écart sur 20, surtout en fermeté (0 contre 1). Accords partagés : charcuterie, pomme de terre et vin blanc sec. Lait de vache des deux côtés.

Les 1 081 paires possibles entre les 47 AOP sont toutes calculées.

## Construction des lignes

Chaque AOP est sur une seule ligne, celle de sa famille INAO : la ligne n'est pas choisie par l'algorithme, elle vient du référentiel.

L'algorithme choisit en revanche **l'ordre des stations** : il cherche, parmi tous les ordres possibles, celui où la somme des distances entre stations voisines est la plus petite. En voyageant le long d'une ligne, on passe donc d'un fromage à son plus proche parent, sans saut brutal. Le calcul est exact (il essaie toutes les combinaisons de façon méthodique ; la plus longue ligne, chèvre, a 15 stations). En cas d'égalité, l'ordre alphabétique départage, ce qui rend le résultat stable d'une exécution à l'autre.

Résultat actuel, par exemple : Ossau-Iraty › Laguiole › Cantal › Salers › Saint-Nectaire › Tome des Bauges › Morbier › Reblochon.

## Correspondances

Une correspondance relie deux stations de **lignes différentes** qui se ressemblent. Deux règles, appliquées dans cet ordre :

1. **Relier toutes les lignes entre elles.** Pour chaque couple de lignes, on prend la paire de fromages la plus proche ; on les retient de la plus courte à la plus longue, en sautant celles qui relieraient deux lignes déjà connectées. Il en faut exactement 6 pour relier 7 lignes. C'est ce qui garantit qu'on peut aller de n'importe quel fromage à n'importe quel autre.
2. **Ajouter les voisins évidents.** Pour chaque fromage, on regarde son plus proche voisin hors de sa ligne ; si leur distance est au plus 0,20, on crée la correspondance, des plus proches aux moins proches, avec au plus 2 correspondances par station pour garder le plan lisible.

Chaque correspondance porte un **motif** : goût, texture ou accords, selon ce qui rapproche le plus les deux fromages, et une justification en clair.

Le réseau compte aujourd'hui **13 correspondances** : 6 pour relier les lignes, 7 voisins évidents. Ce nombre est un compromis : assez pour que le plan soit un vrai réseau (parcours courts, plusieurs chemins possibles), assez peu pour que 47 stations restent lisibles sur un téléphone de 390 px.

Le réseau est connexe : un parcours existe pour chacune des 2 162 paires « départ → arrivée » (contrôle `scripts/proximite/verifier.py`).

## Résultats face aux attentes

Les 19 relations attendues, écrites avant l'algorithme (`tests/attentes-proximite.json`), ont été testées sans modifier le fichier : **18 passent, 1 échoue**.

**P05, échec (confiance « moyenne » dès le départ)** : on attendait le Camembert plus proche du Brie de Meaux (0,241) que du Neufchâtel (0,155). Côté goût, l'attente tient presque : 2 points d'écart avec le Brie, 3 avec le Neufchâtel. Mais le Camembert et le Neufchâtel partagent trois accords normands (cidre, fruits frais, vin rouge léger), alors que le Brie de Meaux n'en partage qu'un avec le Camembert. Le critère qui justifiait l'attente, un caillé plutôt présure pour Camembert et Brie et lactique pour le Neufchâtel, n'est pas dans les données : le modèle ne connaît pas la technologie du caillé. L'écart vient donc d'un manque des entrées, pas d'un défaut du calcul. Deux pistes : ajouter un axe « caillé lactique / présure » sourcé dans les cahiers des charges, ou revoir les accords du Brie de Meaux. Décision à prendre par Bertrand.

## Sensibilité

Le même calcul a été relancé avec d'autres pondérations (`--ponderations`) :

| Pondérations (goût / accords / lait) | Correspondances | Ce qui change | Attentes en échec |
|---|---|---|---|
| 70 / 20 / 10 (retenu) | 13 | — | P05 |
| 60 / 30 / 10 | 6 | les 7 voisins évidents disparaissent : avec plus de poids sur les accords, presque plus aucune paire hors ligne ne passe sous 0,20 ; l'ordre des lignes ne bouge pas | P05, P10, C03 |
| 80 / 10 / 10 | 18 | 10 nouvelles correspondances (Cantal–Picodon, Laguiole–Picodon…), 5 perdues dont Mont d'Or–Reblochon ; les lignes chèvre et croûte lavée sont réordonnées | P05, C03 |
| 70 / 30 / 0 (sans lait) | 9 | 3 nouvelles (Chevrotin–Mont d'Or…), 7 perdues ; la ligne persillée est réordonnée | P05, C03 |

Ce qu'on en retient : l'ordre des stations est stable, mais le nombre de correspondances dépend fortement du seuil fixe de 0,20 combiné aux poids. Le réglage retenu est le seul des quatre qui satisfait la correspondance attendue Reblochon ↔ croûte lavée.

## Limites

- Le profil de goût et les accords sont des **interprétations du projet**, pas des données officielles : la proximité n'est donc pas un fait, c'est un avis cohérent et explicable. L'app doit le dire.
- Beaucoup de fromages de chèvre ont des profils identiques (Valençay, Selles-sur-Cher…) : leur distance est nulle, et c'est l'ordre alphabétique qui les départage.
- La technologie du caillé, l'affinage et la région n'entrent pas dans le calcul.
- Le seuil de 0,20 et le plafond de 2 correspondances par station sont des choix de lisibilité, pas des vérités gustatives.

## Régénération

```bash
python3 scripts/proximite/calculer.py      # écrit donnees/proximite.json et donnees/reseau.json
python3 scripts/proximite/verifier.py      # contrôles S4 + déterminisme
python3 banc/controles/proximite.py        # attentes, antériorité, sections de ce document (G3)
```

Variante de pondérations sans toucher aux données : `python3 scripts/proximite/calculer.py --ponderations axes=0.6,accords=0.3,lait=0.1 --sortie /un/autre/dossier`.
