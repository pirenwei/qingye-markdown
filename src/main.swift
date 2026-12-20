import AppKit
import WebKit
import UniformTypeIdentifiers

private let markdownExtensions = ["md", "markdown", "mdown", "mkd", "mdwn", "mkdn"]
private let readableExtensions = markdownExtensions + ["txt"]
private let fileTypes = readableExtensions.compactMap { UTType(filenameExtension: $0) }
private let utf8BOM = Data([0xef, 0xbb, 0xbf])

struct DocumentError: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

// Keep the exact original bytes for conflict detection and lossless, unmodified saves.
struct MarkdownFile {
    var url: URL?
    var title: String
    let original: Data
    let text: String
    let newline: String
    let bom: Bool

    init(url: URL? = nil, title: String = "未命名.md", data: Data = Data()) throws {
        self.url = url
        self.title = url?.lastPathComponent ?? title
        original = data
        bom = data.starts(with: utf8BOM)
        guard let raw = String(data: data.dropFirst(bom ? 3 : 0), encoding: .utf8), !raw.utf8.contains(0) else {
            throw DocumentError("无法读取这个文件。请先将文本转换为 UTF-8 编码。")
        }
        let cr = raw.utf8.lazy.filter { $0 == 13 }.count
        let lf = raw.utf8.lazy.filter { $0 == 10 }.count
        let pairs = raw.replacingOccurrences(of: "\r\n", with: "").utf8.count
        let crlf = (raw.utf8.count - pairs) / 2
        newline = crlf > 0 && crlf >= max(cr - crlf, lf - crlf) ? "\r\n" : (cr > lf ? "\r" : "\n")
        text = raw.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
    }

    func bytes(for updated: String) -> Data {
        if text.utf8.elementsEqual(updated.utf8) { return original }
        let raw = newline == "\n" ? updated : updated.replacingOccurrences(of: "\n", with: newline)
        var out = bom ? utf8BOM : Data()
        out.append(contentsOf: raw.utf8)
        return out
    }

    func writing(_ updated: String, to target: URL) throws -> MarkdownFile {
        let data = bytes(for: updated)
        let result = try MarkdownFile(url: target, data: data)
        var coordinationError: NSError?
        var writeError: Error?
        NSFileCoordinator().coordinate(writingItemAt: target, options: .forReplacing, error: &coordinationError) { destination in
            do {
                if url == target {
                    guard (try? Data(contentsOf: destination)) == original else {
                        throw DocumentError("磁盘上的文件已经变更、移动或无法读取。为保护其他版本，请使用“另存为…”保存到新位置。")
                    }
                    if data == original { return }
                }
                try data.write(to: destination, options: .atomic)
            } catch { writeError = error }
        }
        if let error = writeError ?? coordinationError { throw error }
        return result
    }
}

// A Markdown reference can reach only ordinary files beneath the document
// directory. Check each component, including symbolic links and invisible files.
enum LocalAsset {
    static func resolve(_ link: String, from document: URL?, types: [String]) -> URL? {
        guard let root = document?.deletingLastPathComponent().resolvingSymlinksInPath(),
              let path = String(link.prefix { $0 != "#" && $0 != "?" }).removingPercentEncoding,
              !path.isEmpty, !path.hasPrefix("/"), !path.hasPrefix("~"),
              !path.contains(":"), !path.contains("\\"), !path.utf8.contains(0) else { return nil }
        var url = root
        for part in path.split(separator: "/") {
            if part == "." { continue }
            guard !part.hasPrefix(".") else { return nil }
            url = url.appendingPathComponent(String(part))
            guard let attrs = try? url.resourceValues(forKeys: [.isHiddenKey, .isSymbolicLinkKey]),
                  attrs.isHidden == false, attrs.isSymbolicLink == false else { return nil }
        }
        let file = url.resolvingSymlinksInPath()
        guard file.pathComponents.starts(with: root.pathComponents),
              types.contains(file.pathExtension.lowercased()),
              (try? file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true else { return nil }
        return file
    }

    static func image(_ src: String, from document: URL?) -> String {
        let limit = 8 * 1024 * 1024
        guard let url = resolve(src, from: document, types: ["png", "jpg", "jpeg", "gif", "webp"]),
              let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
              size <= limit,
              let handle = try? FileHandle(forReadingFrom: url) else { return "" }
        defer { try? handle.close() }
        guard let bytes = try? handle.read(upToCount: limit + 1),
              bytes.count <= limit, bytes.count >= 12 else { return "" }
        let mime: String
        switch url.pathExtension.lowercased() {
        case "png" where bytes.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]): mime = "png"
        case "jpg", "jpeg":
            guard bytes.starts(with: [255, 216, 255]) else { return "" }
            mime = "jpeg"
        case "gif" where bytes.starts(with: "GIF87a".utf8) || bytes.starts(with: "GIF89a".utf8): mime = "gif"
        case "webp" where bytes.starts(with: "RIFF".utf8) && bytes.dropFirst(8).starts(with: "WEBP".utf8): mime = "webp"
        default: return ""
        }
        return "data:image/\(mime);base64," + bytes.base64EncodedString()
    }
}

