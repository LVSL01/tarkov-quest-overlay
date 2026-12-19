'use strict';
const assert = require('assert');
const { AutoScanner } = require('../src/price/scanner');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const W = 400, H = 200;
/** Image grise, avec si demandé une infobulle noire contenant un motif clair propre à chaque texte. */
function image(tip, x = 100, y = 50) {
  const b = Buffer.alloc(W * H * 4, 40);
  if (tip) {
    for (let j = 0; j < 30; j++) b.fill(0, ((y + j) * W + x) * 4, ((y + j) * W + x + 150) * 4);
    for (let i = 0; i < 30; i++) for (let j = 0; j < 6; j++) if ((tip >> (i % 8)) & 1) b.fill(220, ((y + 10 + j) * W + x + 10 + i * 4) * 4, ((y + 10 + j) * W + x + 12 + i * 4) * 4);
  }
  return b;
}

(async () => {
  const st = { img: image(0), mask: null, over: false, ready: true, pt: { x: 1, y: 1 }, known: true };
  let grabs = 0, reads = 0, covered = 0, unknown = 0, rests = 0; const sent = [];
  const s = new AutoScanner({
    cursor: () => { st.pt = { x: st.pt.x + (st.still ? 0 : 1), y: 1 }; return st.pt; },
    overOverlay: () => st.over, ready: () => st.ready,
    grab: async () => { grabs++; return { bgra: Buffer.from(st.img), width: W, height: H, curX: 90, curY: 90, mask: st.mask }; },
    read: async () => { reads++; return st.known ? { id: 'objet' + reads } : st.text ? { unknown: st.text } : null; },
    send: (r) => { if (r && r.covered) covered++; else if (r && r.unknown) unknown++; else sent.push(r && r.id); },
    restMiss: () => { rests++; }
  }, { pollMs: 2, movingMs: 4, idleMs: 200, idleAfterMs: 60, holdMs: 40 });

  await wait(30); assert.strictEqual(grabs, 0, 'inactif : aucune capture');
  s.setActive(true); sent.length = 0;
  await wait(50); assert.ok(grabs > 1); assert.strictEqual(reads, 0, "pas d'infobulle : pas d'OCR");
  st.img = image(0b10110101); await wait(50);
  assert.strictEqual(reads, 1, 'une seule lecture par infobulle'); assert.deepStrictEqual(sent, ['objet1']);
  st.img = image(0b10110101, 130, 80); await wait(50);
  assert.strictEqual(reads, 1, "infobulle déplacée : pas de nouvel OCR");
  st.img = image(0b01100110); await wait(50);
  assert.deepStrictEqual(sent, ['objet1', 'objet2'], "changement d'objet");
  st.img = image(0); await wait(120);
  assert.deepStrictEqual(sent, ['objet1', 'objet2', null], "plus d'infobulle : prix effacé");
  // Infobulle qui touche l'overlay : ignorée.
  st.img = image(0b11110000); st.mask = { x: 200, y: 0, width: 200, height: 200 }; await wait(50);
  assert.strictEqual(reads, 2); st.mask = null; st.img = image(0);
  // Infobulle recouverte et proche de la souris : le dire plutôt que ne rien afficher.
  assert.ok(covered > 0, 'infobulle recouverte signalée');
  // Souris sur l'overlay ou prix absents : aucune capture.
  for (const k of ['over', 'ready']) { st[k] = !st[k]; await wait(20); const g = grabs; await wait(40); assert.strictEqual(grabs, g, k); st[k] = !st[k]; }
  // Souris immobile : captures espacées.
  st.still = true; await wait(150); const g0 = grabs; await wait(450); assert.ok(grabs - g0 <= 3, 'ralenti'); assert.strictEqual(rests, 1, 'une seule zone gardée par arrêt'); st.still = false;
  // Texte lu mais inconnu : annoncé.
  st.known = false; st.text = 'Truc'; st.img = image(0b10011001); await wait(60); assert.strictEqual(unknown, 1, 'texte inconnu annoncé');
  st.img = image(0); st.text = null; await wait(80);
  // Scène sombre mouvante : après deux échecs, seules les zones stables sont lues.
  st.known = false; let n = 1; const r0 = reads; const iv = setInterval(() => { st.img = image(1 + (n++ % 250)); }, 1);
  await wait(150); clearInterval(iv); assert.ok(reads - r0 <= 12, 'OCR limité : ' + (reads - r0));
  // Arrêt pendant un affichage : effacé, plus aucune capture.
  st.known = true; s.clearCache(); st.img = image(0b1011); await wait(60); assert.ok(sent[sent.length - 1]);
  s.setActive(false); assert.strictEqual(sent[sent.length - 1], null);
  await wait(20); const g1 = grabs; await wait(50); assert.strictEqual(grabs, g1, 'arrêté');
  console.log('scanner: OK');
})().catch((e) => { console.error(e); process.exit(1); });
