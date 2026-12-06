import CryptoKit

private final class TeardownProbe:NSObject,WKScriptMessageHandlerWithReply {
    var attached=false
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping (Any?,String?)->Void) {
        attached=message.webView?.superview != nil
        replyHandler(true,nil)
    }
}
extension MessagesViewController {
    // Check sender rotation with real simulator Keychain items in a disposable namespace.
    private func checkDirectRecovery() throws {
        let account="qa/"+UUID().uuidString, source=URL(string:"https://rotation.example/mcp")!
        func offer(_ binding:String) -> DirectOffer {
            let bytes=P256.KeyAgreement.PrivateKey().publicKey.x963Representation
            let point=bytes.base64EncodedString().replacingOccurrences(of:"+",with:"-")
                .replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")
            return DirectOffer(binding:String(repeating:binding,count:64),source:source,
                               challenge:String(repeating:"a",count:32),until:Date().addingTimeInterval(120).timeIntervalSince1970*1000,sender:point)
        }
        let first=offer("a"), changed=offer("a"), renamed=offer("b")
        _=try DirectDevice.enroll(first,account)
        guard (try? DirectDevice.enroll(changed,account))==nil,
              try DirectDevice.lookup(account,first.binding).sender==first.sender else { throw DirectError.invalid }
        _=try DirectDevice.enroll(changed,account,replacing:first.sender)
        guard try DirectDevice.lookup(account,changed.binding).sender==changed.sender,
              (try? DirectDevice.enroll(renamed,account,replacing:first.sender))==nil else { throw DirectError.invalid }
        _=try DirectDevice.enroll(renamed,account,replacing:changed.sender)
        guard (try? DirectDevice.lookup(account,first.binding))==nil else { throw DirectError.invalid }
    }
    // Only the disposable simulator sender can read intercepted provider submissions.
    // Exercise the production retirement helper in WebKit while leaving the real app bytes untouched.
    @MainActor private func checkRetirement() async throws {
        let probe=TeardownProbe(), configuration=WKWebViewConfiguration()
        configuration.userContentController.addScriptMessageHandler(probe,contentWorld:.page,name:"saved")
        let page=WKWebView(frame:CGRect(x:0,y:0,width:32,height:32),configuration:configuration)
        view.insertSubview(page,at:0)
        defer { configuration.userContentController.removeScriptMessageHandler(forName:"saved",contentWorld:.page); page.removeFromSuperview() }
        page.loadHTMLString("<script>window.closeMCPView=async()=>{await new Promise(r=>setTimeout(r,180));await webkit.messageHandlers.saved.postMessage(true)}</script>",baseURL:nil)
        for _ in 0..<40 {
            if (try? await page.evaluateJavaScript("typeof window.closeMCPView")) as? String == "function" { break }
            try await Task.sleep(nanoseconds:50000000)
        }
        try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Void,Error>) in
            finishPage(page) {
                if probe.attached && page.superview==nil { continuation.resume() }
                else { continuation.resume(throwing:DirectError.local) }
            }
        }
    }
    private func deliverDirectFixture(_ index:Int, _ payload:[String:String]) {
        guard index>0 else {
            do { try checkDirectRecovery(); sendFixture(payload) }
            catch { alert("Key rotation verification failed") }
            return
        }
        Task { @MainActor in
            do { try await checkRetirement() } catch { alert("Delayed app teardown did not complete"); return }
            do {
                let url=URL(string:"DIRECT_MAILBOX_URL/"+String(index))!
                guard url.scheme=="http",url.host=="127.0.0.1" else { return }
                let (data,response)=try await URLSession.shared.data(from:url)
                guard (response as? HTTPURLResponse)?.statusCode==200 else { throw DirectError.invalid }
                sendFixture(try JSONDecoder().decode([String:String].self,from:data))
            } catch { alert("Simulator mailbox unavailable") }
        }
    }
}
