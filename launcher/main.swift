// HTML to App — lanceur générique
// Un seul binaire pour toutes les apps : il lit sa configuration dans Info.plist
// (clés HTAEntry, HTAWidth, HTAHeight) et affiche les fichiers rangés dans
// Contents/Resources/app/, servis par un WKURLSchemeHandler à l'adresse app://local/.
//
// Compilation : voir build.sh (swiftc, sans Xcode).

import AppKit
import WebKit
import UniformTypeIdentifiers

let kScheme = "app"
let kHost = "local"

// MARK: - Configuration lue dans Info.plist

struct AppConfig {
    let name: String
    let entry: String
    let width: CGFloat
    let height: CGFloat
    let root: URL
    let menuBar: Bool          // HTAMode = "menubar"
    let panelWidth: CGFloat    // HTAPanelWidth
    let panelHeight: CGFloat   // HTAPanelHeight

    static func load() -> AppConfig {
        let info = Bundle.main.infoDictionary ?? [:]
        let name = (info["CFBundleDisplayName"] as? String)
            ?? (info["CFBundleName"] as? String)
            ?? ProcessInfo.processInfo.processName
        let entry = (info["HTAEntry"] as? String) ?? "index.html"
        func num(_ key: String, _ def: CGFloat) -> CGFloat {
            if let n = info[key] as? NSNumber { return CGFloat(truncating: n) }
            if let s = info[key] as? String, let d = Double(s) { return CGFloat(d) }
            return def
        }
        let root = (Bundle.main.resourceURL ?? Bundle.main.bundleURL)
            .appendingPathComponent("app", isDirectory: true)
        return AppConfig(name: name, entry: entry,
                         width: max(320, num("HTAWidth", 1200)),
                         height: max(240, num("HTAHeight", 800)),
                         root: root.standardizedFileURL,
                         menuBar: (info["HTAMode"] as? String) == "menubar",
                         panelWidth: max(240, num("HTAPanelWidth", 380)),
                         panelHeight: max(200, num("HTAPanelHeight", 560)))
    }
}

// MARK: - Service des fichiers : app://local/chemin

final class LocalSchemeHandler: NSObject, WKURLSchemeHandler {
    let root: URL
    private var stopped = Set<ObjectIdentifier>()
    init(root: URL) { self.root = root }

    static let mimeTable: [String: String] = [
        "html": "text/html", "htm": "text/html", "css": "text/css",
        "js": "text/javascript", "mjs": "text/javascript", "cjs": "text/javascript",
        "json": "application/json", "map": "application/json", "txt": "text/plain",
        "xml": "application/xml", "svg": "image/svg+xml", "png": "image/png",
        "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp",
        "avif": "image/avif", "ico": "image/x-icon", "bmp": "image/bmp",
        "wasm": "application/wasm", "mp3": "audio/mpeg", "wav": "audio/wav",
        "ogg": "audio/ogg", "oga": "audio/ogg", "m4a": "audio/mp4", "aac": "audio/aac",
        "flac": "audio/flac", "mp4": "video/mp4", "m4v": "video/mp4", "webm": "video/webm",
        "mov": "video/quicktime", "woff": "font/woff", "woff2": "font/woff2",
        "ttf": "font/ttf", "otf": "font/otf", "glb": "model/gltf-binary",
        "gltf": "model/gltf+json", "pdf": "application/pdf", "csv": "text/csv",
        "md": "text/markdown", "obj": "text/plain", "stl": "model/stl",
    ]

    static func mimeType(for url: URL) -> String {
        let ext = url.pathExtension.lowercased()
        if let m = mimeTable[ext] { return m }
        if let t = UTType(filenameExtension: ext), let m = t.preferredMIMEType { return m }
        return "application/octet-stream"
    }

