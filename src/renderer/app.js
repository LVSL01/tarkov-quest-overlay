'use strict';
/* global sanitizeWikiGuide, parseGuideBlocks, GuideMatch */

// Pont vers le process principal. Sans Electron (aperçu navigateur), on lit le snapshot.
const api = window.overlay || {
  loadData: async () => ({ data: await (await fetch('../../data/snapshot-en.json')).json(), origin: 'snapshot' }),
  wikiGuide: async () => null,
  openExternal: (u) => window.open(u, '_blank'),
  set: () => {}, minimize: () => {}, close: () => {}, onState: () => {}, onPrice: () => {},
  setHotkeys: async () => ({ ok: true }), resetHotkeys: async () => ({ ok: true }), suspendHotkeys: () => {},
  readProgress: () => null, saveProgress: () => {}, onUpdate: () => {}, checkUpdate: () => {}, installUpdate: () => {},
  openReleases: () => {}, openDataFolder: () => {}
};

// ---------- État ----------
const STORE_KEY = 'tqo.progress.v1';
const state = {
  data: null,
  byId: new Map(),
  items: {},
  tab: 'mymaps',
  prevTab: 'mymaps',
  selected: null,
  mapFilter: null,
  overlay: { compact: false, clickThrough: false, opacity: 0.92, hotkeys: {} },
  update: { status: 'dev', version: '', next: null, percent: 0 },
  progress: { tracked: [], obj: {}, completed: [], level: 1, owned: {}, filters: {}, mapLists: {}, activeMap: null, railCollapsed: false, compactShow: {} },
  guides: new Map()
};

function loadProgress() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { /* illisible : on prend la copie */ }
  // Stockage vide ou abîmé : on reprend la copie de secours (progress.json).
  if (!saved || typeof saved !== 'object') saved = api.readProgress();
  if (saved) { Object.assign(state.progress, saved); saveProgress(); }
}
function saveProgress() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state.progress));
  api.saveProgress(state.progress);
}

// ---------- Utilitaires DOM ----------
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const $ = (sel) => document.querySelector(sel);
const fold = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// ---------- Modèle ----------
const isTracked = (id) => state.progress.tracked.includes(id);
const isCompleted = (id) => state.progress.completed.includes(id);
const objCount = (o) => state.progress.obj[o.id] || 0;
const objDone = (o) => objCount(o) >= o.count;

function isAvailable(t) {
  if (isCompleted(t.id)) return false;
  if ((state.progress.level || 1) < t.minLevel) return false;
  return t.prereqs.every((p) => !p.status.includes('complete') || isCompleted(p.id) || !state.byId.has(p.id));
}
function taskProgress(t) {
  const req = t.objectives.filter((o) => !o.optional);
  if (!req.length) return 0;
  return req.filter(objDone).length / req.length;
}
function itemInfo(id) { return state.items[id] || { name: id, short: id }; }

// ---------- Listes de quêtes par carte (choisies par le joueur) ----------
const HIDDEN_MAPS = ['Ground Zero Tutoriel', 'Ground Zero Tutorial'];
function mapList(m) { return state.progress.mapLists[m] || []; }
function inMap(m, id) { return mapList(m).includes(id); }
function setInMap(m, id, on) {
  const lists = state.progress.mapLists;
  const cur = (lists[m] || []).filter((x) => x !== id);
  if (on) cur.push(id);
  if (cur.length) lists[m] = cur; else delete lists[m];
  saveProgress();
  renderAll();
}
function allMapTabs() {
  const maps = state.data.maps.filter((m) => !HIDDEN_MAPS.includes(m));
  // Cartes déjà remplies d'abord, puis les autres dans l'ordre alphabétique.
  return maps.sort((a, b) => (mapList(b).length > 0) - (mapList(a).length > 0) || a.localeCompare(b));
}
function activeMap() {
  const p = state.progress;
  if (!p.activeMap || !state.data.maps.includes(p.activeMap)) p.activeMap = allMapTabs()[0] || null;
  return p.activeMap;
}

function track(id, on) {
  const p = state.progress;
  p.tracked = p.tracked.filter((x) => x !== id);
  if (on) p.tracked.push(id);
  saveProgress();
  renderAll();
}
function setObj(o, n) {
  state.progress.obj[o.id] = Math.max(0, Math.min(o.count, n));
  if (!state.progress.obj[o.id]) delete state.progress.obj[o.id];
  saveProgress();
  renderView();
  renderList();
}
function completeTask(t, on = true) {
  const p = state.progress;
  p.completed = p.completed.filter((x) => x !== t.id);
  if (on) {
    p.completed.push(t.id);
    p.tracked = p.tracked.filter((x) => x !== t.id);
    for (const o of t.objectives) p.obj[o.id] = o.count;
  } else {
    for (const o of t.objectives) delete p.obj[o.id];
  }
  saveProgress();
  renderAll();
}

// ---------- Composants ----------
function itemChip(id, opts = {}) {
  const it = itemInfo(id);
  const icon = h('img', { src: `https://assets.tarkov.dev/${id}-icon.webp`, alt: '', loading: 'lazy' });
  icon.addEventListener('error', () => icon.replaceWith(h('span', { class: 'ph' }, (it.short || '?').slice(0, 5))));
  return h('span', { class: 'item' + (it.quest ? ' quest' : '') + (opts.plain ? ' plain' : ''), title: it.name },
    opts.plain ? null : icon, h('span', { class: 'nm' }, opts.short ? it.short : it.name), opts.count ? h('b', null, '×' + opts.count.toLocaleString('en-US')) : null);
}

function itemList(ids, max = 4) {
  const box = h('span', { style: 'display:contents' });
  const shown = ids.slice(0, max);
  shown.forEach((id) => box.appendChild(itemChip(id, { short: ids.length > 2 })));
  if (ids.length > max) {
    const more = h('button', { class: 'more-btn', onclick: (e) => { e.stopPropagation(); more.replaceWith(...ids.slice(max).map((id) => itemChip(id, { short: true }))); } },
      `+${ids.length - max} more`);
    box.appendChild(more);
  }
  return box;
}

function mapTags(maps) {
  if (!maps || !maps.length) return null;
  if (maps[0] === '*') return h('span', { class: 'tag map' }, 'Any map');
  return maps.map((m) => h('span', { class: 'tag map' }, m));
}

const BODY = { Head: 'Head', Chest: 'Thorax', Stomach: 'Stomach', LeftArm: 'Left arm', RightArm: 'Right arm', LeftLeg: 'Left leg', RightLeg: 'Right leg' };
const EXIT = { Survived: 'Survived', Runner: 'Run Through', Transit: 'Transit', Left: 'Left', Killed: 'Killed', MissingInAction: 'MIA', ExpBonusRunner: 'Run Through', ExpBonusSurvived: 'Survived' };

