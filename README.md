# GameRate

GameRate est le carnet de jeux vidéo d'Ednid Factory, dans le même esprit qu'AniRate : tu notes les jeux auxquels tu joues, tu les ranges (en cours, terminés, finis à 100 %, à jouer, en pause, abandonnés) et ton profil se remplit de stats.

## Lancer le logiciel

1. Installe [Node.js](https://nodejs.org) (version LTS).
2. Double-clique sur `lancer.bat`, ou dans un terminal :

```bash
npm install
npm start
```

Pour fabriquer le `.exe` (installateur + version portable) : `construire-exe.bat`, ou `npm run dist`. Le résultat arrive dans `dist/`.

## Fonctions

**Découvrir et Parcourir**
- Accueil : *Je joue à* (avec un bouton +1 h), sorties récentes, les plus attendus, incontournables, les mieux notés sur GameRate.
- Recherche par titre et filtres : genre, plateforme, année, mode (solo, multi, coop…), tri (popularité, note GameRate, plus récents, à venir).
- Clic droit ou bouton + sur une jaquette : ajouter à sa liste avec un statut, sans ouvrir la fiche.

**Fiche d'un jeu**
- Jaquette, titre français quand il existe, résumé de Wikipédia en français, genres, plateformes.
- Ton statut, ta note, tes heures et ta plateforme, modifiables directement.
- Infos : sortie, développeur, éditeur, réalisation, scénario, musique, moteur, modes, série, liens (Wikipédia, wiki Fandom, site officiel, Steam).
- Les autres jeux de la même série, dans l'ordre de sortie.
- Onglets : aperçu, images (du wiki Fandom, en grand au clic), stats de la communauté GameRate.
- *Tes amis* : leurs statuts, notes, heures et plateformes pour ce jeu.

**Ma liste**
- Statuts : En cours, Terminé, Fini à 100 %, En pause, Abandonné, À jouer. Favoris ❤. Listes perso.
- Vue tableau (regroupée par statut) ou jaquettes ; filtre et tri (modification, titre, note, heures, année, note moyenne).
- Éditeur : statut, note, heures jouées, plateforme, dates de début et de fin, nombre de parties, listes, notes perso.
- Automatismes : des heures sur un jeu *À jouer* -> *En cours* ; *Terminé* ou *Fini à 100 %* -> date de fin ; relancer un jeu fini -> une partie de plus.
- Notation au choix : sur 10 (demi-points), sur 100 ou 5 étoiles. Les notes sont gardées sur 100.

**Profil**
- Jeux, heures de jeu, note moyenne, terminés, finis à 100 %, jours de jeu.
- Genres préférés, favoris, répartition des notes, statuts, plateformes, terminés par mois, années de sortie, détail par genre, studios, activité récente.

**Liste en ligne (compte Ednid)**
- Lancé depuis le launcher avec ton compte, GameRate copie ta liste dans la table Supabase `gamerate_entries` : elle te suit d'un PC à l'autre et tes amis voient tes notes. Tes notes perso (texte) restent sur ton PC.
- Il faut exécuter une fois `supabase/gamerate.sql` (à copier dans `ednid-factory/supabase`). Sans lui, ou sans compte, tout marche en local.

**Données**
- Tout est dans `%APPDATA%\GameRate\data`. *Réglages → Exporter* fait une sauvegarde `.json`, *Importer* la fusionne.

## Fiches de jeux (Wikipédia, Wikidata, Fandom)

Aucune clé ni compte n'est nécessaire : tout vient de sites libres d'accès.

- **Wikidata** (la base de données de Wikipédia) : liste des jeux, titre français, date de sortie, genres, plateformes, développeurs, éditeurs, série, réalisation, musique, moteur, liens. Un jeu = son numéro Wikidata (`Q17185964` -> `17185964`), c'est aussi l'identifiant de la liste en ligne.
- **Wikipédia** : résumé de la page française (sinon la page anglaise, traduite automatiquement et gardée sur le PC) et jaquette (image de l'infobox de la page anglaise, qui a les jaquettes officielles).
- **Fandom** : le wiki du jeu donné par Wikidata (propriété P6262, en évitant les wikis fourre-tout) pour l'onglet *Images* et le lien vers le wiki.
- **Vitesse** (mesurée le 16/12/2026) : les fiches sont lues avec l'API directe de Wikidata (`wbgetentities`), pas avec son service SPARQL, qui mettait jusqu'à 14 s. Une fiche s'ouvre en 1 s environ, une recherche en 0,3 à 1 s, les images Fandom en 0,3 à 0,6 s. SPARQL ne sert plus qu'aux sorties récentes et à venir, en arrière-plan.
- **Images Fandom** : drapeaux, logos, icônes et images trop petites sont écartés, captures et illustrations passent devant (`FANDOM_JUNK` et `FANDOM_BEST` dans `src/wiki.js`).
- **Catalogue intégré** : `ressources/jeux.json`, les ~7 400 jeux qui ont une page Wikipédia dans au moins 8 langues. Parcourir (sans texte cherché) et l'accueil s'en servent : instantané, alors qu'une requête Wikidata « tous les jeux triés » prend 30 à 60 s. La recherche par titre, elle, interroge Wikidata en direct, donc trouve tous les jeux. Les sorties récentes et à venir sont aussi demandées à Wikidata en arrière-plan (gardées 12 h).
- Mettre le catalogue à jour : `npm run catalogue` (environ 2 minutes), puis pousser `ressources/jeux.json` : GameRate télécharge chaque jour la version du dépôt si elle est plus récente que la sienne.

Les notes ne viennent jamais de ces sites : la note moyenne, les répartitions et le temps moyen pour finir viennent uniquement des utilisateurs de GameRate. Wikimedia demande un User-Agent qui dit qui appelle (`GameRate/1.0 (https://github.com/Hiryonn/ednid-factory)`). Les textes de Wikipédia sont sous licence CC BY-SA : la fiche affiche « Source : Wikipédia » avec le lien. GameRate n'est lié ni à Wikipédia ni à Fandom.

## Relié au launcher Ednid Factory

`src/ednid-link.js`, `src/ednid-crash.js`, `renderer/ednid-ui.js` et `renderer/ednid-whatsnew.js` sont des copies de `ednid-factory/sdk` (ajouter GameRate dans `sdk/copies.json`) : compte en haut à droite, thème et couleur d'accent du launcher, présence « Regarde une fiche … », compteur `gamerate_completed`, rapports de plantage, nouveautés au premier lancement.

## Publier

`.github/workflows/release.yml` (modèle commun d'Ednid Factory) publie `GameRate-win.zip` à chaque tag `vX.Y.Z`. Ensuite, `publier-logiciel.bat` fait le reste. Pour la toute première version, l'entrée du catalogue doit d'abord exister (voir le README d'ednid-factory).

## Tests

`npm test` : règles de la liste, notes, heures, stats du profil, liste en ligne, requêtes Wikidata, catalogue, jaquettes, images Fandom.

`electron test/captures.js <dossier>` : captures de chaque écran avec les vrais sites, sans fenêtre, sans compte et sans toucher à la vraie liste.
