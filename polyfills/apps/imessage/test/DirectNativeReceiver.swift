#if os(macOS)
import Foundation

@main struct DirectEnvelopeCheck {
    static func main() {
        do { try check() }
        catch { FileHandle.standardError.write(Data("Card refused\n".utf8)); exit(1) }
    }
    static func check() throws {
        struct Fixture: Decodable {
            let url: URL, endpoint: URL, key: Data, caption: String
            let publicEndpoints: [URL], privateEndpoints: [URL]
        }
        let fixture = try JSONDecoder().decode(Fixture.self, from: FileHandle.standardInput.readDataToEndOfFile())
        guard DirectCard.caption(template:fixture.caption, summary:"different") == nil,
              DirectCard.caption(template:fixture.caption, summary:nil) == fixture.caption,
              DirectCard.caption(template:nil, summary:fixture.caption) == fixture.caption,
              DirectCard.caption(template:fixture.caption, summary:fixture.caption) == fixture.caption,
              fixture.publicEndpoints.allSatisfy(directEndpointAllowed),
              !fixture.privateEndpoints.contains(where: directEndpointAllowed),
              case .result(_, let id, let payload) = try DirectCard.parse(fixture.url) else { throw DirectError.invalid }
        let original = try DirectInvocation(url: payload, key: fixture.key, endpoint: fixture.endpoint,
                                            id: id, caption: fixture.caption)
        print(String(decoding: try JSONSerialization.data(withJSONObject: original.result), as: UTF8.self))
    }
}
#else
extension MessagesHostTests {
    func testGatewayOriginApproval() throws {
        continueAfterFailure = false
        let relay = try XCTUnwrap(URL(string: ProcessInfo.processInfo.environment["MCP_TEST_DIRECT_MAILBOX"]!))
        let origin = "http://127.0.0.1:" + String(try XCTUnwrap(relay.port))
        let prompt = messages.staticTexts["Allow this conversation to open apps from " + origin + "?"]
        let select = messages.buttons["Exercise selection callback 5"]
        func visits() throws -> Int {
            let data = try Data(contentsOf: relay.appendingPathComponent("visits"))
            return try XCTUnwrap(Int(String(decoding:data,as:UTF8.self)))
        }
        let baseline = try visits()
        try openExtension(resetPair:false)
        select.tap()
        XCTAssertTrue(prompt.waitForExistence(timeout:8))
        XCTAssertFalse(messages.webViews.firstMatch.exists)
        XCTAssertEqual(try visits(),baseline)
        messages.buttons["Decline"].tap()
        XCTAssertTrue(select.waitForExistence(timeout:8))
        XCTAssertEqual(try visits(),baseline)

        select.tap()
        XCTAssertTrue(prompt.waitForExistence(timeout:8))
        messages.buttons["Allow gateway"].tap()
        let page = messages.webViews.staticTexts["Gateway page loaded"]
        XCTAssertTrue(page.waitForExistence(timeout:10))
        XCTAssertGreaterThan(try visits(),baseline)
        messages.buttons["mcp-return-to-results"].tap()
        select.tap()
        XCTAssertTrue(page.waitForExistence(timeout:10))
        XCTAssertFalse(prompt.exists)
        messages.buttons["mcp-return-to-results"].tap()
        messages.buttons["Close simulator extension"].tap()
        messages.navigationBars.buttons.firstMatch.tap()
        try openExtension(in:"+1 (555) 564-8583",relaunch:false,resetPair:false)
        select.tap()
        XCTAssertTrue(prompt.waitForExistence(timeout:8))
        XCTAssertFalse(messages.webViews.firstMatch.exists)
        messages.buttons["Decline"].tap()
    }