/** map : carte déjà affichée à l'écran, inutile de la répéter sur chaque ligne. */
function objExtras(o, map) {
  const parts = [];
  const shown = primaryItem(o); // déjà illustré par la case à gauche : seul son nom est rappelé
  if (o.items && o.items.length) {
    if (o.items.length > 1) parts.push(h('span', { class: 'lbl' }, o.items.length > 4 ? `Any of (${o.items.length}):` : 'Any of:'));
    parts.push(o.items[0] === shown ? itemChip(shown, { plain: true }) : itemList(o.items));
  }
  if (o.questItem) parts.push(itemChip(o.questItem, { plain: o.questItem === shown }));
  if (o.marker) parts.push(h('span', { class: 'lbl' }, 'With:'), itemChip(o.marker, { plain: o.marker === shown }));
  if (o.weapon) parts.push(itemChip(o.weapon, { plain: o.weapon === shown }));
  if (o.parts && o.parts.length) parts.push(h('span', { class: 'lbl' }, 'Parts:'), itemList(o.parts, 6));
  if (o.fir) parts.push(h('span', { class: 'tag fir', title: 'Found in raid required' }, 'FIR'));
  if (o.targets && o.targets.length) parts.push(h('span', { class: 'lbl' }, 'Target:'), h('span', null, o.targets.join(', ')));
  if (o.weapons) parts.push(h('span', { class: 'lbl' }, 'Weapon:'), itemList(o.weapons, 3));
  if (o.wearing) parts.push(h('span', { class: 'lbl' }, 'Wearing:'), o.wearing.map((set) => itemList(set, 4)));
  if (o.notWearing) parts.push(h('span', { class: 'lbl' }, 'Not wearing:'), itemList(o.notWearing, 3));
  if (o.bodyParts) parts.push(h('span', { class: 'lbl' }, 'Body part:'), h('span', null, o.bodyParts.map((b) => BODY[b] || b).join(', ')));
  if (o.distance) parts.push(h('span', { class: 'lbl' }, `Distance ${o.distance.compareMethod} ${o.distance.value} m`));
  if (o.hours) parts.push(h('span', { class: 'lbl' }, `Between ${o.hours[0]}:00 and ${o.hours[1]}:00`));
  if (o.exitStatus && o.exitStatus.length) parts.push(h('span', { class: 'lbl' }, 'Exit status:'), h('span', null, [...new Set(o.exitStatus.map((s) => EXIT[s] || s))].join(' / ')));
  if (o.skill) parts.push(h('span', null, `${o.skill} level ${o.level}`));
  if (o.trader) parts.push(h('span', null, `${o.trader} : ${o.level}`));
  if (o.task) parts.push(h('span', { class: 'link', onclick: () => select(o.task.id) }, o.task.name));
  if (o.keys && o.keys.length) parts.push(h('span', { class: 'lbl' }, 'Key:'), o.keys.map((alt) => itemList(alt, 2)));
  if (o.durability) parts.push(h('span', { class: 'lbl' }, `Durability ${o.durability[0]}–${o.durability[1]}%`));
  if (o.dogTagLevel) parts.push(h('span', { class: 'lbl' }, `Dog tag level ${o.dogTagLevel}+`));
  const maps = map && o.maps.length === 1 && o.maps[0] === map ? null : mapTags(o.maps);
  if (maps) parts.push(maps);
  if (o.optional) parts.push(h('span', { class: 'tag opt' }, 'Optional'));
  return parts.length ? h('div', { class: 'obj-extra' }, parts) : null;
}

// ---------- Objectifs : objet à gauche, image d'emplacement du wiki à droite ----------
function primaryItem(o) {
  return o.questItem || o.marker || (o.items && o.items.length === 1 ? o.items[0] : null) || o.weapon || null;
}
function objIcon(id) {
  const it = itemInfo(id);
  const img = h('img', { class: 'obj-icon', src: `https://assets.tarkov.dev/${id}-icon.webp`, alt: '', title: it.name });
  img.addEventListener('error', () => img.replaceWith(h('span', { class: 'obj-icon ph', title: it.name }, (it.short || '?').slice(0, 6))));
  return img;
}

// Case de gauche : l'objet de l'objectif, sinon un symbole selon l'action à faire.
const TYPE_ICONS = {
  shoot: 'target', visit: 'pin', extract: 'exit', mark: 'flag', plantItem: 'drop', plantQuestItem: 'drop',
  findItem: 'search', findQuestItem: 'search', giveItem: 'hand', giveQuestItem: 'hand', sellItem: 'tag',
  buildWeapon: 'wrench', useItem: 'hand', skill: 'star', traderLevel: 'star', traderStanding: 'star', taskStatus: 'list'
};
function objCell(o) {
  const item = primaryItem(o);
  return h('span', { class: `obj-cell t-${o.type}` }, item ? objIcon(item) : icon(TYPE_ICONS[o.type] || 'list'));
}

// Guide du wiki d'une quête : chargé une fois, puis découpé et associé aux objectifs.
const guidePending = new Set();
let guideMatcher = null;
function guideEntry(t) {
  if (!t.wiki) return { none: true };
  const e = state.guides.get(t.id);
  // Un échec (réseau pas encore prêt au démarrage...) est retenté après 30 s.
  if (e && !(e.error && Date.now() - e.at > 30000)) return e;
  if (e) state.guides.delete(t.id);
  if (!guidePending.has(t.id)) {
    guidePending.add(t.id);
    Promise.resolve(api.wikiGuide(t.wiki)).catch(() => null).then((g) => {
      guidePending.delete(t.id);
      if (!g || g.error) state.guides.set(t.id, { error: true, at: Date.now() });
      else {
        if (!guideMatcher) guideMatcher = GuideMatch.makeMatcher(state.data.maps);
        state.guides.set(t.id, { g, match: guideMatcher(t, parseGuideBlocks(g.html || ''), (id) => itemInfo(id).name) });
      }
      renderView();
    });
  }
  return null;
}

function wikiPic(im, cls) {
  const el = h('img', { class: cls, src: im.src, alt: '', title: im.caption || 'Wiki image', loading: 'lazy',
    onclick: (ev) => { ev.stopPropagation(); openLightbox(im.full, im.caption); } });
  el.addEventListener('error', () => el.classList.add('broken'));
  return el;
}
const UNSURE_TIP = 'Matched automatically from the wiki guide text: the wiki does not say which objective this image belongs to.';

function objMedia(o, t, mode) {
  if (!mode || !GuideMatch.LOC_TYPES.has(o.type)) return null;
  const e = guideEntry(t);
  if (!e) return h('div', { class: `obj-media ${mode} empty` }, mode === 'large' ? 'Loading wiki images...' : '');
  const m = e.match && e.match.byObj.get(o.id);
  if (!m) {
    if (mode !== 'large') return null;
    return h('div', { class: 'obj-media large empty' }, e.error ? 'Wiki unreachable (offline?)' : e.none ? 'No wiki page' : 'No wiki image for this objective');
  }
  const imgs = m.images;
  // Image principale : la dernière photo (le guide finit en général par l'emplacement exact) ;
  // la carte annotée et les photos d'accès vont dans les vignettes.
  const main = [...imgs].reverse().find((i) => !/\bmap\b/i.test(i.caption)) || imgs[0];
  const unsure = main.conf === 'probable';
  const flag = unsure ? h('span', { class: 'match-flag', title: UNSURE_TIP }, mode === 'large' ? 'Likely match' : '?') : null;
  if (mode === 'thumb') {
    return h('div', { class: 'obj-media thumb' }, wikiPic(main, 'main'), flag,
      imgs.length > 1 ? h('span', { class: 'more-count', title: `${imgs.length} wiki images: open the quest details to see them all` }, '+' + (imgs.length - 1)) : null);
  }
  return h('div', { class: 'obj-media large' },
    h('div', { class: 'main-wrap' }, wikiPic(main, 'main'), flag),
    main.caption ? h('div', { class: 'cap' }, main.caption) : null,
    imgs.length > 1 ? h('div', { class: 'thumbs' }, imgs.filter((i) => i !== main).map((im) => wikiPic(im, 'mini' + (im.conf === 'probable' ? ' unsure' : '')))) : null);
}

/** « Eliminate » + « Eliminate Scavs... » : le verbe n'est affiché qu'une fois. */
function objText(o) {
  return o.text.startsWith(o.label + ' ') ? o.text.slice(o.label.length + 1) : o.text;
}

function objectiveRow(o, t, { questLabel = false, media = null, map = null } = {}) {
  const done = objDone(o);
  const n = objCount(o);
  const check = h('button', { class: 'check' + (done ? ' on' : ''), title: done ? 'Mark not done' : 'Mark done', onclick: () => setObj(o, done ? 0 : o.count) });
  const stepper = o.count > 1 ? h('span', { class: 'stepper' },
    h('button', { onclick: () => setObj(o, n - 1), title: '-1' }, '−'),
    h('span', null, `${n}/${o.count}`),
    h('button', { onclick: () => setObj(o, n + 1), title: '+1' }, '+')) : null;
  const pic = objMedia(o, t, media);
  return h('li', { class: 'obj' + (done ? ' done' : '') + (pic ? ' has-media-' + media : '') }, check,
    objCell(o),
    h('div', { class: 'obj-body' },
      questLabel ? h('div', { class: 'quest-label', onclick: () => select(t.id) }, t.name, h('span', null, t.trader.name)) : null,
      h('div', null, h('span', { class: `obj-type t-${o.type}` }, o.label), h('span', { class: 'obj-text' }, objText(o))),
      objExtras(o, map)),
    stepper, pic);
}

