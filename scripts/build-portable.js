// Fabrique la version portable à partir de dist/win-unpacked (à lancer après electron-builder) :
//   dist/app-X.Y.Z.asar et dist/code.json     mise à jour du code
//   dist/Quetes-Tarkov-Portable-X.Y.Z.zip     dossier complet, avec l'exe officiel d'Electron non modifié
'use strict';
const asar = require('@electron/asar');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const { version } = require('../package.json');
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const electron = require('electron/package.json').version;
const hash = (f, a) => crypto.createHash(a).update(fs.readFileSync(f)).digest('hex');

(async () => {
  if (!fs.existsSync(path.join(electronDist, 'electron.exe'))) execFileSync(process.execPath, [path.join(root, 'node_modules', 'electron', 'install.js')], { stdio: 'inherit' });
  // Un seul fichier : on réintègre les modules que l'installateur laisse à côté de l'archive.
  const code = path.join(dist, 'code');
  fs.rmSync(code, { recursive: true, force: true });
  asar.extractAll(path.join(dist, 'win-unpacked', 'resources', 'app.asar'), code);
  const out = path.join(dist, `app-${version}.asar`);
  await asar.createPackage(code, out);
  fs.writeFileSync(path.join(dist, 'code.json'), JSON.stringify({ version, electron, size: fs.statSync(out).size, sha512: hash(out, 'sha512') }, null, 2));

  const app = path.join(dist, 'portable', 'Quetes Tarkov');
  fs.rmSync(path.join(dist, 'portable'), { recursive: true, force: true });
  fs.cpSync(electronDist, app, { recursive: true });
  fs.rmSync(path.join(app, 'resources', 'default_app.asar'), { force: true });
  fs.renameSync(path.join(app, 'electron.exe'), path.join(app, 'Quetes Tarkov.exe'));
  if (hash(path.join(app, 'Quetes Tarkov.exe'), 'sha256') !== hash(path.join(electronDist, 'electron.exe'), 'sha256')) throw new Error("L'exe doit rester identique à celui d'Electron");
  fs.cpSync(path.join(root, 'portable'), path.join(app, 'resources', 'app'), { recursive: true });
  fs.mkdirSync(path.join(app, 'versions'));
  fs.copyFileSync(out, path.join(app, 'versions', path.basename(out)));
  fs.copyFileSync(path.join(root, 'build', 'icon.ico'), path.join(app, 'icon.ico'));
  const zip = path.join(dist, `Quetes-Tarkov-Portable-${version}.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', path.dirname(app), path.basename(app)]);
  for (const f of [out, zip]) console.log(path.basename(f), Math.round(fs.statSync(f).size / 1e6) + ' Mo');
})().catch((e) => { console.error(e); process.exit(1); });