    func testDirectNativeReply() throws {
        continueAfterFailure=false
        let sender="+1 (888) 555-1212", recipient="+1 (555) 564-8583"
        let env=ProcessInfo.processInfo.environment
        let captions=try JSONDecoder().decode([String].self,from:Data(env["MCP_REPLY_CAPTIONS"]!.utf8))
        let address=try XCTUnwrap(URL(string:env["MCP_TEST_DIRECT_MAILBOX"]!))
        XCTAssertEqual(address.host,"127.0.0.1")
        let transcript=messages.collectionViews["TranscriptCollectionView"]
        func select(_ peer:String) {
            if messages.buttons[peer].exists { return }
            if messages.buttons[sender].exists || messages.buttons[recipient].exists { messages.navigationBars.buttons.firstMatch.tap() }
            let thread=messages.cells.matching(NSPredicate(format:"label BEGINSWITH %@",peer)).firstMatch
            XCTAssertTrue(thread.waitForExistence(timeout:8));thread.tap()
        }
        func send(_ button:String, from peer:String, to other:String) throws {
            select(peer)
            try openExtension(in:peer,relaunch:false,resetPair:false)
            let submit=messages.buttons[button]
            XCTAssertTrue(submit.waitForExistence(timeout:10));submit.tap()
            let commit=messages.buttons["Send"].firstMatch
            let alert=messages.alerts.firstMatch
            let finished = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                alert.exists || !submit.exists || !submit.isHittable
            }, object: nil)
            XCTAssertEqual(XCTWaiter.wait(for: [finished], timeout: 25), .completed,
                           "Wait for Messages to accept the simulator card before switching conversations")
            XCTAssertFalse(alert.exists,alert.exists ? alert.debugDescription : "")
            // Some simulator configurations leave a populated composer after
            // the extension dismisses. Its send button appears before it can be tapped.
            let ready = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                commit.exists && commit.isEnabled && commit.isHittable
            }, object: nil)
            if XCTWaiter.wait(for: [ready], timeout: 8) == .completed {
                commit.tap()
                if alert.waitForExistence(timeout:1) {
                    XCTFail("Messages declined the simulator card: " + alert.debugDescription)
                    return
                }
                let sent = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                    !commit.exists || !commit.isEnabled || !commit.isHittable
                }, object: nil)
                XCTAssertEqual(XCTWaiter.wait(for: [sent], timeout: 8), .completed)
            }
            select(other)
        }
        func open(_ caption:String, in peer:String) {
            let incoming=transcript.cells.matching(NSPredicate(format:"label BEGINSWITH %@",peer))
            let live=incoming.buttons.matching(NSPredicate(format:"identifier == %@ AND label CONTAINS %@", "mcp-open-reply",caption))
            if live.firstMatch.exists { live.element(boundBy:live.count-1).tap();return }
            let links=incoming.links.matching(NSPredicate(format:"label CONTAINS %@",caption))
            if links.firstMatch.waitForExistence(timeout:8) { links.element(boundBy:links.count-1).tap();return }
            let cells=transcript.cells.matching(NSPredicate(format:"label BEGINSWITH %@ AND label CONTAINS %@",peer,caption))
            XCTAssertTrue(cells.firstMatch.waitForExistence(timeout:8))
            cells.element(boundBy:cells.count-1).tap()
        }
        func closeSheet() {
            let done=messages.buttons["direct-close"]
            done.tap()
            let gone=XCTNSPredicateExpectation(predicate:NSPredicate(format:"exists == false"),object:done)
            XCTAssertEqual(XCTWaiter.wait(for:[gone],timeout:8),.completed)
        }
        messages.launch()
        if env["MCP_DIRECT_RESUME"] != "1" {
            try send("Send simulator reply 0",from:sender,to:recipient);open(captions[0],in:recipient)
            let connect=messages.buttons["Connect this device"]
            XCTAssertTrue(connect.waitForExistence(timeout:12));capture("Review original MCP endpoint");connect.tap()
            let commit=messages.buttons["Send"].firstMatch
            XCTAssertTrue(commit.waitForExistence(timeout:8))
            let confirmation=try XCTUnwrap(messages.textFields["messageBodyField"].value as? String)
            let pattern=#"Connect MCP Direct [A-Za-z0-9_-]{32} [A-Za-z0-9_-]{87} [A-Za-z0-9_-]{43}"#
            XCTAssertNotNil(confirmation.range(of:"^"+pattern+"$",options:.regularExpression));commit.tap()
            select(sender)
            let received=transcript.cells.matching(NSPredicate(format:"label BEGINSWITH %@ AND label CONTAINS %@",sender,confirmation)).firstMatch
            XCTAssertTrue(received.waitForExistence(timeout:12))
            let label=received.label, range=try XCTUnwrap(label.range(of:pattern,options:.regularExpression))
            var req=URLRequest(url:address);req.httpMethod="POST";req.timeoutInterval=100
            req.httpBody=try JSONSerialization.data(withJSONObject:["text":String(label[range]),"participant":"+18885551212"])
            let done=expectation(description:"Both native adapters submitted and the sender stopped")
            URLSession.shared.dataTask(with:req) { _,resp,error in
                XCTAssertNil(error);XCTAssertEqual((resp as? HTTPURLResponse)?.statusCode,200);done.fulfill()
            }.resume()
            wait(for:[done],timeout:110)
        }
        try send("Send simulator reply 1",from:recipient,to:sender)
        open(captions[1],in:sender)
        XCTAssertTrue(messages.staticTexts["Connect this device in the original conversation to open this reply."].waitForExistence(timeout:10))
        XCTAssertFalse(messages.webViews.firstMatch.exists)
        capture("Forwarded copy locked in other conversation")
        closeSheet()
        for index in [3,4] {
            try send("Send simulator reply "+String(index),from:sender,to:recipient)
            open(captions[index],in:recipient)
            XCTAssertTrue(messages.staticTexts["This reply could not be verified for this conversation."].waitForExistence(timeout:10))
            XCTAssertFalse(messages.webViews.firstMatch.exists)
            closeSheet()
        }
        for index in [1,2] {
            try send("Send simulator reply "+String(index),from:sender,to:recipient)
            capture("Before tapping received reply "+String(index-1))
            open(captions[index],in:recipient)
            let slider=messages.webViews.sliders.firstMatch
            XCTAssertTrue(slider.waitForExistence(timeout:30),"The unchanged Budget Allocator should open")
            try changeReceivedBudget();capture("Original app from received reply "+String(index-1))
            closeSheet()
        }
    }
}
#endif
