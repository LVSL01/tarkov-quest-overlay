# Tarkov Quest Overlay

Overlay de bureau pour Escape from Tarkov : on choisit des quêtes, l'interface affiche clairement les objectifs, les objets à trouver ou à remettre (avec l'indication FIR), les clés, les cartes concernées et le guide du wiki.

## Installer (Windows 10 ou 11, 64 bits)

1. Téléchargez `Quetes-Tarkov-Setup-x.y.z.exe` depuis la [dernière version](https://github.com/LVSL01/tarkov-quest-overlay/releases/latest).
2. Lancez-le. Aucun droit administrateur n'est demandé. L'app s'ajoute au menu Démarrer sous le nom « Quetes Tarkov ».

L'installateur n'est pas signé (un certificat est payant), donc Windows peut réagir :

- **SmartScreen, « Windows a protégé votre ordinateur »** : cliquez sur « Informations complémentaires », puis « Exécuter quand même », si vous faites confiance à ce dépôt.
- **Contrôle intelligent des applications activé (Windows 11)** : il bloque l'installateur, sans bouton pour passer outre. Essayez alors la version portable : téléchargez `Quetes-Tarkov-Portable-x.y.z.zip`, décompressez-le où vous voulez, puis lancez `Quetes Tarkov.exe`. Cet exe est le fichier officiel d'Electron, non modifié ; le code de l'app est dans le dossier `versions`. Windows décide selon la réputation du fichier, donc rien n'est garanti.

## Mises à jour et données

L'app cherche une nouvelle version au lancement, puis toutes les 6 heures, et la télécharge en arrière-plan. Un bouton « Update » apparaît dans la barre du haut : elle s'installe quand vous cliquez dessus, ou à la fermeture de l'app. Elle ne redémarre jamais toute seule.

La version portable se met à jour de la même façon : seul le code est téléchargé (dossier `versions`), après vérification de son empreinte. Si une nouvelle version ne s'ouvre pas deux fois de suite, l'app revient à la précédente.

Les réglages et la progression sont dans `%APPDATA%\tarkov-quest-overlay`, séparés du programme : les mises à jour et la désinstallation n'y touchent pas. Le profil est copié dans `backups` avant chaque changement de version (10 copies gardées). **Settings > Open folder** ouvre ce dossier.

## Lancer depuis le code source

Prérequis : Node.js 22.12 ou plus récent.

```
npm install
npm start
```

## Affichage dans le jeu

Dans Tarkov, réglez l'affichage en **fenêtré sans bordure** (Borderless). En plein écran exclusif, aucune fenêtre externe ne peut s'afficher par-dessus le jeu.

## Raccourcis globaux

| Raccourci | Action |
|---|---|
| Alt+Shift+Q | Afficher / masquer l'overlay |
| Alt+Shift+X | Mode traversant : les clics passent au jeu |
| Alt+Shift+C | Basculer entre le mode compact (en raid) et le mode complet |

Les raccourcis se changent dans l'app, avec le bouton **Paramètres** de la barre du haut : cliquez sur un raccourci, appuyez sur la nouvelle combinaison, puis enregistrez. Une touche F, une touche du pavé numérique ou une combinaison avec Ctrl, Alt ou Maj sont acceptées. « Aucun » désactive le raccourci. Si une combinaison est déjà prise par une autre application, l'app le signale et garde l'ancien raccourci.

## Prix de l'objet survolé

En mode compact, tant que l'overlay est visible, l'app lit toute seule l'infobulle de l'objet sous la souris et affiche son prix (meilleur marchand et marché PvE). Aucune touche n'est nécessaire. Le scan est arrêté en mode complet et quand l'overlay est masqué. Une infobulle cachée en partie par l'overlay n'est pas lue : l'app le signale. Si un nom lu ne correspond à aucun objet, elle affiche le texte lu.

Pour comprendre les échecs, l'app garde sur le PC les 20 derniers textes non reconnus et 5 captures de la zone autour de la souris, dans `%APPDATA%\tarkov-quest-overlay\cache\scan-misses`. Rien n'est envoyé.

## Windows 11 : Contrôle intelligent des applications

Cette protection bloque deux fichiers non signés livrés avec Electron (`vk_swiftshader.dll`, `dxcompiler.dll`). Pour éviter ces alertes, l'app gère l'affichage dans son process principal (option `in-process-gpu`), ce qui empêche le chargement de ces deux fichiers. Il n'y a rien à désactiver dans Windows.

## Utilisation

- **Liste à gauche** : recherche (nom FR ou EN, objet, carte), filtres par marchand, carte, Kappa, « Disponibles » (selon votre niveau et les quêtes déjà terminées). Le bouton + suit une quête.
- **Suivies** : une carte par quête, avec ses objectifs à cocher, des compteurs pour les objectifs multiples et les clés nécessaires.
- **Par carte** : tous les objectifs restants des quêtes suivies, regroupés par carte. C'est la vue à garder en raid.
- **Objets** : les objets à garder (total cumulé, FIR), les objets de quête à ramasser et les clés à emporter.
- **Détail** : fiche complète, prérequis, récompenses et section « Guide » du wiki Fandom avec ses images (clic pour agrandir).

La progression est enregistrée localement.

## Données

- **Source principale : tarkov.dev.** Ce sont des données structurées (quêtes, objectifs, objets, clés, cartes), en français, mises à jour à chaque patch. L'application lit les fichiers JSON publics `json.tarkov.dev/regular/*`, ceux qu'utilise le site tarkov.dev lui-même. Ils sont mis en cache 6 h, puis actualisés au clic sur l'indicateur de statut.
- **Complément : wiki Fandom.** Pour chaque quête, l'application récupère via l'API MediaWiki la seule section « Guide » de la page (texte et images de localisation), puis la nettoie avant affichage. Le contenu du wiki est sous licence CC BY-SA, et la source est indiquée sous chaque guide.
- **Hors ligne** : si le réseau ne répond pas, l'application utilise le dernier cache, puis le snapshot embarqué `data/snapshot-fr.json` (506 quêtes).

## Conformité avec le jeu

L'application est une simple fenêtre externe. Elle ne lit pas la mémoire du jeu (les prix viennent d'une lecture de l'image à l'écran), ne s'injecte dans aucun processus, ne lit aucun fichier du jeu et n'automatise aucune action. Toute la progression se saisit à la main.

## Structure

```
src/main.js            fenêtre, raccourcis globaux, IPC
src/preload.js         pont sécurisé vers l'interface
src/store.js           réglages, migrations, sauvegardes, copie de la progression
src/updater.js         mise à jour depuis les GitHub Releases
src/portable-engine.js mise à jour du code de la version portable
portable/              lanceur de la version portable
scripts/               fabrication de la version portable
src/data/source.js     téléchargement, cache, repli hors ligne, guide wiki
src/data/normalize.js  conversion du format tarkov.dev vers un modèle compact
src/renderer/          interface (HTML/CSS/JS, sans framework)
data/snapshot-fr.json  données embarquées
test/                  tests (npm test), essai de l'installateur sur GitHub Actions
docs/PUBLIER.md        publier une nouvelle version
```
