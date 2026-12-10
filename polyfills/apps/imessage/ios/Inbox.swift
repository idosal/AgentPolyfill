import CryptoKit
import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers
import Security

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

struct Inbox: Equatable {
  struct Item: Codable, Equatable {
    let id: String
    let title: String
  }
  struct Catalog: Decodable {
    let name: String
    let chatId: String
    let approvedDomains: [String]
    let items: [Item]
  }
  struct Reply {
    let board: String
    let id: String
    let gateway: URL?
    init?(_ url: URL?) {
      guard let url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
        let host = parts.host, !host.isEmpty,
        parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil
      else { return nil }
      let path = parts.percentEncodedPath.components(separatedBy: "/")
      guard path.count == 4, path[0].isEmpty, path[1] == "result",
        path[2].range(of: "^[a-f0-9]{32}$", options: .regularExpression) != nil,
        path[3].range(of: "^[A-Za-z0-9_-]{32}$", options: .regularExpression) != nil
      else { return nil }
      var allowed = parts.scheme == "https"
      #if targetEnvironment(simulator)
      allowed = allowed || (parts.scheme == "http" && host == "127.0.0.1")
      #endif
      guard allowed else { return nil }
      if host == "mcp-apps.invalid" {
        guard parts.port == nil, parts.scheme == "https" else { return nil }
        gateway = nil
      } else {
        var origin = parts
        origin.path = ""
        guard let url = origin.url else { return nil }
        gateway = url
      }
      board = path[2]
      id = path[3]
    }
  }
  struct Preview: Decodable {
    let caption: String
    let subcaption: String
    let thumbnail: UIImage?
    let live: Bool
    let mirrored: Bool

    private enum CodingKeys: String, CodingKey { case caption, subcaption, image, live, mirrored }
    private struct ImageBlock: Decodable { let mimeType: String; let data: Data }

    init(from decoder: Decoder) throws {
      let fields = try decoder.container(keyedBy: CodingKeys.self)
      live = (try fields.decodeIfPresent(Bool.self, forKey: .live)) == true
      mirrored = (try fields.decodeIfPresent(Bool.self, forKey: .mirrored)) == true
      caption = try fields.decode(String.self, forKey: .caption)
      subcaption = try fields.decode(String.self, forKey: .subcaption)
      thumbnail = (try? fields.decode(ImageBlock.self, forKey: .image)).flatMap(Self.decodeThumbnail)
    }

    private static func decodeThumbnail(_ block: ImageBlock) -> UIImage? {
      let types = ["image/png": UTType.png.identifier, "image/jpeg": UTType.jpeg.identifier]
      guard block.data.count <= 1024 * 1024, let expected = types[block.mimeType],
        let source = CGImageSourceCreateWithData(block.data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
        CGImageSourceGetType(source) as String? == expected,
        let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
        let width = props[kCGImagePropertyPixelWidth] as? Int, let height = props[kCGImagePropertyPixelHeight] as? Int,
        width > 0, height > 0, width <= 32_000_000 / height else { return nil }
      let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                     kCGImageSourceThumbnailMaxPixelSize: 512] as CFDictionary
      return CGImageSourceCreateThumbnailAtIndex(source, 0, options).map { UIImage(cgImage: $0) }
    }
  }
  func preview(_ reply: Reply, since tag: String?) async throws -> (Preview?, String?) {
    guard matches(reply) else { throw URLError(.badURL) }
    return try await conditionalRead("v/" + reply.id + "/preview", limit: 1664 * 1024, tag: tag)
  }
  struct Resolved: Decodable { let url: URL; let mirrorKey: String? }
  private let pair: URL?
  let origin: URL
  private let device: ReceiverIdentity?
  let identifier: String

  init(device: ReceiverIdentity) {
    self.device = device
    origin = device.origin
    identifier = device.board
    pair = nil
  }

  func matches(_ reply: Reply) -> Bool {
    reply.board == identifier && (reply.gateway == nil || reply.gateway == origin)
  }

  private func authorize(_ req: inout URLRequest, body: Data = Data()) throws {
    if let device { try device.authorize(&req, body: body) }
    else if let key = pair?.fragment { req.setValue("Bearer " + key, forHTTPHeaderField: "Authorization") }
    else { throw URLError(.userAuthenticationRequired) }
  }

