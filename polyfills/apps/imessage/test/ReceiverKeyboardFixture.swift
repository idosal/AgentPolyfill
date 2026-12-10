// Added only to the receiver test copy. Record availability and transitions, never key values.
import GameController

extension MessagesViewController: UIGestureRecognizerDelegate {
    fileprivate func observeHardwareFocus(_ page: WKWebView) {
        let tap = UITapGestureRecognizer(target:self, action:#selector(probeCanvasFocus(_:)))
        tap.cancelsTouchesInView = false
        tap.delaysTouchesEnded = false
        tap.delegate = self
        page.addGestureRecognizer(tap)
    }

    @objc private func probeCanvasFocus(_ tap: UITapGestureRecognizer) {
        guard presentationStyle == .expanded, let page = browser, tap.view === page else { return }
        func ownsKeyboard(_ view: UIView) -> Bool {
            view.isFirstResponder || view.subviews.contains(where: ownsKeyboard)
        }
        if !ownsKeyboard(page) { page.becomeFirstResponder() }
        let log = Logger(subsystem:"org.agentpolyfill.input-qa", category:"receiver")
        let input = GCKeyboard.coalesced?.keyboardInput
        log.notice("Canvas tap. Hardware keyboard available: \(input != nil, privacy:.public). Native responder: \(ownsKeyboard(page), privacy:.public)")
        input?.keyChangedHandler = { [weak page] _, _, _, pressed in
            guard page?.window != nil else { return }
            log.notice("Hardware key transition. Pressed: \(pressed, privacy:.public)")
        }
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool { true }
}
