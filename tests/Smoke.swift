// swiftc -swift-version 5 tests/Smoke.swift -o /tmp/qingye-smoke
// /tmp/qingye-smoke 轻页.app/Contents/Resources [/tmp/qingye.png]
import AppKit
import WebKit

private func fail(_ reason: String) -> Never {
    FileHandle.standardError.write(Data("FAIL \(reason)\n".utf8))
    exit(1)
}

@MainActor
final class Smoke: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private let frame = NSRect(x: 0, y: 0, width: 1100, height: 740)
    private var window: NSWindow!
    private var web: WKWebView!
    private var phase = "ready"
    private var changes: [Bool] = []
    private var welcome = ""

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard (2...3).contains(CommandLine.arguments.count) else {
            fail("Usage: qingye-smoke <Resources directory> [output.png]")
        }
        let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true).standardizedFileURL
        do {
            welcome = try String(contentsOf: root.appendingPathComponent("welcome.md"), encoding: .utf8)
        } catch { fail(error.localizedDescription) }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if #available(macOS 14, *) { config.preferences.inactiveSchedulingPolicy = .none }
        let bridge = config.userContentController
        bridge.add(self, name: "host")
        bridge.add(self, name: "testError")
        bridge.addUserScript(WKUserScript(source: """
            addEventListener('error', e => webkit.messageHandlers.testError.postMessage(
                e.message + ' at ' + e.filename + ':' + e.lineno));
            addEventListener('unhandledrejection', e =>
                webkit.messageHandlers.testError.postMessage(String(e.reason)));
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: frame, configuration: config)
        web.navigationDelegate = self
        window = NSWindow(contentRect: frame, styleMask: .borderless, backing: .buffered, defer: false)
        window.contentView = web
        window.makeFirstResponder(web)
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { fail("Timeout: \(self.phase)") }
        web.loadFileURL(root.appendingPathComponent("index.html"), allowingReadAccessTo: root)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        fail(error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { fail("WebContent terminated") }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "testError" { fail("JavaScript: \(message.body)") }
        guard let data = message.body as? [String: Any] else { return }
        switch data["action"] as? String {
        case "ready" where phase == "ready":
            phase = "welcome"
            Task {
                do { try await run() }
                catch { fail("\(phase): \((error as NSError).userInfo)") }
            }
        case "dirty":
            guard let dirty = data["dirty"] as? Bool else { fail("Missing dirty boolean") }
            changes.append(dirty)
        default: break
        }
    }

    @discardableResult
    private func js(_ body: String, _ args: [String: Any] = [:]) async throws -> String {
        let result = try await web.callAsyncJavaScript(body, arguments: args, in: nil, contentWorld: .page)
        return result as? String ?? ""
    }

    private func settle() async throws { try await Task.sleep(nanoseconds: 200_000_000) }

    private func snapshot(to path: String) async throws {
        let config = WKSnapshotConfiguration()
        config.afterScreenUpdates = true
        let image = try await web.takeSnapshot(configuration: config)
        guard let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
              let ctx = CGContext(data: nil, width: 1100, height: 740, bitsPerComponent: 8, bytesPerRow: 4400,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { fail("No snapshot") }
        ctx.interpolationQuality = .high
        ctx.draw(cg, in: frame)
        guard let bitmap = ctx.makeImage(),
              let png = NSBitmapImageRep(cgImage: bitmap).representation(using: .png, properties: [:])
        else { fail("No PNG") }
        try png.write(to: URL(fileURLWithPath: path), options: .atomic)
        guard png.count > 10_000 else { fail("Possibly blank snapshot: \(path)") }
        print("PASS snapshot 1100×740 \(path)")
    }

    private func run() async throws {
        try await js("""
            await window.editorHost.load({text, name: '欢迎使用轻页.md'});
            await document.fonts.ready;
            """, ["text": welcome])
        try await settle()
        let initial = try await js("return document.querySelector('.ProseMirror')?.innerText")
        guard !initial.isEmpty else { fail("Empty welcome editor") }
        if CommandLine.arguments.count == 3 {
            phase = "snapshot"
            try await snapshot(to: CommandLine.arguments[2])
        }

        phase = "load test"
        let input = "# 标题\n\n改这里，再保存。\n"
        try await js("await window.editorHost.load({text, name: '测试.md'})", ["text": input])
        try await settle()
        guard try await js("return window.editorHost.getText()") == input else { fail("Input changed on load") }
        changes.removeAll()

        // Yield to WebKit between selection and commands so ProseMirror sees selectionchange.
        let select = """
            const editor = document.querySelector('.ProseMirror');
            editor.focus();
            const walker = document.createTreeWalker(editor.querySelector('p'), NodeFilter.SHOW_TEXT);
            let node;
            while (node = walker.nextNode()) {
                const index = node.data.indexOf(needle);
                if (index < 0) continue;
                const selection = window.getSelection();
                selection.setBaseAndExtent(node, index, node, index + needle.length);
                return selection.toString();
            }
            """
        phase = "replace"
        guard try await js(select, ["needle": "改这里"]) == "改这里" else { fail("Cannot select original text") }
        try await settle()
        try await js("document.execCommand('insertText', false, '新内容')")
        try await settle()
        guard try await js(select, ["needle": "新内容"]) == "新内容" else { fail("Text insertion failed") }
        try await settle()
        phase = "bold"
        try await js("window.editorHost.command('bold')")
        try await settle()
        let output = try await js("return window.editorHost.getText()")
        guard output.trimmingCharacters(in: .newlines) == "# 标题\n\n**新内容**，再保存。" else {
            fail("Unexpected Markdown: \(output.debugDescription)")
        }
        guard changes.last == true else { fail("No dirty notification after editing: \(changes)") }
        print("PASS replace, bold, dirty")

        phase = "saved"
        try await js("window.editorHost.saved({name: '测试.md', text})", ["text": output])
        try await settle()
        guard try await js("return window.editorHost.getText()") == output else { fail("saved changed content") }
        guard changes.last == false else { fail("No clean notification after saved: \(changes)") }
        print("PASS saved, clean")
        exit(0)
    }
}

let app = NSApplication.shared
let delegate = MainActor.assumeIsolated { Smoke() }
app.setActivationPolicy(.prohibited)
app.delegate = delegate
app.run()
