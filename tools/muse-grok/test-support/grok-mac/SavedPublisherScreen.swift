import ApplicationServices
import Foundation

struct Item {
  let parent: Int?
  let element: AXUIElement
  let role: String
  let labels: [String]
}
struct Screen {
  let tree: [Item]
  func below(_ root: Int, _ ix: Int) -> Bool {
    var p: Int? = ix
    while let i = p {
      if i == root { return true }
      p = tree[i].parent
    }
    return false
  }
  func buttons(_ prefix: String) -> [(Int, String)] {
    tree.indices.compactMap { i in
      guard tree[i].role == "AXButton",
        let name = tree[i].labels.first(where: { $0.hasPrefix(prefix) })
      else { return nil }
      return (i, name)
    }
  }
  func has(_ value: String) -> Bool { tree.contains(where: { $0.labels.contains(value) }) }
  // Grok's private skill library has its own "Open …" buttons in the same dialog.
  var installedButtons: [(Int, String)] {
    let lists = tree.indices.filter {
      tree[$0].role == "AXList" && !Set(tree[$0].labels).isDisjoint(with: ["Installed", "More installed plugins"])
    }
    let rows = buttons("Open ")
    if lists.isEmpty { return has("Private skills") ? [] : rows }
    return rows.filter { row in lists.contains { below($0, row.0) } }
  }

  func connected(_ index: Int) -> Bool {
    var scope: Int? = index
    let rows = buttons("Open ")
    while let i = scope {
      if rows.filter({ below(i, $0.0) }).count > 1 { return false }
      if tree.indices.contains(where: { below(i, $0) && tree[$0].labels.contains("Connected") }) {
        return true
      }
      scope = tree[i].parent
    }
    return false
  }
  // Find the smallest row grouping a field label with its saved value.
  // A shared ancestor of different fields is never a pairing.
  func field(_ key: String, _ accept: (String) -> Bool) -> String? {
    var values = Set<String>()
    let keys: Set<String> = ["URL", "Source", "Transport"]
    // The AX traversal always emits a parent before its children. Aggregate
    // each subtree once instead of rescanning the whole Grok window per field.
    var childrenOf = Array(repeating: [Int](), count: tree.count)
    var terms = tree.map { Set($0.labels).intersection(keys) }
    var matches = tree.map { Set($0.labels.filter(accept)) }
    for i in tree.indices {
      if let parent = tree[i].parent { childrenOf[parent].append(i) }
    }
    for i in tree.indices.reversed() {
      guard let parent = tree[i].parent else { continue }
      let childTerms = terms[i], childMatches = matches[i]
      terms[parent].formUnion(childTerms)
      matches[parent].formUnion(childMatches)
    }
    for i in tree.indices where tree[i].labels.contains(key) {
      var scope: Int? = i
      while let k = scope {
        if !terms[k].subtracting([key]).isEmpty { break }
        let hits = matches[k]
        if !hits.isEmpty {
          values.formUnion(hits)
          break
        }
        scope = tree[k].parent
      }
    }
    // Electron exposes HTML dt and dd as consecutive children of one definition
    // list. Match a value only to its immediately preceding term. Other rows,
    // including unknown fields, cannot supply it.
    for p in tree.indices {
      let children = childrenOf[p]
      // Restrict this fallback to the observed list with all three distinct
      // terms. A collection of unrelated buttons or a single loose label is insufficient.
      let labels = children.map { terms[$0] }
      guard keys.allSatisfy({ k in labels.filter { $0.contains(k) }.count == 1 }),
        labels.allSatisfy({ $0.count <= 1 })
      else { continue }
      for pos in children.indices.dropLast() where labels[pos] == [key] && labels[pos + 1].isEmpty {
        let valueRoot = children[pos + 1]
        values.formUnion(matches[valueRoot])
      }
    }
    return values.count == 1 ? values.first : nil
  }
}

