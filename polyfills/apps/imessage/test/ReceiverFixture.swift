// Appended to MessagesViewController.swift only in the receiver test's temporary simulator build.
extension MessagesViewController {
    private static let fixtureReplies = try! JSONDecoder().decode([[String: String]].self,
        from: Data(base64Encoded: "CAPTURED_REPLY_PAYLOADS")!)

    private func addFixtureControls() {
        // A received reply uses the unmodified receiver UI.
        guard launchURL == nil, Inbox.Reply(currentMessage?.url) == nil else { return }
        if presentationStyle == .compact {
            stack.addArrangedSubview(button("Expand simulator extension", #selector(expand)))
            if Self.fixtureReplies.contains(where: { $0["sendOnly"] != nil }) { return }
        }
        guard presentationStyle == .expanded || presentationStyle == .compact else { return }
        if presentationStyle == .expanded { stack.addArrangedSubview(button("Close simulator extension", #selector(closeFixture))) }
        for (index, payload) in Self.fixtureReplies.enumerated() {
            if payload["selectionOnly"] == nil {
                let send = UIButton(type: .system)
                send.setTitle("Send simulator reply " + String(index), for: .normal)
                send.addAction(UIAction { [weak self] _ in self?.sendFixture(payload) }, for: .touchUpInside)
                stack.addArrangedSubview(send)
            }
            if payload["sendOnly"] != nil { continue }

            let select = UIButton(type: .system)
            select.setTitle("Exercise selection callback " + String(index), for: .normal)
            select.addAction(UIAction { [weak self] _ in
                guard let self, let conversation = self.activeConversation else { return }
                self.didSelect(self.fixtureMessage(payload), conversation: conversation)
            }, for: .touchUpInside)
            stack.addArrangedSubview(select)
        }
    }

    @objc private func closeFixture() { dismiss() }

    private func fixtureMessage(_ payload: [String: String]) -> MSMessage {
        let layout = MSMessageTemplateLayout()
        layout.caption = payload["caption"]
        layout.subcaption = payload["subcaption"]
        if let encoded = payload["testImage"], let data = Data(base64Encoded: encoded) {
            layout.image = UIImage(data: data)
        }
        let message = MSMessage()
        message.layout = payload["layout"] == "live" ? MSMessageLiveLayout(alternateLayout: layout) : layout
        message.summaryText = layout.caption
        message.url = URL(string: payload["url"]!)
        return message
    }

    private func sendFixture(_ payload: [String: String]) {
        activeConversation?.send(fixtureMessage(payload)) { error in
            DispatchQueue.main.async {
                if let error { self.alert(error.localizedDescription) } else { self.dismiss() }
            }
        }
    }
}
