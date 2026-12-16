// Prix des objets (tarkov.dev) : meilleur rachat marchand et prix moyen au marché sur 24 h.
// Le fichier source fait ~17 Mo : on n'en garde qu'un résumé, en cache 1 h.
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = 'https://json.tarkov.dev/';
const BASE = ROOT + 'regular/'; // noms (identiques en PvP et PvE)
const TTL_MS = 60 * 60 * 1000;
const UA = 'TarkovQuestOverlay/0.1 (desktop app)';
const TRADERS = {
  '54cb50c76803fa8b248b4571': 'Prapor', '54cb57776803fa99248b456e': 'Therapist', '579dc571d53a0658a154fbec': 'Fence',
  '58330581ace78e27b8b10cee': 'Skier', '5935c25fb3acc3127c3d8cd9': 'Peacekeeper', '5a7c2eca46aef81a7ca2145d': 'Mechanic',
  '5ac3b934156ae10c4430e83c': 'Ragman', '5c0647fdd443bc2504c2d371': 'Jaeger', '6617beeaa9cfa777ca915b7c': 'Ref',
  '638f541a29ffd1183d187f57': 'Lightkeeper', '656f0f98d80a697f855d34b1': 'BTR Driver'
};

async function getJson(url, timeoutMs = 90000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

/** Résumé : { generatedAt, items: { id: { en, fr, sen, sfr, flea, trader, traderPrice } } } */
function summarize(itemsRaw, en, fr) {
  const items = {};
  const tEn = (en && en.data) || {}, tFr = (fr && fr.data) || {};
  for (const it of Object.values(itemsRaw.data.items)) {
    const id = it.id;
    let best = null;
    for (const s of it.sellToTrader || []) if (s.priceRUB > 0 && (!best || s.priceRUB > best.priceRUB)) best = s;
    const noFlea = (it.types || []).includes('noFlea');
    const flea = noFlea ? 0 : (it.avg24hPrice || it.lastLowPrice || 0);
    items[id] = {
      en: tEn[`${id} Name`] || '', fr: tFr[`${id} Name`] || '',
      sen: tEn[`${id} ShortName`] || '', sfr: tFr[`${id} ShortName`] || '',
      flea, trader: best ? (TRADERS[best.trader] || 'Trader') : null, traderPrice: best ? best.priceRUB : 0
    };
  }
  return { generatedAt: new Date().toISOString(), items };
}

class PriceSource {
  constructor({ cacheDir, mode = 'pve' }) {
    this.mode = mode === 'regular' ? 'regular' : 'pve';
    this.file = path.join(cacheDir, this.mode === 'pve' ? 'prices-pve.json' : 'prices.json');
    fs.mkdirSync(cacheDir, { recursive: true });
    this.data = null;
    this.loading = null;
  }
  readCache() {
    try {
      const st = fs.statSync(this.file);
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { data, age: Date.now() - st.mtimeMs };
    } catch { return null; }
  }
  /** Charge les prix (cache récent, sinon réseau, sinon cache ancien). */
  async load({ force = false } = {}) {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const c = this.readCache();
      if (!force && c && c.age < TTL_MS) { this.data = c.data; return this.data; }
      try {
        const [items, en, fr] = await Promise.all([getJson(ROOT + this.mode + '/items'), getJson(BASE + 'items_en'), getJson(BASE + 'items_fr').catch(() => null)]);
        this.data = summarize(items, en, fr);
        fs.writeFileSync(this.file, JSON.stringify(this.data));
      } catch (e) {
        if (c) this.data = c.data; else throw e;
      }
      return this.data;
    })().finally(() => { this.loading = null; });
    return this.loading;
  }
}

module.exports = { PriceSource, summarize, TRADERS };
