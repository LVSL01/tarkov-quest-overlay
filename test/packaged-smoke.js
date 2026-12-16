// Vérifie l'app empaquetée sans ouvrir de fenêtre. À lancer avec l'exe installé :
//   ELECTRON_RUN_AS_NODE=1 "Quetes Tarkov.exe" test/packaged-smoke.js <dossier d'installation>/resources/app.asar
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const base = process.argv[2];
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tqo-smoke-'));
  const { DataSource } = require(path.join(base, 'src/data/source.js'));
  assert(new DataSource({ cacheDir: dir, snapshotDir: path.join(base, 'data') }).readSnapshot('en').tasks.length > 400, 'données embarquées');
  require(path.join(base, 'node_modules/electron-updater/package.json'));
  const { Ocr } = require(path.join(base, 'src/price/ocr.js'));
  const ocr = new Ocr({ cachePath: dir });
  assert(Array.isArray(await ocr.lines(Buffer.alloc(200 * 60 * 4, 40), 200, 60)), 'lecture OCR');
  await ocr.close();
  console.log('packaged smoke: OK');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
