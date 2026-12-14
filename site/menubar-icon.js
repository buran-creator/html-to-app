/* HTML to App — éditeur de l'icône de la barre des menus.
 * Produit une « image modèle » macOS : noir sur fond transparent, 18 px et 36 px (Retina).
 * Trois sources : bibliothèque (Lucide + Tabler), constructeur (forme + symbole/lettres + badge), import (PNG/SVG).
 */
(function (global) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';

  const st = {
    source: 'builder',      // 'library' | 'builder' | 'import'
    stroke: 2,
    lib: null,              // { cats, icons } chargé à la demande
    libIcon: null,          // icône choisie [jeu, nom, cat, tags, markup]
    cat: -1,
    query: '',
    shown: 180,
    b: { shape: 'roundsq', fill: true, content: 'letters', letters: '', lettersTouched: false, badge: 'none' },
    imp: { img: null, sens: 50, invert: false, name: '' },
    appName: () => 'App',
    onChange: () => {},
    timer: 0,
  };

  // ---------- formes du constructeur (repère 24 × 24) ----------
  const SHAPES = {
    none: null,
    circle: '<circle cx="12" cy="12" r="10"/>',
    roundsq: '<rect x="2" y="2" width="20" height="20" rx="5.5"/>',
    square: '<rect x="2.5" y="2.5" width="19" height="19" rx="1.2"/>',
    hexagon: (() => {
      const p = [];
      for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; p.push((12 + 10.6 * Math.cos(a)).toFixed(2) + ',' + (12 + 10.6 * Math.sin(a)).toFixed(2)); }
      return `<polygon points="${p.join(' ')}" stroke-linejoin="round"/>`;
    })(),
    shield: '<path d="M12 2 L20.5 5.2 V11.2 C20.5 16.6 16.9 20.5 12 22.2 C7.1 20.5 3.5 16.6 3.5 11.2 V5.2 Z" stroke-linejoin="round"/>',
    diamond: '<polygon points="12,1.5 22.5,12 12,22.5 1.5,12" stroke-linejoin="round"/>',
  };
  const SHAPE_LABELS = { none: 'Aucune', circle: 'Cercle', roundsq: 'Carré arrondi', square: 'Carré', hexagon: 'Hexagone', shield: 'Bouclier', diamond: 'Losange' };

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function initials() {
    const name = (st.appName() || 'A').trim();
    const w = name.split(/\s+/).filter(Boolean);
    return (w[0] ? [...w[0]][0] : 'A').toUpperCase();
  }

  // ---------- SVG de l'icône (bibliothèque ou constructeur) ----------
  function contentMarkup(color, scale) {
    const b = st.b;
    if (b.content === 'symbol' && st.libIcon) {
      const sw = (st.stroke / scale).toFixed(3);
      return `<g transform="translate(12 12) scale(${scale}) translate(-12 -12)" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" style="color:${color}">${st.libIcon[4]}</g>`;
    }
    if (b.content === 'letters') {
      const t = [...(b.letters || initials())].slice(0, 3).join('');
      if (!t) return '';
      const n = [...t].length;
      const size = scale < 1 ? [13.5, 10, 7.4][n - 1] : [21, 15, 10.5][n - 1];
      return `<text x="12" y="12.6" text-anchor="middle" dominant-baseline="central" font-family="-apple-system, 'SF Pro Rounded', 'Helvetica Neue', Arial, sans-serif" font-weight="800" font-size="${size}" fill="${color}" letter-spacing="-0.3">${esc(t)}</text>`;
    }
    return '';
  }

  function builderSVG() {
    const b = st.b;
    const shape = SHAPES[b.shape];
    const scale = shape ? (b.shape === 'shield' || b.shape === 'diamond' ? 0.52 : 0.6) : 1;
    const sw = st.stroke;
    let body = '', mask = '';
    const badge = b.badge !== 'none';
    // Badge : un point en haut à droite, détaché par un petit espace vide
    const badgeCut = badge ? '<circle cx="19.6" cy="4.4" r="5.4" fill="black"/>' : '';
    const badgeDot = b.badge === 'dot' ? '<circle cx="19.6" cy="4.4" r="3.4" fill="#000"/>'
      : b.badge === 'ring' ? `<circle cx="19.6" cy="4.4" r="2.9" fill="none" stroke="#000" stroke-width="${Math.min(sw, 1.8)}"/>` : '';
    if (shape && b.fill) {
      // forme pleine : le contenu est évidé (découpé dans la forme)
      mask = `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="white"/>${contentMarkup('black', scale)}${badgeCut}</mask>`;
      body = `<g mask="url(#m)"><g fill="#000" stroke="#000" stroke-width="${sw}">${shape}</g></g>`;
    } else {
      mask = `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="white"/>${badgeCut}</mask>`;
      const sh = shape ? `<g fill="none" stroke="#000" stroke-width="${sw}">${shape}</g>` : '';
      body = `<g mask="url(#m)">${sh}${contentMarkup('#000', scale)}</g>`;
    }
    return `<svg xmlns="${NS}" viewBox="0 0 24 24"><defs>${mask}</defs>${body}${badgeDot}</svg>`;
  }

  function librarySVG() {
    if (!st.libIcon) return builderSVG();
    return `<svg xmlns="${NS}" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="${st.stroke}" stroke-linecap="round" stroke-linejoin="round" style="color:#000">${st.libIcon[4]}</svg>`;
  }

  function svgToCanvas(svg, size) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        c.getContext('2d').drawImage(img, 0, 0, size, size);
        resolve(c);
      };
      img.onerror = () => reject(new Error('SVG illisible'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', `<svg width="${size}" height="${size}" `));
    });
  }

  // ---------- import d'une image : noir sur transparent, fond retiré ----------
  function importCanvas(size) {
    const img = st.imp.img;
    const N = 256;
    const src = document.createElement('canvas');
    const s = Math.min(N / img.naturalWidth, N / img.naturalHeight, 4);
    src.width = Math.max(1, Math.round(img.naturalWidth * s));
    src.height = Math.max(1, Math.round(img.naturalHeight * s));
    const sx = src.getContext('2d', { willReadFrequently: true });
    sx.drawImage(img, 0, 0, src.width, src.height);
    const d = sx.getImageData(0, 0, src.width, src.height);
    const p = d.data, W = src.width, H = src.height;

    // L'image a-t-elle déjà de la transparence ?
    let transp = 0;
    for (let i = 3; i < p.length; i += 4) if (p[i] < 200) transp++;
    const hasAlpha = transp > (W * H) * 0.03;

    // Couleur du fond : médiane des pixels du bord
    const border = [];
    for (let x = 0; x < W; x++) { border.push(x, (H - 1) * W + x); }
    for (let y = 0; y < H; y++) { border.push(y * W, y * W + W - 1); }
    const med = (k) => { const v = border.map((i) => p[i * 4 + k]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const bg = [med(0), med(1), med(2)];
    const sens = st.imp.sens / 100;              // 0..1
    const t0 = 8 + (1 - sens) * 90, t1 = t0 + 40;

    const alpha = new Uint8ClampedArray(W * H);
    for (let i = 0; i < W * H; i++) {
      const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2], a = p[i * 4 + 3];
      let v;
      if (hasAlpha) {
        // Garde la forme opaque ; « inverser » garde au contraire les zones claires de la forme
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        v = st.imp.invert ? a * lum : a;
      } else {
        const dist = Math.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2);
        v = Math.max(0, Math.min(1, (dist - t0) / (t1 - t0))) * 255;
        if (st.imp.invert) v = 255 - v;
      }
      alpha[i] = v;
    }
    // Cadrage serré sur la forme
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (alpha[y * W + x] > 24) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const out = document.createElement('canvas');
    out.width = out.height = size;
    if (x1 < 0) return out;
    const m = document.createElement('canvas');
    m.width = W; m.height = H;
    const mx = m.getContext('2d');
    const md = mx.createImageData(W, H);
    for (let i = 0; i < W * H; i++) { md.data[i * 4 + 3] = alpha[i]; }
    mx.putImageData(md, 0, 0);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const pad = size / 18;                     // 1 px de marge à 18 px
    const k = (size - 2 * pad) / Math.max(bw, bh);
    const ox = (size - bw * k) / 2, oy = (size - bh * k) / 2;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(m, x0, y0, bw, bh, ox, oy, bw * k, bh * k);
    return out;
  }

  /** Rend l'icône (noir sur transparent) dans un canvas de `size` px. */
  async function renderCanvas(size) {
    let c;
    if (st.source === 'import' && st.imp.img) c = importCanvas(size);
    else if (st.source === 'library') c = await svgToCanvas(librarySVG(), size);
    else c = await svgToCanvas(builderSVG(), size);
    // Image modèle : uniquement du noir, seule l'opacité compte
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const d = ctx.getImageData(0, 0, size, size);
    for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 0; }
    ctx.putImageData(d, 0, 0);
    return c;
  }

  async function renderPNG(size) {
    const c = await renderCanvas(size);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  }

  // ---------- aperçu ----------
  async function updatePreview() {
    let c36, c18;
    try { [c36, c18] = await Promise.all([renderCanvas(36), renderCanvas(18)]); } catch (e) { return; }
    const url = c36.toDataURL('image/png');
    document.querySelectorAll('.mb-glyph').forEach((el) => {
      el.style.webkitMaskImage = el.style.maskImage = `url(${url})`;
    });
    for (const [id, c] of [['mbZoom18', c18], ['mbZoom36', c36]]) {
      const z = $(id); const zx = z.getContext('2d');
      zx.clearRect(0, 0, z.width, z.height);
      zx.imageSmoothingEnabled = false;
      zx.drawImage(c, 0, 0, z.width, z.height);
    }
    st.onChange();
  }
  function changed() { clearTimeout(st.timer); st.timer = setTimeout(updatePreview, 30); }

  // ---------- bibliothèque ----------
  async function loadLibrary() {
    if (st.lib) return st.lib;
    $('mbGrid').innerHTML = '<p class="small">Chargement de 7 000 icônes…</p>';
    const r = await fetch('icons/icons.json');
    st.lib = await r.json();
    st.lib.icons.forEach((ic) => { ic.push((ic[1].replace(/-/g, ' ') + ' ' + ic[3]).toLowerCase().split(/[\s\-_]+/).filter(Boolean)); });
    const chips = $('mbCats');
    chips.innerHTML = '';
    const mk = (label, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.dataset.cat = i;
      b.className = 'chip' + (i === st.cat ? ' on' : '');
      b.onclick = () => { st.cat = i; st.shown = 180; chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', +c.dataset.cat === i)); renderGrid(); };
      chips.appendChild(b);
    };
    mk('Toutes', -1);
    st.lib.cats.forEach(([, label], i) => mk(label, i));
    renderGrid();
    return st.lib;
  }

  function search() {
    const q = st.query.trim().toLowerCase();
    let list = st.lib.icons;
    if (st.cat >= 0) list = list.filter((ic) => ic[2] === st.cat);
    if (!q) return list;
    const words = q.split(/\s+/);
    const scored = [];
    for (const ic of list) {
      if (!words.every((w) => ic[5].some((t) => t.startsWith(w)))) continue;
      const name = ic[1];
      let s = 0;
      if (name === q) s = 100;
      else if (name.split('-').includes(q)) s = 60;
      else if (name.startsWith(q)) s = 40;
      else if (name.includes(q)) s = 20;
      else if (ic[3].split(' ').includes(q)) s = 10;
      scored.push([s - name.length * 0.01, ic]);
    }
    return scored.sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  }

  function renderGrid() {
    const res = search();
    const grid = $('mbGrid');
    grid.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const ic of res.slice(0, st.shown)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ic' + (st.libIcon === ic ? ' on' : '');
      b.title = `${ic[1]} (${ic[0] ? 'Tabler' : 'Lucide'})`;
      b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ic[4]}</svg>`;
      b.onclick = () => {
        st.libIcon = ic;
        grid.querySelectorAll('.ic.on').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        $('mbPicked').textContent = `${ic[1]} · ${ic[0] ? 'Tabler' : 'Lucide'}`;
        if (st.source !== 'library') setSource('library');
        changed();
      };
      frag.appendChild(b);
    }
    grid.appendChild(frag);
    $('mbCount').textContent = res.length ? `${res.length} icône${res.length > 1 ? 's' : ''}` : 'Aucune icône. Essaie un autre mot anglais.';
    $('mbMore').hidden = res.length <= st.shown;
  }

  // ---------- onglets ----------
  function setSource(s) {
    st.source = s;
    document.querySelectorAll('.mb-tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === s));
    document.querySelectorAll('.mb-pane').forEach((p) => { p.hidden = p.dataset.pane !== s; });
    if (s === 'library') loadLibrary();
    changed();
  }

  function syncBuilderUI() {
    const b = st.b;
    document.querySelectorAll('#mbShapes button').forEach((x) => x.classList.toggle('on', x.dataset.shape === b.shape));
    document.querySelectorAll('[data-fill]').forEach((x) => x.classList.toggle('on', (x.dataset.fill === 'plein') === b.fill));
    document.querySelectorAll('[data-content]').forEach((x) => x.classList.toggle('on', x.dataset.content === b.content));
    document.querySelectorAll('[data-place]').forEach((x) => x.classList.toggle('on', (x.dataset.place === 'evide') === b.fill));
    document.querySelectorAll('[data-badge]').forEach((x) => x.classList.toggle('on', x.dataset.badge === b.badge));
    $('mbLetters').disabled = b.content !== 'letters';
    $('mbSymbolHint').hidden = b.content !== 'symbol';
    $('mbSymbolHint').textContent = st.libIcon ? `Symbole : ${st.libIcon[1]} (change-le dans l'onglet Bibliothèque)` : "Choisis d'abord un symbole dans l'onglet Bibliothèque.";
    document.querySelectorAll('[data-place]').forEach((x) => { x.disabled = b.shape === 'none' || b.content === 'none'; });
    document.querySelectorAll('[data-fill]').forEach((x) => { x.disabled = b.shape === 'none'; });
    if (!b.lettersTouched) $('mbLetters').value = initials();
  }

  function init(opts) {
    st.appName = opts.appName;
    st.onChange = opts.onChange || (() => {});
    // formes
    const shapes = $('mbShapes');
    for (const k of Object.keys(SHAPES)) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.dataset.shape = k; btn.title = SHAPE_LABELS[k];
      btn.innerHTML = k === 'none' ? '<span>Aucune</span>'
        : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${SHAPES[k]}</svg>`;
      btn.onclick = () => { st.b.shape = k; syncBuilderUI(); changed(); };
      shapes.appendChild(btn);
    }
    document.querySelectorAll('[data-fill]').forEach((x) => x.onclick = () => { st.b.fill = x.dataset.fill === 'plein'; syncBuilderUI(); changed(); });
    document.querySelectorAll('[data-place]').forEach((x) => x.onclick = () => { st.b.fill = x.dataset.place === 'evide'; syncBuilderUI(); changed(); });
    document.querySelectorAll('[data-content]').forEach((x) => x.onclick = () => { st.b.content = x.dataset.content; syncBuilderUI(); changed(); });
    document.querySelectorAll('[data-badge]').forEach((x) => x.onclick = () => { st.b.badge = x.dataset.badge; syncBuilderUI(); changed(); });
    $('mbLetters').addEventListener('input', (e) => { st.b.letters = e.target.value; st.b.lettersTouched = true; changed(); });
    // trait
    $('mbStroke').addEventListener('input', (e) => { st.stroke = +e.target.value; $('mbStrokeVal').textContent = st.stroke.toFixed(2).replace(/\.?0+$/, ''); changed(); });
    // onglets
    document.querySelectorAll('.mb-tab').forEach((t) => t.onclick = () => {
      if (t.dataset.tab === 'builder' && st.b.content === 'symbol' && !st.libIcon) st.b.content = 'letters';
      setSource(t.dataset.tab); syncBuilderUI();
    });
    // recherche
    let qt = 0;
    $('mbSearch').addEventListener('input', (e) => {
      clearTimeout(qt);
      qt = setTimeout(async () => { st.query = e.target.value; st.shown = 180; await loadLibrary(); renderGrid(); }, 120);
    });
    $('mbMore').onclick = () => { st.shown += 240; renderGrid(); };
    // bouton « utiliser ce symbole dans le constructeur »
    $('mbUseInBuilder').onclick = () => {
      if (!st.libIcon) return;
      st.b.content = 'symbol';
      if (st.b.shape === 'none') st.b.shape = 'circle';
      setSource('builder'); syncBuilderUI();
    };
    // import
    $('mbFile').addEventListener('change', (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      const img = new Image();
      img.onload = () => { st.imp.img = img; st.imp.name = f.name; $('mbImpName').textContent = f.name; $('mbImpCtl').hidden = false; setSource('import'); };
      img.onerror = () => alert('Image illisible : utilise un PNG ou un SVG.');
      img.src = URL.createObjectURL(f);
    });
    $('mbSens').addEventListener('input', (e) => { st.imp.sens = +e.target.value; changed(); });
    $('mbInvert').addEventListener('change', (e) => { st.imp.invert = e.target.checked; changed(); });
    syncBuilderUI();
    setSource('builder');
  }

  function appNameChanged() { syncBuilderUI(); changed(); }
  function ready() { return st.source !== 'import' || !!st.imp.img; }

  global.MBIcon = { init, renderPNG, renderCanvas, appNameChanged, ready, _state: st, loadLibrary, search: (q) => { st.query = q; return st.lib ? search() : []; } };
})(window);
