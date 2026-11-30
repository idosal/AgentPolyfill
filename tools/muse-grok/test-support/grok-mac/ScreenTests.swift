import ApplicationServices
import Foundation

@main struct ScreenTests {
  static func main() throws {
    for url in ["https://huggingface.co/mcp?login", "https://x.tools.com/api/mcp/","https://docs.example.org/api/v2/mcp","https://x.tools.com/mcp/v3?login"] {
      precondition(isPublicPublisherURL(url))
    }
    for url in ["https://host.local/mcp", "http://example.org/mcp", "https://example.org/mcp?t=1",
                "https://example.org/mcp#", "https://127.0.0.1/mcp", "https://a-.org/mcp",
                "https://name@example.org/mcp", "https://example.org/private/mcp"] {
      precondition(!isPublicPublisherURL(url))
    }
    let placeholder = AXUIElementCreateApplication(getpid())
    func item(_ p: Int?, _ role: String, _ label: String = "") -> Item {
      Item(parent: p, element: placeholder, role: role, labels: [label])
    }
    // An expanded modal can contain installed rows without repeating either heading.
    var list = [item(nil, "AXWindow"), item(0, "AXButton", "Close dialog")]
    for _ in 0..<23 { list.append(item(list.count - 1, "AXGroup")) }
    let group = list.count - 1
    list += [
      item(group, "AXGroup"), item(group + 1, "AXButton", "Open Existing"),
      item(group + 1, "AXStaticText", "Connected"), item(group, "AXGroup"),
      item(group + 4, "AXButton", "Open AgentPolyfill Discovery Test Archive"),
    ]
    var page = Screen(tree: list)
    precondition(page.installedRowsVisible)
    precondition(
      !Screen(tree: list + [item(0, "AXButton", "Add a custom connector")]).installedRowsVisible)
    precondition(!page.connected(group + 5))  // Neighboring connection cannot supply status.
    list.append(item(group + 4, "AXStaticText", "Connected"))
    page = Screen(tree: list)
    precondition(page.connected(group + 5))
    precondition(
      !Screen(tree: [
        item(nil, "AXWindow"), item(0, "AXButton", "Open A"), item(0, "AXButton", "Open B"),
      ]).installedRowsVisible)
    let base = Set((1...12).map(String.init))
    let added = base.union(["publisher"])
    var inventory = InventoryComparison()
    inventory.accept(base)
    precondition(!inventory.ready(["1","2","3"], afterForm: false, now: 1))
    inventory.leaveInventory()
    precondition(inventory.ready(added, afterForm: true, now: 3))
    precondition(added.subtracting(inventory.baseline!) == ["publisher"])
    precondition(!inventory.ready(base, afterForm: true, now: 3))
    precondition(!inventory.ready(["1","2","3"], afterForm: true, now: 8))
    precondition(!inventory.ready(base, afterForm: true, now: 16))
    precondition(inventory.ready(added, afterForm: true, now: 20))
    precondition(inventory.baseline == base)
    let simultaneous = added.union(["different"])
    precondition(inventory.ready(simultaneous, afterForm: true, now: 4))
    precondition(simultaneous.subtracting(inventory.baseline!).count == 2)
    inventory.accept(added)
    precondition(!inventory.ready(base, afterForm: false, now: 5))
    precondition(inventory.ready(base, afterForm: false, now: 7))
    precondition(inventory.baseline == base)
    precondition(inventory.ready(added, afterForm: true, now: 8))
    precondition(added.subtracting(inventory.baseline!) == ["publisher"])
    let scoped = Screen(tree: [item(nil,"AXWindow"),item(0,"AXList","Installed"),
      item(1,"AXButton","Open Reader"),item(0,"AXList","More installed plugins"),
      item(3,"AXButton","Open New publisher"),item(0,"AXList","Private skills"),item(5,"AXButton","Open User skill")])
    precondition(scoped.installedButtons.map { $0.1 } == ["Open Reader","Open New publisher"])
    var fields = [
      item(nil, "AXGroup"), item(0, "AXGroup"), item(1, "AXStaticText", "URL"),
      item(1, "AXStaticText", "public-url"), item(0, "AXGroup"),
      item(4, "AXStaticText", "Transport"), item(4, "AXStaticText", "HTTP"),
    ]
    precondition(Screen(tree: fields).field("URL", { $0 == "public-url" }) == "public-url")
    precondition(Screen(tree: fields).field("Transport", { $0 == "public-url" }) == nil)
    fields.append(item(1, "AXStaticText", "other-url"))
    precondition(Screen(tree: fields).field("URL", { $0.hasSuffix("-url") }) == nil)
    // Real saved dialog: dt wraps the term; its dd is a sibling at list level.
    let dl = [
      item(nil, "AXList"), item(0, "AXGroup", "Source"), item(1, "AXStaticText", "Source"),
      item(0, "AXStaticText", "Added manually"), item(0, "AXGroup", "Transport"),
      item(4, "AXStaticText", "Transport"), item(0, "AXStaticText", "HTTP"),
      item(0, "AXGroup", "URL"), item(7, "AXStaticText", "URL"),
      item(0, "AXStaticText", "public-url"),
    ]
    let saved = Screen(tree: dl)
    // Grok opened this public catalog card from the newly connected inventory row.
    let card = [
      item(nil, "AXWindow"), item(0, "AXButton", "Close dialog"), item(0, "AXHeading", "Hugging Face"),
      item(0, "AXButton", "Uninstall"), item(0, "AXHeading", "Information"),
      item(0, "AXGroup", "Availability"), item(0, "AXStaticText", "Public"),
      item(0, "AXGroup", "Website"), item(0, "AXStaticText", "huggingface.co"),
    ]
    precondition(Screen(tree: card).isInstalledPublicPlugin("Hugging Face"))
    precondition(Screen(tree: card).publicPluginOrigin("Hugging Face") == "https://huggingface.co")
    precondition(Screen(tree: card).publicPluginOrigin("Other publisher") == nil)
    // Recorded public plugin detail uses a static header title, plus a second copy under Developer.
    let detail = [
      item(nil, "AXWindow"), item(0, "AXButton", "Close dialog"), item(0, "AXGroup"),
      item(2, "AXGroup"), item(3, "AXStaticText", "Hugging Face"), item(2, "AXButton", "Copy link to this plugin"),
      item(2, "AXButton", "Share"), item(2, "AXButton", "Uninstall"), item(2, "AXHeading", "Apps"),
      item(8, "AXStaticText", "Apps"), item(2, "AXStaticText", "1 huggingface-skills Connector"),
      item(2, "AXHeading", "Skills"), item(2, "AXHeading", "Information"), item(2, "AXList"),
      item(13, "AXGroup", "Developer"), item(13, "AXStaticText", "Hugging Face"),
      item(13, "AXGroup", "Website"), item(13, "AXStaticText", "huggingface.co"),
      item(13, "AXGroup", "Availability"), item(13, "AXStaticText", "Public")
    ]
    precondition(Screen(tree: detail).publicPluginOrigin("Hugging Face") == "https://huggingface.co")
    precondition(Screen(tree: detail).marketplaceConnector("Hugging Face") == "huggingface-skills")
    // Header actions and the Information body may occupy separate groups. AX exposes
    // some definition terms only through the StaticText inside the term.
    var nested = [item(nil,"AXWindow"),item(0,"AXGroup","Connect apps"),item(1,"AXButton","Close dialog"),
      item(1,"AXGroup"),item(3,"AXHeading","Hugging Face"),item(3,"AXButton","Uninstall"),
      item(1,"AXGroup"),item(6,"AXHeading","Apps"),item(6,"AXStaticText","1 huggingface-skills Connector"),
      item(6,"AXHeading","Information"),item(6,"AXList"),item(10,"AXTerm"),item(11,"AXStaticText","Availability"),
      item(10,"AXStaticText","Public"),item(10,"AXTerm"),item(14,"AXStaticText","Website")]
    precondition(Screen(tree:nested).publicPluginOrigin("Hugging Face") == nil)
    nested.append(item(10,"AXStaticText","huggingface.co"))
    precondition(Screen(tree:nested).publicPluginOrigin("Hugging Face") == "https://huggingface.co")
    precondition(Screen(tree:nested).marketplaceConnector("Hugging Face") == "huggingface-skills")
    nested += [item(6,"AXHeading","Unrelated"),item(6,"AXGroup","Website"),item(6,"AXStaticText","wrong.example")]
    precondition(Screen(tree:nested).publicPluginOrigin("Hugging Face") == "https://huggingface.co")
    var differentTitle = detail
    differentTitle[4] = item(3, "AXStaticText", "Other")
    precondition(!Screen(tree: differentTitle).isInstalledPublicPlugin("Hugging Face"))
    var fromDescription = detail
    fromDescription[10] = item(11, "AXStaticText", "1 huggingface-skills Connector")
    precondition(Screen(tree: fromDescription).marketplaceConnector("Hugging Face") == nil)
    var multiple = detail
    multiple[10] = item(2, "AXStaticText", "2 huggingface-skills Connectors")
    precondition(Screen(tree: multiple).marketplaceConnector("Hugging Face") == nil)
    var onlyBackgroundName = card
    onlyBackgroundName[2] = item(0, "AXButton", "Hugging Face")
    precondition(Screen(tree: onlyBackgroundName).publicPluginOrigin("Hugging Face") == nil)
    precondition(Screen(tree: card + [item(0, "AXGroup", "Website")]).publicPluginOrigin("Hugging Face") == nil)
    var wrongField = card
    wrongField.insert(item(0, "AXStaticText", "unavailable"), at: wrongField.count - 1)
    precondition(Screen(tree: wrongField).publicPluginOrigin("Hugging Face") == nil)
    var privateCard = card
    privateCard[6] = item(0, "AXStaticText", "Private")
    privateCard.append(item(0, "AXStaticText", "Public"))
    precondition(Screen(tree: privateCard).publicPluginOrigin("Hugging Face") == nil)
    precondition(!Screen(tree: card).isInstalledPublicPlugin("Another publisher"))
    precondition(!Screen(tree: card + [item(0, "AXHeading", "Details")]).isInstalledPublicPlugin("Hugging Face"))
    precondition(Screen(tree: card).field("URL", isPublicPublisherURL) == nil)
    precondition(saved.field("Source", { $0 == "Added manually" }) == "Added manually")
    precondition(saved.field("Transport", { $0 == "HTTP" }) == "HTTP")
    precondition(saved.field("URL", { $0 == "public-url" }) == "public-url")
    precondition(saved.field("Transport", { $0 == "public-url" }) == nil)
    var duplicate = dl
    duplicate += [item(0, "AXGroup", "URL"), item(0, "AXStaticText", "other-url")]
    precondition(Screen(tree: duplicate).field("URL", { $0.hasSuffix("-url") }) == nil)
    let form = [item(nil, "AXWindow"), item(0, "AXGroup"), item(1, "AXHeading", "Add a custom connector"),
                item(1, "AXButton", "Add plugin"), item(1, "AXButton", "Cancel")]
    precondition(Screen(tree: form).connectorForm == 1)
    precondition(Screen(tree: Array(form.dropLast()) + [item(0, "AXButton", "Cancel")]).connectorForm == nil)
    let inputs = ["Name", "Key", "Server URL", "Client ID", "Value"].map {
      PublisherFormField(role: "AXTextField", subrole: $0 == "Server URL" ? "AXURLField" : "", labels: [$0])
    }
    let address = "https://huggingface.co/mcp"
    var reads = [Int]()
    let draft = PublisherFormField.readDraft(inputs) { ix in
      reads.append(ix)
      return [0: "Hugging Face", 2: address][ix]
    }!
    precondition(reads == [0, 2])
    let forbiddenRead: (Int) -> String? = { _ in fatalError("Unexpected form value read") }
    precondition(PublisherFormField.readDraft(inputs + [inputs[2]], value: forbiddenRead) == nil)
    let secure = PublisherFormField(role: "AXTextField", subrole: "AXSecureTextField", labels: ["Server URL"])
    precondition(PublisherFormField.readDraft([inputs[0], secure], value: forbiddenRead) == nil)
    let now = Date()
    func entered() -> PublisherFormHandoff {
      var handoff = PublisherFormHandoff()
      handoff.sample(draft, baseline: ["Existing"], now: now)
      return handoff
    }
    let names = ["Existing", draft.name]
    let origin = "https://huggingface.co"
    var handoff = entered()
    handoff.inventory(names, connected: Set(names), now: now)
    let accepted = handoff.take(draft.name, origin: origin, now: now)
    precondition(accepted == draft)
    precondition(handoff.take(draft.name, origin: origin, now: now) == nil)
    for list in [["Existing"], ["Existing", "Other"], names + ["Other"], names + [draft.name], [draft.name]] {
      var cancelled = entered()
      cancelled.inventory(list, connected: Set(list), now: now)
      cancelled.inventory(names, connected: Set(names), now: now)
      precondition(cancelled.take(draft.name, origin: origin, now: now) == nil)
    }
    for (active, site, age) in [(Set<String>(), origin, 0.0), (Set(names), "https://other.example", 0),
                                (Set(names), origin, 61)] {
      var invalid = entered()
      invalid.inventory(names, connected: active, now: now)
      precondition(invalid.take(draft.name, origin: site, now: now.addingTimeInterval(age)) == nil)
    }
    var edited = entered()
    edited.sample(nil, baseline: ["Existing"], now: now)
    edited.inventory(names, connected: Set(names), now: now)
    precondition(edited.take(draft.name, origin: origin, now: now) == nil)

    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    let file = folder.appendingPathComponent("remembered.json")
    var cache = try RememberedPublisherURLs(file: file)
    try cache.remember(accepted!)
    let attributes = try FileManager.default.attributesOfItem(atPath: file.path)
    precondition((attributes[.posixPermissions] as? NSNumber)?.intValue == 0o600)
    var restarted = try RememberedPublisherURLs(file: file)
    precondition(restarted.url(for: draft.name, origin: origin) == address)
    precondition(restarted.titles == [draft.name])
    precondition(restarted.expectedURL(for: draft.name) == address)
    precondition(restarted.url(for: "Other", origin: origin) == nil)
    precondition(restarted.url(for: draft.name, origin: "https://other.example") == nil)
    try restarted.retain(["Existing"])
    let removed = try RememberedPublisherURLs(file: file)
    precondition(removed.url(for: draft.name, origin: origin) == nil)
    let link = folder.appendingPathComponent("alias.json")
    try FileManager.default.createSymbolicLink(at: link, withDestinationURL: file)
    do { _ = try RememberedPublisherURLs(file: link); fatalError("Symlink cache accepted") } catch {}
    try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path)
    do { _ = try RememberedPublisherURLs(file: file); fatalError("Shared cache accepted") } catch {}
    print("Passed form scoping, selected reads, cancel, single save, expiry, origin, restart and removal checks.")
    print("Passed nested inventory, row status isolation, and saved field pairing checks.")
  }
}
