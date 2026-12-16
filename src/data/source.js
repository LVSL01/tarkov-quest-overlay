// Chargement des données dans le process principal (pas de CORS ici).
// Ordre : cache récent -> réseau (json.tarkov.dev) -> cache ancien -> snapshot embarqué.
'use strict';

const fs = require('fs');
const path = require('path');
const { normalize } = require('./normalize');

const BASE = 'https://json.tarkov.dev/regular/';
const WIKI_API = 'https://escapefromtarkov.fandom.com/api.php';
const TTL_MS = 6 * 60 * 60 * 1000; // 6 h
const UA = 'TarkovQuestOverlay/0.1 (desktop app)';

async function getJson(url, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

class DataSource {
  constructor({ cacheDir, snapshotDir }) {
    this.cacheDir = cacheDir;
    this.snapshotDir = snapshotDir;
    this.guideCache = new Map();
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  cachePath(lang) { return path.join(this.cacheDir, `tasks-${lang}.json`); }

  readCache(lang) {
    try {
      const p = this.cachePath(lang);
      const stat = fs.statSync(p);
      return { data: JSON.parse(fs.readFileSync(p, 'utf8')), age: Date.now() - stat.mtimeMs };
    } catch { return null; }
  }

  readSnapshot(lang) {
    for (const l of [lang, 'en', 'fr']) {
      try { return JSON.parse(fs.readFileSync(path.join(this.snapshotDir, `snapshot-${l}.json`), 'utf8')); } catch { /* suivant */ }
    }
    return null;
  }

  async fetchRemote(lang) {
    const names = ['tasks', `tasks_${lang}`, 'tasks_en', `items_${lang}`, `maps_${lang}`, `traders_${lang}`];
    if (lang !== 'en') names.push('items_en');
    const res = await Promise.all(names.map((n) => getJson(BASE + n)));
    const by = Object.fromEntries(names.map((n, i) => [n, res[i]]));
    return normalize({
      tasks: by.tasks,
      tasksLang: by[`tasks_${lang}`],
      tasksEn: by.tasks_en,
      itemsLang: by[`items_${lang}`],
      itemsEn: by.items_en || by[`items_${lang}`],
      mapsLang: by[`maps_${lang}`],
      tradersLang: by[`traders_${lang}`]
    }, lang);
  }

  /** @returns {{data: object, origin: 'cache'|'network'|'stale-cache'|'snapshot', error?: string}} */
  async load(lang = 'fr', { force = false } = {}) {
    const cached = this.readCache(lang);
    if (!force && cached && cached.age < TTL_MS) return { data: cached.data, origin: 'cache' };
    try {
      const data = await this.fetchRemote(lang);
      fs.writeFileSync(this.cachePath(lang), JSON.stringify(data));
      return { data, origin: 'network' };
    } catch (err) {
      if (cached) return { data: cached.data, origin: 'stale-cache', error: String(err.message || err) };
      const snap = this.readSnapshot(lang);
      if (snap) return { data: snap, origin: 'snapshot', error: String(err.message || err) };
      throw err;
    }
  }

  /**
   * Récupère la section "Guide" d'une page du wiki Fandom (HTML brut, nettoyé côté interface).
   * @param {string} wikiUrl ex. https://escapefromtarkov.fandom.com/wiki/First_in_Line
   */
  async guide(wikiUrl) {
    if (!wikiUrl) return null;
    if (this.guideCache.has(wikiUrl)) return this.guideCache.get(wikiUrl);
    const page = decodeURIComponent(wikiUrl.split('/wiki/')[1] || '');
    if (!page) return null;
    const q = (params) => `${WIKI_API}?${new URLSearchParams({ format: 'json', page, ...params })}`;
    const meta = await getJson(q({ action: 'parse', prop: 'sections' }), 15000);
    const sections = (meta.parse && meta.parse.sections) || [];
    const sec = sections.find((s) => /^guide$/i.test(s.line)) || sections.find((s) => /guide/i.test(s.line));
    if (!sec) { const r = { html: '', page, url: wikiUrl }; this.guideCache.set(wikiUrl, r); return r; }
    const body = await getJson(q({ action: 'parse', prop: 'text', section: sec.index, disableeditsection: '1' }), 15000);
    const r = { html: body.parse.text['*'], page, url: wikiUrl };
    this.guideCache.set(wikiUrl, r);
    return r;
  }
}

module.exports = { DataSource };