final class EditorView: WKWebView {
    var openFiles: (([URL]) -> Void)?

    private func files(_ sender: NSDraggingInfo) -> [URL] {
        let items = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self],
                                                         options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        return items.filter { readableExtensions.contains($0.pathExtension.lowercased()) }
    }
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        files(sender).isEmpty ? super.draggingEntered(sender) : .copy
    }
    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        files(sender).isEmpty ? super.draggingUpdated(sender) : .copy
    }
    override func prepareForDragOperation(_ sender: NSDraggingInfo) -> Bool {
        !files(sender).isEmpty || super.prepareForDragOperation(sender)
    }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let urls = files(sender)
        guard !urls.isEmpty else { return super.performDragOperation(sender) }
        openFiles?(urls)
        return true
    }
}

@MainActor final class Editor: NSObject, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    unowned let app: Qingye
    var file: MarkdownFile
    let window: NSWindow
    let web: EditorView
    let index: URL
    private(set) var ready = false
    private(set) var busy = false

    init(app: Qingye, file: MarkdownFile, index: URL) {
        self.app = app
        self.file = file
        self.index = index
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        web = EditorView(frame: .zero, configuration: config)
        let size = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1200, height: 800)
        let frame = NSRect(x: 0, y: 0, width: min(1100, size.width - 36), height: min(740, size.height - 64))
        window = NSWindow(contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        super.init()
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 740, height: 480)
        window.tabbingMode = .disallowed
        window.delegate = self
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("QingyeMainFrame")
        updateTitle()
        web.openFiles = { [weak app] in app?.open($0) }
        web.navigationDelegate = self
        web.configuration.userContentController.add(self, name: "host")
        web.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
    }

    private func updateTitle() {
        window.representedURL = file.url
        window.title = file.title
        window.isDocumentEdited = false
    }

    private func warn(_ text: String) {
        let a = NSAlert()
        a.messageText = "轻页"
        a.informativeText = text
        a.addButton(withTitle: "好")
        a.beginSheetModal(for: window)
    }

    private func send(_ method: String, _ payload: Any, completion: (() -> Void)? = nil) {
        web.callAsyncJavaScript("await window.editorHost.\(method)(payload); return true",
                                arguments: ["payload": payload], in: nil, in: .page) { [weak self] result in
            guard let self else { return }
            switch result {
            case .success: completion?()
            case .failure(let error): self.warn("编辑器调用失败。\n" + error.localizedDescription)
            }
        }
    }

    func command(_ name: String) {
        guard ready && !busy else { return }
        send("command", name)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web,
              let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        if action == "ready" {
            guard !ready else { return }
            send("load", ["name": file.title, "text": file.text]) { [weak self] in
                guard let self else { return }
                self.ready = true
                self.window.makeFirstResponder(self.web)
            }
            return
        }
        if action == "dirty", let dirty = body["dirty"] as? Bool {
            window.isDocumentEdited = dirty
            return
        }
        if action == "image", let src = body["src"] as? String {
            let url = file.url
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let data = LocalAsset.image(src, from: url)
                DispatchQueue.main.async { [weak self] in
                    guard let self, self.file.url == url else { return }
                    self.send("image", ["src": src, "data": data])
                }
            }
            return
        }
        guard ready && !busy else { return }
        switch action {
        case "relative":
            if let link = body["url"] as? String,
               let url = LocalAsset.resolve(link, from: file.url, types: markdownExtensions) {
                app.open([url])
            } else { warn("无法打开链接。请确认目标是同一目录或子目录下的 Markdown 文件。") }

        case "open": app.openPanel()
        case "new": app.newFile()
        case "save", "saveAs": save(asCopy: action == "saveAs")
        case "external":
            if let link = body["url"] as? String, let url = URL(string: link),
               let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme),
               let host = url.host, !host.isEmpty {
                NSWorkspace.shared.open(url)
            }
        default: break
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let initial = navigationAction.request.url == index && navigationAction.targetFrame?.isMainFrame == true && !ready
        decisionHandler(initial ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { warn("无法载入编辑器。\n" + error.localizedDescription) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        let changed = window.isDocumentEdited
        ready = false
        window.isDocumentEdited = false
        web.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
        if changed { warn("网页编辑进程已中断。已重新载入上次保存的内容，未保存的改动可能已丢失。") }
    }

    private func readEditor(_ done: @escaping (String?) -> Void) {
        web.evaluateJavaScript("window.editorHost.getText()") { [weak self] value, error in
            if let value = value as? String { done(value); return }
            self?.warn("无法取得当前内容。文件保持原样。\n" + (error?.localizedDescription ?? ""))
            done(nil)
        }
    }

    func save(asCopy: Bool, completion: @escaping (Bool) -> Void = { _ in }) {
        guard ready && !busy else { completion(false); return }
        busy = true
        func finish(_ ok: Bool) {
            self.busy = false
            completion(ok)
        }
        func write(to url: URL) {
            let destination = url.standardizedFileURL.resolvingSymlinksInPath()
            if let other = self.app.existing(destination), other !== self {
                self.warn("另一个窗口正在编辑同名文件。请换一个文件名或位置。")
                finish(false)
                return
            }
            self.readEditor { text in
                guard let text else { finish(false); return }
                do {
                    self.file = try self.file.writing(text, to: destination)
                    NSDocumentController.shared.noteNewRecentDocumentURL(destination)
                    self.updateTitle()
                    self.send("saved", ["name": self.file.title, "text": text])
                    finish(true)
                } catch {
                    self.warn("保存失败。\n" + error.localizedDescription)
                    finish(false)
                }
            }
        }
        if !asCopy, let url = file.url { write(to: url); return }
        let panel = NSSavePanel()
        panel.title = "保存 Markdown 文档"
        panel.nameFieldStringValue = file.title
        panel.directoryURL = file.url?.deletingLastPathComponent()
        panel.allowedContentTypes = fileTypes
        panel.isExtensionHidden = false
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let url = panel.url else { finish(false); return }
            write(to: url)
        }
    }

    func requestClose(_ completion: @escaping (Bool) -> Void) {
        guard !busy && window.attachedSheet == nil else { completion(false); return }
        guard ready else { window.close(); completion(true); return }
        busy = true
        func finish(_ ok: Bool) {
            self.busy = false
            if ok { self.window.close() }
            completion(ok)
        }
        // Query the live editor even if the last dirty notification is still in flight.
        readEditor { text in
            guard let text else { finish(false); return }
            if self.file.text.utf8.elementsEqual(text.utf8) { finish(true); return }
            let a = NSAlert()
            a.messageText = "要保存对“\(self.file.title)”的更改吗？"
            a.informativeText = "如果不保存，所做的更改将会丢失。"
            a.addButton(withTitle: "保存")
            a.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
            a.addButton(withTitle: "不保存").hasDestructiveAction = true
            self.window.makeKeyAndOrderFront(nil)
            a.beginSheetModal(for: self.window) { choice in
                switch choice {
                case .alertFirstButtonReturn:
                    self.busy = false
                    self.save(asCopy: false, completion: finish)
                case .alertThirdButtonReturn: finish(true)
                default: finish(false)
                }
            }
        }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        requestClose { _ in }
        return false
    }

    func windowWillClose(_ notification: Notification) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "host")
        web.navigationDelegate = nil
        app.closed(self)
    }
}

