import UIKit.UIGestureRecognizerSubclass
import Messages
import UIKit
import WebKit
import CryptoKit
import Security
import OSLog

// Observe contact without competing with the app's own tap, pan or text gestures.
private final class PreviewContact: UIGestureRecognizer {
    var changed: (() -> Void)?
    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        changed?()
        state = .failed
    }
}

final class MessagesViewController: MSMessagesAppViewController, WKNavigationDelegate, WKScriptMessageHandlerWithReply, UITextFieldDelegate {
    private let stack = UIStackView()
    private var showingExample = false
    private var directState: DirectPresentation?
    private var browser: WKWebView?
    private var canvasKeyboard: CanvasKeyboard?
    private var launchURL: URL?
    private var currentMessage: MSMessage?
    private var statusLabel: UILabel?
    private var field: UITextField?
    private var inbox: Inbox?
    private var inboxAccount: String?
    private var poll: Task<Void, Never>?
    private var mirrorKey: String?
    private var publisher: Task<Void, Never>?
    private var items: [Inbox.Item] = []
    private var selection: UUID?
    private var cancelChatReview: (() -> Void)?
    // Messages can create its draft preview without the active conversation's participants.
    // This association lasts only for this extension process and an unsent, locally staged draft.
    private static var stagedInbox: (url: URL, account: String)?


