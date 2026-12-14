// HTML to App — mode « barre des menus »
// Icône dans la barre des menus (image modèle 18 pt), panneau NSPopover avec la page,
// clic droit : menu, réglages (taille du panneau, ouverture au démarrage, raccourci global).

import AppKit
import WebKit
import Carbon.HIToolbox
import ServiceManagement

// MARK: - Réglages enregistrés (UserDefaults de l'app)

enum Prefs {
    static let d = UserDefaults.standard
    static var panelWidth: CGFloat {
        get { CGFloat(d.double(forKey: "HTAPanelWidth")) }
        set { d.set(Double(newValue), forKey: "HTAPanelWidth") }
    }
    static var panelHeight: CGFloat {
        get { CGFloat(d.double(forKey: "HTAPanelHeight")) }
        set { d.set(Double(newValue), forKey: "HTAPanelHeight") }
    }
    static var pinned: Bool {
        get { d.bool(forKey: "HTAPinned") }
        set { d.set(newValue, forKey: "HTAPinned") }
    }
    /// Raccourci : code de touche + modificateurs Carbon (0 = aucun)
    static var hotKeyCode: UInt32 {
        get { UInt32(d.integer(forKey: "HTAHotKeyCode")) }
        set { d.set(Int(newValue), forKey: "HTAHotKeyCode") }
    }
    static var hotKeyMods: UInt32 {
        get { UInt32(d.integer(forKey: "HTAHotKeyMods")) }
        set { d.set(Int(newValue), forKey: "HTAHotKeyMods") }
    }
    static var hotKeyLabel: String {
        get { d.string(forKey: "HTAHotKeyLabel") ?? "" }
        set { d.set(newValue, forKey: "HTAHotKeyLabel") }
    }
}

// MARK: - Raccourci clavier global (Carbon RegisterEventHotKey : aucune autorisation d'accessibilité)

final class GlobalHotKey {
    static let shared = GlobalHotKey()
    private var ref: EventHotKeyRef?
    private var handlerInstalled = false
    var action: (() -> Void)?

    func register(keyCode: UInt32, modifiers: UInt32) -> Bool {
        unregister()
        guard keyCode != 0 || modifiers != 0 else { return true }
        if !handlerInstalled {
            var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
            InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
                DispatchQueue.main.async { GlobalHotKey.shared.action?() }
                return noErr
            }, 1, &spec, nil, nil)
            handlerInstalled = true
        }
        let id = EventHotKeyID(signature: OSType(0x48544131), id: 1) // 'HTA1'
        let status = RegisterEventHotKey(keyCode, modifiers, id, GetApplicationEventTarget(), 0, &ref)
        return status == noErr
    }

    func unregister() {
        if let r = ref { UnregisterEventHotKey(r) }
        ref = nil
    }

    static func carbonMods(_ f: NSEvent.ModifierFlags) -> UInt32 {
        var m: UInt32 = 0
        if f.contains(.command) { m |= UInt32(cmdKey) }
        if f.contains(.option) { m |= UInt32(optionKey) }
        if f.contains(.control) { m |= UInt32(controlKey) }
        if f.contains(.shift) { m |= UInt32(shiftKey) }
        return m
    }

    static func label(for event: NSEvent) -> String {
        let f = event.modifierFlags
        var s = ""
        if f.contains(.control) { s += "⌃" }
        if f.contains(.option) { s += "⌥" }
        if f.contains(.shift) { s += "⇧" }
        if f.contains(.command) { s += "⌘" }
        let special: [UInt16: String] = [49: "Espace", 36: "↩", 48: "⇥", 51: "⌫", 53: "Échap",
                                         123: "←", 124: "→", 125: "↓", 126: "↑",
                                         122: "F1", 120: "F2", 99: "F3", 118: "F4", 96: "F5", 97: "F6",
                                         98: "F7", 100: "F8", 101: "F9", 109: "F10", 103: "F11", 111: "F12"]
        if let k = special[event.keyCode] { return s + k }
        return s + (event.charactersIgnoringModifiers ?? "?").uppercased()
    }
}

// MARK: - Ouverture au démarrage