extension Screen {
  // Grok exposes each HTML dt and its dd as adjacent children of one definition list.
  // Only the Website value in the list that declares public availability can initiate discovery.
  func publicPluginOrigin(_ name: String) -> String? {
    guard !name.isEmpty, name.utf8.count <= 160, isInstalledPublicPlugin(name) else { return nil }
    guard let section = section(named: "Information") else { return nil }
    // The action bar and the Information list may be siblings. Only consider terms
    // belonging to that section and require both values to be in the same definition list.
    func term(_ key: String) -> Int? {
      let hits = section.filter { ix in
        let node = tree[ix]
        guard node.role == "AXGroup" || node.role == "AXTerm" else { return false }
        return node.labels.contains(key) || tree.indices.contains {
          tree[$0].parent == ix && tree[$0].role == "AXStaticText" && tree[$0].labels.contains(key)
        }
      }
      return hits.count == 1 ? hits[0] : nil
    }
    guard let site = term("Website"), let availability = term("Availability"),
      let parent = tree[site].parent, tree[availability].parent == parent else { return nil }
    let siblings = section.filter { tree[$0].parent == parent }
    func value(after key: Int) -> Item? {
      guard let pos = siblings.firstIndex(of: key), pos + 1 < siblings.endIndex else { return nil }
      let next = tree[siblings[pos + 1]]
      return next.role == "AXStaticText" ? next : nil
    }
    guard value(after: availability)?.labels.contains("Public") == true,
      let website = value(after: site) else { return nil }
    let hosts = Set(website.labels.filter {
      !$0.contains("/") && isPublicPublisherURL("https://" + $0 + "/mcp")
    })
    guard hosts.count == 1, let host = hosts.first else { return nil }
    return "https://" + host
  }

  func isInstalledPublicPlugin(_ name: String) -> Bool {
    guard has("Information"), has("Availability"), has("Public"), !has("Details"),
      buttons("Uninstall").count == 1, !buttons("Close dialog").isEmpty else { return false }
    if tree.filter({ $0.role == "AXHeading" && $0.labels.contains(name) }).count == 1 { return true }
    // The 1.3.0 header can also present a text title immediately before its action buttons.
    let copies = buttons("Copy link to this plugin")
    guard copies.count == 1, let parent = tree[copies[0].0].parent else { return false }
    let siblings = tree.indices.filter { tree[$0].parent == parent }
    guard let at = siblings.firstIndex(of: copies[0].0), at > 0, at + 2 < siblings.count,
      siblings[at + 1] == buttons("Share").first?.0, siblings[at + 2] == buttons("Uninstall").first?.0
    else { return false }
    let title = siblings[at - 1]
    return ["AXStaticText", "AXGroup", "AXHeading"].contains(tree[title].role) && tree.indices.contains {
      below(title, $0) && tree[$0].role == "AXStaticText" && tree[$0].labels.contains(name)
    }
  }

  // Bound a section to its sibling content and stop at the next heading. The tree is in
  // preorder. Never borrow a heading, website, or connector from a neighboring panel.
  private func section(named name: String) -> [Int]? {
    let headings = tree.indices.filter { ix in
      tree[ix].role == "AXHeading" && (tree[ix].labels.contains(name) || tree.indices.contains {
        tree[$0].parent == ix && tree[$0].role == "AXStaticText" && tree[$0].labels.contains(name)
      })
    }
    guard headings.count == 1, let h = headings.first, let parent = tree[h].parent,
      let uninstall = buttons("Uninstall").first?.0 else { return nil }
    var panel: Int? = parent
    while let root = panel, !below(root, uninstall) { panel = tree[root].parent }
    guard let panel, tree[panel].role != "AXWebArea",
      // Only the single visible connector dialog can vouch for disjoint header/body groups.
      (below(parent, uninstall) || tree[panel].labels.contains("Connect apps")
        || ["AXDialog", "AXSheet"].contains(tree[panel].role)
        || (tree[panel].role == "AXGroup" && buttons("Close dialog").contains { below(panel, $0.0) }))
    else { return nil }
    let siblings = tree.indices.filter { tree[$0].parent == parent && $0 > h }.prefix { tree[$0].role != "AXHeading" }
    return tree.indices.filter { ix in siblings.contains { below($0, ix) } }
  }

  func marketplaceConnector(_ name: String) -> String? {
    guard isInstalledPublicPlugin(name), let section = section(named: "Apps") else { return nil }
    let text = section.filter { tree[$0].role == "AXStaticText" }
    guard text.count == 1 else { return nil }
    let labels = Set(tree[text[0]].labels.filter(isSingleConnectorSummary))
    guard labels.count == 1, let label = labels.first else { return nil }
    return String(label.dropFirst(2).dropLast(" Connector".count))
  }