    func fileURL(for requestURL: URL) -> URL? {
        var path = requestURL.path  // déjà décodé (%20 → espace)
        if path.isEmpty || path.hasSuffix("/") { path += "index.html" }
        let candidate = root.appendingPathComponent(String(path.drop(while: { $0 == "/" })))
            .standardizedFileURL
        // Interdit de sortir du dossier app/ (../../)
        guard candidate.path == root.path || candidate.path.hasPrefix(root.path + "/") else { return nil }
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: candidate.path, isDirectory: &isDir) {
            if isDir.boolValue {
                let idx = candidate.appendingPathComponent("index.html")
                return FileManager.default.fileExists(atPath: idx.path) ? idx : nil
            }
            return candidate
        }
        return nil
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else {
            task.didFailWithError(URLError(.badURL)); return
        }
        guard let file = fileURL(for: url), let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            let body = Data("Fichier introuvable : \(url.path)".utf8)
            let resp = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": "text/plain; charset=utf-8",
                                                      "Content-Length": "\(body.count)"])!
            task.didReceive(resp); task.didReceive(body); task.didFinish()
            return
        }
        let mime = Self.mimeType(for: file)
        var headers: [String: String] = [
            "Content-Type": mime.hasPrefix("text/") || mime.hasSuffix("json") || mime.hasSuffix("javascript")
                ? "\(mime); charset=utf-8" : mime,
            "Access-Control-Allow-Origin": "*",
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-cache",
        ]
        var status = 200
        var body = data
        // Requêtes partielles (Range) : nécessaires pour la lecture audio/vidéo
        if let range = task.request.value(forHTTPHeaderField: "Range"),
           let parsed = Self.parseRange(range, total: data.count) {
            status = 206
            body = data.subdata(in: parsed.lowerBound..<(parsed.upperBound + 1))
            headers["Content-Range"] = "bytes \(parsed.lowerBound)-\(parsed.upperBound)/\(data.count)"
        }
        headers["Content-Length"] = "\(body.count)"
        let resp = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
        if stopped.remove(ObjectIdentifier(task)) != nil { return }
        task.didReceive(resp)
        task.didReceive(body)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        stopped.insert(ObjectIdentifier(task))
    }

    static func parseRange(_ header: String, total: Int) -> ClosedRange<Int>? {
        guard total > 0, header.hasPrefix("bytes=") else { return nil }
        let spec = header.dropFirst(6).split(separator: ",").first.map(String.init) ?? ""
        let parts = spec.split(separator: "-", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
        guard parts.count == 2 else { return nil }
        var start: Int, end: Int
        if parts[0].isEmpty {  // bytes=-500 (les 500 derniers)
            guard let n = Int(parts[1]), n > 0 else { return nil }
            start = max(0, total - n); end = total - 1
        } else {
            guard let s = Int(parts[0]) else { return nil }
            start = s
            end = parts[1].isEmpty ? total - 1 : min(Int(parts[1]) ?? (total - 1), total - 1)
        }
        guard start <= end, start < total else { return nil }
        return start...end
    }
}

// MARK: - Fenêtre principale

final class MainController: NSObject, WKUIDelegate, WKNavigationDelegate, NSWindowDelegate {
    let config: AppConfig
    var window: NSWindow!
    var webView: WKWebView!
    var popups: [NSWindow] = []
    private var downloadDestinations: [ObjectIdentifier: URL] = [:]

    init(config: AppConfig) { self.config = config }