@MainActor final class Qingye: NSObject, NSApplicationDelegate, NSMenuDelegate, NSMenuItemValidation {
    private var editors: [Editor] = []
    private let recent = NSMenu(title: "打开最近使用的文档")
    private var quitting = false
    private var front: Editor? {
        editors.first { $0.window === NSApp.keyWindow || $0.window === NSApp.mainWindow }
    }

    func applicationWillFinishLaunching(_ notification: Notification) {
        makeMenus()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if editors.isEmpty { welcome() }
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldOpenUntitledFile(_ sender: NSApplication) -> Bool { false }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if editors.isEmpty { welcome() }
        else if !flag { editors.last?.window.makeKeyAndOrderFront(nil) }
        return true
    }

    func application(_ sender: NSApplication, open urls: [URL]) {
        open(urls)
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if editors.isEmpty { return .terminateNow }
        if quitting { return .terminateLater }
        quitting = true
        DispatchQueue.main.async { self.closeNext() }
        return .terminateLater
    }

    private func closeNext() {
        guard let editor = front ?? editors.last else {
            NSApp.reply(toApplicationShouldTerminate: true)
            return
        }
        editor.requestClose { success in
            if success {
                DispatchQueue.main.async { self.closeNext() }
            } else {
                self.quitting = false
                NSApp.reply(toApplicationShouldTerminate: false)
            }
        }
    }

