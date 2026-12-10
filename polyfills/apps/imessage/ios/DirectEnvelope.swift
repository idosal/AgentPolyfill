import Compression
import CryptoKit
import Darwin
import Foundation

let directMIME = "application/vnd.agentpolyfill.direct-v2"
typealias DirectObject = [String: Any]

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

struct DirectInvocation {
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
    init(url: URL, key: Data, endpoint: URL, id: String, caption: String) throws {
        let text = url.absoluteString
        let directPrefix = "data:" + directMIME + ";base64,"
        guard text.hasPrefix(directPrefix), text.utf8.count <= 5000,
              let ciphertext = Data(base64Encoded: String(text.dropFirst(directPrefix.count))),
              key.count == 32 else { throw DirectError.invalid }
        let bytes: Data
        do {
            bytes = try AES.GCM.open(AES.GCM.SealedBox(combined: ciphertext),
                using: SymmetricKey(data: key), authenticating: Data([directMIME, id, caption].joined(separator: "\n").utf8))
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
              json["v"] as? Int == 2, json["source"] as? String == endpoint.absoluteString,
              let uri = json["uri"] as? String, uri.hasPrefix("ui://"),
              let digest = json["digest"] as? String, digest.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil,
              let tool = json["tool"] as? DirectObject, let args = json["args"] as? DirectObject,
              let result = json["result"] as? DirectObject else { throw DirectError.invalid }
        self.uri = uri; self.digest = digest; self.tool = tool; self.args = args; self.result = result
    }
}


// Match the broker's unicast policy for literal addresses. inet_aton also recognizes
// numeric IPv4 spellings accepted by URL loaders, including short and hexadecimal forms.
func directEndpointAllowed(_ url: URL) -> Bool {
    guard url.scheme == "https", url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
          let rawHost = URLComponents(url: url, resolvingAgainstBaseURL: false)?.encodedHost, !rawHost.isEmpty else { return false }
    var host = rawHost.lowercased()
    if host.hasPrefix("[") && host.hasSuffix("]") { host = String(host.dropFirst().dropLast()) }
    if host.hasSuffix(".") { host.removeLast() }
    guard !host.isEmpty, !host.contains("%"), host != "localhost", !host.hasSuffix(".localhost") else { return false }

    var v4 = in_addr()
    if inet_aton(host, &v4) == 1 {
        let ip = UInt32(bigEndian: v4.s_addr)
        let a = ip >> 24, b = (ip >> 16) & 255, c = (ip >> 8) & 255
        return !(a == 0 || a == 10 || a == 127 || a >= 224 ||
            (a == 100 && (64...127).contains(b)) || (a == 169 && b == 254) ||
            (a == 172 && (16...31).contains(b)) ||
            (a == 192 && ((b == 0 && (c == 0 || c == 2)) || (b == 88 && c == 99) || b == 168)) ||
            (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100))) ||
            (a == 203 && b == 0 && c == 113))
    }
    if host.contains(":") {
        var v6 = in6_addr()
        guard inet_pton(AF_INET6, host, &v6) == 1 else { return false }
        return withUnsafeBytes(of: v6) { bytes in
            let prefix = UInt16(bytes[0]) << 8 | UInt16(bytes[1])
            return bytes[0] & 0xe0 == 0x20 &&
                !(prefix == 0x2001 && (bytes[2] < 2 || (bytes[2] == 0x0d && bytes[3] == 0xb8))) &&
                prefix != 0x2002 && prefix != 0x3ffe && !(prefix == 0x3fff && bytes[2] < 0x10)
        }
    }
    // Reject ambiguous hosts and encoded delimiters before passing the URL to URLSession.
    return host.utf8.allSatisfy { (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 46 }
}

extension Data {
    var direct64: String {
        base64EncodedString().replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")
    }
    init?(direct64: String) {
        let base = direct64.replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/")
        self.init(base64Encoded:base + String(repeating:"=",count:(4-base.count%4)%4))
        guard self.direct64 == direct64 else { return nil }
    }
}
struct DirectOffer: Decodable {
    let binding: String, source: URL, challenge: String, until: Double, sender: String
    func validate() throws {
        let time = Date().timeIntervalSince1970*1000
        guard directEndpointAllowed(source), until > time, until-time <= 11*60*1000,
              binding.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,
              challenge.range(of:"^[A-Za-z0-9_-]{32}$",options:.regularExpression) != nil,
              let raw=Data(direct64:sender) else { throw DirectError.invalid }
        _ = try P256.KeyAgreement.PublicKey(x963Representation:raw)
    }
}

enum DirectCard {
    case invitation(DirectOffer), result(binding: String, id: String, payload: URL)
    // Messages can supply the template caption, the summary, or both.
    static func caption(template: String?, summary: String?) -> String? {
        if let template, let summary, !template.utf8.elementsEqual(summary.utf8) { return nil }
        return template ?? summary
    }

    private static let statePrefix="data:?ver=1&mcp="
    static func recognizes(_ url:URL) -> Bool {
        return url.absoluteString.hasPrefix(statePrefix) || (url.host=="mcp-apps.invalid" &&
            (url.path.hasPrefix("/i/") || url.path.hasPrefix("/d/")))
    }
    static func parse(_ message:URL) throws -> Self {
        let text=message.absoluteString
        guard text.utf8.count<=5000 else { throw DirectError.damagedCard }
        var url=message
        if text.hasPrefix(statePrefix) {
            let fields=text.dropFirst(statePrefix.count).components(separatedBy:"&state=")
            guard fields.count==2,
                  fields[0].range(of:"^/(?:i/|d/[0-9a-f]{64}/)[A-Za-z0-9_-]{32}$",options:.regularExpression) != nil,
                  let normalized=URL(string:"https://mcp-apps.invalid"+fields[0]+"#"+fields[1]) else { throw DirectError.damagedCard }
            url=normalized
        }
        guard let parts=URLComponents(url:url,resolvingAgainstBaseURL:false), parts.scheme=="https",
              parts.host=="mcp-apps.invalid", parts.user==nil, parts.password==nil, parts.port==nil, parts.query==nil,
              let fragment=parts.percentEncodedFragment, let bytes=Data(direct64:fragment)
        else { throw DirectError.damagedCard }
        let path=parts.percentEncodedPath.components(separatedBy:"/")
        guard path.last?.range(of:"^[A-Za-z0-9_-]{32}$",options:.regularExpression) != nil else { throw DirectError.damagedCard }
        if path.count==3 && path[1]=="i" {
            let offer=try JSONDecoder().decode(DirectOffer.self,from:bytes);try offer.validate()
            return .invitation(offer)
        }
        guard path.count==4 && path[1]=="d",path[2].range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,
              let payload=URL(string:"data:"+directMIME+";base64,"+bytes.base64EncodedString()) else { throw DirectError.damagedCard }
        return .result(binding:path[2],id:path[3],payload:payload)
    }
}