    func makeConfiguration() -> WKWebViewConfiguration {
        let conf = WKWebViewConfiguration()
        conf.setURLSchemeHandler(LocalSchemeHandler(root: config.root), forURLScheme: kScheme)
        conf.websiteDataStore = .default()  // persistant : localStorage, IndexedDB…
        conf.mediaTypesRequiringUserActionForPlayback = []
        conf.allowsAirPlayForMediaPlayback = true
        let prefs = conf.preferences
        prefs.javaScriptCanOpenWindowsAutomatically = true
        if #available(macOS 12.3, *) {
            prefs.isElementFullscreenEnabled = true
        } else {
            Self.setPrivatePref(prefs, "_setFullScreenEnabled:", true)
        }
        if #available(macOS 13.3, *) {} else {
            prefs.setValue(true, forKey: "developerExtrasEnabled")
        }
        // Préférences internes de WebKit (si elles existent) : verrouillage du pointeur, etc.
        Self.enableInternalFeatures(prefs, names: ["PointerLockEnabled", "PointerLockOptionsEnabled",
                                                   "FullScreenEnabled", "FullScreenKeyboardLock",
                                                   "GamepadsEnabled"])
        if #available(macOS 11.3, *) { prefs.isTextInteractionEnabled = true }
        conf.applicationNameForUserAgent = "Version/18.0 Safari/605.1.15 HTMLtoApp/1.0"
        return conf
    }

    static func setPrivatePref(_ obj: NSObject, _ selName: String, _ value: Bool) {
        let sel = NSSelectorFromString(selName)
        guard obj.responds(to: sel), let m = class_getInstanceMethod(type(of: obj), sel) else { return }
        typealias Fn = @convention(c) (AnyObject, Selector, Bool) -> Void
        let fn = unsafeBitCast(method_getImplementation(m), to: Fn.self)
        fn(obj, sel, value)
    }

    /// Active des « fonctionnalités internes » de WebKit par leur clé, via l'API
    /// (privée mais stable) +[WKPreferences _features] / -_setEnabled:forFeature:.
    static func enableInternalFeatures(_ prefs: WKPreferences, names: [String]) {
        let cls: AnyClass = WKPreferences.self
        let featuresSel = NSSelectorFromString("_features")
        let setSel = NSSelectorFromString("_setEnabled:forFeature:")
        guard let meta = object_getClass(cls), class_respondsToSelector(meta, featuresSel),
              prefs.responds(to: setSel),
              let features = (cls as AnyObject).perform(featuresSel)?.takeUnretainedValue() as? [NSObject],
              let m = class_getInstanceMethod(WKPreferences.self, setSel) else { return }
        typealias SetFn = @convention(c) (AnyObject, Selector, Bool, AnyObject) -> Void
        let set = unsafeBitCast(method_getImplementation(m), to: SetFn.self)
        for f in features {
            guard let key = f.value(forKey: "key") as? String else { continue }
            if names.contains(key) { set(prefs, setSel, true, f) }
        }
    }

    /// Crée la vue web (une seule fois) et charge la page d'accueil.
    func makeWebView() {
        let frame = NSRect(x: 0, y: 0, width: config.width, height: config.height)
        webView = WKWebView(frame: frame, configuration: makeConfiguration())
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsMagnification = true
        if #available(macOS 13.3, *) { webView.isInspectable = true }
        webView.autoresizingMask = [.width, .height]
        let entry = config.entry.split(separator: "/").map {
            String($0).addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? String($0)
        }.joined(separator: "/")
        if let url = URL(string: "\(kScheme)://\(kHost)/\(entry)") {
            webView.load(URLRequest(url: url))
        }
    }

    /// Mode fenêtre : crée la vue web et l'affiche dans la fenêtre principale.
    func start() {
        makeWebView()
        openWindow()
    }

    /// Affiche la vue web dans une fenêtre classique (créée au besoin).
    func openWindow() {
        if window == nil {
            let frame = NSRect(x: 0, y: 0, width: config.width, height: config.height)
            window = NSWindow(contentRect: frame,
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
            window.title = config.name
            window.collectionBehavior = [.fullScreenPrimary]
            window.minSize = NSSize(width: 320, height: 240)
            window.delegate = self
            window.isReleasedWhenClosed = false
            window.center()
            // Mémorise position et taille entre deux lancements
            window.setFrameAutosaveName("HTAMainWindow")
        }
        webView.removeFromSuperview()
        webView.frame = window.contentLayoutRect
        window.contentView = webView
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(webView)
    }

    /// Appelé quand la fenêtre principale se ferme (mode barre des menus : la vue retourne au panneau).
    var onMainWindowClose: (() -> Void)?

    // MARK: Navigation : liens externes → navigateur par défaut

    func isExternal(_ url: URL) -> Bool {
        guard let s = url.scheme?.lowercased() else { return false }
        return !["app", "about", "blob", "data", "javascript"].contains(s)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if #available(macOS 11.3, *), action.shouldPerformDownload {
            decisionHandler(.download); return
        }
        if let url = action.request.url, isExternal(url),
           action.targetFrame?.isMainFrame ?? true {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if #available(macOS 11.3, *), !response.canShowMIMEType {
            decisionHandler(.download); return
        }
        decisionHandler(.allow)
    }

    // target="_blank" et window.open
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if isExternal(url) {
            NSWorkspace.shared.open(url); return nil
        }
        if url.absoluteString.isEmpty || url.scheme == "about" {
            // window.open() vide : nouvelle fenêtre interne (rare)
        }
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 700),
                         styleMask: [.titled, .closable, .miniaturizable, .resizable],
                         backing: .buffered, defer: false)
        w.isReleasedWhenClosed = false
        let wv = WKWebView(frame: w.contentLayoutRect, configuration: configuration)
        wv.uiDelegate = self
        wv.navigationDelegate = self
        if #available(macOS 13.3, *) { wv.isInspectable = true }
        wv.autoresizingMask = [.width, .height]
        w.contentView = wv
        w.title = config.name
        w.center()
        w.makeKeyAndOrderFront(nil)
        popups.append(w)
        return wv
    }

    func webViewDidClose(_ webView: WKWebView) {
        if let w = webView.window, w !== window { w.close(); popups.removeAll { $0 === w } }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === self.webView { window?.title = config.name }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // MARK: alert / confirm / prompt

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert()
        a.messageText = config.name
        a.informativeText = message
        a.addButton(withTitle: "OK")
        present(a, webView) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert()
        a.messageText = config.name
        a.informativeText = message
        a.addButton(withTitle: "OK")
        a.addButton(withTitle: "Annuler")
        present(a, webView) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert()
        a.messageText = config.name
        a.informativeText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        field.stringValue = defaultText ?? ""
        a.accessoryView = field
        a.addButton(withTitle: "OK")
        a.addButton(withTitle: "Annuler")
        a.window.initialFirstResponder = field
        present(a, webView) { completionHandler($0 == .alertFirstButtonReturn ? field.stringValue : nil) }
    }

    func present(_ alert: NSAlert, _ webView: WKWebView, _ done: @escaping (NSApplication.ModalResponse) -> Void) {
        if let w = webView.window, w.styleMask.contains(.titled), w.isVisible {
            alert.beginSheetModal(for: w, completionHandler: done)
        } else {
            done(alert.runModal())
        }
    }

    // MARK: <input type="file">

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        if #available(macOS 10.13.4, *) { panel.canChooseDirectories = parameters.allowsDirectories }
        if let w = webView.window, w.styleMask.contains(.titled), w.isVisible {
            panel.beginSheetModal(for: w) { r in completionHandler(r == .OK ? panel.urls : nil) }
        } else {
            completionHandler(panel.runModal() == .OK ? panel.urls : nil)
        }
    }

    // MARK: Fenêtre

    func windowWillClose(_ notification: Notification) {
        guard let w = notification.object as? NSWindow else { return }
        if w === window {
            onMainWindowClose?()
        } else {
            popups.removeAll { $0 === w }
        }
    }
}

