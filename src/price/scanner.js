// Scan automatique : tant qu'il est actif, regarde régulièrement sous la souris et annonce l'objet survolé.
// Ce qui coûte cher est évité autant que possible :
//  - souris immobile : captures espacées ; souris sur l'overlay : aucune capture ;
//  - pas d'infobulle dans l'image : pas d'OCR ;
//  - infobulle déjà lue : résultat gardé en mémoire, pas de nouvel OCR.
'use strict';

const { findTooltips, cropBgra } = require('./tooltip');

const DEFAULTS = {
  pollMs: 120,      // surveillance de la souris (gratuit)
  movingMs: 250,    // pause entre deux captures quand la souris bouge
  idleMs: 900,      // pause quand elle est immobile
  idleAfterMs: 1500,
  holdMs: 800,      // le prix reste affiché ce temps après la disparition de l'infobulle (évite le clignotement)
  errorMs: 5000,
  cacheSize: 300
};

/** Empreinte d'une infobulle : sa taille et la forme de son texte, quelle que soit sa position à l'écran. */
function tooltipKey(bgra, w, b) {
  let h1 = 0x811c9dc5, h2 = 5381;
  for (let y = b.y; y < b.y + b.height; y++) {
    for (let x = b.x; x < b.x + b.width; x++) {
      const bit = bgra[(y * w + x) * 4 + 1] > 90 ? 1 : 0;
      h1 = Math.imul(h1 ^ (bit + 1), 0x01000193);
      h2 = (Math.imul(h2, 33) + bit) | 0;
    }
  }
  return `${b.width}x${b.height}:${h1 >>> 0}:${h2 >>> 0}`;
}

/** Efface une zone (l'overlay) de l'image pour ne jamais lire notre propre fenêtre. */
function maskRect(bgra, w, h, m) {
  const x0 = Math.max(0, m.x), x1 = Math.min(w, m.x + m.width), y0 = Math.max(0, m.y), y1 = Math.min(h, m.y + m.height);
  if (x0 >= x1) return;
  for (let y = y0; y < y1; y++) bgra.fill(60, (y * w + x0) * 4, (y * w + x1) * 4);
}
/** Infobulle collée à l'overlay : elle passe dessous, son texte est coupé. */
const touches = (b, m) => b.x <= m.x + m.width + 1 && b.x + b.width >= m.x - 1 && b.y <= m.y + m.height + 1 && b.y + b.height >= m.y - 1;

const NEAR = 90;
const COVERED = { covered: true };

class AutoScanner {
  /**
   * cursor() -> { x, y } ; overOverlay(pt) -> bool
   * grab(pt) -> { bgra, width, height, curX, curY, mask } ou null (mask : overlay dans l'image, ou null)
   * read(bgra, w, h) -> objet reconnu ({ id, ... }), { unknown: texte lu } ou null ; ready() -> bool (prix chargés)
   * send(objet | { unknown } | { covered: true } | null)
   * restMiss(capture) : facultatif, souris arrêtée sans objet trouvé (une fois par arrêt)
   */
  constructor(io, options = {}) {
    this.io = io; this.o = { ...DEFAULTS, ...options };
    this.active = false; this.run = 0; this.cache = new Map(); this.shown = null;
  }

  setActive(on) {
    if (on === this.active) return;
    this.active = on;
    this.run++;
    this.shown = null; this.seenAt = 0; this.misses = 0; this.lastKeys = null;
    this.io.send(null);
    if (on) this.loop(this.run);
  }

  async loop(run) {
    const now = () => Date.now();
    let last = null, movedAt = now(), nextAt = 0;
    while (this.active && run === this.run) {
      const pt = this.io.cursor();
      if (!last || pt.x !== last.x || pt.y !== last.y) { movedAt = now(); last = pt; this.restSeen = false; }
      const idle = now() - movedAt > this.o.idleAfterMs;
      if (now() >= nextAt + (idle ? this.o.idleMs : this.o.movingMs)) {
        try {
          await this.scan(pt, run, idle);
          nextAt = now();
        } catch (e) {
          if (this.io.error) this.io.error(e);
          nextAt = now() + this.o.errorMs;
        }
      }
      await new Promise((r) => setTimeout(r, this.o.pollMs));
    }
  }

  async scan(pt, run = this.run, idle = false) {
    const alive = () => this.active && run === this.run;
    let item = null;
    if (this.io.ready() && !this.io.overOverlay(pt)) {
      const g = await this.io.grab(pt);
      if (!alive()) return;
      if (g) item = await this.identify(g, alive);
      if (!alive()) return;
      if (g && idle && !this.restSeen) {
        this.restSeen = true;
        if (!(item && item.id) && this.io.restMiss) this.io.restMiss(g);
      }
    }
    if (item) {
      this.seenAt = Date.now();
      if (this.shown !== item) { this.shown = item; this.io.send(item); }
    } else if (this.shown && Date.now() - this.seenAt >= this.o.holdMs) {
      this.shown = null; this.io.send(null);
    }
  }

  async identify(g, alive) {
    if (g.mask) maskRect(g.bgra, g.width, g.height, g.mask);
    const all = findTooltips(g.bgra, g.width, g.height, g.curX, g.curY);
    const hidden = g.mask ? all.filter((b) => touches(b, g.mask)) : [];
    const boxes = all.filter((b) => !hidden.includes(b)).slice(0, 4);
    let unknown = null;
    const previous = this.lastKeys || new Set();
    const keys = boxes.map((b) => tooltipKey(g.bgra, g.width, b));
    this.lastKeys = new Set(keys);
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i], key = keys[i];
      if (!this.cache.has(key)) {
        // Plusieurs échecs de suite (scène sombre qui bouge en raid) : n'essayer que ce qui reste stable.
        if (this.misses >= 2 && !previous.has(key)) continue;
        const item = await this.io.read(cropBgra(g.bgra, g.width, b), b.width, b.height);
        if (!alive()) return null;
        this.misses = item && item.id ? 0 : this.misses + 1;
        this.cache.set(key, item || null);
        if (this.cache.size > this.o.cacheSize) this.cache.delete(this.cache.keys().next().value);
      }
      const item = this.cache.get(key);
      if (item && item.id) return item;
      // Dire ce qui a été lu, seulement pour une infobulle proche de la souris et stable.
      if (item && !unknown && b.dist <= NEAR && previous.has(key)) unknown = item;
    }
    if (unknown) return unknown;
    return hidden.some((b) => b.dist <= NEAR) ? COVERED : null;
  }

  /** À appeler quand les prix changent : les résultats gardés contiennent les anciens. */
  clearCache() { this.cache.clear(); }
}

module.exports = { AutoScanner, tooltipKey, maskRect };
