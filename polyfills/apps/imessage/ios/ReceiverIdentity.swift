import CryptoKit
import Foundation
import Security

private extension Data {
    var hex: String { map { String(format: "%02x", $0) }.joined() }
    var url64: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}

// The physical device stores a Secure Enclave key handle. The simulator uses a
// software key in the same this-device-only Keychain storage.
struct ReceiverIdentity: Codable, Equatable {
    let origin: URL
    let board: String
    private let key: Data

    init(origin: URL, board: String) throws {
        self.origin = origin
        self.board = board
        #if targetEnvironment(simulator)
        key = P256.Signing.PrivateKey().rawRepresentation
        #else
        key = try SecureEnclave.P256.Signing.PrivateKey().dataRepresentation
        #endif
    }

    #if targetEnvironment(simulator)
    private func signer() throws -> P256.Signing.PrivateKey { try P256.Signing.PrivateKey(rawRepresentation: key) }
    #else
    private func signer() throws -> SecureEnclave.P256.Signing.PrivateKey {
        try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: key)
    }
    #endif

    func point() throws -> String { try signer().publicKey.x963Representation.url64 }

    func authorize(_ req: inout URLRequest, body: Data = Data()) throws {
        guard let url = req.url, url.scheme == origin.scheme, url.host == origin.host, url.port == origin.port
        else { throw URLError(.badURL) }
        let signingKey = try signer()
        let kid = Data(SHA256.hash(data: signingKey.publicKey.x963Representation)).hex
        let timestamp = String(Int(Date().timeIntervalSince1970))
        let nonce = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        let digest = Data(SHA256.hash(data: body)).hex
        let fields = ["mcp-receiver-v1", board, req.httpMethod ?? "GET", url.absoluteString, timestamp, nonce, digest]
        let sig = try signingKey.signature(for: Data(fields.joined(separator: "\n").utf8)).rawRepresentation.url64
        req.setValue("MCPDevice \(kid).\(timestamp).\(nonce).\(sig)", forHTTPHeaderField: "Authorization")
        if !body.isEmpty { req.setValue(digest, forHTTPHeaderField: "X-Receiver-Body-Sha256") }
    }
}

struct ReceiverInvitation: Codable {
    let device: ReceiverIdentity
    let result: String
    let confirmation: String
    let name: String
    let approvedDomains: [String]
    let expires: Date
    private static func query(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "MCP Apps pending receiver",
         kSecAttrAccount as String: account]
    }
    static func load(_ account: String) -> Self? {
        var q = query(account)
        q[kSecReturnData as String] = true
        var value: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &value) == errSecSuccess, let data = value as? Data,
              let record = try? JSONDecoder().decode(Self.self, from: data) else { return nil }
        return record
    }
    static func remove(_ account: String) { SecItemDelete(query(account) as CFDictionary) }
    func save(_ account: String) throws {
        var q = Self.query(account)
        let attrs: [String: Any] = [kSecValueData as String: try JSONEncoder().encode(self),
                                    kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        let result = SecItemUpdate(q as CFDictionary, attrs as CFDictionary)
        if result == errSecSuccess { return }
        q.merge(attrs) { _, new in new }
        guard result == errSecItemNotFound, SecItemAdd(q as CFDictionary, nil) == errSecSuccess
        else { throw URLError(.cannotCreateFile) }
    }
}
