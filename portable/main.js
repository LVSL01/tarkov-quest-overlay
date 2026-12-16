// Lanceur de la version portable. L'exe est le fichier officiel d'Electron, non modifié ; le code de l'app
// est dans versions/app-X.Y.Z.asar. Une mise à jour ajoute un fichier, sans toucher à l'exe ni à ce lanceur.
'use strict';
const { app, dialog } = require('electron');
const path = require('path');
const { pickVersion } = require('./versions');

const root = path.dirname(process.execPath);
const boot = pickVersion(path.join(root, 'versions'));
if (!boot) {
  app.whenReady().then(() => { dialog.showErrorBox('Quetes Tarkov', 'No usable version found in the "versions" folder. Download the app again from GitHub.'); app.quit(); });
} else {
  global.__tqoPortable = boot;
  app.setVersion(boot.version);
  app.setAppPath(boot.file);
  require(path.join(boot.file, 'src', 'main.js'));
}
