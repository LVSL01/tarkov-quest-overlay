// Enregistrement des réglages et de la progression : écriture atomique, copie .bak,
// migration par numéro de schéma et sauvegarde du profil avant chaque changement de version.
'use strict';

const fs = require('fs');
const path = require('path');

const SETTINGS_SCHEMA = 1;
const PROGRESS_SCHEMA = 1;
const KEEP_BACKUPS = 10;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function readJson(file) {
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); return isObject(v) ? v : null; } catch { return null; }
}

/** Écrit dans un fichier temporaire puis renomme : une coupure ne laisse jamais un fichier à moitié écrit. */
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, JSON.stringify(value, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (readJson(file)) fs.copyFileSync(file, file + '.bak'); // ne garde en .bak qu'un fichier lisible
  fs.renameSync(tmp, file);
}

/** Lit un fichier, sinon sa copie .bak, sinon la sauvegarde la plus récente qui le contient. */
function readWithFallback(file, backupsDir) {
  const candidates = [file, file + '.bak'];
  for (const dir of listBackups(backupsDir).reverse()) candidates.push(path.join(dir, path.basename(file)));
  for (const from of candidates) { const value = readJson(from); if (value) return { value, from }; }
  return null;
}

// Une entrée par changement de format : MIGRATIONS[n] fait passer du schéma n au schéma n + 1.
// Ne jamais modifier une entrée déjà publiée : en ajouter une nouvelle et augmenter SETTINGS_SCHEMA.
const MIGRATIONS = {
  0: (s) => { // réglages d'avant la v0.8, sans numéro de schéma
    if (isObject(s.hotkeys)) delete s.hotkeys.priceCheck; // le scan est automatique depuis la v0.7
    if (typeof s.compactOpacity !== 'number' && typeof s.opacity === 'number') s.compactOpacity = s.opacity;
    s.lang = 'en';
    return s;
  }
};

function migrateSettings(saved) {
  let s = JSON.parse(JSON.stringify(saved));
  let v = Number.isInteger(s.schemaVersion) ? s.schemaVersion : 0;
  // Schéma plus récent que l'app (retour à une ancienne version) : on garde tout tel quel.
  while (v < SETTINGS_SCHEMA) { s = MIGRATIONS[v](s); v++; }
  s.schemaVersion = v;
  return s;
}

function listBackups(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && /^\d{8}-\d{6}-/.test(e.name))
      .map((e) => path.join(dir, e.name)).sort();
  } catch { return []; }
}

/** Copie réglages et progression dans backups/<date>-<version>. Renvoie le dossier, ou null s'il n'y a rien à copier. */
function backupProfile({ userData, backupsDir, label, now = new Date() }) {
  const items = ['settings.json', 'progress.json', path.join('Local Storage', 'leveldb')].filter((p) => fs.existsSync(path.join(userData, p)));
  if (!items.length) return null;
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const dest = path.join(backupsDir, `${stamp}-${String(label).replace(/[^\w.-]/g, '_')}`);
  fs.mkdirSync(dest, { recursive: true });
  for (const p of items) fs.cpSync(path.join(userData, p), path.join(dest, p), { recursive: true, filter: (s) => path.basename(s) !== 'LOCK' });
  const all = listBackups(backupsDir);
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) fs.rmSync(old, { recursive: true, force: true });
  return dest;
}

/**
 * Ouvre le profil au démarrage, avant l'ouverture de la fenêtre.
 * Si la version de l'app a changé, le profil est sauvegardé AVANT toute migration.
 */
function openProfile({ userData, appVersion, defaults }) {
  const file = path.join(userData, 'settings.json');
  const backupsDir = path.join(userData, 'backups');
  const found = readWithFallback(file, backupsDir);
  const saved = found ? found.value : {};
  const result = { file, backupsDir, backup: null, previousVersion: saved.appVersion || null, restoredFrom: found && found.from !== file ? found.from : null, error: null };
  if (saved.appVersion !== appVersion) {
    try { result.backup = backupProfile({ userData, backupsDir, label: saved.appVersion ? 'v' + saved.appVersion : 'avant-v0.8' }); } catch (e) { result.error = e; }
  }
  const s = migrateSettings(saved);
  result.settings = { ...defaults, ...s, hotkeys: { ...defaults.hotkeys, ...(isObject(s.hotkeys) ? s.hotkeys : {}) }, appVersion };
  if (typeof result.settings.compactOpacity !== 'number') result.settings.compactOpacity = result.settings.opacity;
  return result;
}

/** Copie de la progression dans progress.json, en plus du stockage de l'interface. */
class ProgressMirror {
  constructor({ userData, delayMs = 500, onError = () => {} }) {
    this.file = path.join(userData, 'progress.json');
    this.backupsDir = path.join(userData, 'backups');
    this.delayMs = delayMs; this.onError = onError; this.pending = null; this.timer = null;
  }
  read() {
    const r = readWithFallback(this.file, this.backupsDir);
    return r && isObject(r.value.progress) ? r.value.progress : null;
  }
  save(progress) {
    if (!isObject(progress) || !Array.isArray(progress.tracked) || !Array.isArray(progress.completed)) return false;
    this.pending = progress;
    if (!this.timer) this.timer = setTimeout(() => this.flush(), this.delayMs);
    return true;
  }
  flush() {
    clearTimeout(this.timer); this.timer = null;
    if (!this.pending) return;
    try { writeJson(this.file, { schemaVersion: PROGRESS_SCHEMA, savedAt: new Date().toISOString(), progress: this.pending }); this.pending = null; } catch (e) { this.onError(e); }
  }
}

module.exports = { SETTINGS_SCHEMA, openProfile, writeJson, readJson, migrateSettings, backupProfile, listBackups, ProgressMirror };
