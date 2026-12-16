'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openProfile, writeJson, readJson, listBackups, ProgressMirror } = require('../src/store');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tqo-store-'));
const fresh = (n) => { const d = path.join(root, n); fs.mkdirSync(d); return d; };
const defaults = { lang: 'en', opacity: 0.92, compactOpacity: null, compact: false, bounds: null, hotkeys: { toggleVisible: 'Alt+Shift+Q', toggleCompact: 'Alt+Shift+C' } };
// Réglages tels qu'écrits par la v0.7.1.
const old = { lang: 'en', opacity: 1, compactOpacity: 0.76, compact: true, bounds: { x: 1, y: 2, width: 3, height: 4 }, hotkeys: { toggleVisible: 'Control+PageUp', priceCheck: 'Alt+Shift+P' } };

try {
  { // Migration 0.7.1 -> 0.8.0 : rien n'est perdu, sauvegarde faite avant, fichier d'origine intact dedans.
    const d = fresh('migr');
    fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify(old));
    fs.mkdirSync(path.join(d, 'Local Storage', 'leveldb'), { recursive: true });
    fs.writeFileSync(path.join(d, 'Local Storage', 'leveldb', '000003.log'), 'x');
    const p = openProfile({ userData: d, appVersion: '0.8.0', defaults });
    assert.deepStrictEqual(p.settings, { ...old, hotkeys: { toggleVisible: 'Control+PageUp', toggleCompact: 'Alt+Shift+C' }, schemaVersion: 1, appVersion: '0.8.0' });
    assert.deepStrictEqual(readJson(path.join(p.backup, 'settings.json')), old);
    assert(fs.existsSync(path.join(p.backup, 'Local Storage', 'leveldb', '000003.log')));
    writeJson(p.file, p.settings);
    assert.strictEqual(openProfile({ userData: d, appVersion: '0.8.0', defaults }).backup, null, 'pas de sauvegarde sans changement de version');
    const next = openProfile({ userData: d, appVersion: '0.9.0', defaults });
    assert(next.backup.endsWith('-v0.8.0')); assert.strictEqual(next.settings.opacity, 1);
  }
  { // Fichier abîmé : on reprend la copie .bak.
    const d = fresh('corrupt'), f = path.join(d, 'settings.json');
    writeJson(f, { ...old, appVersion: '0.8.0', schemaVersion: 1 }); writeJson(f, { ...old, opacity: 0.5, appVersion: '0.8.0', schemaVersion: 1 });
    fs.writeFileSync(f, '{"opac');
    const p = openProfile({ userData: d, appVersion: '0.8.0', defaults });
    assert.strictEqual(p.restoredFrom, f + '.bak'); assert.strictEqual(p.settings.compactOpacity, 0.76);
  }
  { // Première installation, puis schéma plus récent que l'app (retour en arrière) : champs inconnus gardés.
    const d = fresh('new');
    const p = openProfile({ userData: d, appVersion: '0.8.0', defaults });
    assert.strictEqual(p.backup, null); assert.strictEqual(p.settings.compactOpacity, 0.92);
    writeJson(p.file, { ...p.settings, schemaVersion: 99, futur: 1 });
    const q = openProfile({ userData: d, appVersion: '0.8.0', defaults });
    assert.strictEqual(q.settings.schemaVersion, 99); assert.strictEqual(q.settings.futur, 1);
  }
  { // Progression : relue telle quelle, données invalides refusées, seulement 10 sauvegardes gardées.
    const d = fresh('prog'), m = new ProgressMirror({ userData: d });
    const pr = { tracked: ['a'], completed: ['b'], level: 42 };
    assert.strictEqual(m.read(), null); assert.strictEqual(m.save({ tracked: 1 }), false);
    assert(m.save(pr)); m.flush(); assert.deepStrictEqual(m.read(), pr);
    for (let i = 0; i < 13; i++) fs.mkdirSync(path.join(d, 'backups', `202601${10 + i}-000000-v0`), { recursive: true });
    openProfile({ userData: d, appVersion: '0.8.0', defaults });
    assert.strictEqual(listBackups(path.join(d, 'backups')).length, 10);
    fs.rmSync(m.file); fs.rmSync(m.file + '.bak', { force: true });
    assert.deepStrictEqual(m.read(), pr, 'reprise depuis la dernière sauvegarde');
  }
  console.log('store: OK');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
