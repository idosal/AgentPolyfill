import UIKit
import Foundation
import CryptoKit
import Compression

private typealias DirectObject = [String: Any]
private let directMIME = "application/vnd.agentpolyfill.direct-v1"
private let directPrefix = "data:" + directMIME + ";base64,"
private let directHTML = "text/html;profile=mcp-app"

enum DirectError: LocalizedError {
    case invalid, unknownDevice, damagedCard, changed, server, local
    var errorDescription: String? {
        switch self {
        case .unknownDevice: return "Connect this device in the original conversation to open this reply."
        case .damagedCard: return "Messages could not read this app card."
        case .invalid: return "This reply could not be verified for this conversation."
        case .changed: return "The original app or its permissions have changed."
        case .server: return "The MCP server could not provide the original app."
        case .local: return "The app could not open on this device."
        }
    }
}

private struct DirectInvocation {
    let tool: DirectObject, args: DirectObject, result: DirectObject
    let uri: String, digest: String
    init(example: DirectObject, html: String) throws {
        let digest = SHA256.hash(data: Data(html.utf8)).map { String(format: "%02x", $0) }.joined()
        guard digest == "858b3824beb23fe917da3ecafd0d4fabe0dd98ba38b05a328cf671100d28a619",
              let tool = example["tool"] as? DirectObject, let args = example["args"] as? DirectObject,
              let result = example["result"] as? DirectObject else { throw DirectError.local }
        self.uri = "ui://budget-allocator/mcp-app.html"
        self.digest = digest
        self.tool = tool
        self.args = args
        self.result = result
    }
    init(url: URL, key: Data, endpoint: URL) throws {
        let text = url.absoluteString
        guard text.hasPrefix(directPrefix), text.utf8.count <= 5000,
              let ciphertext = Data(base64Encoded: String(text.dropFirst(directPrefix.count))),
              key.count == 32 else { throw DirectError.invalid }
        let bytes: Data
        do {
            bytes = try AES.GCM.open(AES.GCM.SealedBox(combined: ciphertext),
                using: SymmetricKey(data: key), authenticating: Data(directMIME.utf8))
        } catch { throw DirectError.invalid }
        guard bytes.count > 4 else { throw DirectError.invalid }
        let length = bytes.prefix(4).reduce(0) { $0 * 256 + Int($1) }
        guard (1...65536).contains(length) else { throw DirectError.invalid }
        var plain = [UInt8](repeating: 0, count: length + 1)
        let size = bytes.withUnsafeBytes { ptr in
            compression_decode_buffer(&plain, length + 1, ptr.bindMemory(to: UInt8.self).baseAddress! + 4,
                bytes.count - 4, nil, COMPRESSION_ZLIB)
        }
        guard size == length, let json = try JSONSerialization.jsonObject(with: Data(plain.prefix(length))) as? DirectObject,
              json["v"] as? Int == 1, json["source"] as? String == endpoint.absoluteString,
              let uri = json["uri"] as? String, uri.hasPrefix("ui://"),
              let digest = json["digest"] as? String, digest.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil,
              let tool = json["tool"] as? DirectObject, let args = json["args"] as? DirectObject,
              let result = json["result"] as? DirectObject else { throw DirectError.invalid }
        self.uri = uri; self.digest = digest; self.tool = tool; self.args = args; self.result = result
    }
}

private final class DirectNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

