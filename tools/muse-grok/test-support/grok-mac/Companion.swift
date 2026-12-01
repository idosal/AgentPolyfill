import AppKit
import Foundation

// The owner can check publisher metadata on a private pipe without opening a network control port.
final class Companion: NSObject, NSApplicationDelegate {
    let reader = Process()
    let input = Pipe()
    let output = Pipe()
    var partial = Data()
    var window: NSWindow!
    var status = NSTextField(wrappingLabelWithString: "Starting the reader…")
    var refresh = NSButton()
    var copyKey = NSButton()
    var chatApproval = NSButton()
    var chatPreference: String { "publicChatApproval:" + profile.path }
    var clipboard: Process?
    var listening = false
    var observerIssue: String?
    let profile: URL
    let probe: Bool
    let node: URL?
    let cli: URL
    let observer: URL

    init(profile: URL, probe: Bool) {
        self.profile = profile
        self.probe = probe
        node = ["/opt/homebrew/bin/node", "/usr/local/bin/node"].first {
            FileManager.default.isExecutableFile(atPath: $0)
        }.map { URL(fileURLWithPath: $0) }
        let bundle = Bundle.main
        cli = bundle.resourceURL!.appendingPathComponent("polyfills/skills/grok-bot/owner-login/cli.mjs")
        observer = bundle.bundleURL.appendingPathComponent("Contents/Helpers/ObserveSavedPublisher")
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 560, height: 300),
            styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        window.title = "AgentPolyfill Connected Guides"
        refresh = NSButton(title: "Check publishers", target: self, action: #selector(check))
        copyKey = NSButton(title: "Copy connector key", target: self, action: #selector(copyHeader))
        refresh.isEnabled = false
        copyKey.isEnabled = false
        let buttons = NSStackView(views: [refresh, copyKey])
        chatApproval = NSButton(checkboxWithTitle: "I set Read public skill to Needs approval in Grok", target: self, action: #selector(updateChatApproval))
        chatApproval.toolTip = "Use Grok's approval card for public guides. Turn this off to ask on this Mac."
        chatApproval.state = UserDefaults.standard.bool(forKey: chatPreference) ? .on : .off
        chatApproval.isEnabled = false
        let layout = NSStackView(views: [buttons, chatApproval, status])
        layout.orientation = .vertical
        layout.alignment = .leading
        layout.spacing = 16
        layout.edgeInsets = NSEdgeInsets(top: 20, left: 20, bottom: 20, right: 20)
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.documentView = layout
        layout.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            layout.topAnchor.constraint(equalTo: scroll.contentView.topAnchor),
            layout.leadingAnchor.constraint(equalTo: scroll.contentView.leadingAnchor),
            layout.widthAnchor.constraint(equalTo: scroll.contentView.widthAnchor)
        ])
        window.contentView = scroll
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApplication.shared.activate(ignoringOtherApps: true)
        start()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        try? input.fileHandleForWriting.close()
    }
    func stopped(_ message: String) {
        if probe { FileHandle.standardError.write(Data((message + "\n").utf8)); exit(1) }
        listening = false
        status.stringValue = message
        refresh.isEnabled = false
        copyKey.isEnabled = false
    }
    func start() {
        guard let node else { stopped("Install Node.js 22.18 or later, then reopen the app."); return }
        do {
            let dir = profile.deletingLastPathComponent()
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true,
                attributes: [.posixPermissions: 0o700])
            reader.executableURL = node
            reader.arguments = [cli.path, "serve", profile.path, "--follow-grok", observer.path]
            var env = ["PATH": "/usr/bin:/bin", "HOME": NSHomeDirectory(),
                       "AGENTPOLYFILL_GROK_COMPANION": "1", "AGENTPOLYFILL_GROK_REMEMBER_URL": "1",
                       "PORT": probe ? "0" : "8787"]
            if ProcessInfo.processInfo.environment["AGENTPOLYFILL_GROK_CAPABILITY_TRACE"] == "1" {
                env["AGENTPOLYFILL_GROK_CAPABILITY_TRACE"] = "1"
            }
            if let tmp = ProcessInfo.processInfo.environment["TMPDIR"] { env["TMPDIR"] = tmp }
            if probe {
                // Never request Accessibility or open Grok in a headless packaging check.
                reader.arguments = [cli.path, "serve", profile.path]
            }
            reader.environment = env
            reader.standardInput = input
            reader.standardOutput = output
            reader.standardError = output
            output.fileHandleForReading.readabilityHandler = { [weak self] handle in
                let bytes = handle.availableData
                if bytes.isEmpty { handle.readabilityHandler = nil; return }
                DispatchQueue.main.async { self?.consume(bytes) }
            }
            reader.terminationHandler = { [weak self] _ in DispatchQueue.main.async {
                self?.stopped("Reader stopped. Check Node.js, Keychain access and whether another reader is already running.")
            }}
            try reader.run()
        } catch { stopped("Unable to launch the reader. Check the app installation and profile directory.") }
    }
    func consume(_ bytes: Data) {
        partial.append(bytes)
        if partial.count > 131072 { partial.removeAll(); return }
        while let end = partial.firstIndex(of: 10) {
            let line = String(decoding: partial[..<end], as: UTF8.self)
            partial.removeSubrange(...end)
            if line.hasPrefix("Listening on 127.0.0.1:") {
                listening = true
                if !probe {
                    copyKey.isEnabled = true
                    chatApproval.isEnabled = true
                    updateChatApproval()
                }
                check()
            } else if line.hasPrefix("{\"event\":\"grok-client-capabilities\",") {
                FileHandle.standardError.write(Data((line + "\n").utf8))
            } else if line.hasPrefix("Accessibility granted;") {
                observerIssue = nil
            } else if line.contains("Accessibility") || line.contains("desktop discovery stopped") {
                observerIssue = "Check Accessibility access for this app and keep Grok open."
                if !probe { status.stringValue = observerIssue! }
            } else if let obj = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                obj["event"] as? String == "publisher-status" {
                if probe {
                    guard let pubs = obj["publishers"] as? [[String: Any]], pubs.isEmpty else { stopped("Unexpected profile state."); return }
                    try? input.fileHandleForWriting.close()
                    reader.waitUntilExit()
                    print("Packaged reader started, returned an empty catalog on its private pipe, and exited.")
                    exit(reader.terminationStatus)
                }
                refresh.isEnabled = listening
                guard let pubs = obj["publishers"] as? [[String: Any]] else { status.stringValue = "Publisher list changed. Check again."; continue }
                let rows = pubs.compactMap { p -> String? in
                    guard let title = p["title"] as? String, let host = p["host"] as? String else { return nil }
                    let detail = (p["count"] as? Int).map { "\($0) available skills" } ?? (p["error"] as? String ?? "Unavailable")
                    return "\(title) (\(host)) — \(detail)"
                }
                var lines = ["Reader listening on 127.0.0.1:8787."]
                if let issue = observerIssue { lines.append(issue) }
                lines += rows.isEmpty ? ["No verified publishers. Open Connect apps in Grok and view your installed plugins."] : rows
                status.stringValue = lines.joined(separator: "\n")
            }
        }
    }
    @objc func updateChatApproval() {
        guard listening else { return }
        let enabled = chatApproval.state == .on
        let command = enabled ? "public-chat-approval-on" : "public-chat-approval-off"
        do {
            try input.fileHandleForWriting.write(contentsOf: Data((command + "\n").utf8))
            UserDefaults.standard.set(enabled, forKey: chatPreference)
        } catch { stopped("The reader is unavailable. Reopen the app.") }
    }
    @objc func check() {
        guard listening else { return }
        if !probe { refresh.isEnabled = false; status.stringValue = "Checking publisher catalogs…" }
        do { try input.fileHandleForWriting.write(contentsOf: Data("status\n".utf8)) }
        catch { stopped("The reader is unavailable. Reopen the app.") }
    }
    @objc func copyHeader() {
        guard listening, let node, clipboard?.isRunning != true else { return }
        let helper = Process()
        helper.executableURL = node
        helper.arguments = [cli.path, "copy-connector-key", profile.path]
        helper.environment = reader.environment
        let messages = Pipe()
        helper.standardOutput = messages
        helper.standardError = FileHandle.nullDevice
        messages.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil; return }
            DispatchQueue.main.async { self?.status.stringValue = "Paste the Authorization header in Grok within 90 seconds." }
        }
        helper.terminationHandler = { [weak self] child in DispatchQueue.main.async {
            if child.terminationStatus != 0 { self?.status.stringValue = "Could not copy the key. Check Keychain access." }
            self?.copyKey.isEnabled = self?.listening == true
        }}
        do { try helper.run(); clipboard = helper; copyKey.isEnabled = false }
        catch { status.stringValue = "Unable to copy the connector key." }
    }
}

let args = Array(CommandLine.arguments.dropFirst())
let probe = args.first == "--probe"
let profile: URL
if probe {
    guard args.count == 2, args[1].hasPrefix("/"), FileManager.default.fileExists(atPath: args[1]) else { exit(2) }
    profile = URL(fileURLWithPath: args[1])
} else if args.first == "--profile" {
    guard args.count == 2, args[1].hasPrefix("/") else { exit(2) }
    profile = URL(fileURLWithPath: args[1])
} else {
    let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    profile = dir.appendingPathComponent("AgentPolyfill/grok-publishers.json")
}
let companion = Companion(profile: profile, probe: probe)
if probe {
    DispatchQueue.main.asyncAfter(deadline: .now() + 25) { companion.stopped("Reader status timed out.") }
    companion.start()
    dispatchMain()
} else {
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    app.delegate = companion
    app.run()
}
