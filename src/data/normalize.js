/*
 * Normalise les fichiers JSON publics de tarkov.dev (json.tarkov.dev/regular/*)
 * en un modèle compact et autonome pour l'interface.
 *
 * Format source : les champs texte sont des clés de traduction ("<id> name",
 * "<id> Name", ou un id brut pour les descriptions d'objectifs) et les objets,
 * cartes et marchands sont référencés par id.
 *
 * Ce fichier fonctionne à la fois dans Node (main Electron) et dans un navigateur.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TarkovNormalize = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TYPE_LABELS = {
    fr: {
      visit: 'Visiter', giveItem: 'Remettre', findItem: 'Trouver', findQuestItem: 'Récupérer',
      giveQuestItem: 'Livrer', plantItem: 'Placer', plantQuestItem: 'Placer', mark: 'Marquer',
      shoot: 'Éliminer', extract: 'Survivre', buildWeapon: 'Monter', useItem: 'Utiliser',
      skill: 'Compétence', traderLevel: 'Marchand', traderStanding: 'Réputation',
      taskStatus: 'Quête', experience: 'État', sellItem: 'Vendre', globalVariable: 'Divers',
      dialogue: 'Dialogue', playerLevel: 'Niveau'
    },
    en: {
      visit: 'Visit', giveItem: 'Hand over', findItem: 'Find', findQuestItem: 'Retrieve',
      giveQuestItem: 'Deliver', plantItem: 'Plant', plantQuestItem: 'Plant', mark: 'Mark',
      shoot: 'Eliminate', extract: 'Survive', buildWeapon: 'Build', useItem: 'Use',
      skill: 'Skill', traderLevel: 'Trader', traderStanding: 'Standing',
      taskStatus: 'Task', experience: 'Condition', sellItem: 'Sell', globalVariable: 'Misc',
      dialogue: 'Dialogue', playerLevel: 'Level'
    }
  };

  const TARGETS = {
    fr: { Any: "N'importe qui", AnyPmc: 'PMC', Savage: 'Scavs', Usec: 'USEC', Bear: 'BEAR', pmcBot: 'Raiders', exUsec: 'Rogues' },
    en: { Any: 'Anyone', AnyPmc: 'PMCs', Savage: 'Scavs', Usec: 'USEC', Bear: 'BEAR', pmcBot: 'Raiders', exUsec: 'Rogues' }
  };

  // Ordre des marchands tel qu'affiché dans le jeu (ids stables).
  const TRADER_ORDER = [
    '54cb50c76803fa8b248b4571', // Prapor
    '54cb57776803fa99248b456e', // Therapist
    '579dc571d53a0658a154fbec', // Fence
    '58330581ace78e27b8b10cee', // Skier
    '5935c25fb3acc3127c3d8cd9', // Peacekeeper
    '5a7c2eca46aef81a7ca2145d', // Mechanic
    '5ac3b934156ae10c4430e83c', // Ragman
    '5c0647fdd443bc2504c2d371', // Jaeger
    '6617beeaa9cfa777ca915b7c', // Ref
    '638f541a29ffd1183d187f57', // Lightkeeper
    '656f0f98d80a697f855d34b1'  // BTR Driver
  ];
  const traderRank = (id) => { const i = TRADER_ORDER.indexOf(id); return i < 0 ? 99 : i; };
  function sortTasks(tasks) {
    return tasks.sort((a, b) => traderRank(a.trader.id) - traderRank(b.trader.id) ||
      a.trader.name.localeCompare(b.trader.name) || a.minLevel - b.minLevel || a.name.localeCompare(b.name));
  }

  // Au-delà de ce nombre de cartes, l'objectif est considéré "toutes cartes".
  const ALL_MAPS_THRESHOLD = 8;

  /**
   * @param {object} src
   *   tasks, tasksLang, tasksEn, itemsLang, itemsEn, mapsLang, tradersLang (réponses brutes)
   * @param {string} lang 'fr' | 'en'
   */
  function normalize(src, lang) {
    lang = lang === 'en' ? 'en' : 'fr';
    const dict = (x) => (x && x.data) || {};
    const tLang = dict(src.tasksLang), tEn = dict(src.tasksEn);
    const iLang = dict(src.itemsLang), iEn = dict(src.itemsEn);
    const mLang = dict(src.mapsLang), trLang = dict(src.tradersLang);
    const data = src.tasks.data;
    const rawTasks = Array.isArray(data.tasks) ? data.tasks : Object.values(data.tasks);
    const questItems = data.questItems || {};

    const tr = (key) => (key == null ? '' : (tLang[key] ?? tEn[key] ?? key));
    const trEn = (key) => (key == null ? '' : (tEn[key] ?? key));

    // Les objets sont stockés une seule fois dans `itemDict` ; les tâches ne
    // contiennent que leurs ids (le jeu de données est ~3x plus léger).
    const itemDict = {};
    function item(id) {
      if (!id) return null;
      if (!itemDict[id]) {
        if (questItems[id]) {
          itemDict[id] = { name: tr(id + ' Name'), short: tr(id + ' ShortName'), quest: true };
        } else {
          const name = iLang[id + ' Name'] ?? iEn[id + ' Name'];
          const short = iLang[id + ' ShortName'] ?? iEn[id + ' ShortName'];
          itemDict[id] = { name: name || id, short: short || name || id };
        }
      }
      return id;
    }
    const items = (ids) => (ids || []).map(item).filter(Boolean);

    const mapName = (id) => mLang[id + ' Name'] || id;
    function maps(ids) {
      const names = [...new Set((ids || []).map(mapName))];
      if (names.length >= ALL_MAPS_THRESHOLD) return ['*'];
      return names;
    }
    const traderName = (id) => trLang[id + ' Nickname'] || trLang[id + ' Name'] || id;

    const taskNames = {};
    for (const t of rawTasks) taskNames[t.id] = tr(t.name);

    function objective(o) {
      const out = {
        id: o.id,
        type: o.type,
        label: TYPE_LABELS[lang][o.type] || o.type,
        text: tr(o.description),
        optional: !!o.optional,
        count: typeof o.count === 'number' && o.count > 0 ? o.count : 1,
        maps: maps(o.maps)
      };
      switch (o.type) {
        case 'giveItem': case 'findItem': case 'plantItem': case 'sellItem':
          out.items = items(o.items);
          out.fir = !!o.foundInRaid;
          if (o.dogTagLevel) out.dogTagLevel = o.dogTagLevel;
          if (o.minDurability || (o.maxDurability && o.maxDurability < 100)) out.durability = [o.minDurability || 0, o.maxDurability ?? 100];
          break;
        case 'findQuestItem': case 'giveQuestItem': case 'plantQuestItem':
          out.questItem = item(o.questItem);
          break;
        case 'mark':
          out.marker = item(o.markerItem);
          break;
        case 'shoot':
          out.targets = (o.targetNames || []).map((n) => TARGETS[lang][n] || tr(n));
          out.shotType = o.shotType;
          if (o.usingWeapon && o.usingWeapon.length) out.weapons = items(o.usingWeapon);
          if (o.usingWeaponMods && o.usingWeaponMods.length) out.weaponMods = o.usingWeaponMods.map(items);
          if (o.wearing && o.wearing.length) out.wearing = o.wearing.map(items);
          if (o.notWearing && o.notWearing.length) out.notWearing = items(o.notWearing);
          if (o.bodyParts && o.bodyParts.length) out.bodyParts = o.bodyParts.map((b) => String(b).split('/').pop());
          if (o.distance && o.distance.value > 0) out.distance = o.distance;
          if (o.timeFromHour || o.timeUntilHour) out.hours = [o.timeFromHour, o.timeUntilHour];
          break;
        case 'extract':
          out.exitStatus = o.exitStatus || [];
          if (o.wearing && o.wearing.length) out.wearing = o.wearing.map(items);
          break;
        case 'buildWeapon':
          out.weapon = item(o.item);
          out.parts = items(o.containsAll);
          break;
        case 'useItem':
          out.items = items(o.useAny);
          break;
        case 'skill':
          out.skill = o.skill; out.level = o.level;
          break;
        case 'traderLevel': case 'traderStanding':
          out.trader = traderName(o.trader); out.level = o.level ?? o.value;
          break;
        case 'taskStatus':
          out.task = o.task ? { id: o.task, name: taskNames[o.task] || o.task } : null;
          break;
      }
      if (o.requiredKeys && o.requiredKeys.length) out.keys = o.requiredKeys.map(items);
      return out;
    }

    const tasks = rawTasks.map((t) => {
      const objectives = (t.objectives || []).map(objective);
      const mapSet = new Set();
      if (t.map) mapSet.add(mapName(t.map));
      for (const o of objectives) for (const m of o.maps) if (m !== '*') mapSet.add(m);
      const rewardItems = ((t.finishRewards && t.finishRewards.items) || []).map((r) => ({ item: item(r.item), count: r.count }));
      const standing = ((t.finishRewards && t.finishRewards.traderStanding) || []).map((s) => ({ trader: traderName(s.trader), value: s.standing }));
      return {
        id: t.id,
        name: tr(t.name),
        nameEn: trEn(t.name),
        trader: { id: t.trader, name: traderName(t.trader) },
        map: t.map ? mapName(t.map) : null,
        maps: [...mapSet],
        minLevel: t.minPlayerLevel || 1,
        kappa: !!t.kappaRequired,
        lightkeeper: !!t.lightkeeperRequired,
        faction: t.factionName || 'Any',
        wiki: t.wikiLink || null,
        image: t.taskImageLink || null,
        experience: t.experience || 0,
        prereqs: (t.taskRequirements || []).map((r) => ({ id: r.task, name: taskNames[r.task] || r.task, status: r.status || [] })),
        traderReqs: (t.traderRequirements || []).map((r) => ({ trader: traderName(r.trader), level: r.value, type: r.requirementType })),
        objectives,
        neededKeys: (t.neededKeys || []).map((k) => ({ map: k.map ? mapName(k.map) : null, keys: items(k.keys) })),
        rewards: { items: rewardItems.filter((r) => r.item), standing },
        normalizedName: t.normalizedName
      };
    });

    sortTasks(tasks);

    const allMaps = [...new Set(tasks.flatMap((t) => t.maps))].sort((a, b) => a.localeCompare(b));
    const traders = [...new Set(tasks.map((t) => t.trader.name))];

    return { lang, generatedAt: new Date().toISOString(), source: 'json.tarkov.dev', tasks, items: itemDict, maps: allMaps, traders };
  }

  return { normalize, sortTasks, TYPE_LABELS };
});
