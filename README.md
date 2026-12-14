# HTML to App

Site : **https://html-en-app.vercel.app** (aussi **https://html-app-mac.vercel.app**) — dépose un fichier HTML, un dossier ou un `.zip`, et installe une vraie application macOS, en **fenêtre** (Dock, menus) ou dans la **barre des menus** (panneau, épinglable, raccourci global, lancement au démarrage).

## Comment ça marche

- **Lanceur Swift générique** (`launcher/`), compilé **une seule fois** : AppKit + WKWebView, binaire universel arm64 + x86_64, macOS 11+, signé ad hoc. Il lit sa configuration dans `Info.plist` (`HTAWidth`, `HTAMode`…) et sert `Contents/Resources/app/` via `app://local/`.
- **Le site** (`site/`, HTML/CSS/JS sans framework) assemble le `.app` dans le navigateur avec JSZip : Info.plist, icône `.icns`, icône de barre des menus (18 + 36 px), `_CodeSignature/CodeResources`, et corrige la signature ad hoc du binaire (hashes de l'Info.plist et de CodeResources) pour que `codesign --verify --deep --strict` passe.
- **Installation** : l'app terminée est envoyée sur Vercel Blob (privé, ID aléatoire, 50 Mo max, effacée après 24 h). Le site donne une commande Terminal : `curl` → ancienne version à la Corbeille → `ditto` dans `/Applications` → `xattr -dr com.apple.quarantine` → `open`.

## Recompiler le lanceur

Outils en ligne de commande Xcode suffisent (`xcode-select --install`), pas besoin de Xcode :

```bash
./launcher/build.sh
```

Le binaire signé est copié dans `site/launcher/HTMLApp`.

## Reconstruire la bibliothèque d'icônes

```bash
python3 scripts/build-icons.py <lucide-static/package> <lucide/icons> <@tabler/icons/package>
```

Produit `site/icons/icons.json` (Lucide ISC + Tabler MIT, sans les logos de marques).

## Structure

```text
launcher/   main.swift, menubar.swift, build.sh
site/       index.html, style.css, app.js, bundler.js, menubar-icon.js, icons/, vendor/
api/        upload.js (jeton d'envoi Blob), d.js (téléchargement /i/<id>), cleanup.js (cron quotidien)
tests/      pages de test (simple, stockage, cube 3D)
```

## Limites

- Apps non notarisées : la commande Terminal retire l'étiquette de quarantaine ; le `.zip` téléchargé par le navigateur demande une manipulation (expliquée sur le site).
- Testé sur macOS 27.2 (Apple Silicon) seulement. La partie x86_64 et macOS 11 sont compilées mais pas testées.

Fait par Quentin ERDT.