function keysBox(t, onlyMap) {
  const keys = t.neededKeys.filter((k) => !onlyMap || !k.map || k.map === onlyMap);
  if (!keys.length) return null;
  return h('div', { class: 'keys-box' }, h('b', null, 'Keys needed'),
    keys.map((k) => [itemList(k.keys, 3), k.map && !onlyMap ? h('span', { class: 'tag map' }, k.map) : null]));
}

function questMeta(t, map) {
  const maps = t.maps.filter((m) => m !== map);
  return h('span', { class: 'meta' }, h('span', null, t.trader.name), h('span', null, `Level ${t.minLevel}`),
    maps.length ? h('span', null, (maps.length < t.maps.length ? 'Also ' : '') + maps.join(', ')) : null);
}
const onMap = (o, map) => !o.maps.length || o.maps[0] === '*' || o.maps.includes(map);

function questCard(t, opts = {}) {
  const map = opts.map;
  // Sur un onglet de carte : objectifs de cette carte (ou sans carte) d'abord, les autres repliés.
  const here = map ? t.objectives.filter((o) => onMap(o, map)) : t.objectives;
  const elsewhere = map ? t.objectives.filter((o) => !here.includes(o)) : [];
  const remove = map
    ? h('button', { class: 'mini-btn', onclick: () => setInMap(map, t.id, false), title: `Remove from ${map}` }, 'Remove')
    : h('button', { class: 'mini-btn', onclick: () => track(t.id, false), title: 'Untrack' }, 'Remove');
  const otherBox = elsewhere.length ? h('details', { class: 'elsewhere' },
    h('summary', null, `${elsewhere.length} objective${elsewhere.length > 1 ? 's' : ''} on other maps`),
    h('ul', { class: 'objs' }, elsewhere.map((o) => objectiveRow(o, t, { media: 'thumb' })))) : null;
  const req = t.objectives.filter((o) => !o.optional);
  const thumb = t.image ? h('img', { class: 'card-img full-only', src: t.image, alt: '', loading: 'lazy' }) : null;
  if (thumb) thumb.addEventListener('error', () => thumb.remove());
  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, thumb,
      h('div', { class: 'card-titles' },
        h('div', { class: 'card-title', onclick: () => select(t.id) }, t.name),
        h('div', { class: 'card-sub' }, questMeta(t, map), t.kappa ? h('span', { class: 'tag kappa' }, 'Kappa') : null)),
      h('div', { class: 'card-actions' },
        h('button', { class: 'mini-btn ok', onclick: () => completeTask(t), title: 'Quest turned in: mark it completed' }, 'Complete'),
        remove)),
    // Un segment par objectif obligatoire.
    h('div', { class: 'progress', title: `${req.filter(objDone).length} of ${req.length} objectives done` }, req.map((o) => h('i', { class: objDone(o) ? 'on' : '' }))),
    keysBox(t, map),
    h('ul', { class: 'objs' }, here.map((o) => objectiveRow(o, t, { media: 'thumb', map }))),
    otherBox);
}

