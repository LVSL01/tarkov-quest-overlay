// Mise à jour de la version portable, avec les mêmes événements que l'autoUpdater d'electron-updater.
// Télécharge seulement le code (app-X.Y.Z.asar), vérifie sa taille et son empreinte, puis le range dans versions/.
// Il est utilisé au lancement suivant (voir portable/versions.js).
'use strict';
let fs;
try { fs = require('original-fs'); } catch { fs = require('fs'); } // sans le traitement spécial des .asar
const crypto = require('crypto');
const path = require('path');
const { EventEmitter } = require('events');

const VERSION = /^\d+\.\d+\.\d+$/;
const MAX_SIZE = 300 * 1024 * 1024;
const compare = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

class PortableEngine extends EventEmitter {
  /** @param {{baseUrl: string, dir: string, version: string, electron: string, restart: () => void}} o */
  constructor(o) { super(); Object.assign(this, o); }

  async checkForUpdates() {
    this.emit('checking-for-update');
    try {
      const res = await fetch(`${this.baseUrl}/latest/download/code.json`, { signal: AbortSignal.timeout(30000), cache: 'no-store' });
      if (!res.ok) throw new Error(`code.json -> HTTP ${res.status}`);
      const info = await res.json();
      if (!VERSION.test(info.version) || !/^[0-9a-f]{128}$/.test(info.sha512) || !(info.size > 0 && info.size <= MAX_SIZE)) throw new Error('code.json invalide');
      if (compare(info.version, this.version) <= 0) { this.emit('update-not-available', info); return; }
      // Nouvelle version d'Electron : il faut un autre exe, donc un téléchargement à la main.
      if (info.electron !== this.electron) { this.emit('manual-update', info); return; }
      this.emit('update-available', info);
      await this.download(info);
      this.emit('update-downloaded', info);
    } catch (e) { this.emit('error', e); }
  }

  async download(info) {
    const file = path.join(this.dir, `app-${info.version}.asar`);
    const tmp = file + '.part';
    const ok = (f) => { try { return fs.statSync(f).size === info.size && crypto.createHash('sha512').update(fs.readFileSync(f)).digest('hex') === info.sha512; } catch { return false; } };
    if (ok(file)) return; // déjà téléchargée lors d'un lancement précédent
    const res = await fetch(`${this.baseUrl}/download/v${info.version}/app-${info.version}.asar`, { signal: AbortSignal.timeout(15 * 60 * 1000) });
    if (!res.ok) throw new Error(`app-${info.version}.asar -> HTTP ${res.status}`);
    const fd = fs.openSync(tmp, 'w');
    try {
      let done = 0, shown = -1;
      for await (const chunk of res.body) {
        done += chunk.length;
        if (done > info.size) throw new Error('fichier trop gros');
        fs.writeSync(fd, chunk);
        const percent = Math.floor((done / info.size) * 100);
        if (percent !== shown) { shown = percent; this.emit('download-progress', { percent }); }
      }
      fs.fsyncSync(fd);
    } catch (e) { fs.closeSync(fd); fs.rmSync(tmp, { force: true }); throw e; }
    fs.closeSync(fd);
    if (!ok(tmp)) { fs.rmSync(tmp, { force: true }); throw new Error('empreinte incorrecte, mise à jour refusée'); }
    fs.renameSync(tmp, file);
  }

  quitAndInstall() { this.restart(); }
}

module.exports = { PortableEngine };
