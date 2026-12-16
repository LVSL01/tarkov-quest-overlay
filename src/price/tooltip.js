// Repère l'infobulle du jeu (nom de l'objet) dans la capture autour du curseur.
// Dans Tarkov, l'infobulle est un rectangle noir pur (0,0,0) bordé de gris, texte clair dedans.
// On cherche les zones connexes de noir pur assez grandes et pleines, la plus proche du curseur d'abord.
'use strict';

const BLACK_MAX = 3; // tolérance par canal (le reste de l'interface est rarement noir pur)

/**
 * @param {Buffer} bgra pixels BGRA
 * @param {number} w largeur, @param {number} h hauteur
 * @param {number} cx,cy position du curseur dans l'image
 * @returns {{x,y,width,height}[]} rectangles candidats, triés par distance au curseur
 */
function findTooltips(bgra, w, h, cx, cy) {
  const n = w * h;
  const black = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (bgra[o] <= BLACK_MAX && bgra[o + 1] <= BLACK_MAX && bgra[o + 2] <= BLACK_MAX) black[i] = 1;
  }
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const out = [];
  for (let s = 0; s < n; s++) {
    if (!black[s] || seen[s]) continue;
    let sp = 0, count = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p - x) / w;
      count++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && black[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < w - 1 && black[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && black[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
      if (y < h - 1 && black[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < 50 || bh < 14 || bh > 160 || bw < bh * 1.5) continue;
    if (count / (bw * bh) < 0.55) continue; // une infobulle est presque pleine (le texte fait des trous)
    // Il faut du texte clair dedans.
    let bright = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const o = (y * w + x) * 4;
      if (bgra[o + 2] > 120 && bgra[o + 1] > 120) bright++;
    }
    if (bright < 20) continue;
    const dx = Math.max(x0 - cx, 0, cx - x1), dy = Math.max(y0 - cy, 0, cy - y1);
    out.push({ x: x0, y: y0, width: bw, height: bh, dist: Math.hypot(dx, dy) });
  }
  out.sort((a, b) => a.dist - b.dist);
  return out;
}

/** Copie une sous-zone BGRA. */
function cropBgra(bgra, w, rect) {
  const out = Buffer.alloc(rect.width * rect.height * 4);
  for (let y = 0; y < rect.height; y++) {
    const from = ((rect.y + y) * w + rect.x) * 4;
    bgra.copy(out, y * rect.width * 4, from, from + rect.width * 4);
  }
  return out;
}

module.exports = { findTooltips, cropBgra };