// ---------- Liste (barre latérale) ----------
function filteredTasks() {
  const f = state.progress.filters;
  const q = fold($('#search').value.trim());
  return state.data.tasks.filter((t) => {
    if (!f.done && isCompleted(t.id)) return false;
    if (f.trader && t.trader.name !== f.trader) return false;
    if (f.map && !t.maps.includes(f.map)) return false;
    if (f.kappa && !t.kappa) return false;
    if (f.available && !isAvailable(t)) return false;
    if (q) {
      const hay = t._search || (t._search = fold([t.name, t.nameEn, t.trader.name, t.maps.join(' '),
        t.objectives.map((o) => [o.text, ...(o.items || []).slice(0, 8).map((i) => itemInfo(i).name), o.questItem ? itemInfo(o.questItem).name : '']).flat().join(' ')].join(' ')));
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

// ---------- Modules (barre latérale) ----------
// Ajouter une fonctionnalité = une entrée ici + sa fonction de vue. « soon » l'affiche grisée.
const MODULES = [
  { id: 'mymaps', group: 'Raid', label: 'My maps', icon: 'map', compact: true, view: () => viewMyMaps(),
    hint: 'Your quests, sorted by the map you are about to play.',
    title: () => activeMap(), sub: () => mapSummary(activeMap()),
    action: () => ({ label: 'Add a quest', run: () => openQuestPicker(activeMap()) }) },
  { id: 'tracked', group: 'Raid', label: 'Tracked', icon: 'check', compact: true, view: () => viewTracked(),
    badge: () => trackedTasks().length, hint: 'Every quest you follow, whatever the map.',
    action: () => ({ label: 'Track a quest', run: () => openQuestPicker(null) }) },
  { id: 'maps', group: 'Raid', label: 'Objectives', icon: 'target', compact: true, view: () => viewMaps(),
    hint: 'Remaining objectives of tracked quests, grouped by map.' },
  { id: 'items', group: 'Raid', label: 'Items', icon: 'box', compact: true, view: () => viewItems(),
    hint: 'Items to find or keep for tracked quests.' },
  { id: 'search', group: 'Database', label: 'All quests', icon: 'list', view: () => viewSearch(),
    hint: 'Search and filter every quest in the game.' },
  { id: 'hideout', group: 'Coming soon', label: 'Hideout', icon: 'home', soon: true },
  { id: 'ammo', group: 'Coming soon', label: 'Ammo chart', icon: 'ammo', soon: true },
  { id: 'atlas', group: 'Coming soon', label: 'Map atlas', icon: 'compass', soon: true },
  { id: 'flea', group: 'Coming soon', label: 'Flea prices', icon: 'tag', soon: true },
  { id: 'kappa', group: 'Coming soon', label: 'Kappa tracker', icon: 'star', soon: true },
  { id: 'detail', hidden: true, label: 'Quest details', view: () => viewDetail() }
];
function mapSummary(map) {
  const ts = mapList(map).map((id) => state.byId.get(id)).filter((t) => t && !isCompleted(t.id));
  if (!ts.length) return 'No quest planned on this map yet.';
  const left = ts.flatMap((t) => t.objectives).filter((o) => onMap(o, map) && !objDone(o)).length;
  return `${ts.length} quest${ts.length > 1 ? 's' : ''}, ${left} objective${left === 1 ? '' : 's'} left`;
}
const moduleById = (id) => MODULES.find((m) => m.id === id);

// ---------- Contenu du mode compact (réglable dans Settings) ----------
// Chaque module marqué compact: true y apparaît automatiquement, plus l'encart de prix.
// Une future fonctionnalité compacte = compact: true sur son module (ou une entrée ici si ce n'est pas un onglet).
const COMPACT_EXTRAS = [
  { id: 'price', label: 'Item price', help: 'Reads the item under the mouse automatically while the compact overlay is visible, and shows its best trader and flea price.' }
];
function compactItems() {
  return [...COMPACT_EXTRAS, ...MODULES.filter((m) => m.compact).map((m) => ({ id: m.id, label: m.label, help: m.hint }))];
}
const compactOn = (id) => state.progress.compactShow[id] !== false; // tout est affiché par défaut
const compactTabs = () => MODULES.filter((m) => m.compact && compactOn(m.id));
function applyCompactShow() {
  const tabs = compactTabs();
  document.body.classList.toggle('compact-no-tabs', !tabs.length);
  document.body.classList.toggle('compact-no-price', !compactOn('price'));
  if (state.overlay.compact && tabs.length && !tabs.some((m) => m.id === state.tab)) { state.tab = tabs[0].id; $('#view').scrollTop = 0; }
  api.set({ compactPrice: compactOn('price') });
  if (!compactOn('price') && state.overlay.compact) renderPrice(null);
  else renderPrice(state.lastPrice || null);
}

const ICONS = {
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14 M15 6v14',
  check: 'M4 12l5 5L20 6',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',
  list: 'M8 6h13 M8 12h13 M8 18h13 M3.5 6h.5 M3.5 12h.5 M3.5 18h.5',
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  ammo: 'M9 21V9l1.5-5h3L15 9v12z M9 13h6',
  compass: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M15.5 8.5l-2 5-5 2 2-5z',
  tag: 'M3 12V4h8l10 10-8 8z M7.5 7.5h.5',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  gear: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M4.9 19.1L7 17 M17 7l2.1-2.1',
  chevron: 'M15 6l-6 6 6 6',
  pin: 'M12 21s-7-6-7-11.5a7 7 0 0 1 14 0c0 5.5-7 11.5-7 11.5z M12 7a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z',
  exit: 'M10 4H5v16h5 M9 12h12 M17 8l4 4-4 4',
  flag: 'M6 21V4h12l-3 4 3 4H6',
  drop: 'M12 3v10 M8 9l4 4 4-4 M4 15v5h16v-5',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13z M15.5 15.5L21 21',
  hand: 'M3 8h14 M13 4l4 4-4 4 M21 16H7 M11 12l-4 4 4 4',
  wrench: 'M20.5 7a5 5 0 0 1-6.5 5l-7.5 7.5-2.5-2.5L11.5 9.5A5 5 0 0 1 16.5 3L14 6.5l3 3z'
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ico');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICONS[name] || '');
  svg.appendChild(p);
  return svg;
}

function renderNav() {
  const nav = $('#nav');
  nav.textContent = '';
  let group = null;
  for (const m of MODULES) {
    if (m.hidden) continue;
    if (m.group !== group) { group = m.group; nav.appendChild(h('div', { class: 'nav-group' }, group)); }
    const n = m.badge ? m.badge() : 0;
    const active = state.tab === m.id || (state.tab === 'detail' && state.prevTab === m.id);
    nav.appendChild(h('button', {
      class: 'nav-item' + (active ? ' active' : '') + (m.soon ? ' soon' : ''),
      title: m.soon ? `${m.label}: planned for a future update` : m.label,
      disabled: !!m.soon, onclick: m.soon ? null : () => setTab(m.id)
    }, icon(m.icon), h('span', { class: 'lbl' }, m.label),
    n ? h('span', { class: 'badge' }, n) : null));
  }
  // Mode compact : onglets horizontaux, seulement les modules utiles en raid.
  const tabs = $('#tabs');
  tabs.textContent = '';
  for (const m of compactTabs()) {
    const n = m.badge ? m.badge() : 0;
    tabs.appendChild(h('button', { class: 'tab' + (state.tab === m.id ? ' active' : ''), onclick: () => setTab(m.id) },
      m.label, n ? h('span', { class: 'badge' }, n) : null));
  }
}
function renderList() { renderNav(); }

function renderHead() {
  const head = $('#view-head');
  head.textContent = '';
  if (state.tab === 'detail') {
    const back = moduleById(state.prevTab) || MODULES[0];
    head.append(h('button', { class: 'mini-btn back', title: `Back to ${back.label}`, onclick: () => setTab(back.id) }, icon('chevron'), back.label));
    return;
  }
  const m = moduleById(state.tab) || MODULES[0];
  const act = m.action && m.action();
  const sub = m.sub ? m.sub() : m.hint;
  head.append(
    h('div', { class: 'view-titles' }, h('div', { class: 'view-title' }, m.title ? m.title() : m.label), sub ? h('div', { class: 'view-sub' }, sub) : null),
    h('div', { class: 'spacer' }),
    act ? h('button', { class: 'btn', onclick: act.run }, act.label) : '');
}

function addButton(t, tracked) {
  return h('button', { class: 'track-btn' + (tracked ? ' on' : ''), title: tracked ? 'Untrack' : 'Track this quest',
    onclick: (e) => { e.stopPropagation(); track(t.id, !tracked); } }, tracked ? '✓' : '+');
}

function viewSearch() {
  const f = state.progress.filters;
  const sel = (key, values, label) => {
    const el = h('select', { class: 'filter-select', onchange: () => { f[key] = el.value; saveProgress(); renderView(); } },
      h('option', { value: '' }, label), values.map((v) => h('option', { value: v }, v)));
    el.value = f[key] || '';
    return el;
  };
  const tog = (key, label) => h('label', { class: 'chip-toggle' },
    h('input', { type: 'checkbox', checked: !!f[key], onchange: (e) => { f[key] = e.target.checked; saveProgress(); renderView(); } }),
    h('span', null, label));
  const tasks = filteredTasks().slice().sort((a, b) => a.minLevel - b.minLevel || a.name.localeCompare(b.name));
  const rows = tasks.map((t) => {
    const tracked = isTracked(t.id);
    const cls = ['q-row', state.selected === t.id && 'selected', isCompleted(t.id) && 'done', !isCompleted(t.id) && !isAvailable(t) && 'locked'].filter(Boolean).join(' ');
    return h('div', { class: cls, onclick: () => select(t.id) },
      h('span', { class: 'q-name', title: t.name }, t.name),
      h('span', { class: 'q-col' }, t.trader.name),
      h('span', { class: 'q-col num' }, t.minLevel),
      h('span', { class: 'q-col', title: t.maps.join(', ') }, t.maps.length ? t.maps.join(', ') : 'Any map'),
      h('span', { class: 'q-col' },
        t.kappa ? h('span', { class: 'tag kappa' }, 'Kappa') : null,
        t.lightkeeper ? h('span', { class: 'tag lk', title: 'Required for Lightkeeper' }, 'LK') : null),
      addButton(t, tracked));
  });
  const q = $('#search').value.trim();
  return h('div', null,
    h('div', { class: 'filter-bar' },
      sel('trader', state.data.traders, 'All traders'), sel('map', state.data.maps.filter((m) => !HIDDEN_MAPS.includes(m)), 'All maps'),
      tog('available', 'Available'), tog('kappa', 'Kappa'), tog('done', 'Completed')),
    h('div', { class: 'muted small', style: 'margin:0 0 8px' },
      `${tasks.length} quest${tasks.length > 1 ? 's' : ''}${q ? ` matching "${q}"` : ''}. Click one for its details, or + to track it.`),
    rows.length ? h('div', { class: 'quest-table' },
      h('div', { class: 'q-row q-th' }, ['Quest', 'Trader', 'Level', 'Maps', 'Needed for', ''].map((x) => h('span', null, x))), rows) : h('div', { class: 'empty' }, 'No quest found.'));
}

// ---------- Vues ----------
function trackedTasks() { return state.progress.tracked.map((id) => state.byId.get(id)).filter(Boolean); }

function emptyTracked() {
  return h('div', { class: 'empty' },
    h('div', null, h('b', null, 'No tracked quests.')),
    h('div', { style: 'margin-top:6px' }, state.overlay.compact
      ? 'Switch back to full mode to pick quests.'
      : 'Use "Track a quest" above, or search a quest in the menu.'));
}

function viewMyMaps() {
  const maps = allMapTabs();
  const cur = activeMap();
  // En mode compact (en raid), seules les cartes déjà remplies sont proposées.
  const shown = state.overlay.compact ? maps.filter((m) => mapList(m).length || m === cur) : maps;
  const chips = h('div', { class: 'map-chips' }, shown.map((m) => {
    const n = mapList(m).length;
    return h('button', { class: 'map-chip' + (m === cur ? ' active' : '') + (n ? '' : ' empty-map'),
      onclick: () => { state.progress.activeMap = m; saveProgress(); renderAll(); } }, m, n ? h('span', { class: 'badge' }, n) : null);
  }));
  const ts = mapList(cur).map((id) => state.byId.get(id)).filter(Boolean).filter((t) => !isCompleted(t.id));
  const doneCount = mapList(cur).filter((id) => isCompleted(id)).length;
  const addBtn = h('button', { class: 'btn add-quest', onclick: () => openQuestPicker(cur) }, 'Add a quest');
  const body = ts.length
    ? h('div', null, h('div', { class: 'cards' }, ts.map((t) => questCard(t, { map: cur }))), state.overlay.compact ? h('div', { style: 'text-align:center;margin:6px 0 14px' }, addBtn) : null)
    : h('div', { class: 'empty' }, h('div', null, h('b', null, `No quests for ${cur}.`)), h('div', { style: 'margin-top:12px' }, addBtn));
  return h('div', null, chips,
    doneCount ? h('div', { class: 'muted small', style: 'margin:-4px 0 8px' }, `${doneCount} completed quest${doneCount > 1 ? 's' : ''} hidden.`) : null,
    body);
}
// Fenêtre de choix des quêtes à ajouter à une carte.
let picker = null; // { map, q, all }
function openQuestPicker(map) {
  picker = { map, q: '', all: false };
  renderPicker();
  const input = document.querySelector('#picker input[type=search]');
  if (input) input.focus();
}
function closePicker() { picker = null; const el = $('#picker'); if (el) el.remove(); }
function pickerResults() {
  const q = fold(picker.q.trim());
  return state.data.tasks.filter((t) => {
    if (isCompleted(t.id)) return false;
    if (!picker.all && picker.map && !t.maps.includes(picker.map)) return false;
    if (!q) return true;
    return q.split(/\s+/).every((w) => fold(t.name + ' ' + t.nameEn + ' ' + t.trader.name).includes(w));
  });
}
function renderPicker() {
  const m = picker.map;
  const rows = pickerResults().map((t) => {
    const on = m ? inMap(m, t.id) : isTracked(t.id);
    const toggle = () => { if (m) setInMap(m, t.id, !on); else track(t.id, !on); renderPicker(); };
    return h('div', { class: 'q-row' + (on ? ' selected' : '') + (!isAvailable(t) ? ' locked' : ''), onclick: toggle },
      h('div', { class: 'q-main' }, h('div', { class: 'q-name' }, t.name),
        h('div', { class: 'q-meta' }, questMeta(t))),
      h('span', { class: 'track-btn' + (on ? ' on' : ''), style: 'display:grid;place-items:center' }, on ? '✓' : '+'));
  });
  const search = h('input', { type: 'search', placeholder: 'Search a quest...', value: picker.q, class: 'picker-search' });
  search.addEventListener('input', () => { picker.q = search.value; const pos = search.selectionStart; renderPicker(); const s2 = document.querySelector('#picker input[type=search]'); s2.focus(); s2.setSelectionRange(pos, pos); });
  const allToggle = !m ? null : h('label', { class: 'chip-toggle' }, h('input', { type: 'checkbox', checked: picker.all, onchange: (e) => { picker.all = e.target.checked; renderPicker(); } }), h('span', null, 'All maps'));
  const el = h('div', { class: 'modal', id: 'picker', onclick: (e) => { if (e.target.id === 'picker') closePicker(); } },
    h('div', { class: 'modal-box picker-box' },
      h('div', { class: 'modal-title' }, m ? `Add a quest to ${m}` : 'Track a quest'),
      h('div', { class: 'muted small', style: 'margin-bottom:8px' }, 'Click a quest to add or remove it. Greyed-out quests are not available yet.'),
      h('div', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, search, allToggle),
      h('div', { class: 'picker-list scroll' }, rows.length ? rows : h('div', { class: 'empty' }, 'No quest found.')),
      h('div', { class: 'btn-row', style: 'justify-content:flex-end;margin-bottom:0' }, h('button', { class: 'btn', onclick: closePicker }, 'Done'))));
  const old = $('#picker');
  const scroll = old ? old.querySelector('.picker-list').scrollTop : 0;
  if (old) old.replaceWith(el); else document.body.appendChild(el);
  el.querySelector('.picker-list').scrollTop = scroll;
}

function viewTracked() {
  const ts = trackedTasks();
  if (!ts.length) return emptyTracked();
  return h('div', { class: 'cards' }, ts.map((t) => questCard(t)));
}

function viewMaps() {
  const ts = trackedTasks();
  if (!ts.length) return emptyTracked();
  const byMap = new Map();
  const anywhere = [];
  for (const t of ts) for (const o of t.objectives) {
    if (objDone(o)) continue;
    const ms = o.maps.length ? o.maps : (t.map ? [t.map] : []);
    if (!ms.length || ms[0] === '*') { anywhere.push([o, t]); continue; }
    for (const m of ms) { if (!byMap.has(m)) byMap.set(m, []); byMap.get(m).push([o, t]); }
  }
  const maps = [...byMap.keys()].sort((a, b) => byMap.get(b).length - byMap.get(a).length);
  if (!state.mapFilter || !byMap.has(state.mapFilter)) state.mapFilter = maps[0] || null;
  const cur = state.mapFilter;
  const chips = h('div', { class: 'map-chips' }, maps.map((m) =>
    h('button', { class: 'map-chip' + (m === cur ? ' active' : ''), onclick: () => { state.mapFilter = m; renderView(); } }, m, h('span', { class: 'badge' }, byMap.get(m).length))));
  const keys = ts.map((t) => keysBox(t, cur)).filter(Boolean);
  return h('div', null,
    maps.length ? chips : null,
    cur ? h('div', { class: 'section-title' }, `To do on ${cur}`) : null,
    cur ? h('div', { class: 'card' }, h('ul', { class: 'objs' }, byMap.get(cur).map(([o, t]) => objectiveRow(o, t, { questLabel: true, media: 'thumb', map: cur })))) : null,
    keys.length ? h('div', { class: 'card', style: 'padding-top:10px' }, keys) : null,
    anywhere.length ? [h('div', { class: 'section-title' }, 'Any map / out of raid'),
      h('div', { class: 'card' }, h('ul', { class: 'objs' }, anywhere.map(([o, t]) => objectiveRow(o, t, { questLabel: true }))))] : null,
    !maps.length && !anywhere.length ? h('div', { class: 'empty' }, 'All tracked objectives are done.') : null);
}

// Agrégat des objets à garder / trouver pour les quêtes suivies.
function aggregateItems(ts) {
  const single = new Map(); // id -> {need, fir, quests:Set}
  const choices = [];
  const questItems = [];
  const keys = new Map(); // id -> Set(cartes)
  for (const t of ts) {
    for (const k of t.neededKeys) for (const id of k.keys) {
      if (!keys.has(id)) keys.set(id, new Set());
      if (k.map) keys.get(id).add(k.map);
    }
    const perTask = new Map(); // id -> {find, give, fir}
    for (const o of t.objectives) {
      if (objDone(o)) continue;
      const remaining = o.count - objCount(o);
      if (['giveItem', 'findItem', 'plantItem', 'sellItem'].includes(o.type) && o.items && o.items.length) {
        if (o.items.length > 1) { choices.push({ o, t, remaining }); continue; }
        const id = o.items[0];
        const e = perTask.get(id) || { find: 0, give: 0, fir: false };
        if (o.type === 'findItem') e.find += remaining; else e.give += remaining;
        e.fir = e.fir || o.fir;
        perTask.set(id, e);
      } else if (o.type === 'findQuestItem' && o.questItem) {
        questItems.push({ o, t });
      }
    }
    for (const [id, e] of perTask) {
      const need = Math.max(e.find, e.give);
      const agg = single.get(id) || { need: 0, fir: false, quests: new Set() };
      agg.need += need; agg.fir = agg.fir || e.fir; agg.quests.add(t.name);
      single.set(id, agg);
    }
  }
  return { single, choices, questItems, keys };
}

function viewItems() {
  const ts = trackedTasks();
  if (!ts.length) return emptyTracked();
  const { single, choices, questItems, keys } = aggregateItems(ts);
  const owned = state.progress.owned;
  const rows = [...single.entries()].sort((a, b) => Number(b[1].fir) - Number(a[1].fir) || itemInfo(a[0]).name.localeCompare(itemInfo(b[0]).name));
  const setOwned = (id, n, max) => { owned[id] = Math.max(0, Math.min(max, n)); if (!owned[id]) delete owned[id]; saveProgress(); renderView(); };
  const table = h('table', { class: 'items' },
    h('thead', null, h('tr', null, h('th', null, 'Item'), h('th', null, 'Owned'), h('th', { class: 'detail-only' }, 'Quests'))),
    h('tbody', null, rows.map(([id, a]) => {
      const have = Math.min(owned[id] || 0, a.need);
      return h('tr', { class: have >= a.need ? 'complete' : '' },
        h('td', null, itemChip(id), ' ', a.fir ? h('span', { class: 'tag fir' }, 'FIR') : null),
        h('td', null, h('span', { class: 'stepper' },
          h('button', { onclick: () => setOwned(id, have - 1, a.need) }, '−'),
          h('span', { class: 'qty' }, `${have}/${a.need}`),
          h('button', { onclick: () => setOwned(id, have + 1, a.need) }, '+'))),
        h('td', { class: 'muted small detail-only' }, [...a.quests].join(', ')));
    })));
  return h('div', null,
    rows.length ? [h('div', { class: 'section-title' }, 'Items to keep'), table] : h('div', { class: 'empty' }, 'No specific items needed for tracked quests.'),
    choices.length ? [h('div', { class: 'section-title' }, 'Any-of items'),
      h('div', { class: 'card' }, h('ul', { class: 'objs' }, choices.map(({ o, t }) => objectiveRow(o, t, { questLabel: true }))))] : null,
    questItems.length ? [h('div', { class: 'section-title' }, 'Quest items to pick up in raid'),
      h('div', { class: 'card' }, h('ul', { class: 'objs' }, questItems.map(({ o, t }) => objectiveRow(o, t, { questLabel: true }))))] : null,
    keys.size ? [h('div', { class: 'section-title' }, 'Keys to bring'),
      h('div', { class: 'obj-extra' }, [...keys.entries()].map(([id, ms]) => h('span', { style: 'display:inline-flex;gap:4px;align-items:center' }, itemChip(id), mapTags([...ms]))))] : null);
}

function otherMapSelect(t) {
  const sel = h('select', { class: 'map-select', onchange: () => { if (sel.value) setInMap(sel.value, t.id, true); } },
    h('option', { value: '' }, 'Other map...'),
    allMapTabs().filter((m) => !t.maps.includes(m)).map((m) => h('option', { value: m }, (inMap(m, t.id) ? '✓ ' : '') + m)));
  return sel;
}

function info(k, v) { return h('div', { class: 'info' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)); }

function viewDetail() {
  const t = state.byId.get(state.selected);
  if (!t) return h('div', { class: 'empty' }, 'Select a quest in the list to see its details.');
  const tracked = isTracked(t.id), done = isCompleted(t.id);
  const img = t.image ? h('img', { class: 'detail-img', src: t.image, alt: '' }) : null;
  if (img) img.addEventListener('error', () => img.remove());
  const guideBox = h('div', { class: 'guide' }, h('div', { class: 'muted' }, 'Loading wiki guide...'));
  const ge = guideEntry(t);
  loadGuide(t, guideBox);
  const shared = ge && ge.match ? ge.match.shared : [];
  return h('div', null,
    h('div', { class: 'detail-head' }, img,
      h('div', { style: 'min-width:0;flex:1' },
        h('div', { class: 'detail-title' }, t.name, t.nameEn && t.nameEn !== t.name ? h('span', { class: 'en' }, t.nameEn) : null),
        h('div', { class: 'facts' },
          info('Trader', t.trader.name),
          info('Level', String(t.minLevel)),
          info('Map', t.maps.length ? t.maps.join(', ') : 'Any'),
          info('Experience', t.experience ? t.experience.toLocaleString('en-US') + ' XP' : 'None'),
          info('Kappa', t.kappa ? 'Required' : 'Not required'),
          t.faction !== 'Any' ? info('Faction', t.faction) : null),
        h('div', { class: 'btn-row' },
          h('button', { class: tracked ? 'btn ghost' : 'btn', onclick: () => track(t.id, !tracked) }, tracked ? 'Untrack' : 'Track'),
          h('button', { class: 'btn ghost', onclick: () => completeTask(t, !done) }, done ? 'Mark not completed' : 'Mark completed'),
          t.wiki ? h('button', { class: 'btn ghost', onclick: () => api.openExternal(t.wiki) }, 'Open wiki') : null))),
    h('div', { class: 'add-maps' }, h('span', { class: 'muted small' }, 'In my maps:'),
      // Cartes de la quête en boutons ; les autres via la liste déroulante.
      (t.maps.length ? t.maps : allMapTabs()).filter((m) => !HIDDEN_MAPS.includes(m))
        .map((m) => h('button', { class: 'map-chip small' + (inMap(m, t.id) ? ' active' : ''), onclick: () => setInMap(m, t.id, !inMap(m, t.id)) }, (inMap(m, t.id) ? '✓ ' : '+ ') + m)),
      t.maps.length ? otherMapSelect(t) : null),
    t.prereqs.length ? [h('div', { class: 'section-title' }, 'Prerequisites'),
      h('div', { class: 'prereqs' }, t.prereqs.map((p) => h('span', { class: 'tag', style: 'cursor:pointer', onclick: () => select(p.id) }, (isCompleted(p.id) ? '✓ ' : '') + p.name)))] : null,
    h('div', { class: 'section-title' }, 'Objectives'),
    h('div', { class: 'card' }, keysBox(t), h('ul', { class: 'objs' }, t.objectives.map((o) => objectiveRow(o, t, { media: 'large' })))),
    shared.length ? [h('div', { class: 'section-title' }, 'Other wiki images'),
      h('div', { class: 'muted small', style: 'margin-bottom:6px' }, 'The wiki guide does not say which objective these images belong to.'),
      h('div', { class: 'shared-imgs' }, shared.map((im) => h('figure', null, wikiPic(im, ''), im.caption ? h('figcaption', null, im.caption) : null)))] : null,
    t.rewards.items.length || t.rewards.standing.length ? [h('div', { class: 'section-title' }, 'Rewards'),
      h('div', { class: 'obj-extra' }, t.rewards.standing.map((s) => h('span', { class: 'tag' }, `${s.trader} ${s.value > 0 ? '+' : ''}${s.value}`)),
        t.rewards.items.map((r) => itemChip(r.item, { count: r.count, short: true })))] : null,
    h('details', { class: 'guide-details', open: !!state.guideOpen, ontoggle: (e) => { state.guideOpen = e.target.open; } },
      h('summary', null, 'Full wiki guide (Fandom)'), guideBox));
}

async function loadGuide(t, box) {
  if (!t.wiki) { box.textContent = 'No wiki page for this quest.'; return; }
  const e = state.guides.get(t.id);
  if (!e) return; // guideEntry relance l'affichage une fois le guide chargé
  const g = e.g;
  box.textContent = '';
  if (!g || g.error) { box.appendChild(h('div', { class: 'muted' }, 'Guide unavailable (offline or wiki unreachable).')); }
  else if (!g.html) { box.appendChild(h('div', { class: 'muted' }, 'This wiki page has no Guide section.')); }
  else {
    const frag = sanitizeWikiGuide(g.html);
    frag.querySelectorAll('.link').forEach((a) => a.addEventListener('click', () => api.openExternal(a.dataset.href)));
    frag.querySelectorAll('figure img').forEach((im) => {
      im.addEventListener('click', () => openLightbox(im.dataset.full));
      im.addEventListener('error', () => { im.replaceWith(h('div', { class: 'muted small', style: 'padding:20px;border:1px dashed var(--line);border-radius:6px' }, 'Image not loaded')); });
    });
    box.append(...frag.childNodes);
  }
  box.appendChild(h('div', { class: 'src' }, 'Source: ', h('span', { class: 'link', onclick: () => api.openExternal(t.wiki) }, t.wiki.replace('https://', '')), ' (CC BY-SA)'));
}

function openLightbox(src, caption) {
  let lb = $('#lightbox');
  if (!lb) { lb = h('div', { id: 'lightbox', onclick: () => lb.classList.remove('open') }, h('img'), h('div', { class: 'lb-cap' })); document.body.appendChild(lb); }
  lb.querySelector('img').src = src;
  lb.querySelector('.lb-cap').textContent = caption || '';
  lb.classList.add('open');
}

function renderView() {
  const view = $('#view');
  const scroll = view.scrollTop;
  view.textContent = '';
  const m = moduleById(state.tab);
  if (!m || !m.view) state.tab = 'mymaps';
  view.appendChild(moduleById(state.tab).view());
  view.scrollTop = scroll;
  renderHead();
  renderNav();
}

function renderAll() { renderView(); }

function select(id) {
  state.selected = id;
  if (state.overlay.compact) return;
  if (state.tab !== 'detail') state.prevTab = state.tab;
  state.tab = 'detail';
  $('#view').scrollTop = 0;
  renderAll();
}
function setTab(tab) {
  if (tab !== state.tab) $('#view').scrollTop = 0;
  state.tab = tab;
  renderAll();
}

// ---------- Overlay ----------
function applyOverlayState(s) {
  state.overlay = { ...state.overlay, ...s };
  document.body.classList.toggle('compact', !!s.compact);
  document.body.classList.toggle('clickthrough', !!s.clickThrough);
  $('#btn-compact').classList.toggle('on', !!s.compact);
  $('#btn-compact').textContent = s.compact ? 'Full' : 'Compact';
  $('#btn-clickthrough').classList.toggle('on', !!s.clickThrough);
  $('#opacity').value = Math.round((s.opacity || 0.92) * 100);
  if (s.compact && !compactTabs().some((m) => m.id === state.tab)) { state.tab = (compactTabs()[0] || MODULES[0]).id; $('#view').scrollTop = 0; }
  renderPrice(state.lastPrice || null);
  const hk = s.hotkeys || {};
  const show = (a) => hk[a] ? prettyAcc(hk[a]) : 'disabled';
  $('#hint').replaceChildren(...[['toggleVisible', 'Show or hide'], ['toggleCompact', 'Compact mode'], ['toggleClickThrough', 'Click-through']]
    .map(([a, label]) => h('span', { class: 'key-hint' }, h('kbd', null, show(a)), label)));
  if (state.data) renderView();
}

function setStatus(r) {
  const el = $('#data-status');
  const d = new Date(r.data.generatedAt);
  const when = isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const labels = { network: 'up to date', cache: 'cached', 'stale-cache': 'old cache', snapshot: 'bundled data' };
  el.textContent = `${r.data.tasks.length} quests, ${labels[r.origin] || r.origin}${when ? ' (' + when + ')' : ''}`;
  el.classList.toggle('warn', r.origin === 'stale-cache' || r.origin === 'snapshot');
  el.title = (r.error ? 'Network unavailable: ' + r.error + '\n' : '') + 'Source: tarkov.dev. Click to refresh.';
}

async function load(force) {
  $('#data-status').textContent = 'Loading...';
  try {
    const r = await api.loadData({ force });
    state.data = r.data;
    state.items = r.data.items || {};
    state.byId = new Map(r.data.tasks.map((t) => [t.id, t]));
    setStatus(r);
    renderAll();
  } catch (e) {
    $('#data-status').textContent = 'Loading error';
    $('#view').textContent = String(e);
  }
}

function bind() {
  document.querySelectorAll('[data-ico]').forEach((el) => el.replaceWith(icon(el.dataset.ico)));
  $('#search').addEventListener('input', () => {
    if (!state.data) return;
    if (state.tab !== 'search') setTab('search'); else renderView();
  });
  const applyRail = () => document.body.classList.toggle('rail-collapsed', !!state.progress.railCollapsed);
  applyRail();
  $('#btn-rail').addEventListener('click', () => { state.progress.railCollapsed = !state.progress.railCollapsed; saveProgress(); applyRail(); });
  const lvl = $('#player-level');
  lvl.value = state.progress.level || 1;
  lvl.addEventListener('change', () => { state.progress.level = Math.max(1, Math.min(79, +lvl.value || 1)); saveProgress(); renderAll(); });
  $('#opacity').addEventListener('input', (e) => api.set({ opacity: e.target.value / 100 }));
  $('#btn-compact').addEventListener('click', () => api.set({ compact: !state.overlay.compact }));
  $('#btn-clickthrough').addEventListener('click', () => api.set({ clickThrough: !state.overlay.clickThrough }));
  $('#btn-min').addEventListener('click', () => api.minimize());
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-close').addEventListener('click', () => api.close());
  $('#data-status').addEventListener('click', () => load(true));
  document.addEventListener('keydown', (e) => {
    if (capturing) return;
    if (e.key === 'Escape') { const lb = $('#lightbox'); if (lb) lb.classList.remove('open'); closeSettings(); closePicker(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !state.overlay.compact) { e.preventDefault(); $('#search').focus(); }
  });
  api.onState(applyOverlayState);
  api.onPrice(renderPrice);
  api.onUpdate(applyUpdate);
  $('#btn-update').addEventListener('click', () => (state.update.status === 'ready' ? api.installUpdate() : api.openReleases()));
}

// ---------- Mise à jour ----------
function applyUpdate(s) {
  state.update = s;
  const b = $('#btn-update');
  b.hidden = s.status !== 'ready' && s.status !== 'blocked';
  b.replaceChildren('Update', h('span', { class: 'ver' }, ' ' + s.next));
  b.title = s.status === 'ready'
    ? 'Version ' + s.next + ' is ready. Click to restart now, or it installs when you close the overlay.'
    : 'Version ' + s.next + ' has to be installed by hand. Click to open the download page.';
  const box = $('#update-box');
  if (box) box.replaceWith(updateBox());
}
function updateBox() {
  const s = state.update;
  const text = {
    dev: 'Development version, no automatic updates.',
    idle: 'Checks for updates shortly after launch.',
    checking: 'Checking for updates...',
    current: 'You have the latest version.',
    downloading: `Downloading version ${s.next} (${s.percent}%)...`,
    ready: `Version ${s.next} is ready. It installs when you close the overlay, or now if you restart.`,
    blocked: `Version ${s.next} has to be installed by hand. Your progress is kept.`,
    error: 'Could not check for updates. Will try again later.'
  }[s.status];
  return h('div', { id: 'update-box', class: 'upd-row' },
    h('div', null, h('div', null, 'Version ' + (s.version || '?')), h('div', { class: 'muted small' }, text)),
    s.status === 'ready' ? h('button', { class: 'btn', onclick: () => api.installUpdate() }, 'Restart and update')
      : s.status === 'blocked' ? h('button', { class: 'btn', onclick: () => api.openReleases() }, 'Download')
        : ['idle', 'current', 'error'].includes(s.status) ? h('button', { class: 'mini-btn', onclick: () => api.checkUpdate() }, 'Check now') : null);
}

// ---------- Prix de l'objet survolé ----------
function renderPrice(r) {
  state.lastPrice = r || null;
  let el = $('#price-panel');
  if (!el) { el = h('div', { id: 'price-panel' }); $('#main').insertBefore(el, $('#tabs')); }
  el.textContent = '';
  el.classList.remove('empty');
  // Mode compact réduit au prix seul : on garde un rappel plutôt qu'une fenêtre vide.
  const priceOnly = state.overlay.compact && !compactTabs().length && compactOn('price');
  el.classList.toggle('show', (!!r && !!state.overlay.compact) || priceOnly);
  if (!r) {
    if (priceOnly) {
      el.classList.add('empty');
      el.append(h('div', { class: 'muted small' }, 'Hover an item in game to see its price.'));
    }
    return;
  }
  if (r.unknown || r.covered) {
    el.classList.add('empty');
    el.append(h('div', { class: 'muted small' }, r.covered
      ? 'The item name is under this overlay. Move the overlay away from the item.'
      : `Read "${r.unknown}", but no item has this name.`));
    return;
  }
  const rub = (n) => Math.round(n).toLocaleString('en-US') + ' ₽';
  el.append(h('div', { class: 'pp-name', title: r.name }, r.name),
    h('div', { class: 'pp-rows' },
      r.trader ? h('div', { class: 'pp-row' }, h('span', { class: 'pp-k' }, r.trader.name), h('b', null, rub(r.trader.price))) : null,
      r.flea ? h('div', { class: 'pp-row', title: 'Flea market, 24 h average (tarkov.dev)' }, h('span', { class: 'pp-k' }, 'Flea'), h('b', null, rub(r.flea))) : null,
      !r.flea ? h('div', { class: 'muted small' }, r.trader ? 'No flea market price' : 'No price: this item cannot be sold') : null));
}

// ---------- Paramètres : raccourcis clavier ----------
const HOTKEY_LABELS = {
  toggleVisible: ['Show / hide overlay', 'Works even while the game has focus.'],
  toggleClickThrough: ['Click-through mode', 'Clicks go through the overlay to the game.'],
  toggleCompact: ['Compact / full mode', 'Switches between the small in-raid view and the full view. Item prices are only read in compact mode.']
};
const CODE_KEYS = {
  Space: 'Space', Tab: 'Tab', Enter: 'Enter', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Insert: 'Insert', Delete: 'Delete',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left',
  ArrowRight: 'Right', NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv',
  NumpadDecimal: 'numdec', Pause: 'Pause', ScrollLock: 'Scrolllock', PrintScreen: 'PrintScreen'
};
let capturing = null; // action en cours de saisie
let draft = null;     // raccourcis en cours d'édition

function prettyAcc(acc) {
  return acc.split('+').map((k) => ({ CommandOrControl: 'Ctrl', Control: 'Ctrl', Super: 'Win', numadd: 'Num +', numsub: 'Num -', nummult: 'Num *', numdiv: 'Num /', numdec: 'Num .' }[k] || k.replace(/^num(\d)$/, 'Num $1'))).join(' + ');
}

/** Convertit un événement clavier en accélérateur Electron, ou null si incomplet. */
function eventToAccelerator(e) {
  let key = null;
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) key = c.slice(3);
  else if (/^Digit\d$/.test(c)) key = c.slice(5);
  else if (/^F\d{1,2}$/.test(c)) key = c;
  else if (/^Numpad\d$/.test(c)) key = 'num' + c.slice(6);
  else if (CODE_KEYS[c]) key = CODE_KEYS[c];
  if (!key) return null; // seule une touche de modification est enfoncée
  const mods = [];
  if (e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  const standalone = /^F\d{1,2}$/.test(key) || /^num/.test(key) || ['Pause', 'Scrolllock', 'Insert', 'Home', 'End', 'PageUp', 'PageDown'].includes(key);
  if (!mods.length && !standalone) return { error: 'Add Ctrl, Alt or Shift (a single letter would interfere with typing in game).' };
  return { acc: [...mods, key].join('+') };
}

function settingsPanel(msg) {
  const rows = Object.entries(HOTKEY_LABELS).map(([action, [label, help]]) => {
    const isCap = capturing === action;
    const val = draft[action];
    return h('div', { class: 'hk-row' },
      h('div', { class: 'hk-label' }, h('div', null, label), h('div', { class: 'muted small' }, help)),
      h('button', { class: 'hk-key' + (isCap ? ' capturing' : '') + (val ? '' : ' off'), onclick: () => startCapture(action) },
        isCap ? 'Press the key combination...' : (val ? prettyAcc(val) : 'Disabled')),
      h('button', { class: 'mini-btn', title: 'Disable this shortcut', onclick: () => { draft[action] = ''; capturing = null; renderSettings(); } }, 'None'));
  });
  return h('div', { class: 'modal', onclick: (e) => { if (e.target.classList.contains('modal')) closeSettings(); } },
    h('div', { class: 'modal-box' },
      h('div', { class: 'modal-title' }, 'Compact mode'),
      h('div', { class: 'muted small', style: 'margin-bottom:8px' }, 'Choose what the compact overlay shows. Uncheck every tab to keep only the price box, then make the window smaller.'),
      h('div', { class: 'cm-list' }, compactItems().map((it) => h('label', { class: 'cm-row' },
        h('input', { type: 'checkbox', checked: compactOn(it.id), onchange: (e) => {
          state.progress.compactShow[it.id] = e.target.checked; saveProgress(); applyCompactShow(); renderView();
        } }),
        h('div', null, h('div', null, it.label), it.help ? h('div', { class: 'muted small' }, it.help) : null)))),
      h('div', { class: 'modal-title', style: 'margin-top:16px' }, 'Keyboard shortcuts'),
      h('div', { class: 'muted small', style: 'margin-bottom:10px' }, 'Click a shortcut, then press the new key combination. Esc cancels.'),
      rows,
      h('div', { class: 'modal-title', style: 'margin-top:16px' }, 'Updates and data'),
      updateBox(),
      h('div', { class: 'upd-row' },
        h('div', { class: 'muted small' }, 'Settings and quest progress are kept across updates. A backup is made before each new version.'),
        h('button', { class: 'mini-btn', onclick: () => api.openDataFolder() }, 'Open folder')),
      msg ? h('div', { class: 'hk-msg' + (msg.ok ? ' ok' : '') }, msg.text) : null,
      h('div', { class: 'btn-row', style: 'justify-content:flex-end;margin-top:14px' },
        h('button', { class: 'btn ghost', onclick: resetHotkeys }, 'Defaults'),
        h('button', { class: 'btn ghost', onclick: closeSettings }, 'Close'),
        h('button', { class: 'btn', onclick: saveHotkeys }, 'Save'))));
}
function renderSettings(msg) {
  const old = $('#settings'); const el = settingsPanel(msg); el.id = 'settings';
  if (old) old.replaceWith(el); else document.body.appendChild(el);
}
function openSettings() {
  if (state.overlay.clickThrough) return;
  draft = { ...state.overlay.hotkeys };
  capturing = null;
  renderSettings();
}
function closeSettings() {
  if (!$('#settings')) return;
  stopCapture();
  $('#settings').remove();
}
function startCapture(action) {
  capturing = action;
  api.suspendHotkeys(true);
  renderSettings();
}
function stopCapture() {
  if (capturing) api.suspendHotkeys(false);
  capturing = null;
}
document.addEventListener('keydown', (e) => {
  if (!capturing) return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) { stopCapture(); renderSettings(); return; }
  const r = eventToAccelerator(e);
  if (!r) return;
  if (r.error) { renderSettings({ text: r.error }); return; }
  draft[capturing] = r.acc;
  stopCapture();
  renderSettings();
}, true);
async function saveHotkeys() {
  stopCapture();
  const r = await api.setHotkeys(draft);
  if (r.ok) { renderSettings({ ok: true, text: 'Shortcuts saved.' }); return; }
  const txt = r.error || Object.entries(r.failed || {}).map(([a, m]) => `${HOTKEY_LABELS[a][0]} (${prettyAcc(draft[a])}) : ${m}`).join(' · ') || 'Save failed.';
  renderSettings({ text: txt + ' The previous shortcuts remain active.' });
}
async function resetHotkeys() {
  stopCapture();
  await api.resetHotkeys();
  setTimeout(() => { draft = { ...state.overlay.hotkeys }; renderSettings({ ok: true, text: 'Default shortcuts restored.' }); }, 50);
}

loadProgress();
if (!state.progress.compactShow || typeof state.progress.compactShow !== 'object') state.progress.compactShow = {};
bind();
applyOverlayState(state.overlay);
applyCompactShow();
load(false);
