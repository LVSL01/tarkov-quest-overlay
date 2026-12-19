'use strict';
// Overlay de quêtes Escape from Tarkov.
// Fenêtre externe uniquement : aucune lecture mémoire, aucune injection dans le jeu.

const { app, BrowserWindow, globalShortcut, ipcMain, shell, screen, desktopCapturer, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { DataSource } = require('./data/source');
const { PriceSource } = require('./price/prices');
const { AutoScanner } = require('./price/scanner');
const { Ocr } = require('./price/ocr');
const { buildIndex, matchLines } = require('./price/match');
const { openProfile, writeJson, ProgressMirror } = require('./store');
const { Updater } = require('./updater');

const RELEASES = 'https://github.com/LVSL01/tarkov-quest-overlay/releases';
const RELEASES_URL = RELEASES + '/latest';
const portable = global.__tqoPortable || null; // version portable, voir portable/main.js

// Profil toujours au même endroit, en développement comme une fois installé, quel que soit le nom du produit.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'tarkov-quest-overlay'));
app.setAppUserModelId('com.lvsl01.tarkov-quest-overlay');

// Le processus GPU séparé d'Electron charge au démarrage vk_swiftshader.dll et dxcompiler.dll,
// non signées, que Smart App Control (Windows 11) bloque avec une notification. Avec le GPU
// dans le processus principal, elles ne sont plus chargées (disable-gpu et
// disable-software-rasterizer ne suffisent pas). Contrepartie : moins d'isolation du code GPU.
app.commandLine.appendSwitch('in-process-gpu');
// Sans ceci, la fenêtre transparente reste vide avec in-process-gpu (constaté sous Windows 11).
app.commandLine.appendSwitch('disable-direct-composition');

// Une seule instance : relancer l'app réaffiche la fenêtre existante.
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.setAlwaysOnTop(true, 'screen-saver');
});

const DEFAULTS = {
  lang: 'en',
  opacity: 0.92,
  compactOpacity: null, // opacité propre au mode compact (reprend celle du mode grand au premier lancement)
  compact: false,
  gameMode: 'pve', // prix du mode PvE ('regular' pour le PvP)
  compactPrice: true, // encart de prix affiché en mode compact (case dans Settings)
  clickThrough: false,
  bounds: null,
  compactBounds: null,
  hotkeys: {
    toggleVisible: 'Alt+Shift+Q',
    toggleClickThrough: 'Alt+Shift+X',
    toggleCompact: 'Alt+Shift+C'
  }
};

let settings = { ...DEFAULTS };
let win = null;
let source = null;
let prices = null;
let ocr = null;
let priceIndex = null;
let scanner = null;
let profile = null;
let progress = null;
let updater = null;

function loadSettings() {
  // Sauvegarde du profil si la version a changé, puis migration (voir store.js).
  profile = openProfile({ userData: app.getPath('userData'), appVersion: app.getVersion(), defaults: DEFAULTS });
  settings = profile.settings;
  if (profile.error) console.error('backup:', profile.error.message);
  saveSettings();
}
function saveSettings() {
  try { writeJson(profile.file, settings); } catch (e) { console.error('settings:', e && e.message); /* non bloquant */ }
}

function defaultBounds(compact) {
  const { workArea } = screen.getPrimaryDisplay();
  const width = compact ? 380 : 1180;
  const height = compact ? Math.min(720, workArea.height - 80) : Math.min(780, workArea.height - 80);
  return { width, height, x: workArea.x + workArea.width - width - 24, y: workArea.y + 40 };
}

const currentOpacity = () => (settings.compact ? settings.compactOpacity ?? settings.opacity : settings.opacity);

function pushState() {
  if (!win) return;
  win.webContents.send('overlay:state', {
    compact: settings.compact,
    clickThrough: settings.clickThrough,
    opacity: currentOpacity(),
    lang: settings.lang,
    hotkeys: settings.hotkeys
  });
}

function applyClickThrough() {
  if (!win) return;
  win.setIgnoreMouseEvents(settings.clickThrough, { forward: true });
  pushState();
}

