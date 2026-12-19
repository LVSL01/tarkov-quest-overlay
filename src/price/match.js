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

/** Réunit les caractères que l'OCR confond (0/O, 1/I/l, 5/S, 8/B), sans tenir compte des espaces. */
const fold = (n) => n.replace(/ /g, '').replace(/0/g, 'o').replace(/[1i]/g, 'l').replace(/5/g, 's').replace(/8/g, 'b');

/**
 * names : [{ id, name }] (noms complets, toutes langues). Si plusieurs objets portent exactement le même
 * nom (plaques, affiches...), le premier de la liste est retenu : l'appelant les trie.
 */
function buildIndex(names) {
  const exact = new Map(), folded = new Map();
  const list = [];
  for (const { id, name } of names) {
    const n = norm(name);
    if (n.length < 3) continue; // trop court pour être reconnu sans ambiguïté
    if (exact.has(n)) continue;
    exact.set(n, id);
    const f = fold(n);
    if (!folded.has(f)) folded.set(f, new Set());
    folded.get(f).add(id);
    if (n.length >= 4) list.push({ id, n });
  }
  return { exact, folded, list };
}

const MIN_SIM = 0.84;
const MAX_LINES = 4;

/**
 * Textes à comparer, du plus long au plus court : un nom long est écrit sur plusieurs lignes, et
 * l'icône de cadenas au début est lue comme une ou deux lettres (« A Velocity... »).
 */
function candidates(lines) {
  const ls = lines.map(norm).filter(Boolean);
  const out = new Set();
  for (let n = Math.min(MAX_LINES, ls.length); n >= 1; n--) {
    for (let i = 0; i + n <= ls.length; i++) {
      const t = ls.slice(i, i + n).join(' ');
      out.add(t);
      const cut = t.replace(/^[a-z0-9]{1,2} /, '');
      if (cut.length >= 3) out.add(cut);
    }
  }
  return [...out];
}

/** Renvoie { id, sim, text } ou null. */
function matchLines(index, lines) {
  const texts = candidates(lines);
  for (const t of texts) {
    const id = index.exact.get(t);
    if (id) return { id, sim: 1, text: t };
    const near = index.folded.get(fold(t));
    if (near && near.size === 1) return { id: [...near][0], sim: 0.99, text: t };
  }
  let best = null;
  for (const line of texts) {
    if (line.length < 4) continue;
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
    if (!best || top.sim > best.sim) best = { id: top.id, sim: top.sim, text: line };
  }
  return best;
}

module.exports = { norm, levenshtein, buildIndex, matchLines };
