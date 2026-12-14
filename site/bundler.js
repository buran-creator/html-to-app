/* HTML to App — assemblage d'un bundle .app dans le navigateur.
 *
 * Ce que fait buildAppZip() :
 *  1. Info.plist généré (nom, identifiant, page d'accueil, taille de fenêtre).
 *  2. Fichiers de l'utilisateur dans Contents/Resources/app/, icône AppIcon.icns.
 *  3. _CodeSignature/CodeResources : empreintes SHA-1 / SHA-256 de chaque ressource.
 *  4. Le lanceur (déjà signé ad-hoc sur un Mac) : on remplace dans sa signature
 *     les empreintes de Info.plist et de CodeResources. Une signature ad-hoc n'a
 *     pas de certificat : il suffit que les empreintes correspondent pour que
 *     « codesign --verify --deep --strict » la considère valide.
 *  5. Zip avec permissions Unix (0755 pour le binaire, sinon l'app ne démarre pas).
 *
 * Fonctionne dans le navigateur et dans Node ≥ 18 (pour les tests).
 */
(function (global) {
  'use strict';

  const enc = new TextEncoder();

  // ---------- utilitaires ----------
  const xmlEscape = (s) => String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  async function digest(algo, bytes) {
    return new Uint8Array(await global.crypto.subtle.digest(algo, bytes));
  }

  function b64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return global.btoa(s);
  }

  function slug(s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app';
  }

  // Nom de l'exécutable : ASCII, 15 caractères max (killall/pgrep ne voient que 15-16 caractères)
  function executableName(appName) {
    const n = String(appName).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '').slice(0, 15);
    return n || 'HTMLApp';
  }

  // Nom du .app : lettres (accents compris), chiffres, espace, - _ . ( ) +
  // Rien qui puisse casser la commande Terminal (pas de ' " $ ` \ ! / : etc.).
  function safeFileName(appName) {
    const n = String(appName).normalize('NFC')
      .replace(/[^\p{L}\p{N} ._()+-]/gu, '')
      .replace(/\s+/g, ' ').replace(/^[.\s-]+/, '').trim().slice(0, 40);
    return n || 'Mon App';
  }

  function suggestBundleId(appName) {
    return 'app.htmltoapp.' + slug(appName).replace(/-/g, '');
  }

  // ---------- Info.plist ----------
  function plistValue(v) {
    if (typeof v === 'boolean') return v ? '<true/>' : '<false/>';
    if (typeof v === 'number') return Number.isInteger(v) ? `<integer>${v}</integer>` : `<real>${v}</real>`;
    return `<string>${xmlEscape(v)}</string>`;
  }

  function makeInfoPlist(o) {
    const d = {
      CFBundleDevelopmentRegion: 'fr',
      CFBundleDisplayName: o.name,
      CFBundleExecutable: o.executable,
      CFBundleIconFile: 'AppIcon',
      CFBundleIdentifier: o.bundleId,
      CFBundleInfoDictionaryVersion: '6.0',
      CFBundleName: o.name,
      CFBundlePackageType: 'APPL',
      CFBundleShortVersionString: o.version || '1.0',
      CFBundleVersion: '1',
      HTAEntry: o.entry,
      HTAHeight: Math.round(o.height),
      HTAMode: o.menuBar ? 'menubar' : 'window',
      HTAPanelHeight: Math.round(o.panelHeight || 560),
      HTAPanelWidth: Math.round(o.panelWidth || 380),
      HTAWidth: Math.round(o.width),
      LSApplicationCategoryType: 'public.app-category.utilities',
      LSMinimumSystemVersion: '11.0',
      NSCameraUsageDescription: `${o.name} souhaite utiliser la caméra.`,
      NSHighResolutionCapable: true,
      NSHumanReadableCopyright: 'Créé avec HTML to App',
      NSMicrophoneUsageDescription: `${o.name} souhaite utiliser le micro.`,
      NSPrincipalClass: 'NSApplication',
      NSSupportsAutomaticGraphicsSwitching: true,
    };
    if (o.menuBar) d.LSUIElement = true; // pas d'icône dans le Dock
    const body = Object.keys(d).sort()
      .map((k) => `\t<key>${k}</key>\n\t${plistValue(d[k])}`).join('\n');
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
      '<plist version="1.0">\n<dict>\n' + body + '\n</dict>\n</plist>\n';
  }

  // ---------- _CodeSignature/CodeResources ----------
  // Règles identiques à celles qu'écrit codesign pour un bundle d'app.
  const RULES = `	<key>rules</key>
	<dict>
		<key>^Resources/</key>
		<true/>
		<key>^Resources/.*\\.lproj/</key>
		<dict>
			<key>optional</key>
			<true/>
			<key>weight</key>
			<real>1000</real>
		</dict>
		<key>^Resources/.*\\.lproj/locversion.plist$</key>
		<dict>
			<key>omit</key>
			<true/>
			<key>weight</key>
			<real>1100</real>
		</dict>
		<key>^Resources/Base\\.lproj/</key>
		<dict>
			<key>weight</key>
			<real>1010</real>
		</dict>
		<key>^version.plist$</key>
		<true/>
	</dict>
	<key>rules2</key>
	<dict>
		<key>.*\\.dSYM($|/)</key>
		<dict>
			<key>weight</key>
			<real>11</real>
		</dict>
		<key>^(.*/)?\\.DS_Store$</key>
		<dict>
			<key>omit</key>
			<true/>
			<key>weight</key>
			<real>2000</real>
		</dict>
		<key>^(Frameworks|SharedFrameworks|PlugIns|Plug-ins|XPCServices|Helpers|MacOS|Library/(Automator|Spotlight|LoginItems))/</key>
		<dict>
			<key>nested</key>
			<true/>
			<key>weight</key>
			<real>10</real>
		</dict>
		<key>^.*</key>
		<true/>
		<key>^Info\\.plist$</key>
		<dict>
			<key>omit</key>
			<true/>
			<key>weight</key>
			<real>20</real>
		</dict>
		<key>^PkgInfo$</key>
		<dict>
			<key>omit</key>
			<true/>
			<key>weight</key>
			<real>20</real>
		</dict>
		<key>^Resources/</key>
		<dict>
			<key>weight</key>
			<real>20</real>
		</dict>
		<key>^Resources/.*\\.lproj/</key>
		<dict>
			<key>optional</key>
			<true/>
			<key>weight</key>
			<real>1000</real>
		</dict>
		<key>^Resources/.*\\.lproj/locversion.plist$</key>
		<dict>
			<key>omit</key>
			<true/>
			<key>weight</key>
			<real>1100</real>
		</dict>
		<key>^Resources/Base\\.lproj/</key>
		<dict>
			<key>weight</key>
			<real>1010</real>
		</dict>
		<key>^[^/]+$</key>
		<dict>
			<key>nested</key>
			<true/>
			<key>weight</key>
			<real>10</real>
		</dict>
		<key>^embedded\\.provisionprofile$</key>
		<dict>
			<key>weight</key>
			<real>20</real>
		</dict>
		<key>^version\\.plist$</key>
		<dict>
			<key>weight</key>
			<real>20</real>
		</dict>
	</dict>`;

  /** resources : [{ path: 'Resources/app/index.html', data: Uint8Array }] (chemins relatifs à Contents/) */
  async function makeCodeResources(resources) {
    const sorted = [...resources].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    let files = '', files2 = '';
    for (const r of sorted) {
      const lproj = /^Resources\/.*\.lproj\//.test(r.path);
      if (lproj && /locversion\.plist$/.test(r.path)) continue;
      const sha1 = b64(await digest('SHA-1', r.data));
      const sha256 = b64(await digest('SHA-256', r.data));
      const k = `\t\t<key>${xmlEscape(r.path)}</key>\n`;
      files += lproj
        ? k + `\t\t<dict>\n\t\t\t<key>hash</key>\n\t\t\t<data>\n\t\t\t${sha1}\n\t\t\t</data>\n\t\t\t<key>optional</key>\n\t\t\t<true/>\n\t\t</dict>\n`
        : k + `\t\t<data>\n\t\t${sha1}\n\t\t</data>\n`;
      files2 += k + `\t\t<dict>\n\t\t\t<key>hash2</key>\n\t\t\t<data>\n\t\t\t${sha256}\n\t\t\t</data>\n` +
        (lproj ? '\t\t\t<key>optional</key>\n\t\t\t<true/>\n' : '') + '\t\t</dict>\n';
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
      '<plist version="1.0">\n<dict>\n' +
      '\t<key>files</key>\n\t<dict>\n' + files + '\t</dict>\n' +
      '\t<key>files2</key>\n\t<dict>\n' + files2 + '\t</dict>\n' +
      RULES + '\n</dict>\n</plist>\n';
  }

  // ---------- signature ad-hoc : mise à jour des emplacements spéciaux ----------
  const CSMAGIC_EMBEDDED_SIGNATURE = 0xfade0cc0;
  const CSMAGIC_CODEDIRECTORY = 0xfade0c02;
  const LC_CODE_SIGNATURE = 0x1d;

  /**
   * bin : Uint8Array (copie du lanceur, modifiée sur place)
   * special : { 1: {sha1, sha256}, 3: {sha1, sha256} }  (1 = Info.plist, 3 = CodeResources)
   * Retourne le nombre de CodeDirectory mis à jour.
   */
  function patchSignature(bin, special) {
    const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const slices = [];
    const magicBE = dv.getUint32(0, false);
    if (magicBE === 0xcafebabe) {
      const n = dv.getUint32(4, false);
      for (let i = 0; i < n; i++) slices.push(dv.getUint32(8 + i * 20 + 8, false));
    } else {
      slices.push(0);
    }
    let patched = 0;
    for (const base of slices) {
      if (dv.getUint32(base, true) !== 0xfeedfacf) throw new Error('Lanceur : Mach-O 64 bits attendu');
      const ncmds = dv.getUint32(base + 16, true);
      let p = base + 32;
      let sigOff = -1;
      for (let i = 0; i < ncmds; i++) {
        const cmd = dv.getUint32(p, true), size = dv.getUint32(p + 4, true);
        if (cmd === LC_CODE_SIGNATURE) sigOff = base + dv.getUint32(p + 8, true);
        p += size;
      }
      if (sigOff < 0) throw new Error('Lanceur non signé');
      if (dv.getUint32(sigOff, false) !== CSMAGIC_EMBEDDED_SIGNATURE) throw new Error('Signature illisible');
      const count = dv.getUint32(sigOff + 8, false);
      for (let i = 0; i < count; i++) {
        const type = dv.getUint32(sigOff + 12 + i * 8, false);
        const off = dv.getUint32(sigOff + 12 + i * 8 + 4, false);
        if (!(type === 0 || (type >= 0x1000 && type < 0x1005))) continue;
        const cd = sigOff + off;
        if (dv.getUint32(cd, false) !== CSMAGIC_CODEDIRECTORY) continue;
        const hashOffset = dv.getUint32(cd + 16, false);
        const nSpecial = dv.getUint32(cd + 24, false);
        const hashSize = dv.getUint8(cd + 36);
        const hashType = dv.getUint8(cd + 37);
        for (const slot of Object.keys(special).map(Number)) {
          if (slot > nSpecial) throw new Error('Signature du lanceur sans emplacement ' + slot);
          const h = hashType === 1 ? special[slot].sha1 : special[slot].sha256; // 2 = SHA-256, 3 = SHA-256 tronqué
          bin.set(h.subarray(0, hashSize), cd + hashOffset - slot * hashSize);
        }
        patched++;
      }
    }
    if (!patched) throw new Error('Aucun CodeDirectory trouvé');
    return patched;
  }

  // ---------- ICNS ----------
  // pngs : { 16: Uint8Array, 32: ..., 64, 128, 256, 512, 1024 }
  function makeIcns(pngs) {
    const entries = [
      ['icp4', 16], ['icp5', 32], ['ic07', 128], ['ic08', 256], ['ic09', 512],
      ['ic10', 1024], ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512],
    ].filter(([, s]) => pngs[s]);
    const total = 8 + entries.reduce((n, [, s]) => n + 8 + pngs[s].length, 0);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    out.set(enc.encode('icns'), 0);
    dv.setUint32(4, total, false);
    let p = 8;
    for (const [type, s] of entries) {
      out.set(enc.encode(type), p);
      dv.setUint32(p + 4, 8 + pngs[s].length, false);
      out.set(pngs[s], p + 8);
      p += 8 + pngs[s].length;
    }
    return out;
  }

  // ---------- assemblage ----------
  /**
   * opts = {
   *   JSZip, launcher: Uint8Array, name, bundleId, entry, width, height,
   *   files: [{ path: 'index.html', data: Uint8Array }],  // relatifs à la racine du site
   *   icns: Uint8Array,
   * }
   * Retourne { zip (objet JSZip), appDir, fileName }
   */
  async function buildApp(opts) {
    const { JSZip } = opts;
    const name = String(opts.name).trim() || 'Mon App';
    const appDir = safeFileName(name) + '.app';
    const executable = executableName(name);
    const C = appDir + '/Contents/';

    const infoPlist = enc.encode(makeInfoPlist({
      name, executable, bundleId: opts.bundleId || suggestBundleId(name),
      entry: opts.entry, width: opts.width || 1200, height: opts.height || 800,
      menuBar: !!opts.menuBar, panelWidth: opts.panelWidth, panelHeight: opts.panelHeight,
    }));

    const resources = [{ path: 'Resources/AppIcon.icns', data: opts.icns }];
    if (opts.menuBar) {
      // Image modèle de la barre des menus : 18 px et 36 px (Retina), noir sur transparent
      resources.push({ path: 'Resources/MenuBarIcon.png', data: opts.menuBarIcon1x });
      resources.push({ path: 'Resources/MenuBarIcon@2x.png', data: opts.menuBarIcon2x });
    }
    for (const f of opts.files) {
      const clean = f.path.replace(/^\/+/, '');
      if (!clean || /(^|\/)\.DS_Store$/.test(clean) || /[\u0000-\u001f]/.test(clean)) continue;
      resources.push({ path: 'Resources/app/' + clean, data: f.data });
    }
    const codeResources = enc.encode(await makeCodeResources(resources));

    const bin = new Uint8Array(opts.launcher); // copie
    patchSignature(bin, {
      1: { sha1: await digest('SHA-1', infoPlist), sha256: await digest('SHA-256', infoPlist) },
      3: { sha1: await digest('SHA-1', codeResources), sha256: await digest('SHA-256', codeResources) },
    });

    const zip = new JSZip();
    const date = new Date();
    const DIR = 0o40755, FILE = 0o100644, EXEC = 0o100755;
    const dirs = new Set();
    const addDirs = (path) => {
      const parts = path.split('/'); parts.pop();
      for (let i = 1; i <= parts.length; i++) {
        const d = parts.slice(0, i).join('/') + '/';
        if (!dirs.has(d)) { dirs.add(d); zip.file(d, null, { dir: true, unixPermissions: DIR, date }); }
      }
    };
    const add = (path, data, mode) => { addDirs(path); zip.file(path, data, { unixPermissions: mode, date, binary: true }); };

    add(C + 'Info.plist', infoPlist, FILE);
    add(C + 'MacOS/' + executable, bin, EXEC);
    add(C + '_CodeSignature/CodeResources', codeResources, FILE);
    for (const r of resources) add(C + r.path, r.data, FILE);

    return { zip, appDir, fileName: safeFileName(name) + '.zip', executable };
  }

  async function buildAppZipBlob(opts) {
    const { zip, fileName } = await buildApp(opts);
    const blob = await zip.generateAsync({
      type: opts.outputType || 'blob', platform: 'UNIX',
      compression: 'DEFLATE', compressionOptions: { level: 6 },
    }, opts.onProgress);
    return { blob, fileName };
  }

  global.HTA = {
    buildApp, buildAppZipBlob, makeInfoPlist, makeCodeResources, patchSignature, makeIcns,
    suggestBundleId, safeFileName, executableName, slug,
  };
})(typeof window !== 'undefined' ? window : globalThis);