    func closed(_ editor: Editor) {
        editors.removeAll { $0 === editor }
    }

    func existing(_ url: URL) -> Editor? {
        editors.first { $0.file.url == url }
    }

    private func show(_ file: MarkdownFile) throws {
        guard let index = Bundle.main.url(forResource: "index", withExtension: "html") else {
            throw DocumentError("找不到编辑器资源，请检查应用程序包。")
        }
        let previous = front?.window.frame
        let editor = Editor(app: self, file: file, index: index)
        if let previous {
            let point = NSPoint(x: previous.minX, y: previous.maxY)
            let next = editor.window.cascadeTopLeft(from: point)
            editor.window.cascadeTopLeft(from: next)
        }
        editors.append(editor)
        editor.window.makeKeyAndOrderFront(nil)
        editor.window.makeFirstResponder(editor.web)
    }

    func newFile() {
        do { try show(MarkdownFile()) }
        catch { NSApp.presentError(error) }
    }

    private func welcome() {
        guard let url = Bundle.main.url(forResource: "welcome", withExtension: "md"),
              let data = try? Data(contentsOf: url),
              let file = try? MarkdownFile(title: "欢迎使用轻页.md", data: data) else { newFile(); return }
        do { try show(file) }
        catch { NSApp.presentError(error) }
    }

    func open(_ urls: [URL]) {
        for item in urls {
            let url = item.standardizedFileURL.resolvingSymlinksInPath()
            do {
                guard item.isFileURL, readableExtensions.contains(item.pathExtension.lowercased()),
                      try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else {
                    throw DocumentError("请打开 Markdown 文档或 UTF-8 文本文件。")
                }
                if let editor = existing(url) {
                    editor.window.makeKeyAndOrderFront(nil)
                } else {
                    try show(MarkdownFile(url: url, data: Data(contentsOf: url)))
                }
                NSDocumentController.shared.noteNewRecentDocumentURL(url)
            } catch {
                let a = NSAlert()
                a.messageText = "无法打开“\(item.lastPathComponent)”"
                a.informativeText = error.localizedDescription
                a.runModal()
            }
        }
    }

    func openPanel() {
        let panel = NSOpenPanel()
        panel.title = "打开 Markdown 文档"
        panel.allowedContentTypes = fileTypes
        panel.allowsMultipleSelection = true
        panel.canChooseDirectories = false
        panel.directoryURL = front?.file.url?.deletingLastPathComponent()
        panel.begin { result in
            if result == .OK { self.open(panel.urls) }
        }
    }

