'use strict';
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { pickVersion, listVersions } = require('../portable/versions');
const { PortableEngine } = require('../src/portable-engine');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tqo-portable-'));
const put = (v) => fs.writeFileSync(path.join(dir, `app-${v}.asar`), v);
(async () => {
  // Choix de la version : ordre numérique, retour à la précédente après deux démarrages ratés, ménage.
  assert.strictEqual(pickVersion(dir), null);
  for (const v of ['0.9.0', '0.10.0', '0.8.0', '0.7.0']) put(v);
  fs.writeFileSync(path.join(dir, 'app-9.9.9.asar.part'), 'x');
  let b = pickVersion(dir); assert.strictEqual(b.version, '0.10.0'); b.starting();
  b = pickVersion(dir); assert.strictEqual(b.version, '0.10.0'); b.starting();
  b = pickVersion(dir); assert.strictEqual(b.version, '0.9.0', 'retour en arrière'); b.starting(); b.started();
  assert.strictEqual(pickVersion(dir).version, '0.9.0');
  put('0.10.1'); b = pickVersion(dir); assert.strictEqual(b.version, '0.10.1', 'la version suivante est essayée'); b.starting(); b.started();
  assert.deepStrictEqual(listVersions(dir), ['0.10.1', '0.10.0', '0.9.0']);

  // Téléchargement depuis un faux GitHub.
  const body = crypto.randomBytes(300000);
  const good = { version: '1.0.0', electron: '45.7.0', size: body.length, sha512: crypto.createHash('sha512').update(body).digest('hex') };
  let info = good, hits = 0;
  const srv = http.createServer((q, r) => {
    if (q.url === '/latest/download/code.json') return r.end(JSON.stringify(info));
    if (q.url === '/download/v1.0.0/app-1.0.0.asar') { hits++; return r.end(body); }
    r.statusCode = 404; r.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const run = async (version = '0.10.1', electron = '45.7.0') => {
    const e = new PortableEngine({ baseUrl: `http://127.0.0.1:${srv.address().port}`, dir, version, electron, restart() {} });
    const seen = [];
    for (const n of ['update-not-available', 'manual-update', 'update-available', 'update-downloaded', 'error']) e.on(n, () => seen.push(n));
    await e.checkForUpdates(); return seen.join(' ');
  };
  assert.strictEqual(await run('1.0.0'), 'update-not-available');
  assert.strictEqual(await run('0.10.1', '44.0.0'), 'manual-update');
  for (const bad of [{ sha512: 'a'.repeat(128) }, { size: 1000 }]) { // fichier abîmé ou inattendu : refusé, rien ne reste
    info = { ...good, ...bad }; assert.strictEqual(await run(), 'update-available error');
    assert(!fs.existsSync(path.join(dir, 'app-1.0.0.asar')) && !fs.existsSync(path.join(dir, 'app-1.0.0.asar.part')));
  }
  info = { ...good, version: '../../x' }; assert.strictEqual(await run(), 'error');
  info = good; hits = 0;
  assert.strictEqual(await run(), 'update-available update-downloaded');
  assert.strictEqual(await run(), 'update-available update-downloaded'); assert.strictEqual(hits, 1, 'pas de second téléchargement');
  assert.strictEqual(pickVersion(dir).version, '1.0.0');
  srv.close(); srv.closeAllConnections();
  console.log('portable: OK');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
