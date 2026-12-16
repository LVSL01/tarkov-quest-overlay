// Nettoie le HTML de la section "Guide" du wiki : on ne garde que le texte,
// les listes, les liens (ouverts dans le navigateur) et les images du CDN Fandom.
(function () {
  'use strict';
  const WIKI = 'https://escapefromtarkov.fandom.com';
  const IMG_HOST = 'https://static.wikia.nocookie.net/';
  const INLINE = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'SUB', 'SUP']);
  const BLOCK = new Set(['P', 'UL', 'OL', 'LI', 'H3', 'H4']);
  const DROP = new Set(['TABLE', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'H2', 'SUP', 'IFRAME', 'FORM', 'INPUT', 'BUTTON']);

  function imgSrc(img) {
    const cands = [img.getAttribute('data-src'), img.getAttribute('src')];
    for (const c of cands) if (c && c.startsWith(IMG_HOST)) return c;
    return null;
  }
  function fullSrc(img) {
    const a = img.closest('a');
    const h = a && a.getAttribute('href');
    if (h && h.startsWith(IMG_HOST)) return h;
    return imgSrc(img);
  }

  function clean(node, out) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { out.appendChild(document.createTextNode(child.textContent)); continue; }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName;
      if (DROP.has(tag) || child.classList.contains('navbox') || child.classList.contains('mw-editsection')) continue;

      if (child.classList.contains('gallery') || child.classList.contains('thumb') && child.querySelector('img') && tag === 'DIV' && !child.closest('.gallery')) {
        const gal = document.createElement('div');
        gal.className = 'gallery';
        const boxes = child.classList.contains('gallery') ? child.querySelectorAll('.gallerybox') : [child];
        for (const box of boxes) {
          const img = box.querySelector('img');
          if (!img) continue;
          const src = imgSrc(img);
          if (!src) continue;
          const fig = document.createElement('figure');
          const im = document.createElement('img');
          im.src = src;
          im.dataset.full = fullSrc(img) || src;
          im.alt = img.getAttribute('alt') || '';
          im.loading = 'lazy';
          fig.appendChild(im);
          const capEl = box.querySelector('.gallerytext, .thumbcaption');
          const cap = (capEl && capEl.textContent.trim()) || im.alt;
          if (cap) { const fc = document.createElement('figcaption'); fc.textContent = cap; fig.appendChild(fc); }
          gal.appendChild(fig);
        }
        if (gal.childNodes.length) out.appendChild(gal);
        continue;
      }
      if (tag === 'IMG') {
        const src = imgSrc(child);
        if (src) {
          const gal = document.createElement('div'); gal.className = 'gallery';
          const fig = document.createElement('figure'); const im = document.createElement('img');
          im.src = src; im.dataset.full = fullSrc(child) || src; im.alt = child.getAttribute('alt') || '';
          fig.appendChild(im); gal.appendChild(fig); out.appendChild(gal);
        }
        continue;
      }
      if (tag === 'A') {
        const href = child.getAttribute('href') || '';
        const abs = href.startsWith('/wiki/') ? WIKI + href : (href.startsWith(WIKI) ? href : null);
        if (child.querySelector('img')) { clean(child, out); continue; }
        const span = document.createElement('span');
        if (abs) { span.className = 'link'; span.dataset.href = abs; }
        clean(child, span);
        out.appendChild(span);
        continue;
      }
      if (INLINE.has(tag) || BLOCK.has(tag)) {
        const el = document.createElement(tag === 'H3' || tag === 'H4' ? 'p' : tag.toLowerCase());
        if (tag === 'H3' || tag === 'H4') el.style.fontWeight = '600';
        clean(child, el);
        out.appendChild(el);
        continue;
      }
      // Conteneurs (div, span, font...) : on garde le contenu, pas la balise.
      clean(child, out);
    }
  }

  // Découpe le guide en blocs « texte puis images » : chaque galerie est rattachée
  // aux paragraphes qui la précèdent. Sert à associer les images aux objectifs.
  window.parseGuideBlocks = function (html) {
    const doc = new DOMParser().parseFromString(html || '', 'text/html');
    doc.querySelectorAll('table, .toc, #toc, .navbox, .mw-editsection, script, style, sup.reference').forEach((e) => e.remove());
    const blocks = [];
    let cur = { texts: [], images: [] };
    const flush = () => { if (cur.images.length) blocks.push(cur); cur = { texts: [], images: [] }; };
    const pushImg = (img, capEl) => {
      const src = imgSrc(img);
      if (!src) return;
      cur.images.push({ src, full: fullSrc(img) || src, caption: (capEl && capEl.textContent.replace(/\s+/g, ' ').trim()) || '' });
    };
    const walk = (node) => {
      for (const el of node.children) {
        const tag = el.tagName;
        if (el.classList.contains('gallery') || el.classList.contains('gallerybox') || el.classList.contains('thumb') || tag === 'FIGURE') {
          const boxes = el.classList.contains('gallery') ? el.querySelectorAll('.gallerybox') : [el];
          for (const box of boxes) { const img = box.querySelector('img'); if (img) pushImg(img, box.querySelector('.gallerytext, .thumbcaption, figcaption')); }
          continue;
        }
        if (tag === 'IMG') { pushImg(el, null); continue; }
        if (/^(P|H2|H3|H4|H5|LI|DD|DT)$/.test(tag) && !el.querySelector('img')) {
          const t = el.textContent.replace(/\s+/g, ' ').trim();
          if (t) { if (cur.images.length) flush(); cur.texts.push(t); }
          continue;
        }
        walk(el);
      }
    };
    walk(doc.body);
    flush();
    return blocks.map((b) => ({ text: b.texts.join(' '), last: b.texts[b.texts.length - 1] || '', images: b.images }));
  };

  window.sanitizeWikiGuide = function (html) {
    const doc = new DOMParser().parseFromString(html || '', 'text/html');
    const frag = document.createElement('div');
    clean(doc.body, frag);
    // Supprime les paragraphes vides.
    frag.querySelectorAll('p').forEach((p) => { if (!p.textContent.trim() && !p.querySelector('img')) p.remove(); });
    return frag;
  };
})();
