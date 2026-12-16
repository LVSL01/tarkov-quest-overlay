// Test minimal du normaliseur sur un échantillon au format json.tarkov.dev.
'use strict';
const assert = require('assert');
const { normalize } = require('../src/data/normalize');

const src = {
  tasks: { data: {
    questItems: { q1: { id: 'q1', name: 'q1 Name', shortName: 'q1 ShortName' } },
    tasks: {
      t1: { id: 't1', name: 't1 name', trader: '54cb50c76803fa8b248b4571', map: 'm1', minPlayerLevel: 3, kappaRequired: true,
        wikiLink: 'https://escapefromtarkov.fandom.com/wiki/X', taskRequirements: [], neededKeys: [{ keys: ['k1'], map: 'm1' }],
        finishRewards: { items: [{ item: 'i1', count: 2 }], traderStanding: [] },
        objectives: [
          { id: 'o1', type: 'giveItem', description: 'o1', items: ['i1'], count: 3, foundInRaid: true, maps: [] },
          { id: 'o2', type: 'findQuestItem', description: 'o2', questItem: 'q1', maps: ['m1'], requiredKeys: [['k1']] }
        ] },
      t2: { id: 't2', name: 't2 name', trader: '54cb57776803fa99248b456e', minPlayerLevel: 1, taskRequirements: [{ task: 't1', status: ['complete'] }],
        neededKeys: [], objectives: [{ id: 'o3', type: 'shoot', description: 'o3', targetNames: ['Savage'], count: 5, maps: [] }] }
    } } },
  tasksLang: { data: { 't1 name': 'Quête 1', 't2 name': 'Quête 2', o1: 'Remettre 3 objets', o2: 'Trouver le dossier', o3: 'Tuer 5 scavs', 'q1 Name': 'Dossier', 'q1 ShortName': 'Dos.' } },
  tasksEn: { data: { 't1 name': 'Task 1', 't2 name': 'Task 2' } },
  itemsLang: { data: { 'i1 Name': 'Salewa', 'i1 ShortName': 'Salewa', 'k1 Name': 'Clé du bureau' } },
  mapsLang: { data: { 'm1 Name': 'Douanes' } },
  tradersLang: { data: { '54cb50c76803fa8b248b4571 Nickname': 'Prapor', '54cb57776803fa99248b456e Nickname': 'La Toubib' } }
};

const out = normalize(src, 'fr');
assert.strictEqual(out.tasks.length, 2);
const [a, b] = out.tasks;
assert.strictEqual(a.name, 'Quête 1');            // Prapor trié avant La Toubib
assert.strictEqual(a.nameEn, 'Task 1');
assert.deepStrictEqual(a.maps, ['Douanes']);
assert.strictEqual(a.objectives[0].fir, true);
assert.strictEqual(a.objectives[0].count, 3);
assert.strictEqual(out.items.i1.name, 'Salewa');
assert.strictEqual(out.items.q1.quest, true);
assert.strictEqual(out.items.k1.short, 'Clé du bureau'); // repli sur le nom complet
assert.deepStrictEqual(a.objectives[1].keys, [['k1']]);
assert.strictEqual(b.prereqs[0].name, 'Quête 1');
assert.deepStrictEqual(b.objectives[0].targets, ['Scavs']);
assert.deepStrictEqual(out.traders, ['Prapor', 'La Toubib']);
console.log('normalize: OK');