function applyCompact() {
  if (!win) return;
  const key = settings.compact ? 'compactBounds' : 'bounds';
  // En compact, la fenêtre peut devenir très petite (prix seul).
  win.setMinimumSize(settings.compact ? 290 : 320, settings.compact ? 90 : 240);
  win.setBounds(settings[key] || defaultBounds(settings.compact));
  win.setOpacity(currentOpacity());
  pushState();
  updateScan();
}

function createWindow() {
  const b = (settings.compact ? settings.compactBounds : settings.bounds) || defaultBounds(settings.compact);
  win = new BrowserWindow({
    ...b,
    minWidth: settings.compact ? 290 : 320,
    minHeight: settings.compact ? 90 : 240,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: false,
    hasShadow: false,
    title: 'Tarkov Quest Overlay',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  // Niveau le plus haut possible pour rester devant un jeu en mode "fenêtré sans bordure".
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setOpacity(currentOpacity());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  const remember = () => {
    if (!win || win.isMinimized()) return;
    settings[settings.compact ? 'compactBounds' : 'bounds'] = win.getBounds();
    saveSettings();
  };
  win.on('moved', remember);
  win.on('resized', remember);
  win.webContents.on('did-finish-load', () => { pushState(); if (updater) sendUpdate(updater.state); if (portable) portable.started(); applyClickThrough(); updateScan(); });
  // Liens externes : toujours dans le navigateur système.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  for (const ev of ['show', 'hide', 'minimize', 'restore']) win.on(ev, updateScan);
  win.on('closed', () => { win = null; updateScan(); });
}

// ---------- Prix de l'objet sous la souris ----------
// Capture d'écran d'une petite zone autour du curseur, lecture de l'infobulle du jeu par OCR local,
// puis prix tarkov.dev. Rien n'est lu dans la mémoire du jeu, rien n'y est injecté.
// Le scan tourne tout seul, uniquement quand l'overlay est visible ET en mode compact.
let priceRetryAt = 0;
async function ensurePrices() {
  const d = await prices.load();
  if (priceIndex && priceIndex.at === d.generatedAt) return;
  const names = [];
  // Objets de même nom : d'abord ceux vendus au marché, puis les moins chers (ne jamais surestimer).
  const cost = (p) => (p.flea ? p.flea : p.traderPrice ? 1e12 + p.traderPrice : Infinity);
  const entries = Object.entries(d.items).sort((a, b) => { const x = cost(a[1]), y = cost(b[1]); return x === y ? 0 : x - y; });
  for (const [id, p] of entries) {
    if (p.en) names.push({ id, name: p.en });
    if (p.fr && p.fr !== p.en) names.push({ id, name: p.fr });
  }
  priceIndex = { ...buildIndex(names), at: d.generatedAt, items: d.items };
  scanner.clearCache();
}
/** Prix en mémoire ? Sinon les charge en arrière-plan (au plus un essai par minute). */
function pricesReady() {
  if (priceIndex) return true;
  if (Date.now() >= priceRetryAt) {
    priceRetryAt = Date.now() + 60000;
    ensurePrices().catch((e) => console.error('prices:', e && e.message));
  }
  return false;
}
const sendPrice = (r) => { if (win && !win.isDestroyed()) win.webContents.send('price:result', r); };

function updateScan() {
  if (!scanner) return;
  scanner.setActive(!!win && win.isVisible() && !win.isMinimized() && settings.compact && settings.compactPrice !== false);
}

/** Capture la zone autour du curseur, avec l'emplacement de l'overlay s'il la recouvre. */
async function grabAround(pt) {
  const disp = screen.getDisplayNearestPoint(pt);
  const sf = disp.scaleFactor || 1;
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(disp.bounds.width * sf), height: Math.round(disp.bounds.height * sf) } });
  const src = sources.find((x) => String(x.display_id) === String(disp.id)) || (sources.length === 1 ? sources[0] : null);
  if (!src || src.thumbnail.isEmpty() || !win) return null;
  const size = src.thumbnail.getSize();
  const k = size.height / 1080; // tailles pensées pour du 1080p
  const px = size.width / disp.bounds.width, py = size.height / disp.bounds.height;
  const cx = (pt.x - disp.bounds.x) * px, cy = (pt.y - disp.bounds.y) * py;
  // L'infobulle s'affiche près du curseur, en général au-dessus à droite, mais elle se décale près des
  // bords de l'écran : la zone est large de tous les côtés pour ne jamais la couper.
  const width = Math.min(size.width, Math.round(1200 * k)), height = Math.min(size.height, Math.round(460 * k));
  const x = Math.max(0, Math.min(size.width - width, Math.round(cx - 520 * k)));
  const y = Math.max(0, Math.min(size.height - height, Math.round(cy - 300 * k)));
  let crop = src.thumbnail.crop({ x, y, width, height });
  if (Math.abs(k - 1) > 0.05) crop = crop.resize({ width: Math.round(width / k), height: Math.round(height / k), quality: 'best' });
  const cs = crop.getSize();
  const qx = cs.width / width, qy = cs.height / height;
  // Position de l'overlay dans la zone : elle sera effacée, pour ne jamais lire notre propre texte.
  const b = win.getBounds();
  const mx0 = Math.floor(((b.x - disp.bounds.x) * px - x) * qx), my0 = Math.floor(((b.y - disp.bounds.y) * py - y) * qy);
  const mx1 = Math.ceil(((b.x + b.width - disp.bounds.x) * px - x) * qx), my1 = Math.ceil(((b.y + b.height - disp.bounds.y) * py - y) * qy);
  const overlaps = mx0 < cs.width && mx1 > 0 && my0 < cs.height && my1 > 0;
  return {
    bgra: crop.toBitmap(), width: cs.width, height: cs.height, curX: (cx - x) * qx, curY: (cy - y) * qy,
    mask: overlaps ? { x: mx0, y: my0, width: mx1 - mx0, height: my1 - my0 } : null
  };
}

