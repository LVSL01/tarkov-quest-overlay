'use strict';
const assert = require('assert');
const { buildIndex, matchLines } = require('../src/price/match');

const index = buildIndex([
  { id: 'fan', name: 'CPU fan' }, { id: 'bolts', name: 'Bolts' }, { id: 'tea', name: 'Tea' },
  { id: 'mppv', name: 'Velocity Systems MPPV Multi-Purpose Patrol Vest (Wolf Grey)' },
  { id: 'mppv2', name: 'Velocity Systems MPPV Multi-Purpose Patrol Vest (Ranger Green)' },
  { id: 'propital', name: 'Propital regenerative stimulant injector' },
  { id: 'a', name: 'Same name' }, { id: 'b', name: 'Same name' },
  { id: 'lps', name: '7.62x54mm R LPS gzh' }, { id: 'vltor', name: 'SA58/FAL Vltor CASV-FAS handguard' },
  { id: 'ps', name: '5.45x39mm PS gs' }, { id: 'pp', name: '5.45x39mm PP gs' }
]);
const id = (...lines) => { const r = matchLines(index, lines); return r && r.id; };

assert.strictEqual(id('CPU fan'), 'fan');                 // nom identique au nom court de la case
assert.strictEqual(id('A CPU fan'), 'fan');               // cadenas lu comme une lettre
assert.strictEqual(id('Tea'), 'tea');
// Lecture réelle d'une capture : nom sur deux lignes, avec cadenas.
assert.strictEqual(id('A Velocity Systems MPPV Multi-', 'Purpose Patrol Vest (Wolf Grey)'), 'mppv');
assert.strictEqual(id('A Velocity Systems MPPV Multi-', 'Purpose Patrol Vest (Ranger Green)'), 'mppv2');
assert.strictEqual(id('Propital regeneratlve stimulant injectar'), 'propital'); // petites erreurs de lecture
assert.strictEqual(id('Same name'), 'a');                 // même nom : le premier, trié par l'appelant
assert.strictEqual(id('SA58/FAL Vitor CASV-FAS handguard'), 'vltor'); // l lu comme i
assert.strictEqual(id('S.45x39mm PS gs'), 'ps');          // 5 lu comme S
assert.strictEqual(id('5.45x39mm PE gs'), null);          // ambigu entre deux munitions : rien
assert.strictEqual(id('Purchase'), null);
assert.strictEqual(id(), null);
console.log('match: OK');

// Petite infobulle au texte gris (relevé sur une capture du marché) : 86 x 37, texte peu lumineux.
const { findTooltips } = require('../src/price/tooltip');
const W = 400, H = 200, img = Buffer.alloc(W * H * 4, 40);
const box = (x, y, w, h, v) => { for (let j = y; j < y + h; j++) img.fill(v, (j * W + x) * 4, (j * W + x + w) * 4); };
box(168, 53, 86, 37, 0);
for (let i = 0; i < 12; i++) box(186 + i * 4, 66, 1, 9, 105);
for (const [cx, cy] of [[150, 100], [300, 120], [200, 30]]) {
  const r = findTooltips(img, W, H, cx, cy);
  assert.strictEqual(r.length, 1);
  assert.deepStrictEqual([r[0].x, r[0].y, r[0].width, r[0].height], [168, 53, 86, 37]);
}
console.log('tooltip: OK');