private final class DirectMCPReader {
    let endpoint: URL
    private let session: URLSession
    private var version = "2025-11-25"
    private var sessionID: String?
    private var nextID = 0
    init(endpoint: URL) {
        self.endpoint = endpoint
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false; config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 12; config.timeoutIntervalForResource = 24
        session = URLSession(configuration: config, delegate: DirectNoRedirect(), delegateQueue: nil)
    }
    private func request(_ verb: String) -> URLRequest {
        var req = URLRequest(url: endpoint)
        req.httpMethod = verb
        req.setValue("application/json, text/event-stream", forHTTPHeaderField: "Accept")
        req.setValue("MCPAppsDirectReceiver/1", forHTTPHeaderField: "User-Agent")
        req.setValue(sessionID, forHTTPHeaderField: "Mcp-Session-Id")
        if nextID > 1 || sessionID != nil { req.setValue(version, forHTTPHeaderField: "MCP-Protocol-Version") }
        return req
    }
    private func result(_ data: Data, _ id: Int) throws -> DirectObject? {
        guard let json = try JSONSerialization.jsonObject(with: data) as? DirectObject,
              json["jsonrpc"] as? String == "2.0" else { throw DirectError.server }
        if json["method"] != nil && json["id"] == nil { return nil }
        guard json["id"] as? Int == id, let value = json["result"] as? DirectObject else { throw DirectError.server }
        return value
    }
    private func call(_ method: String, _ params: DirectObject, notification: Bool = false) async throws -> DirectObject {
        nextID += 1
        let id = nextID
        var body: DirectObject = ["jsonrpc":"2.0","method":method,"params":params]
        if !notification { body["id"] = id }
        var req = request("POST")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (bytes,response) = try await session.bytes(for: req)
        defer { bytes.task.cancel() }
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else { throw DirectError.server }
        if let token = http.value(forHTTPHeaderField: "Mcp-Session-Id") {
            guard token.count <= 512, method == "initialize" || sessionID == token else { throw DirectError.server }
            sessionID = token
        }
        if notification { return [:] }
        let type = http.mimeType
        guard type == "application/json" || type == "text/event-stream" else { throw DirectError.server }
        let limit = 3 * 1024 * 1024
        guard response.expectedContentLength <= limit else { throw DirectError.server }
        var data = Data(), event = Data(), count = 0
        for try await byte in bytes {
            count += 1
            guard count <= limit else { throw DirectError.server }
            if type == "text/event-stream" && byte == 10 {
                if data.last == 13 { data.removeLast() }
                if data.isEmpty && !event.isEmpty {
                    if let value = try result(event,id) { return value }
                    event.removeAll(keepingCapacity: true)
                } else if data.starts(with: Data("data:".utf8)) {
                    var line = data.dropFirst(5)
                    if line.first == 32 { line = line.dropFirst() }
                    event.append(contentsOf: line); event.append(10)
                }
                data.removeAll(keepingCapacity: true)
            } else { data.append(byte) }
        }
        if type == "application/json", let value = try result(data,id) { return value }
        throw DirectError.server
    }
    private func defaultPolicy(_ resource: DirectObject) throws {
        if let ui = (resource["_meta"] as? DirectObject)?["ui"] {
            guard let settings = ui as? DirectObject, settings.isEmpty else { throw DirectError.changed }
        }
    }
    func read(_ original: DirectInvocation) async throws -> String {
        defer { session.finishTasksAndInvalidate() }
        let initialized = try await call("initialize", ["protocolVersion":version,
            "capabilities":["extensions":["io.modelcontextprotocol/ui":["mimeTypes":[directHTML]]]],
            "clientInfo":["name":"Messages direct reader","version":"0.1"]])
        guard let negotiated = initialized["protocolVersion"] as? String,
              ["2025-11-25","2025-06-18","2025-03-26"].contains(negotiated),
              (initialized["capabilities"] as? DirectObject)?["resources"] != nil else { throw DirectError.server }
        version = negotiated
        defer {
            if sessionID != nil {
                let cleanup = session.dataTask(with: request("DELETE"))
                cleanup.resume()
            }
        }
        _ = try await call("notifications/initialized", [:], notification:true)
        let resource = try await call("resources/read", ["uri":original.uri])
        guard let contents = resource["contents"] as? [DirectObject], contents.count == 1,
              let item = contents.first, item["uri"] as? String == original.uri,
              item["mimeType"] as? String == directHTML else { throw DirectError.changed }
        try defaultPolicy(item)
        let data: Data?
        if let text = item["text"] as? String { data = Data(text.utf8) }
        else { data = (item["blob"] as? String).flatMap { Data(base64Encoded:$0) } }
        guard let data, data.count <= 2 * 1024 * 1024,
              SHA256.hash(data:data).map({ String(format:"%02x",$0) }).joined() == original.digest,
              let html = String(data:data,encoding:.utf8) else { throw DirectError.changed }
        // Catalog metadata can impose a required origin or permissions even
        // when the read omitted them. Direct delivery supports only the default profile.
        var cursor: String?, seen = Set<String>()
        repeat {
            let page = try await call("resources/list", cursor.map { ["cursor":$0] } ?? [:])
            guard let resources = page["resources"] as? [DirectObject] else { throw DirectError.server }
            for descriptor in resources where descriptor["uri"] as? String == original.uri { try defaultPolicy(descriptor) }
            cursor = page["nextCursor"] as? String
            if let cursor, !seen.insert(cursor).inserted || seen.count > 16 { throw DirectError.server }
        } while cursor != nil
        return html
    }
}

