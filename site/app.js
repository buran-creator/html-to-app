/* HTML to App — interface (dépôt, formulaire, icône, téléchargement). */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);

  const SITE = location.origin;

  const state = {
    files: [],        // [{ path, size, read: () => Promise<Uint8Array> }]
    html: [],         // chemins des pages HTML
    sourceLabel: '',
    iconImage: null,  // HTMLImageElement choisi par l'utilisateur
    bundleIdTouched: false,
    nameTouched: false,
    launcher: null,
  };

  // ---------- lecture de ce qui est déposé ----------
  const IGNORE = /(^|\/)(__MACOSX|\.git|\.svn|\.idea|\.vscode)(\/|$)|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$|(^|\/)Icon\r$/;

  function fromFile(file, path) {
    return { path, size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()) };
  }

  async function readEntry(entry, prefix, out) {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push(fromFile(file, prefix + entry.name));
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const e of batch) await readEntry(e, prefix + entry.name + '/', out);
      } while (batch.length);
    }
  }

  async function expandZip(file) {
    const zip = await JSZip.loadAsync(file);
    const out = [];
    zip.forEach((path, entry) => {
      if (entry.dir) return;
      out.push({ path, size: entry._data && entry._data.uncompressedSize || 0, read: () => entry.async('uint8array') });
    });
    return out;
  }

  function stripCommonRoot(list) {
    if (!list.length) return { list, root: '' };
    const first = list[0].path.split('/');
    if (first.length < 2) return { list, root: '' };
    const root = first[0] + '/';
    if (!list.every((f) => f.path.startsWith(root))) return { list, root: '' };
    return { list: list.map((f) => ({ ...f, path: f.path.slice(root.length) })), root: first[0] };
  }

  async function ingest(rawList, label) {
    let list = rawList.filter((f) => !IGNORE.test(f.path));
    // Un seul .zip déposé : on l'ouvre
    if (list.length === 1 && /\.zip$/i.test(list[0].path)) {
      const blob = new Blob([await list[0].read()]);
      label = list[0].path.split('/').pop();
      list = (await expandZip(blob)).filter((f) => !IGNORE.test(f.path));
    }
    let root;
    ({ list, root } = stripCommonRoot(list));
    // Plusieurs niveaux de dossier unique (ex. zip/projet/site/…)
    while (root && list.length && list.every((f) => f.path.includes('/')) ) {
      const again = stripCommonRoot(list);
      if (!again.root) break;
      list = again.list; root = again.root;
    }
    const html = list.map((f) => f.path).filter((p) => /\.html?$/i.test(p));
    if (!html.length) {
      showError('Aucun fichier .html trouvé. Dépose une page HTML, ou un dossier / .zip qui en contient une.');
      return;
    }
    html.sort((a, b) => depth(a) - depth(b) || score(b) - score(a) || a.localeCompare(b));
    state.files = list;
    state.html = html;
    state.sourceLabel = root || label || html[0];
    await showLoaded();
  }

  const depth = (p) => p.split('/').length;
  const score = (p) => (/(^|\/)index\.html?$/i.test(p) ? 2 : 0);

  function showError(msg) {
    $('loaded').hidden = false;
    $('drop').hidden = true;
    $('loadedTitle').textContent = 'Oups';
    $('loadedInfo').textContent = '';
    $('entryBox').hidden = true;
    $('warnings').innerHTML = '';
    addWarning(msg);
    enableSteps(false);
  }

  function addWarning(text, cls) {
    const li = document.createElement('li');
    if (cls) li.className = cls;
    li.textContent = text;
    $('warnings').appendChild(li);
  }

  function fmtSize(n) {
    if (n < 1024) return n + ' o';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' Ko';
    return (n / 1024 / 1024).toFixed(1) + ' Mo';
  }

  async function showLoaded() {
    $('drop').hidden = true;
    $('loaded').hidden = false;
    $('warnings').innerHTML = '';
    const total = state.files.reduce((n, f) => n + (f.size || 0), 0);
    $('loadedTitle').textContent = state.sourceLabel;
    $('loadedInfo').textContent = `${state.files.length} fichier${state.files.length > 1 ? 's' : ''} · ${fmtSize(total)} · ${state.html.length} page${state.html.length > 1 ? 's' : ''} HTML`;

    const sel = $('entry');
    sel.innerHTML = '';
    for (const p of state.html) {
      const o = document.createElement('option');
      o.value = p; o.textContent = p;
      sel.appendChild(o);
    }
    $('entryBox').hidden = state.html.length < 2;
    if (total > 300 * 1024 * 1024) addWarning('Projet très lourd (plus de 300 Mo) : la création peut prendre du temps ou échouer selon la mémoire du navigateur.');
    await analyseEntry();
    enableSteps(true);
  }

  async function analyseEntry() {
    const entry = $('entry').value || state.html[0];
    const file = state.files.find((f) => f.path === entry);
    let text = '';
    try { text = new TextDecoder().decode(await file.read()); } catch (e) { /* ignore */ }
    // Nom proposé : <title> de la page, sinon nom du dossier / fichier
    if (!state.nameTouched) {
      const m = text.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
      let name = m ? decodeEntities(m[1]).trim() : '';
      if (!name || name.length > 40) name = state.sourceLabel.replace(/\.(zip|html?)$/i, '');
      name = name.replace(/[_]+/g, ' ').trim();
      $('appName').value = name.charAt(0).toUpperCase() + name.slice(1);
      onNameChange();
    }
    // Ressources chargées depuis Internet
    [...$('warnings').querySelectorAll('li.info')].forEach((li) => li.remove());
    const ext = new Set();
    const re = /<(?:script|link)[^>]+(?:src|href)\s*=\s*["'](https?:)?\/\/([^/"']+)/gi;
    let m;
    while ((m = re.exec(text))) ext.add(m[2]);
    const imp = /from\s+["']https?:\/\/([^/"']+)/gi;
    while ((m = imp.exec(text))) ext.add(m[1]);
    if (ext.size) {
      addWarning(`Cette page charge des fichiers depuis Internet (${[...ext].slice(0, 3).join(', ')}${ext.size > 3 ? '…' : ''}) : l'app aura besoin d'une connexion pour fonctionner.`, 'info');
    }
  }

  function decodeEntities(s) {
    const t = document.createElement('textarea');
    t.innerHTML = s;
    return t.value;
  }

  function enableSteps(on) {
    $('step2').setAttribute('aria-disabled', on ? 'false' : 'true');
    $('step3').setAttribute('aria-disabled', on ? 'false' : 'true');
    $('buildBtn').disabled = !on;
  }

  function reset() {
    state.files = []; state.html = []; state.nameTouched = false; state.bundleIdTouched = false;
    $('drop').hidden = false; $('loaded').hidden = true;
    $('buildStatus').textContent = ''; $('buildStatus').className = 'small';
    enableSteps(false);
  }

  // ---------- dépôt / sélection ----------
  const drop = $('drop');
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('dragOverlay').hidden = false; drop.classList.add('over'); });
  window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('dragOverlay').hidden = true; drop.classList.remove('over'); } });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0; $('dragOverlay').hidden = true; drop.classList.remove('over');
    const items = [...(e.dataTransfer.items || [])];
    const entries = items.map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    const out = [];
    try {
      if (entries.length) {
        for (const en of entries) await readEntry(en, '', out);
      } else {
        for (const f of e.dataTransfer.files) out.push(fromFile(f, f.name));
      }
      const label = entries.length === 1 ? entries[0].name : '';
      await ingest(out, label);
    } catch (err) {
      showError('Impossible de lire ces fichiers : ' + err.message);
    }
  });

  $('pickFiles').addEventListener('change', async (e) => {
    const out = [...e.target.files].map((f) => fromFile(f, f.name));
    e.target.value = '';
    try { await ingest(out, out.length === 1 ? out[0].path : ''); } catch (err) { showError(err.message); }
  });
  $('pickDir').addEventListener('change', async (e) => {
    const out = [...e.target.files].map((f) => fromFile(f, f.webkitRelativePath || f.name));
    e.target.value = '';
    try { await ingest(out, ''); } catch (err) { showError(err.message); }
  });
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('pickFiles').click(); } });
  $('resetBtn').addEventListener('click', reset);
  $('entry').addEventListener('change', analyseEntry);

  // ---------- formulaire ----------
  function onNameChange() {
    if (!state.bundleIdTouched) $('bundleId').value = HTA.suggestBundleId($('appName').value || 'app');
    drawPreview();
    const raw = $('appName').value;
    const clean = HTA.safeFileName(raw || 'Mon App');
    $('nameHint').textContent = raw && clean !== raw.trim() ? `Nom du fichier : « ${clean}.app » (caractères spéciaux retirés pour la commande d'installation)` : '';
    if (window.MBIcon) MBIcon.appNameChanged();
  }
  const isMenuBar = () => document.querySelector('input[name=mode]:checked').value === 'menubar';
  function onModeChange() {
    const mb = isMenuBar();
    $('mbBox').hidden = !mb;
    $('panelField').hidden = !mb;
    $('sizeLabel').textContent = mb ? 'Taille de la fenêtre « Ouvrir en grand »' : 'Taille de la fenêtre au premier lancement';
    $('appIconNote').textContent = mb ? '(Finder, Applications, À propos)' : '';
  }
  document.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', onModeChange));
  function shellQuote(s) { return /^[A-Za-z0-9._\-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`; }

  $('appName').addEventListener('input', () => { state.nameTouched = true; onNameChange(); });
  $('bundleId').addEventListener('input', () => { state.bundleIdTouched = true; });
  document.querySelectorAll('.presets button').forEach((b) => b.addEventListener('click', () => {
    const [w, h] = b.dataset.size.split('x');
    $('width').value = w; $('height').value = h;
  }));

  // ---------- icône ----------
  const PALETTES = [
    ['#5b8cff', '#2c55d8'], ['#ff8a5b', '#e0482b'], ['#41c98b', '#178a58'], ['#b07cff', '#6d3fd8'],
    ['#ffbf3c', '#e88a0c'], ['#38c3d9', '#14809a'], ['#ff6b9a', '#d02e63'], ['#5f6b7a', '#2d3540'],
  ];
  function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** Dessine l'icône dans un canvas carré de `size` px. */
  function renderIcon(size) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const shaped = $('iconShape').checked || !state.iconImage;
    const k = size / 1024;
    const img = state.iconImage;
    if (!shaped) {
      // Image telle quelle, contenue dans le carré
      const s = Math.min(size / img.naturalWidth, size / img.naturalHeight);
      const w = img.naturalWidth * s, h = img.naturalHeight * s;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      return c;
    }
    // Grille d'icône macOS : carré arrondi de 824 px dans 1024, ombre douce
    const x = 100 * k, y = 100 * k, w = 824 * k, r = 185 * k;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 24 * k;
    ctx.shadowOffsetY = 10 * k;
    roundRect(ctx, x, y, w, w, r);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(ctx, x, y, w, w, r);
    ctx.clip();
    if (img) {
      const s = Math.max(w / img.naturalWidth, w / img.naturalHeight);
      const iw = img.naturalWidth * s, ih = img.naturalHeight * s;
      ctx.drawImage(img, x + (w - iw) / 2, y + (w - ih) / 2, iw, ih);
    } else {
      const name = ($('appName').value || 'App').trim();
      const [c1, c2] = PALETTES[hash(name) % PALETTES.length];
      const g = ctx.createLinearGradient(0, y, 0, y + w);
      g.addColorStop(0, c1); g.addColorStop(1, c2);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, w);
      // reflet léger
      const g2 = ctx.createLinearGradient(0, y, 0, y + w * 0.55);
      g2.addColorStop(0, 'rgba(255,255,255,0.22)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(x, y, w, w * 0.55);
      const words = name.split(/\s+/).filter(Boolean);
      let initials = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || 'A').slice(0, 2);
      initials = [...initials].slice(0, 2).join('');
      initials = initials.charAt(0).toUpperCase() + initials.slice(1).toLowerCase();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${(initials.length > 1 ? 360 : 440) * k}px -apple-system, "SF Pro Rounded", "Helvetica Neue", Arial, sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,0.18)';
      ctx.shadowBlur = 12 * k;
      ctx.shadowOffsetY = 6 * k;
      ctx.fillText(initials, 512 * k, 530 * k);
    }
    ctx.restore();
    return c;
  }

  function drawPreview() {
    const pv = $('iconPreview');
    const ctx = pv.getContext('2d');
    ctx.clearRect(0, 0, pv.width, pv.height);
    ctx.drawImage(renderIcon(256), 0, 0);
  }

  async function makeIcnsBytes() {
    const big = renderIcon(1024);
    const pngs = {};
    for (const s of [16, 32, 64, 128, 256, 512, 1024]) {
      let src = big;
      if (s !== 1024) {
        // réduction par paliers pour une image nette
        src = document.createElement('canvas');
        src.width = src.height = s;
        const cx = src.getContext('2d');
        cx.imageSmoothingQuality = 'high';
        cx.drawImage(big, 0, 0, s, s);
      }
      const blob = await new Promise((res) => src.toBlob(res, 'image/png'));
      pngs[s] = new Uint8Array(await blob.arrayBuffer());
    }
    return HTA.makeIcns(pngs);
  }

  $('pickIcon').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const img = new Image();
    img.onload = () => { state.iconImage = img; $('iconReset').hidden = false; drawPreview(); };
    img.onerror = () => alert('Image illisible. Utilise un PNG ou un JPG.');
    img.src = URL.createObjectURL(f);
  });
  $('iconShape').addEventListener('change', drawPreview);
  $('iconReset').addEventListener('click', () => { state.iconImage = null; $('iconReset').hidden = true; drawPreview(); });

  // ---------- création ----------
  async function getLauncher() {
    if (!state.launcher) {
      const r = await fetch('launcher/HTMLApp', { cache: 'force-cache' });
      if (!r.ok) throw new Error('lanceur introuvable (' + r.status + ')');
      state.launcher = new Uint8Array(await r.arrayBuffer());
    }
    return state.launcher;
  }

  let lastZip = null;

  function randomId() {
    const a = new Uint8Array(24);
    crypto.getRandomValues(a);
    return [...a].map((x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
  }

  /** Commande Terminal : télécharger → (ancienne version à la Corbeille) → /Applications → sans quarantaine → ouvrir */
  function installCommand(url, appFile, exe) {
    // appFile et exe ne contiennent que des caractères sûrs (voir HTA.safeFileName / executableName)
    return `/bin/bash -c 'set -e; N="${appFile}"; E="${exe}"; A="/Applications/$N.app"; T="$(mktemp -d)"; ` +
      `echo "→ Téléchargement de $N…"; curl -fL --progress-bar "${url}" -o "$T/app.zip"; ` +
      `if [ -e "$A" ]; then echo "→ Ancienne version : fermeture et mise à la Corbeille"; killall -TERM "$E" 2>/dev/null || true; ` +
      `for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -xq "$E" || break; sleep 0.3; done; ` +
      `if command -v trash >/dev/null 2>&1; then trash "$A"; else mv "$A" "$HOME/.Trash/$N $(date +%Y%m%d-%H%M%S).app"; fi; fi; ` +
      `ditto -x -k "$T/app.zip" /Applications; xattr -dr com.apple.quarantine "$A" 2>/dev/null || true; rm -rf "$T"; ` +
      `open "$A"; echo "✓ $N est installée dans Applications."'`;
  }

  /** Commande de désinstallation : quitter → app (et éventuellement ses données) à la Corbeille */
  function uninstallCommand(appFile, exe, bundleId, withData) {
    const data = withData
      ? ` for P in "$HOME/Library/WebKit/$B" "$HOME/Library/Caches/$B" "$HOME/Library/HTTPStorages/$B" "$HOME/Library/Preferences/$B.plist" "$HOME/Library/Saved Application State/$B.savedState" "$HOME/Library/LaunchAgents/$B.plist"; do [ -e "$P" ] && corb "$P"; done;`
      : ` [ -e "$HOME/Library/LaunchAgents/$B.plist" ] && corb "$HOME/Library/LaunchAgents/$B.plist";`;
    return `/bin/bash -c 'N="${appFile}"; E="${exe}"; B="${bundleId}"; A="/Applications/$N.app"; ` +
      `corb() { if command -v trash >/dev/null 2>&1; then trash "$1"; else mv "$1" "$HOME/.Trash/$(basename "$1") $(date +%H%M%S)"; fi; }; ` +
      `killall -TERM "$E" 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -xq "$E" || break; sleep 0.3; done; ` +
      `if [ -e "$A" ]; then corb "$A" && echo "✓ $N est à la Corbeille."; else echo "$N n est pas dans Applications."; fi;` +
      data + ` true'`;
  }
  let lastUninstall = null;
  function refreshUninstall() {
    if (!lastUninstall) return;
    const [a, e, b] = lastUninstall;
    $('uninstallCmd').textContent = uninstallCommand(a, e, b, $('uninstallData').checked);
  }
  $('uninstallData').addEventListener('change', refreshUninstall);
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-copy]');
    if (!b) return;
    try { await navigator.clipboard.writeText($(b.dataset.copy).textContent); b.textContent = '✓ Copiée'; }
    catch { b.textContent = 'Sélectionne + ⌘C'; }
    setTimeout(() => { b.textContent = 'Copier'; }, 2500);
  });

  async function uploadZip(blob, onProgress) {
    if (!window.VercelBlob) throw new Error('module d\'envoi absent');
    if (blob.size > 50 * 1024 * 1024) throw new Error('l\'app fait plus de 50 Mo');
    const id = randomId();
    await VercelBlob.upload(`apps/${id}/app.zip`, blob, {
      access: 'private',
      handleUploadUrl: '/api/upload',
      contentType: 'application/zip',
      multipart: blob.size > 8 * 1024 * 1024,
      onUploadProgress: (e) => onProgress && onProgress(e.percentage),
    });
    return `${SITE}/i/${id}`;
  }

  $('buildBtn').addEventListener('click', async () => {
    const btn = $('buildBtn');
    const status = $('buildStatus');
    const name = ($('appName').value || '').trim();
    if (!name) { $('appName').focus(); status.textContent = 'Donne un nom à ton app.'; status.className = 'small err'; return; }
    const bundleId = ($('bundleId').value || '').trim();
    if (!/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(bundleId)) {
      $('bundleId').focus(); status.textContent = 'Identifiant invalide : lettres, chiffres, tirets, séparés par des points (ex. app.htmltoapp.monjeu).'; status.className = 'small err'; return;
    }
    const menuBar = isMenuBar();
    if (menuBar && !MBIcon.ready()) { status.textContent = "Choisis une image pour l'icône de la barre des menus (onglet Importer)."; status.className = 'small err'; return; }
    btn.disabled = true;
    status.className = 'small';
    $('installBox').hidden = true;
    try {
      status.textContent = 'Lecture des fichiers…';
      const files = [];
      for (const f of state.files) files.push({ path: f.path, data: await f.read() });
      status.textContent = 'Création des icônes…';
      const icns = await makeIcnsBytes();
      const extra = menuBar ? {
        menuBar: true,
        panelWidth: clamp(+$('panelWidth').value || 380, 240, 1600),
        panelHeight: clamp(+$('panelHeight').value || 560, 200, 1400),
        menuBarIcon1x: await MBIcon.renderPNG(18),
        menuBarIcon2x: await MBIcon.renderPNG(36),
      } : {};
      status.textContent = 'Assemblage de l\'application…';
      const { blob, fileName } = await HTA.buildAppZipBlob({
        JSZip, launcher: await getLauncher(), name, bundleId,
        entry: $('entry').value || state.html[0],
        width: clamp(+$('width').value || 1200, 320, 5000),
        height: clamp(+$('height').value || 800, 240, 4000),
        files, icns, ...extra,
        onProgress: (m) => { status.textContent = `Compression… ${Math.round(m.percent)} %`; },
      });
      lastZip = { blob, fileName };
      const appFile = HTA.safeFileName(name);
      lastUninstall = [appFile, HTA.executableName(name), bundleId];
      refreshUninstall();
      $('xattrCmd').textContent = `xattr -dr com.apple.quarantine "/Applications/${appFile}.app"`;
      status.textContent = 'Envoi de l\'app (pour la commande d\'installation)…';
      try {
        const url = await uploadZip(blob, (p) => { status.textContent = `Envoi… ${Math.round(p)} %`; });
        $('installCmd').textContent = installCommand(url, appFile, HTA.executableName(name));
        $('copyInstall').hidden = false;
        status.textContent = `✓ « ${appFile} » est prête (${fmtSize(blob.size)}). Le lien d'installation est valable 24 h.`;
        status.className = 'small ok';
      } catch (err) {
        console.error(err);
        $('installCmd').textContent = 'L\'envoi a échoué (' + err.message + '). Télécharge le .zip ci-dessous à la place.';
        $('copyInstall').hidden = true;
        $('zipHelp').hidden = false; $('zipHelp').open = true;
        status.textContent = '⚠️ App créée, mais l\'envoi pour la commande Terminal a échoué.';
        status.className = 'small err';
      }
      $('installBox').hidden = false;
      $('installBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      console.error(err);
      status.textContent = 'Erreur : ' + err.message;
      status.className = 'small err';
    } finally {
      btn.disabled = false;
    }
  });

  $('copyInstall').addEventListener('click', async () => {
    const b = $('copyInstall');
    try {
      await navigator.clipboard.writeText($('installCmd').textContent);
      b.textContent = '✓ Copiée ! Colle-la dans le Terminal'; b.classList.add('done');
    } catch {
      const r = document.createRange(); r.selectNodeContents($('installCmd'));
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      b.textContent = 'Sélectionnée : fais ⌘C';
    }
    setTimeout(() => { b.textContent = 'Copier la commande'; b.classList.remove('done'); }, 3500);
  });

  $('zipLink').addEventListener('click', (e) => {
    e.preventDefault();
    if (!lastZip) return;
    const url = URL.createObjectURL(lastZip.blob);
    const a = document.createElement('a');
    a.href = url; a.download = lastZip.fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('zipHelp').hidden = false; $('zipHelp').open = true;
  });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- init ----------
  MBIcon.init({ appName: () => $('appName').value || 'App' });
  onModeChange();
  onNameChange();
  drawPreview();
})();