    @objc private func choose(_ item: NSMenuItem) {
        if let url = item.representedObject as? URL { open([url]); return }
        guard let action = item.representedObject as? String else { return }
        switch action {
        case "new": newFile()
        case "open": openPanel()
        case "clearRecent": NSDocumentController.shared.clearRecentDocuments(nil)
        case "save", "saveAs": front?.save(asCopy: action == "saveAs")
        default: front?.command(action)
        }
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        guard let action = item.representedObject as? String else { return !quitting }
        if ["new", "open", "clearRecent"].contains(action) { return !quitting }
        guard let editor = front else { return false }
        return !quitting && editor.ready && !editor.busy
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        guard menu === recent else { return }
        menu.removeAllItems()
        let urls = NSDocumentController.shared.recentDocumentURLs
        for url in urls {
            let duplicate = urls.lazy.filter { $0.lastPathComponent == url.lastPathComponent }.count > 1
            let name = duplicate ? url.lastPathComponent + " — " + url.deletingLastPathComponent().lastPathComponent : url.lastPathComponent
            let item = menu.addItem(withTitle: name, action: #selector(choose(_:)), keyEquivalent: "")
            item.target = self
            item.toolTip = url.path
            item.representedObject = url
        }
        if urls.isEmpty {
            menu.addItem(withTitle: "暂无最近文档", action: nil, keyEquivalent: "")
        } else {
            menu.addItem(.separator())
            let clear = menu.addItem(withTitle: "清除菜单", action: #selector(choose(_:)), keyEquivalent: "")
            clear.target = self
            clear.representedObject = "clearRecent"
        }
    }

    private func makeMenus() {
        let bar = NSMenu()
        func submenu(_ title: String) -> NSMenu {
            let menu = NSMenu(title: title)
            bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = menu
            return menu
        }
        typealias Mod = NSEvent.ModifierFlags
        func action(_ menu: NSMenu, _ label: String, _ key: String, _ selector: Selector, _ flags: Mod = .command) {
            let item = menu.addItem(withTitle: label, action: selector, keyEquivalent: key)
            item.keyEquivalentModifierMask = flags
        }
        func cmd(_ menu: NSMenu, _ label: String, _ key: String, _ id: String, _ flags: Mod = .command) {
            let item = menu.addItem(withTitle: label, action: #selector(choose(_:)), keyEquivalent: key)
            item.keyEquivalentModifierMask = flags
            item.target = self
            item.representedObject = id
        }

        let app = submenu("轻页")
        action(app, "关于轻页", "", #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        app.addItem(.separator())
        action(app, "隐藏轻页", "h", #selector(NSApplication.hide(_:)))
        action(app, "隐藏其他", "h", #selector(NSApplication.hideOtherApplications(_:)), [.command, .option])
        action(app, "全部显示", "", #selector(NSApplication.unhideAllApplications(_:)))
        app.addItem(.separator())
        action(app, "退出轻页", "q", #selector(NSApplication.terminate(_:)))

        let file = submenu("文件")
        cmd(file, "新建", "n", "new")
        cmd(file, "打开…", "o", "open")
        recent.delegate = self
        file.addItem(withTitle: recent.title, action: nil, keyEquivalent: "").submenu = recent
        file.addItem(.separator())
        action(file, "关闭窗口", "w", #selector(NSWindow.performClose(_:)))
        cmd(file, "保存", "s", "save")
        cmd(file, "另存为…", "s", "saveAs", [.command, .shift])

        let edit = submenu("编辑")
        cmd(edit, "撤销", "z", "undo")
        cmd(edit, "重做", "z", "redo", [.command, .shift])
        edit.addItem(.separator())
        action(edit, "剪切", "x", #selector(NSText.cut(_:)))
        action(edit, "拷贝", "c", #selector(NSText.copy(_:)))
        action(edit, "粘贴", "v", #selector(NSText.paste(_:)))
        action(edit, "粘贴为纯文本", "v", #selector(NSTextView.pasteAsPlainText(_:)), [.command, .shift, .option])
        action(edit, "全选", "a", #selector(NSText.selectAll(_:)))
        edit.addItem(.separator())
        cmd(edit, "查找…", "f", "find")

        let format = submenu("格式")
        cmd(format, "粗体", "b", "bold")
        cmd(format, "斜体", "i", "italic")
        cmd(format, "下划线", "u", "underline")
        cmd(format, "删除线", "x", "strike", [.command, .shift])
        cmd(format, "清除格式", "\\", "clear", [.command, .shift])
        format.addItem(.separator())
        cmd(format, "插入链接…", "k", "link")

        let view = submenu("显示")
        cmd(view, "切换侧边栏", "s", "sidebar", [.command, .option])
        cmd(view, "切换源码", "m", "source", [.command, .shift])
        view.addItem(.separator())
        cmd(view, "放大", "=", "bigger")
        cmd(view, "缩小", "-", "smaller")
        cmd(view, "实际大小", "0", "resetZoom")
        view.addItem(.separator())
        action(view, "进入全屏幕", "f", #selector(NSWindow.toggleFullScreen(_:)), [.control, .command])

        let windows = submenu("窗口")
        action(windows, "最小化", "m", #selector(NSWindow.performMiniaturize(_:)))
        action(windows, "缩放", "", #selector(NSWindow.performZoom(_:)))
        windows.addItem(.separator())
        action(windows, "前置全部窗口", "", #selector(NSApplication.arrangeInFront(_:)))
        NSApp.mainMenu = bar
        NSApp.windowsMenu = windows
    }
}

MainActor.assumeIsolated {
    let application = NSApplication.shared
    let delegate = Qingye()
    application.setActivationPolicy(.regular)
    application.delegate = delegate
    withExtendedLifetime(delegate) { application.run() }
}