  var installedRowsVisible: Bool {
    !buttons("Close dialog").isEmpty && buttons("Add a custom connector").isEmpty
      && ((has("Manage plugins and skills") && has("Installed")) || buttons("Open ").count >= 2)
  }
}

// A shrinking snapshot revokes missing routes immediately in the caller. Only a stable
// shrink is used for comparing the next Add operation. A frame seen before navigation
// cannot mature while an unrelated screen is open.
struct InventoryComparison {
  private(set) var baseline: Set<String>?
  private var candidate: Set<String>?
  private var since: TimeInterval = 0
  private var returnedFromFormAt: TimeInterval?

  mutating func leaveInventory() { candidate = nil; returnedFromFormAt = nil }
  mutating func inserted(_ name: String) { baseline?.insert(name) }
  mutating func accept(_ names: Set<String>) { baseline = names; candidate = nil; returnedFromFormAt = nil }

  mutating func ready(_ names: Set<String>, afterForm: Bool, now: TimeInterval) -> Bool {
    if let baseline, names.isSuperset(of: baseline), !(afterForm && names == baseline) {
      if !afterForm { accept(names) } else { candidate = nil }
      return true
    }
    // After Save, Grok can display the old list or a subset for several seconds.
    // Keep the pre-form membership through that interval. Once the window expires,
    // accept a quiet list only as a new baseline, never as evidence of an addition.
    if afterForm, baseline != nil {
      if returnedFromFormAt == nil { returnedFromFormAt = now }
      if let start = returnedFromFormAt, now - start < 30 { return false }
    }
    if candidate != names { candidate = names; since = now }
    guard now - since >= 1.5 else { return false }
    accept(names)  // A stable contraction starts a new baseline; it cannot authorize an addition.
    return true
  }
}