  init?(pair: URL) {
    guard var parts = URLComponents(url: pair, resolvingAgainstBaseURL: false), parts.host != nil,
      parts.user == nil, parts.password == nil, parts.query == nil, parts.path == "/pair",
      let secret = parts.fragment,
      secret.range(of: "^[a-zA-Z0-9_-]{43}$", options: .regularExpression) != nil
    else { return nil }
    var usable = parts.scheme == "https"
    #if targetEnvironment(simulator)
      usable = usable || (parts.scheme == "http" && parts.host == "127.0.0.1")
    #endif
    guard usable else { return nil }
    parts.path = ""
    parts.fragment = nil
    guard let origin = parts.url else { return nil }
    self.origin = origin
    self.pair = pair
    device = nil
    identifier = SHA256.hash(data: Data(secret.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
  }

  private static let session = URLSession(
    configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
  static func invite(_ reply: Reply) async throws -> ReceiverInvitation {
    guard let origin = reply.gateway else { throw URLError(.badURL) }
    let identity = try ReceiverIdentity(origin: origin, board: reply.board)
    var req = URLRequest(url: origin.appendingPathComponent("receiver/" + reply.board + "/" + reply.id))
    req.httpMethod = "POST"
    req.timeoutInterval = 8
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.httpBody = try JSONEncoder().encode(["point":identity.point()])
    let (bytes, response) = try await session.bytes(for: req)
    defer { bytes.task.cancel() }
    guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.resourceUnavailable) }
    var data = Data()
    for try await byte in bytes {
      guard data.count < 8192 else { throw URLError(.dataLengthExceedsMaximum) }
      data.append(byte)
    }
    struct Offer: Decodable { let confirmation: String; let name: String; let approvedDomains: [String] }
    let offer = try JSONDecoder().decode(Offer.self, from: data)
    guard offer.confirmation.range(of: "^Connect MCP Apps [A-Za-z0-9_-]{22}$", options: .regularExpression) != nil
    else { throw URLError(.badServerResponse) }
    return ReceiverInvitation(device: identity, result: reply.id, confirmation: offer.confirmation,
                              name: offer.name, approvedDomains: offer.approvedDomains, expires: Date().addingTimeInterval(290))
  }

  private func read<T: Decodable>(_ path: String, limit: Int = 256 * 1024) async throws -> T {
    let (value, _): (T?, String?) = try await conditionalRead(path, limit: limit, tag: nil)
    guard let value else { throw URLError(.badServerResponse) }
    return value
  }
  private func conditionalRead<T: Decodable>(_ path: String, limit: Int, tag: String?) async throws -> (T?, String?) {
    var req = URLRequest(url: origin.appendingPathComponent(path))
    req.setValue(tag, forHTTPHeaderField: "If-None-Match")
    try authorize(&req)
    req.timeoutInterval = 8
    let (bytes, response) = try await Self.session.bytes(for: req)
    defer { bytes.task.cancel() }
    let http = response as? HTTPURLResponse
    if http?.statusCode == 304, tag != nil { return (nil, tag) }
    if http?.statusCode == 403 { throw URLError(.userAuthenticationRequired) }
    if http?.statusCode == 404 { throw URLError(.resourceUnavailable) }
    guard http?.statusCode == 200, response.expectedContentLength <= Int64(limit)
    else { throw URLError(.badServerResponse) }
    var data = Data()
    if response.expectedContentLength > 0 { data.reserveCapacity(Int(response.expectedContentLength)) }
    for try await byte in bytes {
      guard data.count < limit else { throw URLError(.dataLengthExceedsMaximum) }
      data.append(byte)
    }
    return (try JSONDecoder().decode(T.self, from: data), http?.value(forHTTPHeaderField: "ETag"))
  }
  func checkDevice() async throws {
    let _: [String:String] = try await read("receiver/ready")
  }
  func list() async throws -> Catalog { try await read("inbox") }
  func open(_ id: String) async throws -> Resolved {
    guard id.range(of: "^[a-zA-Z0-9_-]{32}$", options: .regularExpression) != nil else {
      throw URLError(.badURL)
    }
    let response: Resolved = try await read("v/" + id + "/open")
    return response
  }

  func publish(_ data: Data, reply: Reply, mirrorKey: String) async throws {
    guard matches(reply), data.count <= 128 * 1024 else { throw URLError(.badURL) }
    var req = URLRequest(url: origin.appendingPathComponent("v/" + reply.id + "/preview-frame"))
    req.httpMethod = "PUT"
    req.timeoutInterval = 5
    try authorize(&req, body: data)
    req.setValue(mirrorKey, forHTTPHeaderField: "X-Preview-Key")
    req.setValue("image/jpeg", forHTTPHeaderField: "Content-Type")
    let (_, response) = try await Self.session.upload(for: req, from: data)
    guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
  }

  private static func query(_ account: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "MCP Apps Messages inbox", kSecAttrAccount as String: account,
    ]
  }
  // One Keychain item per conversation and origin keeps concurrent approvals independent.
  private static func gatewayApproval(_ origin: String, _ account: String) -> [String: Any] {
    var item = query(account + "/" + origin)
    item[kSecAttrService as String] = "MCP Apps Messages gateway approvals"
    return item
  }
  static func approvedGateway(_ origin: String, _ account: String) -> Bool {
    SecItemCopyMatching(gatewayApproval(origin, account) as CFDictionary, nil) == errSecSuccess
  }
  static func approveGateway(_ origin: String, _ account: String) -> Bool {
    var item = gatewayApproval(origin, account)
    item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    item[kSecValueData as String] = Data([1])
    let status = SecItemAdd(item as CFDictionary, nil)
    return status == errSecSuccess || status == errSecDuplicateItem
  }
  static func stored(_ account: String) -> Inbox? {
    var q = query(account)
    q[kSecReturnData as String] = true
    var item: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
    if let device = try? JSONDecoder().decode(ReceiverIdentity.self, from: data) { return Inbox(device: device) }
    guard let text = String(data: data, encoding: .utf8), let url = URL(string: text) else { return nil }
    return Inbox(pair: url)
  }
  func save(_ account: String, afterChannelConfirmation: Bool = false) -> Bool {
    let data = device.flatMap { try? JSONEncoder().encode($0) } ?? pair.map { Data($0.absoluteString.utf8) }
    guard let data else { return false }
    let tag = Data(identifier.utf8)
    let lookup: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "MCP Apps Messages inbox",
      kSecAttrGeneric as String: tag,
      kSecReturnAttributes as String: true,
    ]
    let attrs: [String: Any] = [
      kSecAttrGeneric as String: tag,
      kSecValueData as String: data,
      kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
    ]
    var owner: CFTypeRef?
    let match = SecItemCopyMatching(lookup as CFDictionary, &owner)
    if match == errSecSuccess {
      guard let original = owner as? [String: Any], original[kSecAttrGeneric as String] as? Data == tag,
            let previous = original[kSecAttrAccount as String] as? String else { return false }
      if previous != account {
        // Messages can replace participant identifiers after an install. A newly
        // confirmed device key proves the current DM through the original channel.
        guard afterChannelConfirmation, device != nil, Self.stored(account) == nil else { return false }
        var old = Self.query(previous)
        old[kSecAttrGeneric as String] = tag
        var moved = attrs
        moved[kSecAttrAccount as String] = account
        return SecItemUpdate(old as CFDictionary, moved as CFDictionary) == errSecSuccess
      }
    } else if match != errSecItemNotFound {
      return false
    } else if afterChannelConfirmation {
      // Another controller may have saved its choice while this one was checking.
      var item = Self.query(account)
      item.merge(attrs) { _, new in new }
      return SecItemAdd(item as CFDictionary, nil) == errSecSuccess || Self.stored(account) == self
    }
    var q = Self.query(account)
    let status = SecItemUpdate(q as CFDictionary, attrs as CFDictionary)
    if status == errSecSuccess { return true }
    guard status == errSecItemNotFound else { return false }
    q.merge(attrs) { _, v in v }
    return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
  }
  static func remove(_ account: String) -> Bool {
    let status = SecItemDelete(query(account) as CFDictionary)
    return status == errSecSuccess || status == errSecItemNotFound
  }
}
