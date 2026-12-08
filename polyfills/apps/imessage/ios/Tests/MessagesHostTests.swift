import XCTest
import XCUIAutomation
import Vision
import UIKit

final class MessagesHostTests: XCTestCase {
    private let messages = XCUIApplication(bundleIdentifier: "com.apple.MobileSMS")

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func element(_ name: String) -> XCUIElement {
        messages.descendants(matching: .any).matching(NSPredicate(format: "label == %@", name)).firstMatch
    }

    private func tapVisibleFrame(_ control: XCUIElement) {
        let center = CGVector(dx: control.frame.midX, dy: control.frame.midY)
        messages.coordinate(withNormalizedOffset: .zero).withOffset(center).tap()
    }

    private func tapSendText() throws {
        if #available(iOS 18, *) {
            tapVisibleFrame(messages.webViews.buttons["Send Text"].firstMatch)
            return
        }
        // On 17.5 the nested WebKit accessibility frame can lag the scrolled
        // document. Tap the text at its position in the actual simulator image.
        let image = try XCTUnwrap(XCUIScreen.main.screenshot().image.cgImage)
        let recognize = VNRecognizeTextRequest()
        recognize.recognitionLevel = .accurate
        try VNImageRequestHandler(cgImage: image).perform([recognize])
        var bounds: CGRect?
        for observation in recognize.results ?? [] {
            guard let candidate = observation.topCandidates(1).first,
                  let range = candidate.string.range(of: "Send Text", options: .caseInsensitive) else { continue }
            bounds = try candidate.boundingBox(for: range)?.boundingBox
            if bounds != nil { break }
        }
        let rect = try XCTUnwrap(bounds, "The Send Text control must be visible in Messages")
        let position = CGVector(dx: rect.midX, dy: 1 - rect.midY)
        messages.coordinate(withNormalizedOffset: position).tap()
    }

    private func openExtension(in participant: String = "+1 (888) 555-1212", relaunch: Bool = true, resetPair: Bool = true, example: Bool = false) throws {
        #if !targetEnvironment(simulator)
        throw XCTSkip("Uses Apple's prepopulated simulator conversation.")
        #endif
        if relaunch {
            if example { messages.activate() } else { messages.launch() }
        }
        for title in ["OK", "Continue", "Done"] {
            if messages.buttons[title].exists { messages.buttons[title].tap() }
        }
        let thread = messages.cells.containing(NSPredicate(format: "label BEGINSWITH %@", participant)).firstMatch
        if !messages.buttons[participant].exists && thread.waitForExistence(timeout: 2) { thread.tap() }
        let apps = messages.buttons["Apps"].firstMatch
        if !example || !apps.exists {
            XCTAssertTrue(messages.buttons[participant].waitForExistence(timeout: 3),
                          "Use the prepopulated simulator conversation.")
        }
        XCTAssertTrue(apps.waitForExistence(timeout: 5))
        apps.tap()
        let item = element("MCP Apps")
        for _ in 0..<3 {
            if item.exists && item.isHittable { break }
            let more = messages.buttons["More"].firstMatch
            if example && more.exists && more.isHittable { more.tap(); continue }
            let start = messages.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.83))
            let end = messages.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.29))
            start.press(forDuration: 0.12, thenDragTo: end)
            if item.waitForExistence(timeout: 1) && item.isHittable { break }
        }
        capture("Extension picker")

        XCTAssertTrue(item.exists && item.isHittable)
        item.tap()
        let pairField = messages.textFields["MCP session link"]
        let send = messages.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Send simulator reply ")).firstMatch
        let unpair = messages.buttons["Unpair"].firstMatch
        let expand = messages.buttons["Open MCP Apps"].firstMatch
        let fixtureExpand = messages.buttons["Expand simulator extension"].firstMatch
        let pickerCell = messages.cells.matching(NSPredicate(format: "label == %@", "MCP Apps")).firstMatch
        let started = ProcessInfo.processInfo.systemUptime
        var retriedPicker = false
        // The picker, compact controller and expanded controller appear independently.
        // On a busy simulator the compact controls can arrive after UIKit dismisses the keyboard.
        while ProcessInfo.processInfo.systemUptime - started < 55 {
            let demo = messages.buttons["Try Budget Allocator"].firstMatch
            if example && demo.exists && demo.isHittable { return }
            if resetPair && pairField.exists && pairField.isHittable { return }
            if !resetPair && send.exists && send.isHittable { return }
            if !example && resetPair && unpair.exists && unpair.isHittable {
                unpair.tap()
            } else if expand.exists && expand.isHittable {
                expand.tap()
            } else if fixtureExpand.exists && fixtureExpand.isHittable {
                fixtureExpand.tap()
            } else if !retriedPicker && ProcessInfo.processInfo.systemUptime - started > 6
                        && pickerCell.exists && pickerCell.isHittable {
                retriedPicker = true
                pickerCell.tap()
            }
            Thread.sleep(forTimeInterval: 0.45)
        }
        capture("Extension readiness timeout")
        if resetPair { XCTFail("The receiver pairing field did not appear after opening the extension") }
    }

    // Locate the five colored segments of the pinned Budget Allocator image in
    // the actual incoming cell pixels. Return the chart center as a tap target.
    private func visibleImage(in element: XCUIElement) -> UIImage? {
        guard element.exists else { return nil }
        let frame = element.frame
        let screen = XCUIScreen.main.screenshot().image
        let bounds = CGRect(origin: .zero, size: screen.size)
        guard !frame.isEmpty, bounds.contains(frame), let pixels = screen.cgImage else { return nil }
        let rect = frame.applying(CGAffineTransform(scaleX: screen.scale, y: screen.scale)).integral
        guard let crop = pixels.cropping(to: rect) else { return nil }
        return UIImage(cgImage: crop, scale: screen.scale, orientation: .up)
    }

    private func budgetChart(in image: UIImage?) -> CGVector? {
        guard let image else { return nil }
        let w = Int(image.size.width), h = Int(image.size.height)
        guard w > 0, h > 0, let cg = image.cgImage else { return nil }
        var pixels = [UInt8](repeating: 0, count: 4*w*h)
        let drawn = pixels.withUnsafeMutableBytes { bytes -> Bool in
            guard let ctx = CGContext(data: bytes.baseAddress, width: w, height: h, bitsPerComponent: 8,
                bytesPerRow: w*4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        guard drawn else { return nil }
        let swatches = [(0.71, -0.71, 59,130,246), (0.64, 0.77, 16,185,129),
                        (-0.90,0.44, 245,158,11), (-0.88,-0.47, 239,68,68), (-0.31,-0.95, 139,92,246)]
        for r in 6...30 where w > 2*r && h > 2*r {
            let samples = swatches.map { (dx, dy, red, green, blue) in
                (4 * (Int((dx * Double(r)).rounded()) + w * Int((dy * Double(r)).rounded())), red, green, blue)
            }
            for y in r..<(h-r) {
                for x in r..<(w-r) {
                    let mid = 4*(x + y*w)
                    if samples.allSatisfy({ (offset, red, green, blue) in
                        let pos = mid + offset
                        return abs(Int(pixels[pos])-red) < 30 && abs(Int(pixels[pos+1])-green) < 30 && abs(Int(pixels[pos+2])-blue) < 30
                    }) { return CGVector(dx: CGFloat(x)/CGFloat(w), dy: CGFloat(y)/CGFloat(h)) }
                }
            }
        }
        return nil
    }

    private func visibleText(in cell: XCUIElement) throws -> String {
        let source = cell.elementType == .cell ? visibleImage(in: cell) : cell.screenshot().image
        guard let image = source?.cgImage else { return "" }
        let read = VNRecognizeTextRequest()
        read.recognitionLevel = .accurate
        try VNImageRequestHandler(cgImage: image).perform([read])
        return (read.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
    }

    // Apple's two fictional participants share one simulated phone. Transport the same
    // provider card in both directions to exercise a copy outside the admitted DM.
    func testConnectReceivedReply() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        guard let endpoint = env["MCP_TEST_ENROLLMENT"], endpoint.hasPrefix("http://127.0.0.1:"),
              let address = URL(string: endpoint) else { throw XCTSkip("Requires the local confirmation relay") }
        XCTAssertEqual(env["MCP_PAIR_URL"], "")
        let sender = "+1 (888) 555-1212", receiver = "+1 (555) 564-8583"
        let transcript = messages.collectionViews["TranscriptCollectionView"]
        func select(_ peer: String) {
            if messages.buttons[peer].exists { return }
            if messages.buttons[sender].exists || messages.buttons[receiver].exists {
                messages.navigationBars.buttons.firstMatch.tap()
            }
            let thread = messages.cells.matching(NSPredicate(format:"label BEGINSWITH %@",peer)).firstMatch
            XCTAssertTrue(thread.waitForExistence(timeout: 5))
            thread.tap()
        }
        func marker(_ peer: String, _ text: String) -> XCUIElement {
            transcript.cells.matching(NSPredicate(format:"label BEGINSWITH %@ AND label CONTAINS %@",peer,text)).firstMatch
        }
        func sendCopy(from peer: String, to other: String) throws -> String {
            select(peer)
            let control = "App reply " + UUID().uuidString.prefix(6)
            let field = messages.textFields["messageBodyField"]
            field.tap(); field.typeText(control); messages.buttons["Send"].firstMatch.tap()
            try openExtension(in: peer, relaunch: false, resetPair: false)
            let submit = messages.buttons["Send simulator reply 0"]
            XCTAssertTrue(submit.waitForExistence(timeout: 12)); submit.tap()
            let send = messages.buttons["Send"].firstMatch
            if send.waitForExistence(timeout: 3) && send.isHittable { send.tap() }
            select(other)
            XCTAssertTrue(marker(other,control).waitForExistence(timeout: 6))
            return String(control)
        }
        func received(_ peer: String, _ control: String, requireLocked: Bool) throws -> XCUIElement {
            var found: XCUIElement?
            let wait = XCTNSPredicateExpectation(predicate:NSPredicate { _,_ in
                let cells = transcript.cells.allElementsBoundByIndex
                guard let start = cells.lastIndex(where:{ $0.label.hasPrefix(peer) && $0.label.contains(control) })
                else { return false }
                for cell in cells.dropFirst(start + 1) where cell.label.hasPrefix(peer) {
                    guard let image = self.visibleImage(in: cell) else { continue }
                    let hasChart = self.budgetChart(in: image) != nil
                    let action = cell.buttons["mcp-open-reply"]
                    let text = (try? self.visibleText(in: cell)) ?? ""
                    let locked = !hasChart && ((action.exists && action.value as? String == "Pair to open")
                        || text.localizedCaseInsensitiveContains("Pair to open"))
                    // A restored result can already have an edited thumbnail. Find that
                    // same received app card even when its chart differs from the original.
                    let appCard = action.exists || hasChart || text.localizedCaseInsensitiveContains("Open app")
                        || text.localizedCaseInsensitiveContains("Open & update preview")
                    if locked || (!requireLocked && appCard) {
                        found = cell; return true
                    }
                }
                return false
            },object:nil)
            XCTAssertEqual(XCTWaiter.wait(for:[wait], timeout:35),.completed)
            return try XCTUnwrap(found)
        }
        func connect(_ peer: String, _ other: String, _ control: String, _ number: String) throws {
            let cell = try received(peer, control, requireLocked:true)
            cell.coordinate(withNormalizedOffset:CGVector(dx:0.45,dy:0.6)).tap()
            let allow = messages.buttons["Allow gateway"]
            if allow.waitForExistence(timeout: 2) { allow.tap() }
            let button = messages.buttons["Connect this conversation"]
            XCTAssertTrue(button.waitForExistence(timeout:15))
            capture("Connection review " + number.suffix(4))
            button.tap()
            let send = messages.buttons["Send"].firstMatch
            XCTAssertTrue(send.waitForExistence(timeout:10))
            let body = messages.textFields["messageBodyField"]
            let content = try XCTUnwrap(body.value as? String)
            let pattern = #"Connect MCP Apps [A-Za-z0-9_-]{22}"#
            XCTAssertNotNil(content.range(of:"^" + pattern + "$",options:.regularExpression))
            send.tap()
            select(other)
            let delivered = marker(other,content)
            XCTAssertTrue(delivered.waitForExistence(timeout:8), "Confirmation must arrive from the other participant")
            let label = delivered.label
            let range = try XCTUnwrap(label.range(of:pattern,options:.regularExpression))
            var request = URLRequest(url:address)
            request.httpMethod = "POST"
            request.httpBody = try JSONSerialization.data(withJSONObject:["text":String(label[range]),"participant":number])
            request.setValue("application/json",forHTTPHeaderField:"Content-Type")
            let done = expectation(description:"Relay delivered confirmation")
            URLSession.shared.dataTask(with:request) { _,resp,error in
                XCTAssertNil(error); XCTAssertEqual((resp as? HTTPURLResponse)?.statusCode,200); done.fulfill()
            }.resume()
            wait(for:[done],timeout:12)
        }

        messages.launch()
        for peer in [sender,receiver] {
            select(peer)
            try openExtension(in:peer,relaunch:false)
            messages.buttons["Close simulator extension"].tap()
        }
        let copy = try sendCopy(from:receiver,to:sender)
        try connect(sender,receiver,copy,"+15555648583")
        let original = try sendCopy(from:sender,to:receiver)
        try connect(receiver,sender,original,"+18885551212")
        select(receiver)
        let unlocked = try received(receiver,original,requireLocked:false)
        capture("Before tapping received reply 0")
        unlocked.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.55)).tap()
        let slider = messages.webViews.sliders.firstMatch
        XCTAssertTrue(slider.waitForExistence(timeout:45))
        try changeReceivedBudget()
        capture("Original app from received reply 0")
        messages.buttons["mcp-return-to-results"].tap()
        messages.buttons["Close simulator extension"].tap()
        select(sender)
        let locked = try received(sender,copy,requireLocked:true)
        capture("Forwarded copy after owner connected")
        locked.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.55)).tap()
        let waiting = messages.staticTexts["Waiting for your confirmation in this conversation."]
        XCTAssertTrue(waiting.waitForExistence(timeout:8) || messages.buttons["Connect this conversation"].exists)
        XCTAssertFalse(messages.webViews.firstMatch.exists)
    }

    func testReceivedAgentReply() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        guard let text = env["MCP_REPLY_CAPTIONS"],
              let pair = env["MCP_PAIR_URL"] else { throw XCTSkip("Run the receiver fixture.") }
        let captions = try JSONDecoder().decode([String].self, from: Data(text.utf8))
        let previews = try env["MCP_REPLY_PREVIEWS"].map { try JSONDecoder().decode([String].self, from: Data($0.utf8)) }
        let app = env["MCP_RECEIVER_APP"] ?? "budget"
        var missing: [String] = []
        let senderThread = "+1 (888) 555-1212", receiverThread = "+1 (555) 564-8583"
        func threads() {
            if messages.buttons[senderThread].exists || messages.buttons[receiverThread].exists {
                messages.navigationBars.buttons.firstMatch.tap()
            }
        }
        func record(_ name: String) {
            capture(name)
            let tree = XCTAttachment(string: messages.debugDescription)
            tree.name = name + " accessibility"; tree.lifetime = .keepAlways; add(tree)
        }
        messages.launch()
        threads()
        try openExtension(in: receiverThread, relaunch: false)
        if app != "unpaired" {
            let pairField = messages.textFields["MCP session link"]
            pairField.tap()
            if let driver = env["MCP_TEST_HARDWARE_KEYS"] {
                try signalLocalBarrier(driver + "/two")
                XCTAssertEqual(pairField.value as? String, "2",
                              "Mac key must first reach the extension’s native text field")
                pairField.typeText(XCUIKeyboardKey.delete.rawValue)
            }
            pairField.typeText(pair + "\n")
            XCTAssertTrue(messages.alerts.buttons["Pair"].waitForExistence(timeout: 10))
            messages.alerts.buttons["Pair"].tap()
            if !messages.buttons["Unpair"].waitForExistence(timeout: 10) {
                record("Receiver after pairing confirmation")
                XCTFail("Receiver did not confirm saved pairing")
                return
            }
        }
        messages.buttons["Close simulator extension"].tap()
        // Start from an established conversation, as when a person asks the agent for a result.
        let runID = UUID().uuidString.prefix(6)
        let prompts = ["qr": "Make my QR code. ", "budget": "Show my budget. ", "unpaired": "Show my budget. ", "doom": "Open shareware DOOM. ",
                       "doom-probe": "Open shareware DOOM. "]
        let request = (prompts[app] ?? "Show my map. ") + runID
        let requestField = messages.textFields["messageBodyField"]
        requestField.tap()
        requestField.typeText(request)
        messages.buttons["Send"].firstMatch.tap()
        for (offset, caption) in captions.enumerated() {
            let index = String(offset)
            threads()
            let sender = messages.cells.containing(NSPredicate(format: "label CONTAINS %@", senderThread)).firstMatch
            XCTAssertTrue(sender.waitForExistence(timeout: 5)); sender.tap()
            let inbound = messages.descendants(matching: .any).matching(NSPredicate(
                format: "label BEGINSWITH %@ AND label CONTAINS %@", senderThread, request)).firstMatch
            XCTAssertTrue(inbound.waitForExistence(timeout: 6), "The simulated agent must first receive the request")
            // This control must traverse the same synthetic conversation as the following app reply.
            let control = "Receiver control " + index + " " + runID
            let field = messages.textFields["messageBodyField"]
            field.tap(); field.typeText(control); messages.buttons["Send"].firstMatch.tap()
            try openExtension(in: senderThread, relaunch: false, resetPair: false)
            let sendFixture = messages.buttons["Send simulator reply " + index]
            if !sendFixture.waitForExistence(timeout: 8) {
                // An extension installed over the previous test copy can leave an empty
                // sheet in Messages. Reopen the sender before submitting any message.
                messages.terminate()
                try openExtension(in: senderThread, resetPair: false)
            }
            XCTAssertTrue(sendFixture.waitForExistence(timeout: 10), "The isolated simulator sender must be ready")
            sendFixture.tap()
            let commit = messages.buttons["Send"].firstMatch
            if commit.waitForExistence(timeout: 4) && commit.isHittable { commit.tap() }
            if messages.alerts.firstMatch.waitForExistence(timeout: 2) {
                record("Native send alert " + index)
                messages.alerts.firstMatch.buttons.firstMatch.tap()
                let remove = messages.buttons["Remove app from message"]
                if remove.exists { remove.tap() }
            }
            threads()
            let recipient = messages.cells.containing(NSPredicate(format: "label CONTAINS %@", receiverThread)).firstMatch
            XCTAssertTrue(recipient.waitForExistence(timeout: 5)); recipient.tap()
            let received = messages.descendants(matching: .any)
            XCTAssertTrue(received.matching(NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@",
                receiverThread, control)).firstMatch.waitForExistence(timeout: 6), "Peer did not receive the text control")
            record("Received conversation " + index)
            // On iOS 17 the sender is on the transcript cell and the caption is on its child link.
            // The unique preceding text also excludes identical captions from previous runs.
            let transcript = messages.collectionViews["TranscriptCollectionView"]
            var bubble: XCUIElement?
            var receivedCell: XCUIElement?
            var chart: CGVector?
            let live = env["MCP_LIVE_REPLIES"] == "1"
            let artwork = env["MCP_BUDGET_ARTWORK"] == "1"
            let delayed = index == "0" ? env["MCP_TEST_RELEASE_SNAPSHOT"] : nil
            let arrival = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                let cells = transcript.cells.allElementsBoundByIndex
                guard let marker = cells.lastIndex(where: { $0.label.hasPrefix(receiverThread) && $0.label.contains(control) }) else {
                    return false
                }
                for cell in cells.dropFirst(marker + 1) where cell.label.hasPrefix(receiverThread) {
                    if live {
                        if artwork && delayed == nil {
                            guard let point = self.budgetChart(in: self.visibleImage(in: cell)) else { continue }
                            chart = point
                        }
                        let button = cell.buttons["mcp-open-reply"]
                        if app == "unpaired" {
                            // A transcript extension without the pairing can receive only the
                            // opaque reply reference. Its public fallback identifies the action.
                            let requiresPair = button.exists && (button.value as? String) == "Pair to open"
                            if !requiresPair && !((try? self.visibleText(in: cell)) ?? "").localizedCaseInsensitiveContains("Pair to open") { continue }
                        } else if !(button.exists && button.label.contains(caption)) && !((try? self.visibleText(in: cell)) ?? "").localizedCaseInsensitiveContains(caption) { continue }
                        receivedCell = cell
                        bubble = button.exists ? button : cell
                        return true
                    }
                    let link = cell.links.matching(NSPredicate(format: "label CONTAINS %@", caption)).firstMatch
                    if link.exists {
                        receivedCell = cell
                        bubble = link
                        return true
                    }
                    if cell.label.contains(caption) {
                        receivedCell = cell
                        bubble = cell
                        return true
                    }
                }
                return false
            }, object: nil)
            let delivered = XCTWaiter.wait(for: [arrival], timeout: live ? 20 : 8) == .completed
            if delivered, let bubble {
                if let previews, app != "unpaired" {
                    let cell = try XCTUnwrap(receivedCell)
                    let detail = String((previews[offset].components(separatedBy: " · ").first ?? previews[offset]).prefix(32))
                    let preview = cell.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", detail)).firstMatch
                    if !cell.label.contains(detail) && !preview.exists {
                        let visible = try visibleText(in: cell)
                        XCTAssertTrue(visible.localizedCaseInsensitiveContains(detail), "Missing preview in received bubble. Read: " + visible)
                    }
                }
                if let delayed {
                    let cell = try XCTUnwrap(receivedCell)
                    XCTAssertNil(budgetChart(in: visibleImage(in: cell)))
                    capture("Received reply awaiting preview " + index)
                    try signalLocalBarrier(delayed)
                    let ready = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                        chart = self.budgetChart(in: self.visibleImage(in: cell))
                        return chart != nil
                    }, object: nil)
                    XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 25), .completed,
                                   "The already received bubble must acquire the original app snapshot")
                }
                if app == "unpaired" {
                    let cell = try XCTUnwrap(receivedCell)
                    let visible = try XCTUnwrap(visibleImage(in: cell))
                    XCTAssertNil(budgetChart(in: visible), "Unpaired recipient saw the private chart")
                }
                capture("Before tapping received reply " + index)
                if let address = env["MCP_TEST_BEFORE_TAP"] {
                    try signalLocalBarrier(address)
                }
                if app == "qr", let cell = receivedCell {
                    // The result occupies the trailing thumbnail slot. verify-qr.py decodes
                    // this screenshot and the original WebView against this run's payload.
                    cell.coordinate(withNormalizedOffset: CGVector(dx: 0.49, dy: 0.5)).tap()
                } else if let chart, let cell = receivedCell {
                    cell.coordinate(withNormalizedOffset: chart).tap()
                } else {
                    bubble.tap()
                }
            } else if live {
                record("Missing incoming live reply " + index)
                XCTFail("Incoming live reply did not display the expected caption and artwork")
                return
            } else {
                // Independently exercise the actual receiver callback and WebView. Only the temporary
                // sender build has this control. The received-message assertion still fails below.
                try openExtension(in: receiverThread, relaunch: false, resetPair: false)
                let fixture = messages.buttons["Exercise selection callback " + index]
                XCTAssertTrue(fixture.waitForExistence(timeout: 6)); fixture.tap()
            }
            if app == "unpaired" {
                XCTAssertTrue(messages.staticTexts["Pair this conversation with the original server to open this reply."].waitForExistence(timeout: 15))
                XCTAssertFalse(messages.webViews.firstMatch.exists)
                capture("Pairing required after received tap " + index)
                continue
            }
            var originalBudget: String?
            if app == "qr" {
                let web = messages.webViews.firstMatch
                XCTAssertTrue(web.images["QR Code"].firstMatch.waitForExistence(timeout: 30),
                              "Expected the unchanged QR application to render the opening result")
                let shot = XCTAttachment(screenshot: web.screenshot())
                shot.name = "Original QR web view " + index
                shot.lifetime = .keepAlways
                add(shot)
            } else if app == "doom" || app == "doom-probe" {
                XCTAssertTrue(delivered, "DOOM must open from its received message")
                let web = messages.webViews.firstMatch
                XCTAssertTrue(web.waitForExistence(timeout: 10))
                try playDoom(web, verifyGameplay: app == "doom")
            } else if app == "budget" {
                let slider = messages.webViews.sliders.firstMatch
                XCTAssertTrue(slider.waitForExistence(timeout: 45), "Budget Allocator must render inside the received reply")
                originalBudget = try XCTUnwrap(slider.value as? String)
                if let probe = env["MCP_PREVIEW_PROBE"] {
                    try signalLocalBarrier(probe + "/idle-start")
                    Thread.sleep(forTimeInterval: 35)
                    try signalLocalBarrier(probe + "/edit")
                }
                try changeReceivedBudget()
            } else {
                XCTAssertTrue(delivered, "Map verification requires an actual received reply")
                let error = messages.webViews.staticTexts.matching(NSPredicate(
                    format: "label CONTAINS[c] %@", "rendering has stopped")).firstMatch
                let reason = messages.webViews.staticTexts.matching(NSPredicate(
                    format: "label CONTAINS[c] %@ AND label CONTAINS[c] %@", "unsafe-eval", "bindings")).firstMatch
                if app == "cesium-csp" {
                    XCTAssertTrue(error.waitForExistence(timeout: 35), "Expected Cesium's own renderer to report the known failure")
                    if !reason.exists {
                        let more = element("See more...")
                        if more.exists && more.isHittable { more.tap() }
                    }
                    XCTAssertTrue(reason.waitForExistence(timeout: 8), "Expected WebKit's binding evaluation diagnostic")
                    record("Published Cesium blocked by CSP " + index)
                } else {
                    let credits = messages.webViews.links["Cesium ion"].firstMatch
                    XCTAssertTrue(credits.waitForExistence(timeout: 30), "Cesium must load")
                    XCTAssertFalse(error.waitForExistence(timeout: 8), "Published Cesium stopped rendering")
                    // The original app sends bounds after a camera move. Its approval
                    // dialog is a functional signal that the renderer and bridge are live.
                    let decline = messages.webViews.buttons["Decline"].firstMatch
                    if decline.exists { decline.tap() }
                    let web = messages.webViews.firstMatch
                    let from = web.coordinate(withNormalizedOffset: CGVector(dx: 0.68, dy: 0.55))
                    let to = web.coordinate(withNormalizedOffset: CGVector(dx: 0.32, dy: 0.48))
                    from.press(forDuration: 0.16, thenDragTo: to)
                    XCTAssertTrue(decline.waitForExistence(timeout: 10), "Expected an app context update after moving the camera")
                    decline.tap()
                }
            }
            capture((delivered ? "Original app from received reply " : "Original app from callback fixture ") + index)
            if !delivered { missing.append(caption) }
            if env["MCP_VERIFY_MIRROR"] == "1" { Thread.sleep(forTimeInterval: 4) }
            messages.buttons["mcp-return-to-results"].tap()
            messages.buttons["Close simulator extension"].tap()
            if env["MCP_VERIFY_MIRROR"] == "1" {
                // Match the original reply after this run's control marker; previous
                // replies may carry exactly the same caption.
                var updatedCell: XCUIElement?
                let updated = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                    let drawer = self.messages.buttons["Close simulator extension"]
                    guard !drawer.exists || !drawer.isHittable else { return false }
                    let cells = transcript.cells.allElementsBoundByIndex
                    guard let marker = cells.lastIndex(where: { $0.label.hasPrefix(receiverThread) && $0.label.contains(control) }) else { return false }
                    updatedCell = cells.dropFirst(marker + 1).first { cell in
                        let card = cell.buttons["mcp-open-reply"]
                        guard card.exists && card.isHittable && card.label.contains(caption) && (card.value as? String) == "Last viewed app preview" else { return false }
                        return app != "doom-probe" || self.hasCoverArt(in: cell.screenshot(), minimumFraction: 0.025)
                    }
                    return updatedCell != nil
                }, object: nil)
                let refreshed = XCTWaiter.wait(for: [updated], timeout: 15) == .completed
                XCTAssertTrue(refreshed, "Expected the same received bubble to display the captured app frame")
                let cellImage = XCTAttachment(screenshot: try XCTUnwrap(updatedCell).screenshot())
                cellImage.name = "Updated received reply " + index
                cellImage.lifetime = .keepAlways
                add(cellImage)
                capture("Updated transcript " + index)
                if let originalBudget, let probe = env["MCP_PREVIEW_PROBE"] {
                    try signalLocalBarrier(probe + "/visible")
                    for restart in [false, true] {
                        if restart {
                            try signalLocalBarrier(probe + "/restart-extension")
                            // Re-enter the same conversation so Messages remounts its transcript extensions.
                            threads()
                            let conversation = messages.cells.containing(NSPredicate(format: "label CONTAINS %@", receiverThread)).firstMatch
                            XCTAssertTrue(conversation.waitForExistence(timeout: 5))
                            conversation.tap()
                        }
                        let button = transcript.buttons.matching(NSPredicate(
                            format:"identifier == %@ AND label CONTAINS %@", "mcp-open-reply", caption)).firstMatch
                        if button.waitForExistence(timeout: 5) {
                            button.tap()
                        } else {
                            let cells = transcript.cells.allElementsBoundByIndex
                            let marker = try XCTUnwrap(cells.lastIndex { $0.label.hasPrefix(receiverThread) && $0.label.contains(control) })
                            let cell = try XCTUnwrap(cells.dropFirst(marker + 1).first { $0.label.hasPrefix(receiverThread) })
                            cell.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.5)).tap()
                        }
                        let slider = messages.webViews.sliders.firstMatch
                        XCTAssertTrue(slider.waitForExistence(timeout: 45), "Budget Allocator must render inside the received reply")
                        XCTAssertEqual(slider.value as? String, originalBudget)
                        capture(restart ? "Reopened Budget after extension restart" : "Reopened Budget from Last viewed")
                        messages.buttons["mcp-return-to-results"].tap()
                        messages.buttons["Close simulator extension"].tap()
                    }
                }
            }
        }
        XCTAssertTrue(missing.isEmpty, "Received transcript missing native replies: " + missing.joined(separator: ", "))
    }

    // The Arcade cover has a distinctive field of warm red/gold pixels. Sample
    // the incoming cell itself as well as the expanded app, so a blank JPEG fails.
    private func hasCoverArt(in shot: XCUIScreenshot, minimumFraction: Double) -> Bool {
        guard let cg = shot.image.cgImage else { return false }
        var pixels = [UInt8](repeating: 0, count: 48 * 64 * 4)
        let painted = pixels.withUnsafeMutableBytes { raw -> Bool in
            guard let ctx = CGContext(data: raw.baseAddress, width: 48, height: 64, bitsPerComponent: 8,
                                      bytesPerRow: 48*4, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: 48, height: 64))
            return true
        }
        guard painted else { return false }
        var warm = 0
        for i in stride(from: 0, to: pixels.count, by: 4) {
            let red = Int(pixels[i])
            if red - Int(pixels[i+2]) > 55 && red - Int(pixels[i+1]) > 15 { warm += 1 }
        }
        return Double(warm) > minimumFraction * 48 * 64
    }

    // The embed exposes its link before the visible cover and click handler are ready.
    private func playDoom(_ web: XCUIElement, verifyGameplay: Bool = true) throws {
        let cover = web.links.matching(NSPredicate(format: "label CONTAINS[c] %@", "screenshot")).firstMatch
        XCTAssertTrue(cover.waitForExistence(timeout: 22))
        func wait(_ seconds: Double, _ condition: @escaping () -> Bool) -> Bool {
            let expectation = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in condition() }, object: nil)
            return XCTWaiter.wait(for: [expectation], timeout: seconds) == .completed
        }
        func textHas(_ words: [String]) -> Bool {
            let text = ((try? visibleText(in: web)) ?? "").uppercased()
            return words.contains(where: text.contains)
        }
        XCTAssertTrue(wait(25, { self.hasCoverArt(in: web.screenshot(), minimumFraction: 0.17) }), "The Arcade game cover must paint")
        XCTAssertFalse(element("Game controls").exists, "Only the original Arcade view supplies game input")
        capture("Arcade cover ready")
        // This separate preview test returns with the painted cover visible.
        // The gameplay test below independently requires a responsive game.
        if !verifyGameplay { return }
        let center = web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.55))
        center.tap()
        // Archive.org's DOS menu waits for a physical number key before starting DOOM.
        if !wait(15, { textHas(["CHOOSE", "SOUND", "PRESS 1", "GRAVIS"]) }) {
            if hasCoverArt(in: web.screenshot(), minimumFraction: 0.17) { center.tap() }
            XCTAssertTrue(wait(180, { textHas(["CHOOSE", "SOUND", "PRESS 1", "GRAVIS"]) }), "Expected DOS sound setup")
        }
        capture("DOOM sound setup")
        center.tap() // The start link has been replaced by the focusable emulator canvas.
        let hardware = ProcessInfo.processInfo.environment["MCP_TEST_HARDWARE_KEYS"]
        func key(_ name: String, _ key: XCUIKeyboardKey, times: Int = 1) throws {
            if let hardware { try signalLocalBarrier(hardware + "/" + name) }
            else { for _ in 0..<times { web.typeKey(key, modifierFlags: []) } }
        }
        try key("two", XCUIKeyboardKey(rawValue: "2"))
        try key("enter", .return)
        Thread.sleep(forTimeInterval: 8)
        let leftPrompt = wait(18, { !textHas(["CHOOSE", "PRESS 1", "GRAVIS"]) })
        capture("DOOM after sound input")
        XCTAssertTrue(leftPrompt, "Keyboard input must dismiss the DOS sound prompt")
        try key("escape", .escape)
        Thread.sleep(forTimeInterval: 0.65)
        capture("DOOM after opening the menu")
        for _ in 0..<3 {
            try key("enter", .return)
            Thread.sleep(forTimeInterval: 0.7)
        }
        Thread.sleep(forTimeInterval: 5)
        capture("DOOM after choosing a new game")
        try key("tab", .tab)
        Thread.sleep(forTimeInterval: 0.7)
        capture("DOOM map request before moving")
        XCTAssertTrue(textHas(["HANGAR","E1M1"]), "Expected the named Hangar automap")
        let before = try mapLines(web)
        try key("tab", .tab)
        try key("up", .upArrow, times: 10)
        try key("right", .rightArrow, times: 5)
        try key("up", .upArrow, times: 10)
        capture("DOOM Hangar after moving")
        try key("tab", .tab)
        Thread.sleep(forTimeInterval: 0.7)
        capture("DOOM Hangar map after moving")
        let after = try mapLines(web)
        XCTAssertGreaterThan(min(before.count,after.count),50)
        let changed = Double(before.symmetricDifference(after).count) / Double(max(1,before.union(after).count))
        XCTAssertGreaterThan(changed,0.25,"Movement must shift the Hangar automap walls")
        print("Hangar automap red wall pixels before \(before.count), after \(after.count), changed fraction \(changed)")
        try key("tab", .tab)
    }

    // The classic automap follows the player. Sample only red wall pixels in
    // the viewport's centre, away from the status bar, weapon and host controls.
    private func mapLines(_ web: XCUIElement) throws -> Set<Int> {
        let image = try XCTUnwrap(web.screenshot().image.cgImage)
        let w = 240, h = Int(240 * Double(image.height) / Double(image.width))
        var pixels = [UInt8](repeating: 0, count: w * h * 4)
        try pixels.withUnsafeMutableBytes { raw in
            let ctx = try XCTUnwrap(CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8,
                bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        var lines = Set<Int>()
        for y in h * 29 / 100 ..< h * 48 / 100 {
            for x in w / 6 ..< w * 5 / 6 {
                let i = (y * w + x) * 4
                if pixels[i] > 70, Int(pixels[i]) > 2 * Int(pixels[i+1]), pixels[i+2] < 55 {
                    lines.insert(i)
                }
            }
        }
        return lines
    }

    private func signalLocalBarrier(_ address: String) throws {
        let url = try XCTUnwrap(URL(string: address))
        guard url.host == "127.0.0.1" else { return XCTFail("Expected a simulator-local test barrier") }
        let completed = expectation(description: "Release the receiver test barrier")
        URLSession.shared.dataTask(with: url) { _, response, _ in
            XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
            completed.fulfill()
        }.resume()
        wait(for: [completed], timeout: 25)
    }

    private func changeReceivedBudget() throws {
        let slider = messages.webViews.sliders.firstMatch
        XCTAssertTrue(slider.waitForExistence(timeout: 12), "The receipt must open the original Budget Allocator in one tap")
        let before = try XCTUnwrap(slider.value as? String)
        let percentage = try XCTUnwrap(Double(before.replacingOccurrences(of: "%", with: "")))
        let start = slider.coordinate(withNormalizedOffset: CGVector(dx: percentage / 100, dy: 0.5))
        let end = slider.coordinate(withNormalizedOffset: CGVector(dx: percentage < 50 ? 0.8 : 0.2, dy: 0.5))
        start.press(forDuration: 0.2, thenDragTo: end)
        let changed = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            guard let value = slider.value as? String else { return false }
            return value != before
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [changed], timeout: 4), .completed, "Dragging the Budget Allocator slider must change its value")
    }

    func testStoreExample() throws {
        continueAfterFailure = false
        try openExtension(example: true)
        messages.buttons["Try Budget Allocator"].tap()
        XCTAssertTrue(messages.webViews.sliders.firstMatch.waitForExistence(timeout: 20))
        capture("Store example budget")
        try changeReceivedBudget()
        capture("Store adjusted budget")
        messages.buttons["Done"].firstMatch.tap()
        messages.buttons["Privacy policy"].tap()
        XCTAssertTrue(messages.textViews.containing(NSPredicate(format: "value CONTAINS %@", "Keychain")).firstMatch.exists ||
                      messages.textViews.matching(NSPredicate(format: "value CONTAINS %@", "Keychain")).firstMatch.waitForExistence(timeout: 6))
    }

    func testCanvasKeyboardFocus() throws {
        continueAfterFailure = false
        guard let driver = ProcessInfo.processInfo.environment["MCP_TEST_HARDWARE_KEYS"] else { throw XCTSkip("Requires a receiver keyboard driver") }
        let app = XCUIApplication(bundleIdentifier:"org.agentpolyfill.keyboard-control")
        app.launchEnvironment["TEST_CANVAS_FOCUS"] = "1"
        app.launch()
        defer { app.terminate() }
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.staticTexts["Ready"].waitForExistence(timeout: 10))
        let field = web.textFields["Note"]
        func assertTypedTwo(_ reason: String) {
            let typed = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in field.value as? String == "2" }, object: nil)
            XCTAssertEqual(XCTWaiter.wait(for: [typed], timeout: 5), .completed, reason)
        }
        field.tap()
        XCTAssertTrue(web.staticTexts["Editor focused"].waitForExistence(timeout: 5))
        try signalLocalBarrier(driver + "/two")
        assertTypedTwo("Confirm the actual keyboard in the foreground control app")
        field.typeText(XCUIKeyboardKey.delete.rawValue)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.14)).tap()
        XCTAssertTrue(web.staticTexts["Canvas selected"].waitForExistence(timeout: 5), "The actual canvas must receive the tap")
        try signalLocalBarrier(driver + "/two")
        XCTAssertTrue(web.staticTexts["Canvas code 50"].waitForExistence(timeout: 5),
                      "Canvas reported " + web.staticTexts.allElementsBoundByIndex.map { $0.label }.joined(separator: ", "))
        field.tap()
        try signalLocalBarrier(driver + "/two")
        assertTypedTwo("The other frame's real editor must own the keyboard")
    }

    func testCompareStandaloneKeyboard() throws {
        continueAfterFailure = false
        guard let url = ProcessInfo.processInfo.environment["MCP_STANDALONE_VIEW"] else { throw XCTSkip("Standalone comparison only") }
        let app = XCUIApplication(bundleIdentifier:"org.agentpolyfill.keyboard-control")
        app.launchEnvironment["TEST_VIEW"] = url
        app.launch()
        defer { app.terminate() }
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout:10))
        let cover = XCTNSPredicateExpectation(predicate:NSPredicate { _, _ in self.hasCoverArt(in:web.screenshot(), minimumFraction:0.17) }, object:nil)
        XCTAssertEqual(XCTWaiter.wait(for:[cover],timeout:60),.completed)
        let center = web.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.55))
        center.tap()
        func soundPrompt() -> Bool {
            let words = ((try? visibleText(in:web)) ?? "").uppercased()
            return ["CHOOSE", "PRESS 1", "GRAVIS"].contains(where:words.contains)
        }
        func waitForPrompt(_ timeout: TimeInterval) -> Bool {
            let prompt = XCTNSPredicateExpectation(predicate:NSPredicate { _, _ in soundPrompt() }, object:nil)
            return XCTWaiter.wait(for:[prompt],timeout:timeout) == .completed
        }
        if !waitForPrompt(15) {
            if hasCoverArt(in:web.screenshot(),minimumFraction:0.17) { center.tap() }
            XCTAssertTrue(waitForPrompt(120), "The standalone control must show DOS sound setup before the input check.")
        }
        capture("Standalone DOS sound setup")
        center.tap()
        web.typeKey(XCUIKeyboardKey(rawValue:"2"), modifierFlags:[])
        web.typeKey(.return, modifierFlags:[])
        Thread.sleep(forTimeInterval:8)
        capture(soundPrompt() ? "Standalone keyboard stayed at sound setup" : "Standalone keyboard dismissed sound setup")
    }

    func testMessagesEntry() throws {
        continueAfterFailure = false
        try openExtension()
        capture("MCP Apps in Messages")
    }

    func testAgentResults() throws {
        continueAfterFailure = false
        guard let pair = ProcessInfo.processInfo.environment["MCP_PAIR_URL"],
              let expected = ProcessInfo.processInfo.environment["MCP_RESULT_LABELS"] else { throw XCTSkip("Supply a paired agent fixture.") }
        messages.launch()
        // A previous run may have left a paired inbox in the foreground.
        if messages.buttons["Unpair"].firstMatch.exists { messages.buttons["Unpair"].firstMatch.tap() }
        try openExtension()
        let field = messages.textFields["MCP session link"]
        field.tap(); field.typeText(pair + "\n")
        XCTAssertTrue(messages.alerts.buttons["Pair"].waitForExistence(timeout: 10))
        messages.alerts.buttons["Pair"].tap()
        let card = ProcessInfo.processInfo.environment["MCP_TEST_CARD"] == "1"
        if card {
            messages.buttons["Add inbox to chat"].tap()
            XCTAssertTrue(messages.buttons["Send"].firstMatch.waitForExistence(timeout: 8))
            capture("Inbox in Messages composer")
        }
        let labels = expected.components(separatedBy:"|")
        // Also revisit the first saved result after a newer one has opened.
        for title in labels + Array(labels.prefix(1)) {
            let row = card ? messages.otherElements["MessageEntryView"].buttons[title].firstMatch : messages.buttons[title].firstMatch
            XCTAssertTrue(row.waitForExistence(timeout:30))
            row.tap()
            let slider = messages.webViews.sliders.firstMatch
            XCTAssertTrue(slider.waitForExistence(timeout:12), "One tap must reach the original Budget Allocator.")
            if card {
                XCTAssertTrue(messages.otherElements["MessageEntryView"].webViews.sliders.firstMatch.exists,
                              "The original app must render inside the live card.")
                capture("Live card " + title)
                messages.otherElements["MessageEntryView"].buttons["mcp-return-to-results"].firstMatch.tap()
                continue
            }
            let before=slider.value as? String
            let from=slider.coordinate(withNormalizedOffset:CGVector(dx:0.3,dy:0.5))
            let to=slider.coordinate(withNormalizedOffset:CGVector(dx:0.75,dy:0.5))
            from.press(forDuration:0.15,thenDragTo:to)
            XCTAssertNotEqual(before,slider.value as? String)
            capture(title)
            let share = messages.buttons["Share view"]
            messages.coordinate(withNormalizedOffset:.zero).withOffset(CGVector(dx:28,dy:share.frame.midY)).tap()
        }
        if card { capture("Paired agent results in live card") }
        if messages.buttons["Unpair"].firstMatch.exists { messages.buttons["Unpair"].firstMatch.tap() }
    }

    func testPublishedView() throws {
        continueAfterFailure = false
        guard let url = ProcessInfo.processInfo.environment["MCP_TEST_URL"] else {
            throw XCTSkip("Set MCP_TEST_URL to an active test session.")
        }
        try openExtension()
        let field = messages.textFields["MCP session link"]
        field.tap()
        field.typeText(url + "\n")
        let gateway = messages.buttons["Allow gateway"]
        if gateway.waitForExistence(timeout: 2) { gateway.tap() }
        let open = messages.webViews.buttons["Open app"].firstMatch
        if ProcessInfo.processInfo.environment["MCP_TEST_AGENT_SESSION"] == "1" {
            if open.waitForExistence(timeout: 3) { open.tap() }
        } else {
            XCTAssertTrue(open.waitForExistence(timeout: 12))
            open.tap()
        }
        let name = ProcessInfo.processInfo.environment["MCP_TEST_APP"] ?? "App"
        let wait = XCTNSPredicateExpectation(predicate: NSPredicate { _,_ in
            self.messages.webViews.descendants(matching: .any).count > 8
        }, object:nil)
        _ = XCTWaiter.wait(for:[wait],timeout: 6)
        capture(name)
        switch name {
        case "doom":
            try playDoom(messages.webViews.firstMatch)
        case "lifecycle":
            XCTAssertTrue(element("Audit ready").waitForExistence(timeout: 8))
            func chooseApps() {
                let share = messages.buttons["Share view"]
                XCTAssertTrue(share.exists)
                messages.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 28, dy: share.frame.midY)).tap()
                XCTAssertTrue(field.waitForExistence(timeout: 5))
            }
            func reopen() {
                field.tap(); field.typeText(url + "\n")
                XCTAssertTrue(open.waitForExistence(timeout: 8)); open.tap()
                XCTAssertTrue(element("Audit ready").waitForExistence(timeout: 8))
            }
            messages.webViews.buttons["Close through protocol"].firstMatch.tap()
            XCTAssertTrue(element("This view has closed.").waitForExistence(timeout: 8))
            chooseApps()
            for _ in 0..<3 { reopen(); chooseApps() }
            reopen()
            XCUIDevice.shared.press(.home)
            Thread.sleep(forTimeInterval: 2)
        case "budget":
            let slider = messages.webViews.sliders.firstMatch
            XCTAssertTrue(slider.waitForExistence(timeout: 10))
            let before = slider.value as? String
            let from = slider.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.5))
            let to = slider.coordinate(withNormalizedOffset: CGVector(dx: 0.78, dy: 0.5))
            from.press(forDuration: 0.15, thenDragTo: to)
            let changed = XCTNSPredicateExpectation(predicate: NSPredicate { _,_ in
                (slider.value as? String) != before
            }, object: nil)
            XCTAssertEqual(XCTWaiter.wait(for: [changed], timeout: 4), .completed)
            capture("Budget after dragging")
            messages.buttons["Share view"].tap()
            let send = messages.buttons["Send"].firstMatch
            XCTAssertTrue(send.waitForExistence(timeout: 8))
            capture("Budget staged in conversation")
            let staged = messages.buttons["Remove app from message"].firstMatch
            XCTAssertTrue(staged.exists)
            // The session's selected state survives a compact-to-expanded transition.
            let resume = messages.buttons["Resume session"].firstMatch
            XCTAssertTrue(resume.waitForExistence(timeout: 4))
            resume.tap()
            XCTAssertTrue(slider.waitForExistence(timeout: 5))
            XCTAssertNotEqual(slider.value as? String, before)
            capture("Reopened budget")
            // A separate test run on iOS 18.6 observed Apple's satellite-delivery alert.
            // Keeping the message in the composer makes this test repeatable offline.

        case "recipient":
            XCTAssertTrue(messages.webViews.sliders.firstMatch.waitForExistence(timeout: 8))
            XCTAssertTrue(element("Marketing").exists)
            capture("Recipient opened shared budget")
        case "shader":
            let page = messages.webViews.firstMatch
            XCTAssertTrue(page.waitForExistence(timeout: 8))
            let start = page.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.3))
            let end = page.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.5))
            start.press(forDuration: 0.2, thenDragTo: end)
            capture("Shader after touch drag")
        case "debug":
            let web = messages.webViews.firstMatch
            let allow = web.buttons["Allow"].firstMatch
            for _ in 0..<10 {
                if !allow.waitForExistence(timeout: 0.6) { break }
                allow.tap()
            }
            let input = messages.webViews.textFields.matching(NSPredicate(format: "placeholderValue == %@ OR value == %@", "Message text","Hello from debug app!")).firstMatch
            for _ in 0..<5 {
                if input.exists && web.frame.insetBy(dx: 0, dy: 35).contains(CGPoint(x: input.frame.midX, y: input.frame.midY)) { break }
                let from = web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8))
                let to = web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.33))
                from.press(forDuration: 0.2, thenDragTo: to)
            }
            XCTAssertTrue(input.exists)
            // iOS 17 exposes WebKit text input to accessibility without granting
            // XCUI keyboard focus. Its delivery check uses the published app's own text.
            var marker = try XCTUnwrap(input.value as? String)
            XCTAssertFalse(marker.isEmpty)
            if #available(iOS 18, *) {
                tapVisibleFrame(input)
                marker = "iMessage keyboard " + UUID().uuidString.prefix(6)
                messages.typeText(" " + marker)
                XCTAssertTrue((input.value as? String)?.contains(marker) == true)
                if messages.buttons["Done"].exists { messages.buttons["Done"].tap() }
            }
            try tapSendText()
            let confirm = messages.buttons["mcp-confirm-chat"]
            XCTAssertTrue(confirm.waitForExistence(timeout: 5))
            capture("Native message review")
            messages.buttons["mcp-cancel-chat"].tap()
            let sent = messages.collectionViews["TranscriptCollectionView"].cells.containing(
                NSPredicate(format: "label CONTAINS %@", marker))
            XCTAssertEqual(sent.count, 0)
            // MCP Debug reports the denial with a separate debug-log tools/call.
            let logReview = web.buttons["Decline"].firstMatch
            if logReview.waitForExistence(timeout: 3) { logReview.tap() }
            try tapSendText()
            XCTAssertTrue(confirm.waitForExistence(timeout: 5))
            confirm.tap()
            let failure = messages.alerts["MCP Apps"]
            let completed = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                sent.firstMatch.exists || failure.exists
            }, object: nil)
            XCTAssertEqual(XCTWaiter.wait(for: [completed], timeout: 12), .completed)
            if failure.exists {
                capture("Native text send rejected")
                XCTFail("Messages declined the confirmed send: " + failure.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: " "))
                return
            }
            XCTAssertEqual(sent.count, 1)
            capture("Confirmed app text in conversation")
        case "raster":
            let zoom = messages.webViews.buttons["Zoom in"].firstMatch
            XCTAssertTrue(zoom.waitForExistence(timeout: 10))
            zoom.tap()
            XCTAssertTrue(element("Zoom 2×").waitForExistence(timeout: 8))
            capture("Raster map zoomed")
        case "map":
            let error = messages.staticTexts.containing(NSPredicate(format: "label CONTAINS[c] %@", "rendering has stopped")).firstMatch
            XCTAssertFalse(error.waitForExistence(timeout: 6), "Published Cesium failed to render under the negotiated sandbox policy.")
        default: break
        }
    }
}
