// Lecture du texte autour du curseur (OCR local, tesseract.js, aucun envoi réseau).
'use strict';

const path = require('path');

/**
 * Prépare la capture pour l'OCR : niveaux de gris, inversion (le jeu écrit en clair sur fond sombre),
 * étirement du contraste et agrandissement x3. Renvoie une image PGM (lue directement par Tesseract).
 * @param {Buffer} bgra pixels BGRA (nativeImage.toBitmap())
 */
function toPgm(bgra, w, h, scale = 3) {
  const g = new Float32Array(w * h);
  let lo = 255, hi = 0;
  for (let i = 0; i < w * h; i++) {
    const v = 255 - (0.114 * bgra[i * 4] + 0.587 * bgra[i * 4 + 1] + 0.299 * bgra[i * 4 + 2]);
    g[i] = v; if (v < lo) lo = v; if (v > hi) hi = v;
  }
  const span = Math.max(1, hi - lo);
  const W = w * scale, H = h * scale;
  const out = Buffer.alloc(W * H);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, (y + 0.5) / scale - 0.5), y0 = Math.max(0, Math.floor(sy)), y1 = Math.min(h - 1, y0 + 1), fy = Math.max(0, sy - y0);
    for (let x = 0; x < W; x++) {
      const sx = Math.min(w - 1, (x + 0.5) / scale - 0.5), x0 = Math.max(0, Math.floor(sx)), x1 = Math.min(w - 1, x0 + 1), fx = Math.max(0, sx - x0);
      const v = (g[y0 * w + x0] * (1 - fx) + g[y0 * w + x1] * fx) * (1 - fy) + (g[y1 * w + x0] * (1 - fx) + g[y1 * w + x1] * fx) * fy;
      out[y * W + x] = Math.max(0, Math.min(255, Math.round(((v - lo) / span) * 255)));
    }
  }
  return Buffer.concat([Buffer.from(`P5\n${W} ${H}\n255\n`, 'ascii'), out]);
}

class Ocr {
  constructor({ cachePath }) { this.cachePath = cachePath; this.worker = null; }
  async ready() {
    if (this.worker) return this.worker;
    const { createWorker } = require('tesseract.js');
    const data = require('@tesseract.js-data/eng');
    this.worker = await createWorker('eng', 1, { langPath: data.langPath, gzip: true, cachePath: this.cachePath });
    await this.worker.setParameters({ tessedit_pageseg_mode: '11' }); // texte épars
    return this.worker;
  }
  /** Renvoie (promesse) la liste des lignes lues. scale : agrandissement (un autre donne une seconde chance). */
  async lines(bgra, w, h, scale = 3) {
    const worker = await this.ready();
    const { data } = await worker.recognize(toPgm(bgra, w, h, scale));
    return String(data.text || '').split('\n').map((s) => s.trim()).filter(Boolean);
  }
  async close() { if (this.worker) { await this.worker.terminate(); this.worker = null; } }
}

module.exports = { Ocr, toPgm };