import Network
import WebKit

private struct DirectDocument {
    let bytes: Data, headers: [String:String]
    var authorization: String? = nil
}

// One immutable HTTP origin on the receiving phone. Only exact randomly named
// documents are served; the result itself also requires a host-only bearer.
private final class DirectPort {
    let listener: NWListener
    private let queue = DispatchQueue(label:"direct-mcp.document")
    private var startup: CheckedContinuation<Void,Error>?
    private var routes = [String:DirectDocument]()
    private var clients = [ObjectIdentifier:NWConnection]()
    private(set) var origin = ""
    init() throws {
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host:"127.0.0.1",port:.any)
        listener = try NWListener(using:params)
    }
    func start() async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void,Error>) in
            startup = continuation
            listener.stateUpdateHandler = { [weak self] state in
                guard let self, let continuation = self.startup else { return }
                switch state {
                case .ready:
                    self.startup = nil
                    guard let port = self.listener.port else { continuation.resume(throwing:DirectError.local); return }
                    self.origin = "http://127.0.0.1:" + String(port.rawValue)
                    continuation.resume()
                case .failed, .cancelled:
                    self.startup = nil; continuation.resume(throwing:DirectError.local)
                default: break
                }
            }
            listener.newConnectionHandler = { [weak self] in self?.accept($0) }
            listener.start(queue:queue)
        }
    }
    func install(_ table: [String:DirectDocument]) { queue.sync { routes = table } }
    func stop() {
        queue.async {
            self.listener.cancel()
            for connection in self.clients.values { connection.cancel() }
            self.clients.removeAll(); self.routes.removeAll()
        }
    }
    private func accept(_ connection: NWConnection) {
        guard clients.count < 16 else { connection.cancel(); return }
        let id = ObjectIdentifier(connection)
        clients[id] = connection
        connection.stateUpdateHandler = { [weak self] state in
            switch state {
            case .cancelled, .failed: self?.clients.removeValue(forKey:id)
            default: break
            }
        }
        connection.start(queue:queue)
        let deadline = DispatchWorkItem { [weak connection] in connection?.cancel() }
        queue.asyncAfter(deadline: .now() + 8, execute: deadline)
        receive(connection, Data(), deadline)
    }
    private func receive(_ conn: NWConnection, _ partial: Data, _ deadline: DispatchWorkItem) {
        conn.receive(minimumIncompleteLength:1,maximumLength:8192) { [weak self] chunk,_,end,error in
            guard let self, error == nil, let chunk else { conn.cancel(); return }
            let buffer = partial + chunk
            guard buffer.count <= 12288 else { conn.cancel(); return }
            guard let cut = buffer.range(of:Data("\r\n\r\n".utf8)) else {
                if end { conn.cancel() } else { self.receive(conn,buffer,deadline) }
                return
            }
            guard let header = String(data:buffer[..<cut.lowerBound],encoding:.utf8) else { conn.cancel(); return }
            let lines = header.components(separatedBy:"\r\n")
            let request = lines[0].split(separator:" ")
            var fields = [String:String]()
            for line in lines.dropFirst() {
                guard let colon = line.firstIndex(of:":") else { conn.cancel(); return }
                let key = line[..<colon].lowercased()
                guard fields[key] == nil else { conn.cancel(); return }
                fields[key] = line[line.index(after:colon)...].trimmingCharacters(in:.whitespaces)
            }
            let host = self.origin.dropFirst("http://".count)
            guard fields["transfer-encoding"] == nil, let length = Int(fields["content-length"] ?? "0"),
                  (0...1024).contains(length) else { conn.cancel(); return }
            let available = buffer.distance(from: cut.upperBound, to: buffer.endIndex)
            if available < length {
                if end { conn.cancel() } else { self.receive(conn,buffer,deadline) }
                return
            }
            guard available == length else { conn.cancel(); return }
            deadline.cancel()
            guard request.count == 3, fields["host"] == String(host),
                  let doc = self.routes[request[0] + " " + request[1]],
                  doc.authorization == nil || (fields["authorization"] == doc.authorization &&
                       (fields["origin"] == nil || fields["origin"] == self.origin)) else {
                self.respond(Data("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n".utf8), on: conn)
                return
            }
            var headers = "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: " + String(doc.bytes.count) + "\r\n"
            for (name,value) in doc.headers { headers += name + ": " + value + "\r\n" }
            self.respond(Data((headers + "\r\n").utf8) + doc.bytes, on: conn)
        }
    }

    private func respond(_ bytes: Data, on connection: NWConnection) {
        // Send a TCP FIN after the content. Cancelling from contentProcessed can
        // reset the stream while WebKit is still receiving a large tool result.
        let timeout = DispatchWorkItem { [weak connection] in connection?.cancel() }
        queue.asyncAfter(deadline: .now() + 30, execute: timeout)
        connection.send(content: bytes, contentContext: .finalMessage, isComplete: true,
                        completion: .contentProcessed { error in
            if error != nil { timeout.cancel(); connection.cancel(); return }
            connection.receive(minimumIncompleteLength: 1, maximumLength: 1) { _, _, _, _ in
                timeout.cancel()
                connection.cancel()
            }
        })
    }
}

