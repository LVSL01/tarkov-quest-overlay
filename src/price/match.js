// Retrouve un objet de Tarkov à partir du texte lu par OCR dans l'infobulle du jeu.
// Ne renvoie un objet que si la correspondance est nette (sinon null : on n'affiche rien).
'use strict';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

function levenshtein(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * names : [{ id, name }] (noms complets, toutes langues).
 * shorts : noms courts affichés sur les cases de l'inventaire ; une ligne identique à un nom court
 * est ignorée (c'est l'étiquette d'une case, pas l'infobulle de l'objet survolé).
 */
function buildIndex(names, shorts = []) {
  const shortSet = new Set(shorts.map(norm).filter(Boolean));
  const exact = new Map();
  const list = [];
  for (const { id, name } of names) {
    const n = norm(name);
    if (n.length < 4) continue; // trop court pour être reconnu sans ambiguïté
    if (!exact.has(n)) exact.set(n, new Set());
    exact.get(n).add(id);
    list.push({ id, n });
  }
  return { exact, list, shortSet };
}

const MIN_SIM = 0.84;

/** Renvoie { id, name, sim } ou null. */
function matchLines(index, lines) {
  let best = null;
  for (const raw of lines) {
    const line = norm(raw);
    if (line.length < 4 || (index.shortSet && index.shortSet.has(line))) continue;
    const hit = index.exact.get(line);
    if (hit && hit.size === 1) return { id: [...hit][0], sim: 1, text: raw };
    const maxD = Math.floor(line.length * (1 - MIN_SIM)) + 1;
    const scored = [];
    for (const c of index.list) {
      if (Math.abs(c.n.length - line.length) > maxD) continue;
      const d = levenshtein(line, c.n, maxD);
      if (d > maxD) continue;
      const sim = 1 - d / Math.max(line.length, c.n.length);
      if (sim >= MIN_SIM) scored.push({ id: c.id, sim });
    }
    if (!scored.length) continue;
    scored.sort((x, y) => y.sim - x.sim);
    const top = scored[0];
    // Un autre objet presque aussi proche : ambigu, on ne choisit pas.
    const rival = scored.find((s) => s.id !== top.id);
    if (rival && top.sim - rival.sim < 0.05) continue;
    if (!best || top.sim > best.sim) best = { id: top.id, sim: top.sim, text: raw };
  }
  return best;
}

module.exports = { norm, levenshtein, buildIndex, matchLines };