// MARK: Téléchargements (<a download>, blobs…) → dossier Téléchargements

@available(macOS 11.3, *)
extension MainController: WKDownloadDelegate {
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        let finish: (NSApplication.ModalResponse) -> Void = { r in
            guard r == .OK, let url = panel.url else { completionHandler(nil); return }
            try? FileManager.default.removeItem(at: url)
            completionHandler(url)
        }
        if let w = window, w.isVisible { panel.beginSheetModal(for: w, completionHandler: finish) }
        else { finish(panel.runModal()) }
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        NSSound.beep()
    }
}

// MARK: - Délégué de l'application et menus

final class AppDelegate: NSObject, NSApplicationDelegate {
    let config = AppConfig.load()
    var controller: MainController!
    var menuBar: MenuBarController?
    private var sigterm: DispatchSourceSignal?

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenus()
        controller = MainController(config: config)
        installSigtermHandler()
        if config.menuBar {
            NSApp.setActivationPolicy(.accessory)
            menuBar = MenuBarController(config: config, main: controller)
            menuBar?.start()
        } else {
            controller.start()
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    /// « kill » / « pkill » (utilisé par la commande d'installation) : on quitte proprement,
    /// pour que WebKit enregistre localStorage avant la fin du processus.
    func installSigtermHandler() {
        signal(SIGTERM, SIG_IGN)
        let src = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        src.setEventHandler { NSApp.terminate(nil) }
        src.resume()
        sigterm = src
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { !config.menuBar }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if let mb = menuBar { mb.showPanel(); return false }
        return true
    }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    @objc func showSettings(_ sender: Any?) { menuBar?.showSettings() }

    @objc func reloadPage(_ sender: Any?) { controller.webView.reload() }
    @objc func zoomIn(_ sender: Any?) { controller.webView.pageZoom = min(3, controller.webView.pageZoom + 0.1) }
    @objc func zoomOut(_ sender: Any?) { controller.webView.pageZoom = max(0.3, controller.webView.pageZoom - 0.1) }
    @objc func zoomReset(_ sender: Any?) { controller.webView.pageZoom = 1 }

    @objc func showAbout(_ sender: Any?) {
        let credits = NSAttributedString(
            string: "Application créée avec HTML to App\nhtml-to-app.vercel.app",
            attributes: [.font: NSFont.systemFont(ofSize: 11), .foregroundColor: NSColor.secondaryLabelColor])
        NSApp.orderFrontStandardAboutPanel(options: [.credits: credits])
        NSApp.activate(ignoringOtherApps: true)
    }

    func buildMenus() {
        let name = config.name
        let main = NSMenu()

        func item(_ title: String, _ action: Selector?, _ key: String = "",
                  _ mods: NSEvent.ModifierFlags = [.command], target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            i.target = target
            return i
        }
        func submenu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let m = NSMenu(title: title)
            items.forEach { m.addItem($0) }
            let holder = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            holder.submenu = m
            main.addItem(holder)
            return m
        }

        // Menu de l'app
        let services = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        let servicesMenu = NSMenu(title: "Services")
        services.submenu = servicesMenu
        NSApp.servicesMenu = servicesMenu
        _ = submenu(name, [
            item("À propos de \(name)", #selector(showAbout(_:)), target: self),
            .separator(),
        ] + (config.menuBar ? [item("Réglages…", #selector(showSettings(_:)), ",", target: self), .separator()] : []) + [
            services,
            .separator(),
            item("Masquer \(name)", #selector(NSApplication.hide(_:)), "h"),
            item("Masquer les autres", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Tout afficher", #selector(NSApplication.unhideAllApplications(_:))),
            .separator(),
            item("Quitter \(name)", #selector(NSApplication.terminate(_:)), "q"),
        ])

        // Édition : indispensable pour que Cmd+C / Cmd+V / Cmd+A marchent dans la page
        _ = submenu("Édition", [
            item("Annuler", Selector(("undo:")), "z"),
            item("Rétablir", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("Couper", #selector(NSText.cut(_:)), "x"),
            item("Copier", #selector(NSText.copy(_:)), "c"),
            item("Coller", #selector(NSText.paste(_:)), "v"),
            item("Coller et adapter le style", #selector(NSTextView.pasteAsPlainText(_:)), "v", [.command, .option, .shift]),
            item("Supprimer", #selector(NSText.delete(_:))),
            item("Tout sélectionner", #selector(NSText.selectAll(_:)), "a"),
        ])

        // Présentation
        _ = submenu("Présentation", [
            item("Recharger", #selector(reloadPage(_:)), "r", target: self),
            .separator(),
            item("Taille réelle", #selector(zoomReset(_:)), "0", target: self),
            item("Agrandir", #selector(zoomIn(_:)), "+", target: self),
            item("Réduire", #selector(zoomOut(_:)), "-", target: self),
            .separator(),
            item("Activer le mode plein écran", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])

        // Fenêtre
        let windowMenu = submenu("Fenêtre", [
            item("Placer dans le Dock", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Réduire/agrandir", #selector(NSWindow.performZoom(_:))),
            item("Fermer", #selector(NSWindow.performClose(_:)), "w"),
            .separator(),
            item("Tout ramener au premier plan", #selector(NSApplication.arrangeInFront(_:))),
        ])
        NSApp.windowsMenu = windowMenu
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