struct DirectTemplates: Decodable {
    let shell: String, js: String, proxy: String, headers: [String:[String:String]]
}

private final class DirectPages {
    let host: DirectPort, proxy: DirectPort, view: DirectPort
    private let hostPath = "/" + UUID().uuidString + "/"
    private let proxyPath = "/" + UUID().uuidString
    private let viewPath = "/" + UUID().uuidString
    private let bearer = UUID().uuidString + UUID().uuidString
    var start: URL { URL(string:host.origin + hostPath + "app#" + bearer)! }
    var documents: [String] { [host.origin + hostPath + "app",proxy.origin + proxyPath,view.origin + viewPath] }
    var allowedRequests: [String] { documents + [host.origin + hostPath + "host.js",host.origin + hostPath + "session"] }
    init() throws { host = try DirectPort(); proxy = try DirectPort(); view = try DirectPort() }
    func stop() { host.stop(); proxy.stop(); view.stop() }
    func prepare(_ invocation: DirectInvocation, _ html: String, _ template: DirectTemplates) async throws {
        try await host.start(); try await proxy.start(); try await view.start()
        try Task.checkCancellation()
        func substitute(_ text: String) -> String {
            text.replacingOccurrences(of:"https://app.invalid/view",with:view.origin + viewPath)
                .replacingOccurrences(of:"https://host.invalid",with:host.origin)
                .replacingOccurrences(of:"https://proxy.invalid",with:proxy.origin)
                .replacingOccurrences(of:"https://app.invalid",with:view.origin)
                .replacingOccurrences(of:"__HTML_DIGEST__",with:invocation.digest)
        }
        func document(_ role:String, _ bytes:Data, _ type:String, _ auth:String? = nil) -> DirectDocument {
            var headers = template.headers[role]!.mapValues(substitute)
            headers["content-type"] = type
            return DirectDocument(bytes:bytes,headers:headers,authorization:auth)
        }
        let data: DirectObject = ["html":html,"tool":invocation.tool,"args":invocation.args,"result":invocation.result,
            "server":"Direct MCP","proxy":proxy.origin + proxyPath,"csp":DirectObject(),"capabilities":DirectObject(),
            "paired":true,"snapshot":true]
        host.install(["GET " + hostPath + "app": document("host",Data(template.shell.utf8),"text/html; charset=utf-8"),
            "GET " + hostPath + "host.js": document("host",Data(template.js.utf8),"text/javascript"),
            "POST " + hostPath + "session": document("host",try JSONSerialization.data(withJSONObject:data),"application/json","Bearer " + bearer)])
        proxy.install(["GET " + proxyPath:document("proxy",Data(substitute(template.proxy).utf8),"text/html; charset=utf-8")])
        view.install(["GET " + viewPath:document("view",Data(html.utf8),"text/html; charset=utf-8")])
    }
}

