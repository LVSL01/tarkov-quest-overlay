# Publier une nouvelle version

GitHub crée l'installateur et publie la release tout seul quand un tag `vX.Y.Z` est poussé. Aucun jeton n'est stocké sur le PC ni dans l'app.

1. Enregistrer les changements dans un commit.
2. Augmenter la version. Cette commande modifie `package.json` et crée le commit et le tag. `patch` pour une correction, `minor` pour une nouveauté :

   ```
   npm.cmd version patch
   ```

3. Envoyer le tout :

   ```
   git push --follow-tags
   ```

4. Suivre l'onglet **Actions** du dépôt (environ 10 minutes). GitHub lance les tests, installe l'app sur une machine neuve, publie la release, puis vérifie que la version précédente se met bien à jour toute seule.

Si une étape échoue avant la publication, la release reste en brouillon et personne ne la reçoit. Corriger, puis recommencer avec un nouveau numéro. Ne jamais réutiliser un numéro déjà publié.

## Règles à respecter

- **Electron** : sa version est fixée dans `package.json`. La version portable ne peut pas changer d'exe toute seule : après un changement d'Electron, ses utilisateurs doivent retélécharger le zip. Essayer d'abord le nouvel exe sur un PC où le Contrôle intelligent des applications est activé.
- **Format des réglages modifié** : ajouter une entrée dans `MIGRATIONS` et augmenter `SETTINGS_SCHEMA` (`src/store.js`), avec un test. Ne jamais modifier une entrée déjà publiée.
- **Ne pas changer** `name`, `build.appId`, `build.productName` ni le chemin `userData` : les mises à jour ou la progression seraient perdues.
- **Nouveau fichier à la racine** : `.gitignore` ignore tout par défaut. L'y autoriser seulement s'il ne contient rien de personnel.

## Retrouver un ancien profil

Fermer l'app, ouvrir `%APPDATA%\tarkov-quest-overlay\backups`, puis copier le contenu de la sauvegarde voulue dans `%APPDATA%\tarkov-quest-overlay`.