/**
 * Garde sur ce PC les derniers échecs, pour comprendre ce qui n'est pas reconnu. Les plus anciens sont
 * écrasés (max fichiers par type). Rien n'est envoyé.
 */
const missCount = {};
function keepMiss(kind, max, png, text) {
  const dir = path.join(app.getPath('userData'), 'cache', 'scan-misses');
  const n = (missCount[kind] = (missCount[kind] || 0) + 1) % max;
  fs.mkdir(dir, { recursive: true }, (e) => {
    if (e) return;
    fs.writeFile(path.join(dir, `${kind}-${n}.png`), png, () => {});
    fs.writeFile(path.join(dir, `${kind}-${n}.txt`), new Date().toISOString() + '\n' + text + '\n', () => {});
  });
}
/** Souris arrêtée et aucun objet reconnu : garde la zone regardée (l'overlay y est effacé). */
function keepZone(g) {
  keepMiss('zone', 5, nativeImage.createFromBitmap(g.bgra, { width: g.width, height: g.height }).toPNG(), `souris ${Math.round(g.curX)},${Math.round(g.curY)}`);
}

/** Lit une infobulle et renvoie l'objet avec ses prix, { unknown: texte } ou null. */
async function readTooltip(bgra, w, h) {
  const index = priceIndex;
  let lines = await ocr.lines(bgra, w, h);
  let hit = matchLines(index, lines);
  if (!hit) {
    // Seconde lecture avec un autre agrandissement : les erreurs de l'OCR ne sont pas les mêmes.
    const again = await ocr.lines(bgra, w, h, 4);
    hit = matchLines(index, again);
    if (hit || !lines.length) lines = again;
  }
  // Dernière infobulle lue, gardée pour diagnostiquer une lecture ratée (écrasée à chaque fois).
  const dir = path.join(app.getPath('userData'), 'cache');
  const png = nativeImage.createFromBitmap(bgra, { width: w, height: h }).toPNG();
  fs.writeFile(path.join(dir, 'last-price-scan.png'), png, () => {});
  fs.writeFile(path.join(dir, 'last-price-scan.txt'), lines.join('\n') + '\n=> ' + (hit ? hit.id + ' ' + hit.sim.toFixed(2) : 'no match') + '\n', () => {});
  if (!hit) {
    const text = lines.join(' ');
    if ((text.match(/[a-z0-9]/gi) || []).length < 3) return null;
    keepMiss('texte', 20, png, text);
    return { unknown: text.slice(0, 120) };
  }
  const p = index.items[hit.id];
  return { id: hit.id, name: p.en || p.fr, trader: p.traderPrice ? { name: p.trader, price: p.traderPrice } : null, flea: p.flea || 0 };
}