func isSingleConnectorSummary(_ label: String) -> Bool {
  label.utf8.count <= 92 && label.range(of: #"^1 [a-z0-9]+(?:-[a-z0-9]+)* Connector\z"#, options: .regularExpression) != nil
}

// DNS is verified separately at connection time by the reader.
func isPublicPublisherURL(_ value: String) -> Bool {
  guard value.utf8.count <= 512,
    let host = URLComponents(string: value)?.host,
    value.range(of: #"^https://(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}/(?:(?:api/)?(?:v[1-9][0-9]{0,2}/)?mcp|mcp/v[1-9][0-9]{0,2})/?(?:\?login)?\z"#, options: .regularExpression) != nil
  else { return false }
  return ![".localhost", ".local", ".internal", ".test", ".invalid", ".onion", ".home.arpa"].contains(where: host.hasSuffix)
}

extension Screen {
  // Grok groups the heading, two inputs and submit/cancel buttons inside one container.
  var connectorForm: Int? {
    let headings = tree.indices.filter {
      tree[$0].role == "AXHeading" && tree[$0].labels.contains("Add a custom connector")
    }
    guard headings.count == 1, let root = tree[headings[0]].parent,
      ["AXGroup", "AXDialog", "AXSheet"].contains(tree[root].role) else { return nil }
    for title in ["Add plugin", "Cancel"] {
      guard buttons(title).filter({ $0.1 == title && below(root, $0.0) }).count == 1 else { return nil }
    }
    return root
  }
}

struct PublisherFormField {
  let role: String
  let subrole: String
  let labels: [String]

  static func readDraft(_ fields: [Self], value: (Int) -> String?) -> PublisherDraft? {
    func index(_ label: String) -> Int? {
      let matches = fields.indices.filter { ix in
        let field = fields[ix]
        guard field.role == "AXTextField" || (label == "Server URL" && field.role == "AXURLField"),
          ["", "AXStandardTextField", "AXURLField"].contains(field.subrole) else { return false }
        return Set(field.labels.filter { !$0.isEmpty }) == [label]
      }
      return matches.count == 1 ? matches.first : nil
    }
    guard let name = index("Name"), let url = index("Server URL") else { return nil }
    return PublisherDraft(name: value(name), url: value(url))
  }
}

struct PublisherDraft: Equatable {
  let name: String
  let url: String

  init?(name: String?, url: String?) {
    guard let name, !name.isEmpty, name.utf8.count <= 160,
      name == name.trimmingCharacters(in: .whitespacesAndNewlines),
      !name.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains),
      let url, isPublicPublisherURL(url) else { return nil }
    self.name = name
    self.url = url
  }

  func matches(_ title: String, origin: String) -> Bool {
    name == title && URLComponents(string: url)?.host.map { "https://" + $0 } == origin
  }
}

// Keep a form's values in RAM until exactly one matching new connected row is opened.
// The helper can forget a draft at any point. Missing data never authorizes a new route.
struct PublisherFormHandoff {
  private var draft: PublisherDraft?
  private var timestamp = Date.distantPast
  private var before: Set<String> = []
  private var confirmed: String?

  mutating func sample(_ value: PublisherDraft?, baseline: Set<String>?, now: Date = Date()) {
    self = Self()
    guard let value, let baseline, !baseline.contains(value.name) else { return }
    draft = value
    before = baseline
    timestamp = now
  }

  mutating func expire(now: Date = Date()) {
    if draft != nil && !(0..<60).contains(now.timeIntervalSince(timestamp)) { self = Self() }
  }

  mutating func inventory(_ names: [String], connected: Set<String>, now: Date = Date()) {
    guard let draft else { return }
    let current = Set(names)
    guard now.timeIntervalSince(timestamp) >= 0, now.timeIntervalSince(timestamp) < 60,
      current.count == names.count, current == before.union([draft.name])
    else { self = Self(); return }
    confirmed = connected.contains(draft.name) ? draft.name : nil
  }

  mutating func take(_ name: String, origin: String, now: Date = Date()) -> PublisherDraft? {
    defer { self = Self() }
    guard confirmed == name, now.timeIntervalSince(timestamp) >= 0, now.timeIntervalSince(timestamp) < 60,
      draft?.matches(name, origin: origin) == true else { return nil }
    return draft
  }
}

// The cache is a hint for a future visit to the same installed plugin, never an active route.
// The reader has one observer per locked profile. Only its owner can read these files.
struct RememberedPublisherURLs {
  let file: URL
  private var entries: [String: String] = [:]

  init(file: URL) throws {
    self.file = file
    let fd = open(file.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
    guard fd >= 0 else {
      if errno == ENOENT { return }
      throw CocoaError(.fileReadNoPermission)
    }
    let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    var info = stat()
    guard fstat(fd, &info) == 0, info.st_uid == geteuid(), info.st_mode & S_IFMT == S_IFREG,
      info.st_mode & 0o077 == 0, info.st_size <= 128 * 1024,
      let bytes = try handle.read(upToCount: 128 * 1024 + 1), bytes.count <= 128 * 1024
    else { throw CocoaError(.fileReadNoPermission) }
    let records = try JSONDecoder().decode([String: String].self, from: bytes)
    guard records.count <= 64, records.allSatisfy({ PublisherDraft(name: $0.key, url: $0.value) != nil })
    else { throw CocoaError(.fileReadCorruptFile) }
    entries = records
  }

  // Candidates for inspection only. A title never establishes a route.
  var titles: Set<String> { Set(entries.keys) }
  func expectedURL(for title: String) -> String? { entries[title] }

  func url(for title: String, origin: String) -> String? {
    guard let draft = PublisherDraft(name: title, url: entries[title]), draft.matches(title, origin: origin)
    else { return nil }
    return draft.url
  }

  mutating func remember(_ draft: PublisherDraft) throws {
    guard entries[draft.name] != draft.url, entries[draft.name] != nil || entries.count < 64 else { return }
    entries[draft.name] = draft.url
    try save()
  }

  mutating func retain(_ names: Set<String>) throws {
    let remaining = entries.filter { names.contains($0.key) }
    guard remaining != entries else { return }
    entries = remaining
    try save()
  }

  mutating func forget(_ name: String) throws {
    if entries.removeValue(forKey: name) != nil { try save() }
  }

  private func save() throws {
    let bytes = try JSONEncoder().encode(entries)
    var path = Array((file.path + ".XXXXXX").utf8CString)
    let fd = mkstemp(&path)
    guard fd >= 0 else { throw CocoaError(.fileWriteNoPermission) }
    let tmp = String(cString: path)
    defer { unlink(tmp) }
    let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    try handle.write(contentsOf: bytes)
    try handle.synchronize()
    try handle.close()
    guard rename(tmp, file.path) == 0 else { throw CocoaError(.fileWriteUnknown) }
  }
}