@MainActor final class DirectPresentation: NSObject, WKNavigationDelegate {
    let message: URL, account: String
    private var pages: DirectPages?
    private var opening: Task<Void,Never>?
    private var web: WKWebView?
    private let ruleID = UUID().uuidString
    init(message:URL,account:String) { self.message=message; self.account=account }
    func open(payload:URL, key:Data?, endpoint:URL, templates:DirectTemplates,
              report:@escaping (Result<WKWebView,Error>)->Void) {
        render(templates: templates, report: report) {
            guard let key else { throw DirectError.invalid }
            let captured = try DirectInvocation(url:payload,key:key,endpoint:endpoint)
            return (captured, try await DirectMCPReader(endpoint:endpoint).read(captured))
        }
    }
    func openExample(templates: DirectTemplates, report: @escaping (Result<WKWebView, Error>) -> Void) {
        render(templates: templates, report: report) {
            guard let data = NSDataAsset(name: "ExampleBudget")?.data,
                  let fixture = try JSONSerialization.jsonObject(with: data) as? DirectObject,
                  let html = fixture["html"] as? String else { throw DirectError.local }
            return (try DirectInvocation(example: fixture, html: html), html)
        }
    }
    private func render(templates: DirectTemplates, report: @escaping (Result<WKWebView, Error>) -> Void,
                        load: @escaping () async throws -> (DirectInvocation, String)) {
        opening = Task { @MainActor in
            do {
                let (captured, html) = try await load()
                try Task.checkCancellation()
                let pages = try DirectPages(); self.pages = pages
                try await pages.prepare(captured,html,templates)
                let config = WKWebViewConfiguration()
                config.websiteDataStore = .nonPersistent()
                // Restrict even navigations that fall outside the reach of a document CSP.
                var rules: [DirectObject] = [["trigger":["url-filter":".*"],"action":["type":"block"]]]
                for url in pages.allowedRequests {
                    rules.append(["trigger":["url-filter":"^" + NSRegularExpression.escapedPattern(for:url) + "$"],
                                  "action":["type":"ignore-previous-rules"]])
                }
                let encoded = try JSONSerialization.data(withJSONObject:rules)
                let list = try await WKContentRuleListStore.default()!.compileContentRuleList(forIdentifier:ruleID,
                    encodedContentRuleList:String(decoding:encoded,as:UTF8.self))!
                try Task.checkCancellation()
                config.userContentController.add(list)
                let page = WKWebView(frame:.zero,configuration:config)
                self.web = page; page.navigationDelegate = self
                report(.success(page))
                page.load(URLRequest(url:pages.start))
            } catch {
                self.pages?.stop()
                if !Task.isCancelled { report(.failure(error)) }
            }
        }
    }
    func close(retire:(WKWebView, @escaping () -> Void)->Void) {
        opening?.cancel(); opening=nil
        let resources=pages, identifier=ruleID
        let finish={
            resources?.stop()
            WKContentRuleListStore.default()?.removeContentRuleList(forIdentifier:identifier) { _ in }
        }
        if let web { retire(web,finish) } else { finish() }
        web=nil; pages=nil
    }
    func webView(_ webView:WKWebView, decidePolicyFor action:WKNavigationAction,
                 decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        guard !action.shouldPerformDownload, let url=action.request.url, let frame=action.targetFrame, let pages else {
            decisionHandler(.cancel);return
        }
        var parts=URLComponents(url:url,resolvingAgainstBaseURL:false);parts?.fragment=nil
        let destination=parts?.url?.absoluteString ?? ""
        let allowed=frame.isMainFrame ? destination == pages.documents[0] :
            destination == "about:blank" || pages.documents.dropFirst().contains(destination)
        decisionHandler(allowed ? .allow : .cancel)
    }
}
