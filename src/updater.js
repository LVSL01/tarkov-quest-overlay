// Mise à jour depuis les GitHub Releases (electron-updater).
// Vérification au lancement puis toutes les 6 h, téléchargement en arrière-plan,
// installation au redémarrage demandé par l'utilisateur ou à la fermeture de l'app. Jamais de redémarrage forcé.
'use strict';

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 10 * 1000;

class Updater {
  /**
   * @param {object|null} engine autoUpdater d'electron-updater, ou null en développement
   * @param {string} version version installée
   * @param {{get: () => string|null, set: (v: string|null) => void}} attempt version dont l'installation a été lancée
   */
  constructor({ engine, version, attempt, send, beforeInstall = () => {}, log = () => {} }) {
    Object.assign(this, { engine, version, attempt, send, beforeInstall, log });
    this.state = { status: engine ? 'idle' : 'dev', version, next: null, percent: 0 };
    // On avait lancé une installation et on tourne toujours sur l'ancienne version : Windows l'a sans doute bloquée.
    this.failedVersion = null;
    const tried = attempt.get();
    if (tried && tried !== version) this.failedVersion = tried;
    if (tried) attempt.set(null);
    if (!engine) return;
    engine.autoDownload = true;
    engine.autoInstallOnAppQuit = true;
    engine.allowDowngrade = false;
    engine.allowPrerelease = false;
    engine.on('checking-for-update', () => this.set({ status: 'checking' }));
    engine.on('update-not-available', () => this.set({ status: 'current', next: null }));
    engine.on('update-available', (i) => {
      // Déjà tentée sans succès : on propose le téléchargement manuel au lieu de réessayer en boucle.
      this.blocked = i.version === this.failedVersion;
      engine.autoInstallOnAppQuit = !this.blocked;
      this.set({ status: this.blocked ? 'blocked' : 'downloading', next: i.version, percent: 0 });
    });
    // Version portable : la nouvelle version demande un autre exe.
    engine.on('manual-update', (i) => { this.blocked = true; this.set({ status: 'blocked', next: i.version }); });
    engine.on('download-progress', (p) => { if (!this.blocked) this.set({ status: 'downloading', percent: Math.round(p.percent || 0) }); });
    engine.on('update-downloaded', (i) => { if (!this.blocked) this.set({ status: 'ready', next: i.version, percent: 100 }); });
    engine.on('error', (e) => {
      log(e);
      if (this.state.status !== 'ready' && this.state.status !== 'blocked') this.set({ status: 'error' });
    });
  }
  set(patch) { this.state = { ...this.state, ...patch }; this.send(this.state); }
  start() {
    if (!this.engine) return;
    this.first = setTimeout(() => this.check(), FIRST_CHECK_MS);
    this.every = setInterval(() => this.check(), CHECK_EVERY_MS);
  }
  stop() { clearTimeout(this.first); clearInterval(this.every); }
  async check() {
    if (!this.engine || ['checking', 'downloading', 'ready'].includes(this.state.status)) return this.state;
    try { await this.engine.checkForUpdates(); } catch (e) { this.log(e); if (this.state.status === 'checking') this.set({ status: 'error' }); }
    return this.state;
  }
  /** Redémarre sur la nouvelle version. */
  install() {
    if (this.state.status !== 'ready') return false;
    this.beforeInstall();
    this.markAttempt();
    this.engine.quitAndInstall(true, true); // silencieux, puis relance l'app
    return true;
  }
  /** À appeler à la fermeture : note l'installation qu'electron-updater va lancer. */
  markAttempt() { if (this.state.status === 'ready') this.attempt.set(this.state.next); }
}

module.exports = { Updater };
