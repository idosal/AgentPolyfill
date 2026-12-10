import UIKit
import WebKit

/// Route hardware presses to a canvas the user selected inside the expanded WebView.
/// The isolated world shares DOM events with the app, but exposes no native API to its scripts.
final class CanvasKeyboard: UIView, UIKeyInput, WKScriptMessageHandler {
    private static let world = WKContentWorld.world(name: "MCP canvas keyboard")
    private static let handler = "canvasKeyboardFocus"
    private weak var page: WKWebView?
    private var targetFrame: WKFrameInfo?
    private var held = [Int: [String: Any]]()
    private let emptyKeyboard = UIView(frame: .zero)
    override var inputView: UIView? { emptyKeyboard }
    override var canBecomeFirstResponder: Bool { true }
    var hasText: Bool { false }

    // Selection stays in the document that received the real pointer event.
    // Leaving a canvas for an editor returns input to WebKit.
    private static let script = """
    (() => {
        let canvas;
        const select = value => window.webkit.messageHandlers.canvasKeyboardFocus.postMessage(value);
        // Some interactive canvases consume the tap before WebKit produces a click.
        addEventListener('pointerdown', event => {
            if (!event.isTrusted) return;
            const hit = event.composedPath()[0];
            const active = document.activeElement;
            canvas = hit instanceof HTMLCanvasElement ? hit :
                active instanceof HTMLCanvasElement && document.elementsFromPoint(event.clientX, event.clientY).includes(active) ? active : null;
            if (canvas && ((canvas.tabIndex < 0 && active !== canvas) ||
                canvas.isContentEditable || canvas.closest('[inert], [hidden]'))) canvas = null;
            select(!!canvas);
        }, true);
        // WebKit can reclaim the responder while focus moves out of an editor.
        // Reaffirm the same trusted selection once that tap has completed.
        addEventListener('click', event => {
            if (event.isTrusted && event.detail > 0 && canvas?.isConnected &&
                document.activeElement === canvas) select(true);
        }, true);
        addEventListener('focusin', event => {
            const target = event.target;
            const editor = target instanceof Element && (target.isContentEditable || target.matches('input,textarea,select'));
            if (editor || (canvas && target !== canvas && target !== document.body)) {
                canvas = null;
                select(false);
            }
        }, true);
        globalThis.deliverCanvasKey = data => {
            if (!canvas?.isConnected || document.hidden ||
                (document.activeElement !== canvas && document.activeElement !== document.body)) return;
            const {type, ...init} = data;
            canvas.dispatchEvent(new KeyboardEvent(type, {...init, bubbles:true, cancelable:true, composed:true}));
        };
    })();
    """

    init(configuration: WKWebViewConfiguration) {
        super.init(frame: .zero)
        isAccessibilityElement = false
        isUserInteractionEnabled = false
        let controller = configuration.userContentController
        controller.add(self, contentWorld: Self.world, name: Self.handler)
        controller.addUserScript(WKUserScript(source: Self.script, injectionTime: .atDocumentStart,
                                              forMainFrameOnly: false, in: Self.world))
    }

    required init?(coder: NSCoder) { nil }

    func attach(to webView: WKWebView) {
        page = webView
        webView.addSubview(self)
    }

    func close() {
        deselect()
        page?.configuration.userContentController.removeScriptMessageHandler(forName: Self.handler, contentWorld: Self.world)
        removeFromSuperview()
        page = nil
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === page, page?.window != nil, let selected = message.body as? Bool else { return }
        deselect()
        guard selected, !message.frameInfo.isMainFrame, !UIAccessibility.isVoiceOverRunning else { return }
        targetFrame = message.frameInfo
        if !becomeFirstResponder() { targetFrame = nil }
    }

    private func dispatch(_ data: [String: Any]) {
        guard let page, let targetFrame, page.window != nil else { return }
        page.callAsyncJavaScript("globalThis.deliverCanvasKey?.(data)", arguments: ["data": data],
                                 in: targetFrame, in: Self.world, completionHandler: nil)
    }

    private func releaseKeys() {
        for var key in held.values {
            key["type"] = "keyup"
            key["repeat"] = false
            dispatch(key)
        }
        held.removeAll()
        targetFrame = nil
    }

    override func resignFirstResponder() -> Bool {
        releaseKeys()
        return super.resignFirstResponder()
    }

    private func deselect() {
        releaseKeys()
        if isFirstResponder { _ = resignFirstResponder() }
    }

    // UIKit supplies USB usages. Preserve the layout-dependent character and the physical DOM code.
    private static let named: [Int: (String, String, Int)] = [
        40: ("Enter", "Enter", 13), 41: ("Escape", "Escape", 27), 42: ("Backspace", "Backspace", 8),
        43: ("Tab", "Tab", 9), 44: (" ", "Space", 32), 73: ("Insert", "Insert", 45),
        74: ("Home", "Home", 36), 75: ("PageUp", "PageUp", 33), 76: ("Delete", "Delete", 46),
        77: ("End", "End", 35), 78: ("PageDown", "PageDown", 34),
        79: ("ArrowRight", "ArrowRight", 39), 80: ("ArrowLeft", "ArrowLeft", 37),
        81: ("ArrowDown", "ArrowDown", 40), 82: ("ArrowUp", "ArrowUp", 38),
        224: ("Control", "ControlLeft", 17), 225: ("Shift", "ShiftLeft", 16), 226: ("Alt", "AltLeft", 18),
        228: ("Control", "ControlRight", 17), 229: ("Shift", "ShiftRight", 16), 230: ("Alt", "AltRight", 18)
    ]

    private func transition(_ press: UIPress, down: Bool) -> Bool {
        guard isFirstResponder, targetFrame != nil, let input = press.key, !input.modifierFlags.contains(.command) else { return false }
        let usage = input.keyCode.rawValue
        let name: String, code: String, legacy: Int
        switch usage {
        case 4...29:
            legacy = usage + 61
            name = input.characters
            code = "Key" + String(UnicodeScalar(legacy)!)
        case 30...39:
            let digit = (usage - 29) % 10
            legacy = 48 + digit
            name = input.characters
            code = "Digit" + String(digit)
        default:
            guard let mapped = Self.named[usage] else { return false }
            (name, code, legacy) = mapped
        }
        // Initialize the DOM's real legacy fields. Properties on an isolated-world JS wrapper
        // are invisible to legacy canvas engines in the page world.
        let event: [String: Any] = ["type": down ? "keydown" : "keyup", "code": code, "key": name,
                                    "keyCode": legacy, "which": legacy, "repeat": down && held[usage] != nil,
                                    "location": (224...226).contains(usage) ? 1 : ((228...230).contains(usage) ? 2 : 0),
                                    "shiftKey": input.modifierFlags.contains(.shift),
                                    "altKey": input.modifierFlags.contains(.alternate),
                                    "ctrlKey": input.modifierFlags.contains(.control)]
        if down { held[usage] = event } else { held.removeValue(forKey: usage) }
        dispatch(event)
        return true
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        let rest = presses.filter { !transition($0, down: true) }
        if !rest.isEmpty { super.pressesBegan(rest, with: event) }
    }
    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        let rest = presses.filter { !transition($0, down: false) }
        if !rest.isEmpty { super.pressesEnded(rest, with: event) }
    }
    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        let rest = presses.filter { !transition($0, down: false) }
        if !rest.isEmpty { super.pressesCancelled(rest, with: event) }
    }

    // Never relay paste, dictation or soft-keyboard text. Editors retain their WebKit input session.
    func insertText(_ text: String) {}
    func deleteBackward() {}
}