enum LoginItem {
    static var agentURL: URL {
        let id = Bundle.main.bundleIdentifier ?? "app.htmltoapp"
        return FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents/\(id).plist")
    }

    static var isEnabled: Bool {
        if #available(macOS 13.0, *) {
            let st = SMAppService.mainApp.status
            if st == .enabled || st == .requiresApproval { return true }
        }
        return FileManager.default.fileExists(atPath: agentURL.path)
    }

    /// Retourne un message d'erreur, ou nil si tout va bien.
    static func set(_ on: Bool) -> String? {
        if #available(macOS 13.0, *) {
            do {
                if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
                try? FileManager.default.removeItem(at: agentURL)
                return nil
            } catch {
                // Repli : LaunchAgent classique (ci-dessous)
            }
        }
        if on {
            let id = Bundle.main.bundleIdentifier ?? "app.htmltoapp"
            let plist: [String: Any] = [
                "Label": id,
                "ProgramArguments": ["/usr/bin/open", "-b", id],
                "RunAtLoad": true,
            ]
            do {
                try FileManager.default.createDirectory(at: agentURL.deletingLastPathComponent(), withIntermediateDirectories: true)
                let data = try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
                try data.write(to: agentURL)
                return nil
            } catch { return error.localizedDescription }
        } else {
            if #available(macOS 13.0, *) { try? SMAppService.mainApp.unregister() }
            try? FileManager.default.removeItem(at: agentURL)
            return nil
        }
    }
}

// MARK: - Contenu du panneau : petite barre (titre, épingle, agrandir, réglages) + page

final class PanelViewController: NSViewController {
    weak var owner: MenuBarController?
    let header = NSView()
    let titleLabel = NSTextField(labelWithString: "")
    var pinButton: NSButton!
    let container = NSView()
    static let headerHeight: CGFloat = 30

