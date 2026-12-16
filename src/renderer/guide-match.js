// Associe les images du guide du wiki aux objectifs d'une quête.
// Le wiki ne relie pas ses images aux objectifs : on compare le texte qui précède
// chaque galerie (et les légendes) au texte de l'objectif, avec un indice de confiance.
// En cas de doute, l'image reste dans « autres images » plutôt que d'être mal placée.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GuideMatch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Objectifs pour lesquels un emplacement a un sens.
  const LOC_TYPES = new Set(['visit', 'mark', 'plantItem', 'plantQuestItem', 'findQuestItem', 'extract', 'useItem']);
  const STOP = new Set(('the and with you your have has this that these those there their then than from for into onto over under ' +
    'near next any all are was were will can must need needs been being its not but also only one two three his her they them our ' +
    'out off get got locate obtain mark marked install stash place placed placing find found hand over use used using gain access ' +
    'quest quests location locations map maps marker item items valuable special where which what when while area side way located ' +
    'first second third fourth fifth sixth seventh eighth ninth tenth view image picture').split(' '));
  const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };

  const fold = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  function makeMatcher(mapNames) {
    const maps = [...mapNames].sort((a, b) => b.length - a.length);
    const mapWords = new Set(maps.flatMap((m) => fold(m).split(/[^a-z0-9]+/)));

    function tokens(s) {
      const out = new Set();
      for (let w of fold(s).match(/[a-z0-9]+/g) || []) {
        if (!/^\d+$/.test(w) && w.length < 3) continue;
        if (STOP.has(w) || mapWords.has(w)) continue;
        if (w.length > 4 && w.endsWith('s')) w = w.slice(0, -1);
        if (/^stair/.test(w)) w = 'stair'; // staircase, stairwell, stairs
        out.add(w);
      }
      return out;
    }
    // Cartes citées dans un texte, les plus citées d'abord (« Factory » ne compte pas dans « Night Factory »).
    function mapsIn(text) {
      let s = fold(text);
      const counts = new Map();
      for (const m of maps) {
        const re = new RegExp('\\b' + fold(m).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g');
        const n = (s.match(re) || []).length;
        if (n) { counts.set(m, n); s = s.replace(re, ' '); }
      }
      if (!counts.size) return [];
      const max = Math.max(...counts.values());
      return [...counts].filter(([, n]) => n === max).map(([m]) => m);
    }
    const overlap = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };
    const ordinalOf = (text) => { const m = fold(text).match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/); return m ? ORD[m[1]] : null; };

    return function match(task, blocks, itemName) {
      const cands = task.objectives.filter((o) => LOC_TYPES.has(o.type));
      const objTok = new Map(cands.map((o) => {
        const names = [o.questItem, o.marker, ...(o.items || []).slice(0, 3)].filter(Boolean).map((id) => itemName(id) || '');
        return [o.id, tokens(o.text + ' ' + names.join(' '))];
      }));
      const byObj = new Map(); // id objectif -> { images, conf }
      const shared = [];
      const add = (o, images, conf) => {
        const e = byObj.get(o.id) || { images: [], conf: 'sure' };
        e.images.push(...images.map((im) => ({ ...im, conf })));
        if (conf === 'probable') e.conf = 'probable';
        byObj.set(o.id, e);
      };
      for (const b of blocks) {
        if (!cands.length) { shared.push(...b.images); continue; }
        const bt = tokens(b.text + ' ' + b.images.map((i) => i.caption).join(' '));
        const lm = mapsIn(b.last).length ? mapsIn(b.last) : mapsIn(b.text);
        const scored = cands.map((o) => {
          let s = overlap(objTok.get(o.id), bt);
          if (lm.length && o.maps.length && o.maps[0] !== '*') s += o.maps.some((m) => lm.includes(m)) ? 3 : -4;
          return { o, s };
        }).sort((x, y) => y.s - x.s);
        const best = scored[0], second = scored[1];
        let conf = null;
        if (!second) conf = best.s >= 0 ? 'sure' : null;
        else if (best.s >= 3 && best.s - second.s >= 2) conf = 'sure';
        else if (best.s >= 2 && best.s > second.s) conf = 'probable';
        if (conf === 'sure') { add(best.o, b.images, conf); continue; }
        // Bloc incertain : on répartit image par image, d'après la légende.
        const tied = scored.filter((x) => x.s >= best.s - 1 && x.s >= 0).map((x) => x.o);
        // Mots propres à chaque objectif (ceux communs à tous ne départagent rien).
        const common = tied.length > 1 ? [...objTok.get(tied[0].id)].filter((w) => tied.every((o) => objTok.get(o.id).has(w))) : [];
        const own = new Map(tied.map((o) => [o.id, new Set([...objTok.get(o.id)].filter((w) => !common.includes(w)))]));
        const picks = b.images.map((im) => {
          // « 1: ... », « Camera 2: ... », « Spot #3 - ... » : numéro rapproché de « first », « second »...
          const num = im.caption.match(/^\s*(?:[a-z-]+\s+)?#?(\d{1,2})\s*[:.)\-]/i);
          if (num) {
            const hits = tied.filter((o) => ordinalOf(o.text) === +num[1]);
            return hits.length === 1 ? hits[0] : null;
          }
          // « First camera location... » sans objectif numéroté : on ne devine pas lequel.
          if (/^\s*(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/i.test(im.caption)) return null;
          const ct = tokens(im.caption);
          const sc = tied.map((o) => ({ o, s: overlap(own.get(o.id), ct) })).sort((x, y) => y.s - x.s);
          return sc[0] && sc[0].s >= 2 && (!sc[1] || sc[0].s > sc[1].s) ? sc[0].o : null;
        });
        if (conf === 'probable' && picks.every((x) => !x)) { add(best.o, b.images, 'probable'); continue; }
        // Bloc penchant pour un objectif : les images qui n'évoquent aucun autre objectif lui reviennent.
        if (conf === 'probable') {
          b.images.forEach((im, i) => {
            if (picks[i] || /^\s*(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d)/i.test(im.caption)) return;
            const ct = tokens(im.caption);
            if (tied.every((o) => o === best.o || overlap(own.get(o.id), ct) === 0)) picks[i] = best.o;
          });
        }
        // Si les images reconnues du bloc désignent toutes le même objectif, les autres (accès, vue d'ensemble) le suivent.
        const targets = [...new Set(picks.filter(Boolean))];
        if (targets.length === 1) picks.forEach((x, i) => { if (!x) picks[i] = targets[0]; });
        b.images.forEach((im, i) => { if (picks[i]) add(picks[i], [im], 'probable'); else shared.push(im); });
      }
      return { byObj, shared, locTypes: LOC_TYPES };
    };
  }

  return { makeMatcher, LOC_TYPES };
});