function overOverlay(pt) {
  if (!win || settings.clickThrough) return false;
  const b = win.getBounds();
  return pt.x >= b.x && pt.x < b.x + b.width && pt.y >= b.y && pt.y < b.y + b.height;
}

const HOTKEY_ACTIONS = {
  toggleVisible: () => {
    if (!win) return;
    if (win.isVisible()) { win.hide(); return; }
    win.showInactive(); // sans prendre le focus du jeu
    win.setAlwaysOnTop(true, 'screen-saver');
  },
  toggleClickThrough: () => { settings.clickThrough = !settings.clickThrough; saveSettings(); applyClickThrough(); },
  toggleCompact: () => { settings.compact = !settings.compact; saveSettings(); applyCompact(); }
};

if (process.env.TQO_TEST) global.__hotkeys = HOTKEY_ACTIONS; // tests automatisés uniquement

/** Enregistre les raccourcis. Retourne { action: message } pour ceux qui ont échoué. */
function registerHotkeys() {
  globalShortcut.unregisterAll();
  const failed = {};
  for (const [action, fn] of Object.entries(HOTKEY_ACTIONS)) {
    const acc = settings.hotkeys[action];
    if (!acc) continue; // raccourci désactivé
    try {
      if (!globalShortcut.register(acc, fn)) failed[action] = 'already used by another application';
    } catch (e) {
      failed[action] = 'invalid combination';
    }
  }
  return failed;
}

ipcMain.handle('hotkeys:set', (_e, hotkeys) => {
  if (!hotkeys || typeof hotkeys !== 'object') return { ok: false, failed: {} };
  const previous = { ...settings.hotkeys };
  for (const action of Object.keys(HOTKEY_ACTIONS)) {
    const v = hotkeys[action];
    if (v === '' || v === null) settings.hotkeys[action] = '';
    else if (typeof v === 'string' && v.length < 64) settings.hotkeys[action] = v;
  }
  const accs = Object.values(settings.hotkeys).filter(Boolean);
  if (new Set(accs).size !== accs.length) {
    settings.hotkeys = previous; registerHotkeys();
    return { ok: false, error: 'Two actions cannot share the same shortcut.' };
  }
  const failed = registerHotkeys();
  if (Object.keys(failed).length) { settings.hotkeys = previous; registerHotkeys(); return { ok: false, failed }; }
  saveSettings(); pushState();
  return { ok: true };
});
ipcMain.handle('hotkeys:reset', () => { settings.hotkeys = { ...DEFAULTS.hotkeys }; registerHotkeys(); saveSettings(); pushState(); return { ok: true }; });
// Suspend les raccourcis pendant leur saisie, pour qu'ils ne se déclenchent pas.
ipcMain.on('hotkeys:suspend', (_e, on) => { if (on) globalShortcut.unregisterAll(); else registerHotkeys(); });