    override func loadView() {
        let size = NSSize(width: Prefs.panelWidth, height: Prefs.panelHeight)
        let root = NSView(frame: NSRect(origin: .zero, size: size))
        header.frame = NSRect(x: 0, y: size.height - Self.headerHeight, width: size.width, height: Self.headerHeight)
        header.autoresizingMask = [.width, .minYMargin]
        container.frame = NSRect(x: 0, y: 0, width: size.width, height: size.height - Self.headerHeight)
        container.autoresizingMask = [.width, .height]

        titleLabel.font = .systemFont(ofSize: 12, weight: .semibold)
        titleLabel.textColor = .secondaryLabelColor
        titleLabel.lineBreakMode = .byTruncatingTail
        titleLabel.frame = NSRect(x: 12, y: 7, width: size.width - 110, height: 16)
        titleLabel.autoresizingMask = [.width]
        header.addSubview(titleLabel)

        func button(_ symbol: String, _ tip: String, _ sel: Selector, x: CGFloat) -> NSButton {
            let img = NSImage(systemSymbolName: symbol, accessibilityDescription: tip) ?? NSImage()
            let b = NSButton(image: img, target: self, action: sel)
            b.isBordered = false
            b.toolTip = tip
            b.contentTintColor = .secondaryLabelColor
            b.frame = NSRect(x: x, y: 4, width: 24, height: 22)
            b.autoresizingMask = [.minXMargin]
            header.addSubview(b)
            return b
        }
        pinButton = button("pin", "Épingler le panneau (il reste ouvert)", #selector(togglePin), x: size.width - 88)
        _ = button("arrow.up.left.and.arrow.down.right", "Ouvrir en grand", #selector(expand), x: size.width - 60)
        _ = button("gearshape", "Réglages", #selector(settings), x: size.width - 32)

        let sep = NSBox(frame: NSRect(x: 0, y: 0, width: size.width, height: 1))
        sep.boxType = .separator
        sep.autoresizingMask = [.width]
        header.addSubview(sep)

        root.addSubview(header)
        root.addSubview(container)
        view = root
        updatePin()
    }

    func updatePin() {
        let name = Prefs.pinned ? "pin.fill" : "pin"
        pinButton?.image = NSImage(systemSymbolName: name, accessibilityDescription: "Épingler")
        pinButton?.contentTintColor = Prefs.pinned ? .controlAccentColor : .secondaryLabelColor
    }

    func embed(_ wv: WKWebView) {
        wv.removeFromSuperview()
        wv.frame = container.bounds
        wv.autoresizingMask = [.width, .height]
        container.addSubview(wv)
    }

    @objc func togglePin() { owner?.togglePin() }
    @objc func expand() { owner?.openLarge() }
    @objc func settings() { owner?.showSettings() }
}

// MARK: - Contrôleur de la barre des menus

final class MenuBarController: NSObject, NSPopoverDelegate, NSMenuDelegate {
    let config: AppConfig
    let main: MainController
    var statusItem: NSStatusItem!
    let popover = NSPopover()
    let panel = PanelViewController()
    var settingsWindow: SettingsWindowController?
    private var inLargeWindow = false

    init(config: AppConfig, main: MainController) {
        self.config = config
        self.main = main
        super.init()
        if Prefs.d.object(forKey: "HTAPanelWidth") == nil { Prefs.panelWidth = config.panelWidth }
        if Prefs.d.object(forKey: "HTAPanelHeight") == nil { Prefs.panelHeight = config.panelHeight }
    }

    func start() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = statusItem.button {
            // MenuBarIcon.png (18 px) + MenuBarIcon@2x.png (36 px), noir sur transparent
            let img = Bundle.main.image(forResource: "MenuBarIcon")
                ?? NSImage(systemSymbolName: "app.fill", accessibilityDescription: config.name)
            img?.size = NSSize(width: 18, height: 18)
            img?.isTemplate = true
            button.image = img
            button.toolTip = config.name
            button.target = self
            button.action = #selector(statusClicked(_:))
            button.sendAction(on: [.leftMouseUp, .rightMouseUp])
        }

        panel.owner = self
        popover.contentViewController = panel
        _ = panel.view
        panel.titleLabel.stringValue = config.name
        popover.contentSize = NSSize(width: Prefs.panelWidth, height: Prefs.panelHeight)
        popover.animates = true
        popover.delegate = self
        applyPin()

        main.makeWebView()
        panel.embed(main.webView)
        main.onMainWindowClose = { [weak self] in self?.largeWindowClosed() }

        GlobalHotKey.shared.action = { [weak self] in self?.togglePanel() }
        _ = GlobalHotKey.shared.register(keyCode: Prefs.hotKeyCode, modifiers: Prefs.hotKeyMods)
    }

    // Clic gauche : panneau ; clic droit (ou ctrl-clic) : menu
    @objc func statusClicked(_ sender: NSStatusBarButton) {
        let ev = NSApp.currentEvent
        if ev?.type == .rightMouseUp || ev?.modifierFlags.contains(.control) == true {
            showContextMenu()
        } else {
            togglePanel()
        }
    }

    func togglePanel() {
        if inLargeWindow {
            main.window?.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            return
        }
        if popover.isShown { popover.performClose(nil) } else { showPanel() }
    }

    func showPanel() {
        if inLargeWindow { togglePanel(); return }
        guard let button = statusItem.button else { return }
        NSApp.activate(ignoringOtherApps: true)
        popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
        popover.contentViewController?.view.window?.makeKey()
        popover.contentViewController?.view.window?.makeFirstResponder(main.webView)
    }

    func applyPin() {
        popover.behavior = Prefs.pinned ? .applicationDefined : .transient
        panel.updatePin()
    }

    func togglePin() {
        Prefs.pinned.toggle()
        applyPin()
    }

    func openLarge() {
        popover.performClose(nil)
        inLargeWindow = true
        NSApp.activate(ignoringOtherApps: true)
        main.openWindow()
    }

    func largeWindowClosed() {
        inLargeWindow = false
        panel.embed(main.webView)
    }

    func showContextMenu() {
        let m = NSMenu()
        m.delegate = self
        let open = NSMenuItem(title: "Ouvrir en grand", action: #selector(menuOpenLarge), keyEquivalent: "")
        open.target = self
        m.addItem(open)
        let pin = NSMenuItem(title: "Épingler le panneau", action: #selector(menuPin), keyEquivalent: "")
        pin.target = self
        pin.state = Prefs.pinned ? .on : .off
        m.addItem(pin)
        m.addItem(.separator())
        let login = NSMenuItem(title: "Lancer au démarrage", action: #selector(menuLogin), keyEquivalent: "")
        login.target = self
        login.state = LoginItem.isEnabled ? .on : .off
        m.addItem(login)
        let set = NSMenuItem(title: "Réglages…", action: #selector(menuSettings), keyEquivalent: ",")
        set.target = self
        m.addItem(set)
        m.addItem(.separator())
        let quit = NSMenuItem(title: "Quitter \(config.name)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        m.addItem(quit)
        statusItem.menu = m
        statusItem.button?.performClick(nil)
    }

    func menuDidClose(_ menu: NSMenu) {
        statusItem.menu = nil  // sinon le clic gauche ouvrirait aussi le menu
    }

    @objc func menuOpenLarge() { openLarge() }
    @objc func menuPin() { togglePin() }
    @objc func menuSettings() { showSettings() }
    @objc func menuLogin() {
        if let err = LoginItem.set(!LoginItem.isEnabled) { showError(err) }
        settingsWindow?.refresh()
    }

    func showSettings() {
        popover.performClose(nil)
        if settingsWindow == nil { settingsWindow = SettingsWindowController(owner: self) }
        settingsWindow?.refresh()
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow?.window?.center()
        settingsWindow?.showWindow(nil)
        settingsWindow?.window?.makeKeyAndOrderFront(nil)
    }

    func resizePanel(width: CGFloat, height: CGFloat) {
        Prefs.panelWidth = width
        Prefs.panelHeight = height
        popover.contentSize = NSSize(width: width, height: height)
    }

    func showError(_ msg: String) {
        let a = NSAlert()
        a.messageText = config.name
        a.informativeText = msg
        NSApp.activate(ignoringOtherApps: true)
        a.runModal()
    }
}

// MARK: - Fenêtre de réglages

final class SettingsWindowController: NSWindowController, NSWindowDelegate {
    weak var menuBar: MenuBarController?
    let widthField = NSTextField()
    let heightField = NSTextField()
    let loginCheck = NSButton(checkboxWithTitle: "Lancer au démarrage du Mac", target: nil, action: nil)
    let hotKeyButton = NSButton(title: "", target: nil, action: nil)
    let clearButton = NSButton(title: "Effacer", target: nil, action: nil)
    let hint = NSTextField(labelWithString: "")
    private var monitor: Any?
    private var recording = false

    init(owner: MenuBarController) {
        self.menuBar = owner
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 440, height: 230),
                         styleMask: [.titled, .closable], backing: .buffered, defer: false)
        w.title = "Réglages — \(owner.config.name)"
        w.isReleasedWhenClosed = false
        super.init(window: w)
        w.delegate = self
        build()
    }
    required init?(coder: NSCoder) { fatalError() }

    func label(_ s: String) -> NSTextField {
        let l = NSTextField(labelWithString: s)
        l.alignment = .right
        l.font = .systemFont(ofSize: 13)
        return l
    }

    func build() {
        guard let v = window?.contentView else { return }
        let col: CGFloat = 170
        let l1 = label("Taille du panneau :"); l1.frame = NSRect(x: 10, y: 182, width: col - 18, height: 18)
        widthField.frame = NSRect(x: col, y: 179, width: 64, height: 24)
        let x = NSTextField(labelWithString: "×"); x.frame = NSRect(x: col + 70, y: 182, width: 14, height: 18)
        heightField.frame = NSRect(x: col + 86, y: 179, width: 64, height: 24)
        let px = NSTextField(labelWithString: "px"); px.frame = NSRect(x: col + 156, y: 182, width: 30, height: 18)
        for f in [widthField, heightField] {
            f.alignment = .right
            f.formatter = { let n = NumberFormatter(); n.allowsFloats = false; n.minimum = 200; n.maximum = 3000; return n }()
            f.target = self
            f.action = #selector(sizeChanged)
        }

        let l2 = label("Démarrage :"); l2.frame = NSRect(x: 10, y: 140, width: col - 18, height: 18)
        loginCheck.frame = NSRect(x: col - 2, y: 138, width: 250, height: 22)
        loginCheck.target = self
        loginCheck.action = #selector(loginChanged)

        let l3 = label("Raccourci global :"); l3.frame = NSRect(x: 10, y: 98, width: col - 18, height: 18)
        hotKeyButton.bezelStyle = .rounded
        hotKeyButton.frame = NSRect(x: col - 6, y: 90, width: 170, height: 32)
        hotKeyButton.target = self
        hotKeyButton.action = #selector(record)
        clearButton.bezelStyle = .rounded
        clearButton.frame = NSRect(x: col + 166, y: 90, width: 80, height: 32)
        clearButton.target = self
        clearButton.action = #selector(clearHotKey)

        hint.frame = NSRect(x: col, y: 30, width: 250, height: 54)
        hint.font = .systemFont(ofSize: 11)
        hint.textColor = .secondaryLabelColor
        hint.maximumNumberOfLines = 3
        hint.lineBreakMode = .byWordWrapping
        hint.stringValue = "Ouvre ou ferme le panneau depuis n'importe quelle app. Utilise au moins ⌘, ⌥ ou ⌃ (ex. ⌥⌘Espace)."

        [l1, widthField, x, heightField, px, l2, loginCheck, l3, hotKeyButton, clearButton, hint].forEach { v.addSubview($0) }
    }

    func refresh() {
        widthField.integerValue = Int(Prefs.panelWidth)
        heightField.integerValue = Int(Prefs.panelHeight)
        loginCheck.state = LoginItem.isEnabled ? .on : .off
        hotKeyButton.title = Prefs.hotKeyLabel.isEmpty ? "Cliquer pour choisir…" : Prefs.hotKeyLabel
        clearButton.isEnabled = !Prefs.hotKeyLabel.isEmpty
    }

    @objc func sizeChanged() {
        let w = CGFloat(max(200, min(3000, widthField.integerValue)))
        let h = CGFloat(max(200, min(3000, heightField.integerValue)))
        menuBar?.resizePanel(width: w, height: h)
    }

    @objc func loginChanged() {
        if let err = LoginItem.set(loginCheck.state == .on) { menuBar?.showError(err) }
        refresh()
    }

    @objc func record() {
        if recording { stopRecording(); refresh(); return }
        recording = true
        GlobalHotKey.shared.unregister()
        hotKeyButton.title = "Tape le raccourci… (Échap)"
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] ev in
            guard let self = self else { return ev }
            if ev.keyCode == 53 { // Échap : annuler
                self.stopRecording(); self.refresh(); return nil
            }
            let mods = ev.modifierFlags.intersection([.command, .option, .control, .shift])
            let isF = (96...122).contains(Int(ev.keyCode)) && [96, 97, 98, 99, 100, 101, 103, 109, 111, 118, 120, 122].contains(Int(ev.keyCode))
            if mods.intersection([.command, .option, .control]).isEmpty && !isF {
                NSSound.beep(); return nil
            }
            Prefs.hotKeyCode = UInt32(ev.keyCode)
            Prefs.hotKeyMods = GlobalHotKey.carbonMods(mods)
            Prefs.hotKeyLabel = GlobalHotKey.label(for: ev)
            self.stopRecording()
            if !GlobalHotKey.shared.register(keyCode: Prefs.hotKeyCode, modifiers: Prefs.hotKeyMods) {
                Prefs.hotKeyLabel = ""; Prefs.hotKeyCode = 0; Prefs.hotKeyMods = 0
                self.menuBar?.showError("Ce raccourci est déjà utilisé par le système ou une autre app. Choisis-en un autre.")
            }
            self.refresh()
            return nil
        }
    }

    func stopRecording() {
        recording = false
        if let m = monitor { NSEvent.removeMonitor(m) }
        monitor = nil
        _ = GlobalHotKey.shared.register(keyCode: Prefs.hotKeyCode, modifiers: Prefs.hotKeyMods)
    }

    @objc func clearHotKey() {
        Prefs.hotKeyCode = 0; Prefs.hotKeyMods = 0; Prefs.hotKeyLabel = ""
        GlobalHotKey.shared.unregister()
        refresh()
    }

    func windowWillClose(_ notification: Notification) {
        if recording { stopRecording() }
        sizeChanged()
    }
}