    override func viewDidLoad() {
        super.viewDidLoad()
        NotificationCenter.default.addObserver(self, selector: #selector(hostWillResign(_:)),
            name: .NSExtensionHostWillResignActive, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(hostDidResume(_:)),
            name: .NSExtensionHostDidBecomeActive, object: nil)
        view.backgroundColor = .systemBackground
        stack.axis = .vertical
        stack.spacing = 8
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: safe.topAnchor, constant: 6),
            stack.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 8),
            stack.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -8),
            stack.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -4)
        ])
    }

    override func willBecomeActive(with conversation: MSConversation) {
        super.willBecomeActive(with: conversation)
        showingExample = false
        closeBrowser()
        bind(conversation)
        launchURL = validLaunch(conversation.selectedMessage?.url)
        currentMessage = conversation.selectedMessage
        display()
    }

    override func didSelect(_ message: MSMessage, conversation: MSConversation) {
        super.didSelect(message, conversation: conversation)
        showingExample = false
        closeBrowser()
        bind(conversation)
        currentMessage = message
        launchURL = validLaunch(message.url)
        display()
    }

    override func didTransition(to presentationStyle: MSMessagesAppPresentationStyle) {
        super.didTransition(to: presentationStyle)
        display()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if presentationStyle == .transcript { poll?.cancel() }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if presentationStyle == .transcript, Inbox.Reply(currentMessage?.url) != nil { display() }
    }

    override func willResignActive(with conversation: MSConversation) {
        super.willResignActive(with: conversation)
        closeDirect()
        closeBrowser()
        poll?.cancel()
        selection = nil
    }

    private var suspendedView = false

    @objc private func hostWillResign(_ note: Notification) {
        guard note.object as? NSExtensionContext === extensionContext, browser != nil || directState != nil else { return }
        suspendedView = true
        closeDirect()
        closeBrowser()
    }

    @objc private func hostDidResume(_ note: Notification) {
        guard note.object as? NSExtensionContext === extensionContext, suspendedView else { return }
        suspendedView = false
        if browser == nil && (showingExample || launchURL != nil || currentMessage?.url.map(DirectCard.recognizes)==true) { display() }
    }

    private func closeBrowser() {
        canvasKeyboard?.close()
        canvasKeyboard = nil
        publisher?.cancel()
        publisher = nil
        cancelChatReview?()
        guard let page = browser else { return }
        browser = nil
        #if MCP_NATIVE_CHAT_QA
        page.configuration.userContentController.removeScriptMessageHandler(forName: "compose", contentWorld: .page)
        #endif
        finishPage(page) {}
    }
    private func closeDirect() {
        directState?.close(retire:finishPage)
        directState=nil
    }
    private func finishPage(_ page:WKWebView, _ completion:@escaping () -> Void) {
        // Keep WebKit attached while the View acknowledges resource-teardown. A detached
        // WKWebView can receive the request and still be suspended before its save completes.
        stack.removeArrangedSubview(page)
        page.isUserInteractionEnabled = false
        page.accessibilityElementsHidden = true
        page.removeFromSuperview()
        view.insertSubview(page, at: 0)
        page.alpha = 0.01
        let finished = DispatchSemaphore(value: 0)
        ProcessInfo.processInfo.performExpiringActivity(withReason: "Save MCP App state") { expired in
            if expired { finished.signal() }
            else { _ = finished.wait(timeout: .now() + 4) }
        }
        var retired=false
        func finish() {
            guard !retired else { return }
            retired=true
            page.stopLoading()
            page.removeFromSuperview()
            completion()
        }
        let release = DispatchWorkItem { finish() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 4, execute: release)
        page.callAsyncJavaScript("await window.closeMCPView?.()", arguments: [:], in: nil, in: .page) { _ in
            finished.signal()
            release.cancel()
            finish()
        }
    }

    private func clear() {
        for child in stack.arrangedSubviews {
            stack.removeArrangedSubview(child)
            child.removeFromSuperview()
        }
        statusLabel = nil
        field = nil
    }

    private func label(_ title: String) -> UILabel {
        let label = UILabel()
        label.numberOfLines = 0
        label.font = .preferredFont(forTextStyle: .body)
        label.text = title
        return label
    }

    private func button(_ title: String, _ action: Selector) -> UIButton {
        let button = UIButton(type: .system)
        button.setTitle(title, for: .normal)
        button.addTarget(self, action: action, for: .touchUpInside)
        return button
    }

    private func showReplyPreview(_ reply: Inbox.Reply) {
        let template = (currentMessage?.layout as? MSMessageLiveLayout)?.alternateLayout
            ?? currentMessage?.layout as? MSMessageTemplateLayout
        let title = label(template?.caption ?? currentMessage?.summaryText ?? "MCP Apps")
        title.font = .preferredFont(forTextStyle: .headline)
        title.numberOfLines = 3
        let detail = label(template?.subcaption ?? "")
        detail.font = .preferredFont(forTextStyle: .subheadline)
        detail.textColor = .secondaryLabel
        detail.numberOfLines = 3
        let action = label("Open app")
        action.font = .preferredFont(forTextStyle: .subheadline)
        action.textColor = .link
        for line in [title, detail, action] { line.adjustsFontForContentSizeCategory = true }
        let copy = UIStackView(arrangedSubviews: [title, detail, action])
        copy.axis = .vertical
        copy.spacing = 4
        let row = UIStackView(arrangedSubviews: [copy])
        row.alignment = .center
        row.spacing = 8
        let thumbnail = UIImageView()
        thumbnail.contentMode = .scaleAspectFit
        func showImage(_ image: UIImage) {
            thumbnail.image = image
            guard thumbnail.superview == nil else { return }
            row.addArrangedSubview(thumbnail)
            thumbnail.widthAnchor.constraint(equalTo: row.widthAnchor, multiplier: 0.40).isActive = true
            thumbnail.heightAnchor.constraint(equalTo: row.heightAnchor).isActive = true
        }
        if let image = template?.image { showImage(image) }
        let card = UIButton(type: .custom)
        card.backgroundColor = .secondarySystemBackground
        card.layer.cornerRadius = 14
        card.addTarget(self, action: #selector(expand), for: .touchUpInside)
        card.accessibilityIdentifier = "mcp-open-reply"
        card.accessibilityHint = "Opens the app in Messages"
        row.isUserInteractionEnabled = false
        row.translatesAutoresizingMaskIntoConstraints = false
        card.addSubview(row)
        // Messages overlays the app icon on the upper leading edge of live bubbles.
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 32),
            row.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -12),
            row.topAnchor.constraint(equalTo: card.topAnchor, constant: 12),
            row.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -12)
        ])
        func updateAccessibility() {
            detail.isHidden = detail.text?.isEmpty != false
            card.accessibilityLabel = [title.text, detail.text].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
        }
        func resetPreview(_ message: String = "Pair to open") {
            thumbnail.removeFromSuperview()
            if let image = template?.image { showImage(image) }
            title.text = template?.caption ?? currentMessage?.summaryText ?? "MCP Apps"
            detail.text = template?.subcaption ?? ""
            action.text = message
            card.accessibilityValue = message
            card.accessibilityHint = nil
            updateAccessibility()
        }
        updateAccessibility()
        stack.addArrangedSubview(card)
        // Only the active conversation's pairing can load the saved result thumbnail.
        if let source = inbox, source.matches(reply), let account = inboxAccount, Inbox.stored(account) == source {
            poll = Task { @MainActor [weak self] in
                var tag: String?
                var pollInterval: UInt64 = 3_000_000_000
                while !Task.isCancelled {
                    guard self?.inboxAccount == account, Inbox.Reply(self?.currentMessage?.url)?.id == reply.id else { return }
                    guard Inbox.stored(account) == source else { resetPreview(); return }
                    do {
                        let (saved, nextTag) = try await source.preview(reply, since: tag)
                        guard !Task.isCancelled else { return }
                        guard Inbox.stored(account) == source else { resetPreview(); return }
                        tag = nextTag
                        if let saved {
                            title.text = saved.caption
                            detail.text = saved.mirrored ? "Last viewed" : saved.subcaption
                            if let image = saved.thumbnail {
                                showImage(image)
                                card.accessibilityValue = saved.mirrored ? "Last viewed app preview" : "Includes a result image"
                            }
                            if saved.live {
                                action.text = saved.mirrored ? "Open app" : "Open & update preview"
                                card.accessibilityHint = "Opens the app and updates the picture in this paired conversation"
                            }
                            updateAccessibility()
                            pollInterval = saved.live ? 3_000_000_000 : 30_000_000_000
                        }
                    } catch let error as URLError where [.userAuthenticationRequired, .resourceUnavailable].contains(error.code) {
                        if !Task.isCancelled { resetPreview(error.code == .resourceUnavailable ? "Result expired or removed" : "Pair to open") }
                        return
                    } catch { if Task.isCancelled { return } }
                    try? await Task.sleep(nanoseconds: pollInterval)
                }
            }
        } else {
            resetPreview()
        }
    }

    private func validLaunch(_ url: URL?) -> URL? {
        guard let url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.user == nil, parts.password == nil, parts.query == nil,
              (parts.path == "/app" || parts.path.range(of: "^/v/[A-Za-z0-9_-]{32}/app$", options: .regularExpression) != nil), let host = parts.host,
              let key = parts.fragment, key.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil
        else { return nil }
        if parts.scheme == "https" { return url }
        #if targetEnvironment(simulator)
        if parts.scheme == "http", host == "127.0.0.1" { return url }
        #endif
        return nil
    }

    // Display only the origin. The path and fragment may contain an access key.
    private func reviewGateway(_ url: URL) -> Bool {
        guard let account = inboxAccount, let chat = activeConversation, !chat.remoteParticipantIdentifiers.isEmpty,
              self.account(for: chat) == account,
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let host = parts.encodedHost, !host.isEmpty, !host.contains("%") else {
            stack.addArrangedSubview(label("Open this link in its conversation."))
            return false
        }
        parts.encodedHost = host.lowercased()
        parts.path = ""
        parts.query = nil
        parts.fragment = nil
        if parts.scheme == "https" && parts.port == 443 { parts.port = nil }
        guard let origin = parts.url?.absoluteString else { return false }
        if sameOrigin(url, Inbox.stored(account)?.origin) || Inbox.approvedGateway(origin, account) { return true }

        stack.addArrangedSubview(label("Allow this conversation to open apps from " + origin + "?"))
        let allow = UIButton(type: .system)
        allow.setTitle("Allow gateway", for: .normal)
        let selected = currentMessage?.url, launch = launchURL
        allow.addAction(UIAction { [weak self, weak allow] _ in
            guard let self, let allow, allow.superview === self.stack, let chat = self.activeConversation,
                  self.account(for: chat) == account, self.inboxAccount == account,
                  self.currentMessage?.url == selected, self.launchURL == launch else { return }
            guard Inbox.approveGateway(origin, account) else {
                self.alert("This gateway approval could not be saved.")
                return
            }
            self.display()
        }, for: .touchUpInside)
        stack.addArrangedSubview(allow)
        stack.addArrangedSubview(button("Decline", #selector(choose)))
        return false
    }

    private func display() {
        guard isViewLoaded else { return }
        if showingExample && presentationStyle == .expanded { displayExample(); return }
        if displayDirectReply() { return }
        if presentationStyle == .transcript, inbox == nil, currentMessage?.isPending == true,
           let draft = Self.stagedInbox, currentMessage?.url == draft.url {
            inboxAccount = draft.account
            inbox = Inbox.stored(draft.account)
        }
        poll?.cancel()
        clear()
        if launchURL == nil, let reply = Inbox.Reply(currentMessage?.url) {
            if let account = inboxAccount { inbox = Inbox.stored(account) }
            if presentationStyle == .transcript {
                showReplyPreview(reply)
                if inbox == nil, reply.gateway != nil, let account = inboxAccount {
                    if let pending = pendingConnection(reply, account) {
                        watchConnection(pending, account, reply)
                    } else {
                        // Messages can leave two transcript controllers mounted while the
                        // expanded controller saves consent. Refresh the visible card too.
                        poll = Task { @MainActor [weak self] in
                            for _ in 0..<60 {
                                try? await Task.sleep(nanoseconds: 2_000_000_000)
                                guard !Task.isCancelled, let self, stillSelected(reply, account) else { return }
                                if Inbox.stored(account)?.matches(reply) == true || pendingConnection(reply, account) != nil {
                                    display()
                                    return
                                }
                            }
                        }
                    }
                }
            } else if let inbox, inbox.matches(reply) {
                stack.addArrangedSubview(label("Opening app…"))
                if selection == nil { openItem(Inbox.Item(id: reply.id, title: ""), inbox) }
            } else if reply.gateway != nil, let account = inboxAccount, Inbox.stored(account) == nil {
                if let origin = reply.gateway, reviewGateway(origin) { showConnection(reply, account) }
            } else {
                stack.addArrangedSubview(label("Pair this conversation with the original server to open this reply."))
                stack.addArrangedSubview(button("MCP Apps", #selector(choose)))
            }
            return
        }
        let boardCard = currentMessage?.url?.path.hasPrefix("/inbox/") == true && currentMessage?.url?.host == "mcp-apps.invalid"
        if let inbox, launchURL == nil, presentationStyle != .transcript || boardCard {
            showInbox(inbox)
            return
        }
        if presentationStyle == .transcript && (!boardCard || launchURL == nil) {
            let alternate = (currentMessage?.layout as? MSMessageLiveLayout)?.alternateLayout
            let preview = UIImageView(image: alternate?.image)
            preview.contentMode = .scaleAspectFit
            preview.accessibilityLabel = alternate?.caption ?? "MCP App preview"
            stack.addArrangedSubview(preview)
            stack.addArrangedSubview(button("Open app", #selector(expand)))
            return
        }
        if let current = validLaunch(currentMessage?.url), launchURL == nil {
            launchURL = current
        }
        if presentationStyle == .compact {
            stack.addArrangedSubview(button(launchURL == nil ? "Open MCP Apps" : "Resume session", #selector(expand)))
            stack.addArrangedSubview(UIView())
            return
        }
        if let launchURL, presentationStyle != .compact {
            guard reviewGateway(launchURL) else { return }
            let toolbar = UIStackView()
            toolbar.distribution = .equalSpacing
            let back = button(inbox == nil ? "Apps" : "Results", #selector(choose))
            back.accessibilityIdentifier = "mcp-return-to-results"
            toolbar.addArrangedSubview(back)
            let share = button("Share view", #selector(shareView))
            if presentationStyle == .expanded { toolbar.addArrangedSubview(share) }
            stack.addArrangedSubview(toolbar)
            if let browser { stack.addArrangedSubview(browser); return }
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            // ChatKit rejected confirmed plain-text sends on the verified receiver.
            // Keep this optional MCP capability out of the shipping profile.
            #if MCP_NATIVE_CHAT_QA
            config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "compose")
            #endif
            let keyboard = presentationStyle == .expanded ? CanvasKeyboard(configuration: config) : nil
            let page = WKWebView(frame: .zero, configuration: config)
            keyboard?.attach(to: page)
            canvasKeyboard = keyboard
            #if DEBUG
            if #available(iOS 16.4, *) { page.isInspectable = true }
            #endif
            page.navigationDelegate = self
            browser = page
            stack.addArrangedSubview(page)
            page.load(URLRequest(url: launchURL))
            if let reply = Inbox.Reply(currentMessage?.url), let source = inbox,
               source.matches(reply), let key = mirrorKey, let account = inboxAccount {
                publishFrames(page, reply: reply, source: source, account: account, key: key)
            }
        } else {
            let entry = UITextField()
            addExampleAndPrivacy()
            entry.borderStyle = .roundedRect
            entry.placeholder = "Session link from your Mac"
            entry.accessibilityLabel = "MCP session link"
            entry.autocorrectionType = .no
            entry.autocapitalizationType = .none
            entry.keyboardType = .URL
            entry.returnKeyType = .go
            entry.delegate = self
            field = entry
            stack.addArrangedSubview(entry)
            stack.addArrangedSubview(button(launchURL == nil ? "Open session" : "Resume session", #selector(openSession)))
            let status = label("")
            statusLabel = status
            stack.addArrangedSubview(status)
            stack.addArrangedSubview(UIView())
        }
    }

    private func publishFrames(_ page: WKWebView, reply: Inbox.Reply, source: Inbox, account: String, key: String) {
        publisher?.cancel()
        let contact = PreviewContact(target: nil, action: nil)
        contact.cancelsTouchesInView = false
        contact.delaysTouchesBegan = false
        contact.delaysTouchesEnded = false
        var nextCapture: TimeInterval = 0
        var interval: TimeInterval = 2
        var contactCount = 0
        var asleep: Task<Void, Never>?
        contact.changed = {
            contactCount &+= 1
            interval = 2
            let afterContact = ProcessInfo.processInfo.systemUptime + 0.5
            if afterContact < nextCapture {
                nextCapture = afterContact
                asleep?.cancel()
            }
        }
        page.addGestureRecognizer(contact)
        publisher = Task { @MainActor [weak self, weak page] in
            defer { page?.removeGestureRecognizer(contact) }
            var last: SHA256.Digest?
            while !Task.isCancelled {
                let now = ProcessInfo.processInfo.systemUptime
                if nextCapture > now {
                    let delay = UInt64((nextCapture - now) * 1_000_000_000)
                    let sleeper = Task<Void, Never> { try? await Task.sleep(nanoseconds: delay) }
                    asleep = sleeper
                    await withTaskCancellationHandler { await sleeper.value } onCancel: { sleeper.cancel() }
                    asleep = nil
                    continue
                }
                let observedContact = contactCount
                nextCapture = now + interval
                guard let self, let page, self.browser === page,
                      self.presentationStyle == .expanded, Inbox.stored(account) == source else { return }
                guard self.presentedViewController == nil, page.window != nil,
                      page.url?.path == "/v/" + reply.id + "/app", self.sameOrigin(page.url, source.origin) else { continue }
                do {
                    let probe = "window.mcpPreviewBounds?.()"
                    guard let bounds = try await page.evaluateJavaScript(probe) as? [CGFloat],
                          bounds.count == 6, bounds[4] > 0 else { continue }
                    let scale = page.bounds.width / bounds[4]
                    let rect = CGRect(x: bounds[0]*scale, y: bounds[1]*scale,
                                      width: bounds[2]*scale, height: bounds[3]*scale).intersection(page.bounds)
                    guard rect.width >= 8, rect.height >= 8 else { continue }
                    let config = WKSnapshotConfiguration()
                    config.rect = rect
                    // WebKit takes points, but JPEG limits apply to pixels. Pick
                    // the same pixel budget on standard and Retina displays.
                    let width = min(360, 480 * rect.width / rect.height)
                    config.snapshotWidth = NSNumber(value: Double(width / max(1, page.traitCollection.displayScale)))
                    let image = try await page.takeSnapshot(configuration: config)
                    guard let checked = try await page.evaluateJavaScript(probe) as? [CGFloat], checked == bounds,
                          !Task.isCancelled, self.browser === page, self.presentedViewController == nil,
                          Inbox.stored(account) == source,
                          let jpeg = image.jpegData(compressionQuality: 0.70), jpeg.count <= 128 * 1024 else { continue }
                    let digest = SHA256.hash(data: jpeg)
                    if digest != last {
                        try await source.publish(jpeg, reply: reply, mirrorKey: key)
                        last = digest
                        interval = 2
                    } else if observedContact == contactCount {
                        interval = min(interval * 2, 12)
                    }
                    if observedContact == contactCount { nextCapture = now + interval }
                } catch { if Task.isCancelled { return } }
            }
        }
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        openSession()
        return false
    }

    @objc private func expand() { requestPresentationStyle(.expanded) }

    @objc private func openSession() {
        if let input = field?.text, !input.isEmpty {
            let parsed = URL(string: input.trimmingCharacters(in: .whitespacesAndNewlines))
            if let parsed, let candidate = Inbox(pair: parsed), inboxAccount != nil {
                confirmPair(candidate)
                return
            }
            guard let url = validLaunch(parsed) else {
                statusLabel?.text = "Enter a complete MCP Apps session link."
                return
            }
            launchURL = url
        }
        guard launchURL != nil else { statusLabel?.text = "Enter the link printed by the gateway."; return }
        field?.resignFirstResponder()
        if presentationStyle == .expanded { display() } else { expand() }
    }

    @objc private func choose() {
        closeBrowser()
        selection = nil
        launchURL = nil
        mirrorKey = nil
        if presentationStyle != .transcript { currentMessage = nil }
        display()
    }

    private func account(for conversation: MSConversation) -> String {
        let participants = [conversation.localParticipantIdentifier.uuidString] + conversation.remoteParticipantIdentifiers.map(\.uuidString).sorted()
        return SHA256.hash(data: Data(participants.joined(separator: "/").utf8)).map { String(format: "%02x", $0) }.joined()
    }

    private func bind(_ conversation: MSConversation) {
        poll?.cancel()
        selection = nil
        mirrorKey = nil
        let account = account(for: conversation)
        inboxAccount = account
        inbox = Inbox.stored(account)
        items = []
    }

    private func pendingConnection(_ reply: Inbox.Reply, _ account: String) -> ReceiverInvitation? {
        guard let pending = ReceiverInvitation.load(account), pending.device.board == reply.board,
              pending.device.origin == reply.gateway else { return nil }
        return pending
    }

    private func stillSelected(_ reply: Inbox.Reply, _ account: String) -> Bool {
        guard inboxAccount == account, let selected = Inbox.Reply(currentMessage?.url) else { return false }
        return selected.board == reply.board && selected.id == reply.id && selected.gateway == reply.gateway
    }

    private func showConnection(_ reply: Inbox.Reply, _ account: String) {
        if let pending = pendingConnection(reply, account) {
            stack.addArrangedSubview(label("Waiting for your confirmation in this conversation."))
            if pending.expires > Date() {
                addConfirmationButton(pending, account, reply, title: "Prepare confirmation again")
            }
            watchConnection(pending, account, reply)
            return
        }
        stack.addArrangedSubview(label("Loading connection details…"))
        poll = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let offer = try await Inbox.invite(reply)
                guard !Task.isCancelled, stillSelected(reply, account) else { return }
                clear()
                stack.addArrangedSubview(label("Connect to \(offer.name) at \(offer.device.origin.absoluteString) to open private app replies in this conversation."))
                if !offer.approvedDomains.isEmpty {
                    stack.addArrangedSubview(label("Approved external destinations: " + offer.approvedDomains.joined(separator: ", ")))
                }
                stack.addArrangedSubview(label("Send the prepared confirmation in this chat."))
                addConfirmationButton(offer, account, reply, title: "Connect this conversation")
            } catch {
                guard !Task.isCancelled, stillSelected(reply, account) else { return }
                clear()
                stack.addArrangedSubview(label("Connection details are unavailable."))
                stack.addArrangedSubview(button("Try again", #selector(reloadReply)))
            }
        }
    }

    @objc private func reloadReply() { display() }

    private func addConfirmationButton(_ offer: ReceiverInvitation, _ account: String, _ reply: Inbox.Reply, title: String) {
        let connect = UIButton(type: .system)
        connect.setTitle(title, for: .normal)
        connect.addAction(UIAction { [weak self, weak connect] _ in
            guard let self, self.stillSelected(reply, account), let conversation = self.activeConversation,
                  self.account(for: conversation) == account, Inbox.stored(account) == nil else { return }
            guard offer.expires > Date() else { self.display(); return }
            do { try offer.save(account) } catch { self.alert("This device could not save its connection."); return }
            connect?.isEnabled = false
            conversation.insertText(offer.confirmation) { error in
                DispatchQueue.main.async {
                    guard self.stillSelected(reply, account) else { return }
                    if error != nil { connect?.isEnabled = true; self.alert("The confirmation could not be prepared.") }
                    else { self.dismiss() }
                }
            }
        }, for: .touchUpInside)
        stack.addArrangedSubview(connect)
    }

    private func watchConnection(_ offer: ReceiverInvitation, _ account: String, _ reply: Inbox.Reply) {
        poll = Task { @MainActor [weak self] in
            let candidate = Inbox(device: offer.device)
            while !Task.isCancelled {
                guard let self, stillSelected(reply, account) else { return }
                if let active = Inbox.stored(account), active.matches(reply) {
                    inbox = active
                    display()
                    return
                }
                guard ReceiverInvitation.load(account)?.device == offer.device else { return }
                do {
                    try await candidate.checkDevice()
                    guard !Task.isCancelled, stillSelected(reply, account),
                          ReceiverInvitation.load(account)?.device == offer.device,
                          Inbox.stored(account).map({ $0 == candidate }) ?? true else { return }
                    guard candidate.save(account, afterChannelConfirmation: true) || Inbox.stored(account) == candidate else {
                        if presentationStyle != .transcript {
                            clear()
                            stack.addArrangedSubview(label("Messages confirmed this conversation. The device could not save the connection."))
                            stack.addArrangedSubview(button("Try again", #selector(reloadReply)))
                        }
                        return
                    }
                    ReceiverInvitation.remove(account)
                    inbox = candidate
                    display()
                    return
                } catch let error as URLError where error.code == .userAuthenticationRequired && offer.expires <= Date() {
                    guard !Task.isCancelled, stillSelected(reply, account),
                          ReceiverInvitation.load(account)?.device == offer.device else { return }
                    ReceiverInvitation.remove(account)
                    display()
                    return
                } catch { }
                try? await Task.sleep(nanoseconds: 2_000_000_000)
            }
        }
    }

    private func confirmPair(_ candidate: Inbox) {
        guard let account = inboxAccount else { return }
        Task { @MainActor in
            do {
                let list = try await candidate.list()
                guard account == inboxAccount, presentedViewController == nil else { return }
                let domains = list.approvedDomains.joined(separator: ", ")
                let info = "Open results from \(list.name) at \(candidate.origin.absoluteString) for \(list.chatId) in this conversation. Opening a live preview updates its picture for this paired conversation." +
                    (domains.isEmpty ? "" : "\nApproved external destinations: " + domains)
                let confirm = UIAlertController(title: "Pair this conversation?", message: info, preferredStyle: .alert)
                confirm.addAction(UIAlertAction(title: "Cancel", style: .cancel))
                confirm.addAction(UIAlertAction(title: "Pair", style: .default) { _ in
                    guard self.inboxAccount == account, candidate.save(account) else { self.alert("Pairing could not be saved."); return }
                    self.inbox = candidate; self.items = list.items; self.display()
                })
                present(confirm, animated: true)
            } catch { alert("The pairing service is unavailable.") }
        }
    }

    private func showInbox(_ source: Inbox) {
        if presentationStyle == .transcript && currentMessage?.url?.path != "/inbox/" + source.identifier {
            stack.addArrangedSubview(label("Pair this inbox in MCP Apps."))
            return
        }
        let rows = UIStackView(); rows.axis = .vertical
        let scroll = UIScrollView()
        scroll.addSubview(rows); rows.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([rows.leadingAnchor.constraint(equalTo:scroll.contentLayoutGuide.leadingAnchor),
            rows.topAnchor.constraint(equalTo:scroll.contentLayoutGuide.topAnchor), rows.bottomAnchor.constraint(equalTo:scroll.contentLayoutGuide.bottomAnchor),
            rows.widthAnchor.constraint(equalTo:scroll.frameLayoutGuide.widthAnchor)])
        stack.addArrangedSubview(scroll)
        func render(_ results: [Inbox.Item]) {
            for child in rows.arrangedSubviews {child.removeFromSuperview()}
            if results.isEmpty {rows.addArrangedSubview(label("Waiting for an app result…"))}
            for item in results {
                let open = UIButton(type:.system); open.setTitle(item.title,for:.normal); open.accessibilityIdentifier = "mcp-result-" + item.id
                open.addAction(UIAction { [weak self] _ in self?.openItem(item, source) },for:.touchUpInside)
                rows.addArrangedSubview(open)
            }
        }
        render(items)
        if presentationStyle != .transcript {
            let controls = UIStackView(); controls.distribution = .equalSpacing
            controls.addArrangedSubview(button("Add inbox to chat", #selector(stageInbox)))
            addExampleAndPrivacy()
            controls.addArrangedSubview(button("Unpair", #selector(unpair)))
            stack.addArrangedSubview(controls)
        }
        poll = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                do {
                    guard let account = self?.inboxAccount, Inbox.stored(account) == source else {
                        self?.inbox = nil
                        self?.items = []
                        self?.display()
                        return
                    }
                    let next = try await source.list()
                    guard !Task.isCancelled, let self, self.inbox == source else { return }
                    if self.items != next.items { self.items = next.items; render(next.items) }
                } catch {
                    if !Task.isCancelled, let self {
                        self.items = []
                        render([])
                    }
                }
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
    }

    private func openItem(_ item: Inbox.Item, _ source: Inbox) {
        let attempt = UUID(); selection = attempt
        Task { @MainActor in
            do {
                let resolved = try await source.open(item.id)
                guard selection == attempt, inbox == source else { return }
                guard let url = validLaunch(resolved.url), url.path == "/v/" + item.id + "/app",
                      sameOrigin(url, source.origin) else { throw URLError(.badServerResponse) }
                mirrorKey = resolved.mirrorKey
                launchURL = url
                if presentationStyle == .compact { requestPresentationStyle(.expanded) } else { display() }
            } catch {
                guard selection == attempt else { return }
                selection = nil
                let message: String
                switch (error as? URLError)?.code {
                case .userAuthenticationRequired: message = "Pair this conversation again to open its results."
                case .resourceUnavailable: message = "This result expired or was removed."
                default: message = "Couldn’t reach this result. Try again when the service is available."
                }
                if Inbox.Reply(currentMessage?.url) != nil {
                    clear()
                    stack.addArrangedSubview(label(message))
                    if let code = (error as? URLError)?.code, code != .resourceUnavailable, code != .userAuthenticationRequired {
                        let retry = UIButton(type: .system)
                        retry.setTitle("Try again", for: .normal)
                        retry.addAction(UIAction { [weak self] _ in self?.openItem(item, source) }, for: .touchUpInside)
                        stack.addArrangedSubview(retry)
                    }
                    stack.addArrangedSubview(button("Results", #selector(choose)))
                } else {
                    alert(message)
                }
            }
        }
    }

    @objc private func stageInbox() {
        guard let inbox, let account = inboxAccount, let conversation = activeConversation else {return}
        let layout = MSMessageTemplateLayout(); layout.caption = "MCP Apps"
        let card = MSMessage(); card.layout = MSMessageLiveLayout(alternateLayout:layout)
        card.summaryText = "MCP Apps inbox"
        guard var parts = URLComponents(string: "https://mcp-apps.invalid/inbox/" + inbox.identifier) else { return }
        parts.queryItems = [URLQueryItem(name: "draft", value: UUID().uuidString)]
        guard let url = parts.url else { return }
        Self.stagedInbox = (url, account)
        card.url = url
        conversation.insert(card) { error in
            DispatchQueue.main.async {if error != nil {self.alert("The inbox could not be added.")} else {self.requestPresentationStyle(.compact)}}
        }
    }

    override func didStartSending(_ message: MSMessage, conversation: MSConversation) {
        super.didStartSending(message, conversation: conversation)
        if Self.stagedInbox?.url == message.url { Self.stagedInbox = nil }
    }

    override func didCancelSending(_ message: MSMessage, conversation: MSConversation) {
        super.didCancelSending(message, conversation: conversation)
        if Self.stagedInbox?.url == message.url { Self.stagedInbox = nil }
    }

    @objc private func unpair() {
        guard let account = inboxAccount else {return}
        ReceiverInvitation.remove(account)
        guard Inbox.remove(account) else { alert("This inbox could not be unpaired."); return }
        Self.stagedInbox = nil; inbox = nil; items = []; launchURL = nil; currentMessage = nil; display()
    }

    private func alert(_ message: String) {
        let controller = UIAlertController(title: "MCP Apps", message: message, preferredStyle: .alert)
        controller.addAction(UIAlertAction(title: "OK", style: .default))
        present(controller, animated: true)
    }

    @objc private func shareView() {
        guard let page = browser, let conversation = activeConversation else { return }
        page.callAsyncJavaScript("return await window.shareMCPView()", arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self else { return }
            guard case .success(let value) = result, let string = value as? String,
                  let url = self.validLaunch(URL(string: string)), self.sameOrigin(url, self.launchURL) else {
                self.alert("Open the app before sharing this view.")
                return
            }
            page.takeSnapshot(with: nil) { [weak self] image, error in
                guard let self, error == nil, let image else { self?.alert("The app preview is unavailable."); return }
                let alternate = MSMessageTemplateLayout()
                alternate.image = image
                alternate.caption = page.title ?? "MCP App"
                let message = MSMessage(session: self.currentMessage?.session ?? MSSession())
                message.layout = MSMessageLiveLayout(alternateLayout: alternate)
                message.url = url
                message.summaryText = alternate.caption
                conversation.insert(message) { error in
                    DispatchQueue.main.async {
                        if let error { self.alert(error.localizedDescription) }
                        else { self.requestPresentationStyle(.compact) }
                    }
                }
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        #if MCP_NATIVE_CHAT_QA
        guard message.name == "compose", message.frameInfo.isMainFrame, message.webView === browser,
              sameOrigin(message.frameInfo.request.url, launchURL), presentedViewController == nil, cancelChatReview == nil,
              let text = message.body as? String, !text.isEmpty, text.utf8.count <= 4096,
              let conversation = activeConversation else { replyHandler(false, nil); return }
        let destination = account(for: conversation)
        let review = UIView()
        review.backgroundColor = .systemBackground
        review.accessibilityViewIsModal = true
        review.translatesAutoresizingMaskIntoConstraints = false
        let heading = label("Send to this conversation?")
        heading.font = .preferredFont(forTextStyle: .headline)
        let body = UITextView()
        body.isEditable = false
        body.text = text
        body.font = .preferredFont(forTextStyle: .body)
        body.adjustsFontForContentSizeCategory = true
        let cancel = UIButton(type: .system)
        cancel.setTitle("Cancel", for: .normal)
        cancel.accessibilityIdentifier = "mcp-cancel-chat"
        let send = UIButton(type: .system)
        send.setTitle("Send message", for: .normal)
        send.accessibilityIdentifier = "mcp-confirm-chat"
        let actions = UIStackView(arrangedSubviews: [cancel, send])
        actions.distribution = .fillEqually
        let content = UIStackView(arrangedSubviews: [heading, body, actions])
        content.axis = .vertical
        content.spacing = 12
        content.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(review)
        review.addSubview(content)
        let safe = review.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            review.leadingAnchor.constraint(equalTo: view.leadingAnchor), review.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            review.topAnchor.constraint(equalTo: view.topAnchor), review.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            content.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16), content.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            content.topAnchor.constraint(equalTo: safe.topAnchor, constant: 12), content.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -8),
            actions.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
        ])
        UIAccessibility.post(notification: .screenChanged, argument: heading)
        cancelChatReview = { [weak self, weak review] in
            review?.removeFromSuperview()
            self?.cancelChatReview = nil
            replyHandler(false, nil)
        }
        cancel.addAction(UIAction { [weak self] _ in self?.cancelChatReview?() }, for: .touchUpInside)
        send.addAction(UIAction { [weak self, weak review] _ in
            guard let self, self.cancelChatReview != nil else { return }
            self.cancelChatReview = nil
            review?.removeFromSuperview()
            guard self.browser === message.webView, let current = self.activeConversation, self.account(for: current) == destination else {
                replyHandler(false, nil)
                return
            }
            current.sendText(text) { error in
                DispatchQueue.main.async {
                    replyHandler(error == nil, nil)
                    guard self.browser === message.webView, let active = self.activeConversation,
                          self.account(for: active) == destination else { return }
                    if let error {
                        let failure = error as NSError
                        Logger(subsystem: "org.agentpolyfill.MCPApps", category: "chat").error("Apple declined sendText, domain \(failure.domain, privacy: .public) code \(failure.code, privacy: .public)")
                        self.alert(error.localizedDescription)
                    } else { self.requestPresentationStyle(.compact) }
                }
            }
        }, for: .touchUpInside)
        #else
        replyHandler(false, nil)
        #endif
    }

    private func sameOrigin(_ a: URL?, _ b: URL?) -> Bool {
        guard let a, let b else { return false }
        return a.scheme == b.scheme && a.host == b.host && a.port == b.port
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let frame = action.targetFrame else { decisionHandler(.cancel); return }
        if frame.isMainFrame && !sameOrigin(action.request.url, launchURL) { decisionHandler(.cancel); return }
        decisionHandler(.allow)
    }

    override func contentSizeThatFits(_ size: CGSize) -> CGSize {
        presentationStyle == .transcript ? CGSize(width: min(310, size.width), height: 188) : super.contentSizeThatFits(size)
    }
}

extension MessagesViewController {
    // The Keychain key is already confined to this device. Messages can supply a
    // different local UUID after extension activation. Pin the one-to-one peer
    // and check that the selected card was actually sent by that participant.
    private func directAccount(_ chat:MSConversation, _ message:MSMessage?) -> String? {
        guard chat.remoteParticipantIdentifiers.count==1,let peer=chat.remoteParticipantIdentifiers.first,
              message?.senderParticipantIdentifier==peer else { return nil }
        return "peer/"+peer.uuidString.lowercased()
    }
    private func addExampleAndPrivacy() {
        stack.addArrangedSubview(button("Try Budget Allocator", #selector(tryExample)))
        stack.addArrangedSubview(button("Privacy policy", #selector(showPrivacy)))
    }

    @objc private func tryExample() {
        showingExample = true
        if presentationStyle == .expanded { display() }
        else { requestPresentationStyle(.expanded) }
    }

    private func displayExample() {
        if directState != nil { return }
        poll?.cancel()
        closeBrowser()
        clear()
        stack.addArrangedSubview(button("Done", #selector(finishExample)))
        // This marker exists only in the local view's lifecycle. Incoming messages never select the example.
        let state = DirectPresentation(message: URL(fileURLWithPath: "/bundled-budget"), account: "bundled")
        directState = state
        do {
            try state.openExample(templates: DirectCard.templates()) { [weak self, weak state] result in
                guard let self, let state, self.directState === state else { return }
                switch result {
                case .success(let page): self.stack.addArrangedSubview(page)
                case .failure(let error): self.stack.addArrangedSubview(self.label(error.localizedDescription))
                }
            }
        } catch { stack.addArrangedSubview(label(error.localizedDescription)) }
    }

    @objc private func finishExample() {
        closeDirect()
        showingExample = false
        display()
    }

    @objc private func showPrivacy() {
        guard let data = NSDataAsset(name: "MessagesPrivacy")?.data,
              let policy = String(data: data, encoding: .utf8) else { alert("Privacy policy unavailable."); return }
        let sheet = UIViewController()
        sheet.title = "Privacy policy"
        let text = UITextView()
        text.isEditable = false
        text.adjustsFontForContentSizeCategory = true
        text.font = .preferredFont(forTextStyle: .body)
        text.textContainerInset = UIEdgeInsets(top: 16, left: 16, bottom: 16, right: 16)
        text.text = policy
        sheet.view = text
        let nav = UINavigationController(rootViewController: sheet)
        sheet.navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [weak nav] _ in
            nav?.dismiss(animated: true)
        })
        present(nav, animated: true)
    }

    private func displayDirectReply() -> Bool {
        guard let url=currentMessage?.url,DirectCard.recognizes(url),let conversation=activeConversation
        else { closeDirect(); return false }
        let layout = (currentMessage?.layout as? MSMessageLiveLayout)?.alternateLayout
            ?? currentMessage?.layout as? MSMessageTemplateLayout
        let cardCaption = DirectCard.caption(template:layout?.caption, summary:currentMessage?.summaryText)
        let caption = cardCaption ?? "MCP app"
        if presentationStyle == .transcript {
            clear()
            stack.addArrangedSubview(label(caption))
            let open=UIButton(type:.system)
            open.setTitle("Open app",for:.normal)
            open.accessibilityIdentifier="mcp-open-reply"
            open.accessibilityLabel="Open "+caption
            open.addAction(UIAction { [weak self] _ in self?.requestPresentationStyle(.expanded) },for:.touchUpInside)
            stack.addArrangedSubview(open)
            return true
        }
        if presentationStyle == .compact { requestPresentationStyle(.expanded); return true }
        let peerAccount=directAccount(conversation,currentMessage)
        let account=peerAccount ?? ""
        if let state = directState, state.message == url, state.account == account,
           let prior = state.caption, let cardCaption, prior.utf8.elementsEqual(cardCaption.utf8) { return true }
        closeDirect()
        let state=DirectPresentation(message:url,account:account,caption:cardCaption)
        directState=state
        func show(_ view:UIView) {
            clear()
            let done=UIButton(type:.system)
            done.setTitle("Done",for:.normal)
            done.accessibilityIdentifier="direct-close"
            done.addAction(UIAction { [weak self] _ in self?.closeDirect(); self?.dismiss() },for:.touchUpInside)
            stack.addArrangedSubview(done);stack.addArrangedSubview(view)
        }
        do {
            guard peerAccount != nil else { throw DirectError.invalid }
            switch try DirectCard.parse(url) {
            case .invitation(let offer):
                let pin=try DirectDevice.pinnedSender(account,offer.source)
                let previous=pin==offer.sender ? nil : pin
                let description=previous==nil ? "Allow this conversation to open apps from " :
                    "The sender key changed. Confirm the change with the sender before replacing the connection to "
                show(label(description+offer.source.absoluteString+"?"))
                let connect=UIButton(type:.system)
                connect.setTitle(previous==nil ? "Connect this device" : "Replace connection",for:.normal)
                connect.addAction(UIAction { [weak self,weak connect] _ in
                    guard let self,self.directState === state,let chat=self.activeConversation,
                          self.directAccount(chat,self.currentMessage)==account else { return }
                    do {
                        let confirmation=try DirectDevice.enroll(offer,account,replacing:previous)
                        connect?.isEnabled=false
                        chat.insertText(confirmation) { [weak self,weak connect] error in
                            DispatchQueue.main.async {
                                if error==nil { self?.dismiss() }
                                else { connect?.isEnabled=true; self?.alert("The confirmation could not be prepared.") }
                            }
                        }
                    } catch { self.alert(error.localizedDescription) }
                },for:.touchUpInside)
                stack.addArrangedSubview(connect)
            case .result(let binding,let id,let payload):
                let device=try DirectDevice.lookup(account,binding)
                show(label("Opening app…"))
                state.open(payload:payload,id:id,key:try device.shared(),endpoint:device.source,templates:try DirectCard.templates()) { [weak self,weak state] result in
                    guard let self,let state,self.directState === state else { return }
                    switch result {
                    case .success(let page): show(page)
                    case .failure(let error): show(self.label(error.localizedDescription))
                    }
                }
            }
        } catch { show(label(error.localizedDescription)) }
        return true
    }
}