ipcMain.handle('tasks:load', async (_e, { force } = {}) => {
  const r = await source.load(settings.lang, { force });
  return r;
});
ipcMain.handle('wiki:guide', async (_e, url) => {
  if (typeof url !== 'string' || !url.startsWith('https://escapefromtarkov.fandom.com/wiki/')) return null;
  try { return await source.guide(url); } catch (e) { return { error: String(e.message || e), url }; }
});
ipcMain.on('open:external', (_e, url) => {
  if (typeof url === 'string' && /^https:\/\/(escapefromtarkov\.fandom\.com|tarkov\.dev)\//.test(url)) shell.openExternal(url);
});
ipcMain.on('overlay:set', (_e, patch) => {
  if (!patch || typeof patch !== 'object') return;
  if (typeof patch.opacity === 'number') {
    // Le curseur règle le mode affiché ; chaque mode garde sa valeur.
    settings[settings.compact ? 'compactOpacity' : 'opacity'] = Math.min(1, Math.max(0.3, patch.opacity));
    if (win) win.setOpacity(currentOpacity());
  }
  if (typeof patch.compact === 'boolean' && patch.compact !== settings.compact) { settings.compact = patch.compact; applyCompact(); }
  if (typeof patch.compactPrice === 'boolean') { settings.compactPrice = patch.compactPrice; updateScan(); }
  if (typeof patch.clickThrough === 'boolean') { settings.clickThrough = patch.clickThrough; applyClickThrough(); }
  if (patch.lang === 'fr' || patch.lang === 'en') settings.lang = patch.lang;
  saveSettings();
  pushState();
});
// ---------- Progression : copie de secours dans un fichier ----------
ipcMain.on('progress:read', (e) => { e.returnValue = progress ? progress.read() : null; });
ipcMain.on('progress:save', (_e, p) => { if (progress) progress.save(p); });

// ---------- Mise à jour ----------
const sendUpdate = (s) => { if (win && !win.isDestroyed()) win.webContents.send('update:state', s); };
function updateEngine() {
  if (portable) {
    const { PortableEngine } = require('./portable-engine');
    return new PortableEngine({ baseUrl: RELEASES, dir: portable.dir, version: app.getVersion(), electron: process.versions.electron, restart: () => { app.relaunch(); app.quit(); } });
  }
  return app.isPackaged ? require('electron-updater').autoUpdater : null;
}
function createUpdater() {
  return new Updater({
    engine: updateEngine(),
    version: app.getVersion(),
    attempt: { get: () => settings.updateAttempt || null, set: (v) => { settings.updateAttempt = v; saveSettings(); } },
    send: sendUpdate,
    beforeInstall: () => progress.flush(),
    log: (e) => console.error('update:', e && e.message)
  });
}
ipcMain.on('update:check', () => updater && updater.check());
ipcMain.on('update:install', () => updater && updater.install());
ipcMain.on('update:page', () => shell.openExternal(RELEASES_URL));
ipcMain.on('profile:open', () => shell.openPath(app.getPath('userData')));

ipcMain.on('window:minimize', () => win && win.minimize());
ipcMain.on('window:close', () => app.quit());

app.whenReady().then(() => {
  if (!isFirstInstance) return;
  if (portable) portable.starting();
  loadSettings();
  progress = new ProgressMirror({ userData: app.getPath('userData'), onError: (e) => console.error('progress:', e && e.message) });
  updater = createUpdater();
  source = new DataSource({
    cacheDir: path.join(app.getPath('userData'), 'cache'),
    snapshotDir: path.join(__dirname, '..', 'data')
  });
  prices = new PriceSource({ cacheDir: path.join(app.getPath('userData'), 'cache'), mode: settings.gameMode });
  ocr = new Ocr({ cachePath: path.join(app.getPath('userData'), 'ocr') });
  scanner = new AutoScanner({
    cursor: () => screen.getCursorScreenPoint(), overOverlay, grab: grabAround, read: readTooltip,
    ready: pricesReady, send: sendPrice, restMiss: keepZone, error: (e) => console.error('price scan:', e && e.message)
  });
  createWindow();
  registerHotkeys();
  updater.start();
  // Prix chargés en arrière-plan, puis rafraîchis dès que le cache a plus d'une heure.
  setTimeout(() => ensurePrices().catch(() => {}), 5000);
  setInterval(() => ensurePrices().catch(() => {}), 10 * 60 * 1000);
});
app.on('will-quit', () => {
  if (progress) progress.flush();
  if (updater) { updater.stop(); updater.markAttempt(); } // une mise à jour prête s'installe à la fermeture
  if (scanner) scanner.setActive(false); globalShortcut.unregisterAll(); if (ocr) ocr.close().catch(() => {});
});
app.on('window-all-closed', () => app.quit());
