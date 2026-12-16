// Choix de la version à lancer : la plus récente qui n'a pas échoué deux fois de suite à s'ouvrir.
'use strict';
let fs;
try { fs = require('original-fs'); } catch { fs = require('fs'); } // sans le traitement spécial des .asar
const path = require('path');

const NAME = /^app-(\d+)\.(\d+)\.(\d+)\.asar$/;
const MAX_FAILED_STARTS = 2;
const KEEP = 3;

const compare = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

function listVersions(dir) {
  try { return fs.readdirSync(dir).filter((n) => NAME.test(n)).map((n) => n.slice(4, -5)).sort(compare).reverse(); } catch { return []; }
}

function pickVersion(dir) {
  const stateFile = path.join(dir, 'starts.json');
  let failed = {};
  try { failed = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {}; } catch { /* premier lancement */ }
  const save = () => { try { fs.writeFileSync(stateFile, JSON.stringify(failed)); } catch { /* dossier en lecture seule */ } };
  const all = listVersions(dir);
  const version = all.find((v) => !(failed[v] >= MAX_FAILED_STARTS)) || all[all.length - 1];
  if (!version) return null;
  return {
    version, dir, file: path.join(dir, `app-${version}.asar`),
    /** À appeler avant d'ouvrir la fenêtre (une seule fois, par la première instance). */
    starting() { failed[version] = (failed[version] || 0) + 1; save(); },
    /** À appeler quand l'interface est chargée : la version est bonne, les plus anciennes peuvent partir. */
    started() {
      failed[version] = 0; save();
      for (const old of all.filter((v) => compare(v, version) < 0).slice(KEEP - 1)) { try { fs.unlinkSync(path.join(dir, `app-${old}.asar`)); } catch { /* encore utilisé */ } }
    }
  };
}

module.exports = { pickVersion, listVersions, compare };
