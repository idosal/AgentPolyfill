// The fixture observes one disposable addition. --follow-public streams public
// endpoints from newly connected, saved HTTP rows while Grok is in front.
import AppKit
import ApplicationServices

let testPrefix = "AgentPolyfill Discovery Test "
let followPublic = CommandLine.arguments.contains("--follow-public")
// URL capture is an explicit startup option. A saved-details-only installation never reads inputs.
let cacheFlag = CommandLine.arguments.firstIndex(of: "--remember-url-cache")
var remembered: RememberedPublisherURLs?
if let flag = cacheFlag {
  guard followPublic, flag + 1 < CommandLine.arguments.count else { exit(2) }
  do { remembered = try RememberedPublisherURLs(file: URL(fileURLWithPath: CommandLine.arguments[flag + 1])) }
  catch { quit("Cannot open the private URL cache. Check its ownership and permissions.", 2) }
}
var handoff = PublisherFormHandoff()
let bundleID = "com.anysphere.sand"

func quit(_ message: String, _ code: Int32) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(code)
}
func attribute(_ node: AXUIElement, _ key: String) -> CFTypeRef? {
  var value: CFTypeRef?
  guard AXUIElementCopyAttributeValue(node, key as CFString, &value) == .success else { return nil }
  return value
}
func emit(_ data: [String: Any]) throws {
  FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: data))
  FileHandle.standardOutput.write(Data("\n".utf8))
}
func row(_ name: String) -> [String: Any] {
  ["id": "desktop-title:" + name, "displayName": name, "connected": true]
}
let parentProcess = getppid()
let application = NSApplication.shared
application.setActivationPolicy(.regular)
application.finishLaunching()
let observerTitle = followPublic ? "AgentPolyfill Grok Discovery" : "AgentPolyfill Discovery Test"
final class PermissionPanel: NSObject {
  let panel = NSPanel(
    contentRect: NSRect(x: 0, y: 0, width: 480, height: 165), styleMask: [.titled],
    backing: .buffered, defer: false)
  let status = NSTextField(
    wrappingLabelWithString:
      "Waiting for Accessibility access. Enable \(observerTitle) in System Settings. This window will show when access is active."
  )
  override init() {
    super.init()
    panel.title = observerTitle
    panel.hidesOnDeactivate = false
    panel.isReleasedWhenClosed = false
    status.frame = NSRect(x: 20, y: 75, width: 440, height: 64)
    panel.contentView?.addSubview(status)
    let settings = NSButton(
      title: "Open Accessibility Settings", target: self, action: #selector(openSettings))
    settings.frame = NSRect(x: 16, y: 18, width: 208, height: 36)
    panel.contentView?.addSubview(settings)
    let done = NSButton(title: "Quit", target: self, action: #selector(finish))
    done.frame = NSRect(x: 374, y: 18, width: 86, height: 36)
    panel.contentView?.addSubview(done)
    panel.center()
  }
  @objc func openSettings() {
    if let url = URL(
      string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
    {
      NSWorkspace.shared.open(url)
    }
  }
  @objc func finish() { exit(0) }
}
let accessPanel = PermissionPanel()
if !AXIsProcessTrusted() {
  guard CommandLine.arguments.contains("--request-access") else {
    quit("Accessibility access is off.", 3)
  }
  let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true]
  accessPanel.panel.makeKeyAndOrderFront(nil)
  application.activate(ignoringOtherApps: true)
  FileHandle.standardError.write(
    Data("Waiting for macOS Accessibility approval. No Grok UI has been accessed.\n".utf8))
  let permissionDeadline = Date().addingTimeInterval(1800)
  Timer.scheduledTimer(withTimeInterval: 0.65, repeats: true) { t in
    if followPublic && getppid() != parentProcess { exit(0) }
    if AXIsProcessTrusted() {
      t.invalidate()
      accessPanel.status.stringValue = "Access is active. Waiting for Grok Bot."
      Timer.scheduledTimer(withTimeInterval: 1.5, repeats: false) { _ in
        application.stop(nil)
        application.postEvent(
          NSEvent.otherEvent(
            with: .applicationDefined, location: .zero, modifierFlags: [], timestamp: 0,
            windowNumber: 0, context: nil, subtype: 0, data1: 0, data2: 0)!, atStart: false)
      }
    } else if Date() > permissionDeadline {
      quit("Timed out waiting for Accessibility access.", 3)
    }
  }
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
    _ = AXIsProcessTrustedWithOptions(options as CFDictionary)
  }
  application.run()
}
accessPanel.panel.orderOut(nil)
application.hide(nil)
guard let grok = NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).first
else { quit("Grok Bot is not running.", 4) }
let app = AXUIElementCreateApplication(grok.processIdentifier)
AXUIElementSetMessagingTimeout(app, 1)
let manual = "AXManualAccessibility"
let previousAX = attribute(app, manual) as? Bool
if previousAX != true { _ = AXUIElementSetAttributeValue(app, manual as CFString, kCFBooleanTrue) }
func restoreAX() {
  if previousAX == false {
    _ = AXUIElementSetAttributeValue(app, manual as CFString, kCFBooleanFalse)
  }
}
func note(_ text: String) { FileHandle.standardError.write(Data((text + "\n").utf8)) }
note("Accessibility granted; waiting for the Grok window.")
var lastDiagnostic = ""
func diagnose(_ text: String) {
  if lastDiagnostic != text {
    note(text)
    lastDiagnostic = text
  }
}

// Look for installed rows even when "Show all" has opened its own dialog.
// Take one snapshot per poll so actions are based on a consistent set of rows.
let editable: Set<String> = [
  "AXTextField", "AXTextArea", "AXSecureTextField", "AXURLField", "AXSearchField", "AXComboBox",
  "AXMenuBar",
]
func acceptsEndpoint(_ value: String) -> Bool {
  if followPublic { return isPublicPublisherURL(value) }
  return value.range(of: #"^https://[a-z0-9]+(-[a-z0-9]+)*\.trycloudflare\.com/mcp$"#, options: .regularExpression) != nil
}
var pendingName: String?
var connectedNames = Set<String>()
var verifiedDetail: String?
func attributes(_ e: AXUIElement, _ keys: [String]) -> [Any] {
  var values: CFArray?
  guard AXUIElementCopyMultipleAttributeValues(e, keys as CFArray, [], &values) == .success else {
    return []
  }
  return values as? [Any] ?? []
}
func labelStrings(_ e: AXUIElement, value: Bool = false) -> [String] {
  var keys = [kAXTitleAttribute, kAXDescriptionAttribute, kAXHelpAttribute]
  if value { keys.append(kAXValueAttribute) }
  return attributes(e, keys).compactMap { $0 as? String }
}
func snapshot(_ root: AXUIElement, detail: Bool) -> [Item]? {
  var found: [Item] = []
  var pending: [(AXUIElement, Int?, Bool)] = [(root, nil, false)]
  var visited = Set<AXUIElement>()
  while let (e, parent, inDialog) = pending.popLast() {
    guard visited.insert(e).inserted else { continue }
    guard visited.count <= 3000 else { return nil }
    guard let role = attribute(e, kAXRoleAttribute) as? String, !editable.contains(role) else {
      continue
    }
    var labels: [String] = []
    if ["AXGroup", "AXButton", "AXHeading", "AXDialog", "AXSheet", "AXList", "AXTerm"].contains(role) {
      labels = labelStrings(e)
    }
    let scoped = inDialog || labels.contains("Connect apps") || role == "AXDialog" || role == "AXSheet"
      || (role == "AXGroup" && attribute(e, kAXSubroleAttribute) as? String == "AXApplicationDialog")
    // This snapshot always skips editable controls. Opt-in form capture is scoped separately below.
    if scoped && (role == "AXStaticText" || (detail && !["AXWindow", "AXWebArea"].contains(role))) {
      let text = labelStrings(e, value: true)
      labels += text.filter { v in
        [
          "Connected", "Manage plugins and skills", "Installed", "Details", "URL", "Transport",
          "Source", "HTTP", "Added manually",
          "Information", "Availability", "Public", "Website", "Apps", "Private skills",
        ].contains(v)
          || (detail && followPublic && role == "AXStaticText" && isSingleConnectorSummary(v))
          || v.hasPrefix(testPrefix)
          || (followPublic && (v == pendingName || connectedNames.contains(v)))
          || (detail && (acceptsEndpoint(v) || (followPublic && isPublicPublisherURL("https://" + v + "/mcp"))))
      }
    }
    let index = found.count
    found.append(Item(parent: parent, element: e, role: role, labels: labels))
    if let children = attribute(e, kAXChildrenAttribute) as? [AXUIElement] {
      pending.append(contentsOf: children.reversed().map { ($0, index, scoped) })
    }
  }
  return found
}
// Use accessibility metadata to find both direct form inputs before requesting either value.
func readPublisherDraft(_ container: AXUIElement) -> PublisherDraft? {
  guard let nodes = attribute(container, kAXChildrenAttribute) as? [AXUIElement] else { return nil }
  let fields = nodes.map { node -> PublisherFormField in
    let role = attribute(node, kAXRoleAttribute) as? String ?? ""
    guard role == "AXTextField" || role == "AXURLField" else {
      return PublisherFormField(role: role, subrole: "", labels: [])
    }
    let subrole = attribute(node, kAXSubroleAttribute) as? String ?? ""
    let labels = attributes(node, [kAXTitleAttribute, kAXDescriptionAttribute]).compactMap { $0 as? String }
    return PublisherFormField(role: role, subrole: subrole, labels: labels)
  }
  return PublisherFormField.readDraft(fields) { index in
    attribute(nodes[index], kAXValueAttribute) as? String
  }
}
let end = Date().addingTimeInterval(1800)
var comparison = InventoryComparison()
var baseline: Set<String>? { comparison.baseline }
var incompleteDetail: String?
var expectedCount: Int?
var observed: [String: String] = [:]
var marketplaceConnectors: [String: String] = [:]
// A sampled URL can veto a substituted route but can never create one. Keep this
// restriction through a browser sign-in, where the positive form handoff is cleared.
var formConstraint: PublisherDraft?
var endpointConstraints: [String: String] = [:]
var sawAddForm = false
// At startup, the cache can select a saved row for inspection. Recovery always
// verifies that row again before allowing the reader to contact the publisher.
var recoveryCandidates = remembered?.titles ?? []
var inspectingRecovery: String?
var returnFromRecovery: String?
func publish(_ verified: String? = nil, verifiedCatalog: String? = nil) throws {
  marketplaceConnectors = marketplaceConnectors.filter { title, _ in observed[title].map { !acceptsEndpoint($0) } ?? false }
  let catalogs = observed.filter { !acceptsEndpoint($0.value) }.map { name, origin in
    var site = ["title": name, "origin": origin]
    site["connector"] = marketplaceConnectors[name]
    site["expectedUrl"] = endpointConstraints[name]
    return site
  }
  var event: [String: Any] = ["event": "public-sources", "sources": Array(Set(observed.values.filter(acceptsEndpoint))).sorted(),
                              "catalogs": catalogs]
  var titles: [String: String] = [:]
  for (url, entries) in Dictionary(grouping: observed.filter { acceptsEndpoint($0.value) }, by: { $0.value }) where entries.count == 1 {
    titles[url] = entries[0].key
  }
  event["titles"] = titles
  if let verified { event["verified"] = verified }
  if let verifiedCatalog { event["verifiedCatalog"] = verifiedCatalog }
  try emit(event)
}
var lastPress = Date.distantPast
var lastSummary = ""
func press(_ e: AXUIElement) -> Bool {
  guard NSWorkspace.shared.frontmostApplication?.processIdentifier == grok.processIdentifier else {
    return false
  }
  return AXUIElementPerformAction(e, kAXPressAction as CFString) == .success
}
while (followPublic || Date() < end) && !grok.isTerminated {
  if followPublic && getppid() != parentProcess { break }
  if followPublic && !AXIsProcessTrusted() {
    restoreAX()
    quit("Accessibility access was removed. Restart the reader after granting access.", 3)
  }
  defer { RunLoop.current.run(until: Date().addingTimeInterval(0.35)) }
  handoff.expire()
  guard NSWorkspace.shared.frontmostApplication?.processIdentifier == grok.processIdentifier else {
    comparison.leaveInventory()
    if let name = inspectingRecovery, pendingName == name { pendingName = nil }
    inspectingRecovery = nil
    returnFromRecovery = nil
    handoff = PublisherFormHandoff()
    diagnose("Waiting for foreground Grok.")
    continue
  }
  guard let wins = attribute(app, kAXWindowsAttribute) as? [AXUIElement] else {
    handoff = PublisherFormHandoff()
    continue
  }
  let main = wins.filter { (attribute($0, kAXTitleAttribute) as? String) == "Grok Bot" }
  guard main.count == 1, let win = main.first else {
    handoff = PublisherFormHandoff()
    diagnose("Waiting for one Grok Bot window.")
    continue
  }
  guard var items = snapshot(win, detail: false) else {
    handoff = PublisherFormHandoff()
    diagnose("Incomplete window snapshot.")
    continue
  }
  let surface = Screen(tree: items)
  if !surface.installedRowsVisible { comparison.leaveInventory() }
  if let name = incompleteDetail, !surface.has(name) || !(surface.has("Information") || surface.has("Details")) {
    pendingName = nil
    incompleteDetail = nil
  }
  if !surface.has("Details") && !surface.has("Information") { verifiedDetail = nil }
  // Opening a saved, connected row is also an explicit way to recover it
  // after restart. A cached URL constrains a fresh inspection of the saved endpoint.
  if followPublic && pendingName == nil && ((surface.has("Details") && surface.has("Connected")) || surface.has("Information")) {
    let matching = connectedNames.filter { $0 != "AgentPolyfill Connected Guides" && surface.has($0) }
    if matching.count == 1, let name = matching.first, verifiedDetail != name {
      pendingName = name
    }
  }
  if let name = pendingName, surface.has("Details") || surface.isInstalledPublicPlugin(name), surface.has(name),
    let detail = snapshot(win, detail: true)
  {
    items = detail
  }
  let page = Screen(tree: items)
  if let title = returnFromRecovery {
    returnFromRecovery = nil
    if page.has(title), page.has("Details") || page.has("Information") {
      let back = page.buttons("Manage plugins and skills").filter { $0.1 == "Manage plugins and skills" }
      if back.count == 1 { _ = press(items[back[0].0].element); continue }
    }
  }
  if followPublic && !page.buttons("Add plugin").isEmpty && !page.buttons("Cancel").isEmpty {
    comparison.leaveInventory()
    if !sawAddForm { formConstraint = nil }
    sawAddForm = true
    if remembered != nil {
      let draft = page.connectorForm.flatMap { readPublisherDraft(items[$0].element) }
      // Electron can hide its inputs between the click and the saved list. Keep the
      // last valid constraint until the next form, without treating it as a saved URL.
      if let draft, baseline?.contains(draft.name) == false { formConstraint = draft }
      handoff.sample(draft, baseline: baseline)
    }
    continue
  }
  let rows = followPublic ? page.installedButtons : page.buttons("Open ")
  let expand = page.buttons("Show all ").filter {
    $0.1.range(of: #"^Show all [0-9]+ plugins$"#, options: .regularExpression) != nil
  }
  let testRows = followPublic ? rows : rows.filter { $0.1.hasPrefix("Open " + testPrefix) }
  let close = page.buttons("Close dialog").count
  let inventory = page.has("Manage plugins and skills") && page.has("Installed")
  let summary =
    "nodes=\(items.count), close=\(close), inventory=\(inventory), rows=\(rows.count), test=\(testRows.count), expand=\(expand.count), detail=\(page.has("Details"))"
  if summary != lastSummary {
    note(summary)
    lastSummary = summary
  }
  if followPublic, let name = pendingName, page.isInstalledPublicPlugin(name) {
    if let origin = page.publicPluginOrigin(name), observed[name] != nil || observed.count < 64 {
      incompleteDetail = nil
      if let expected = endpointConstraints[name], !((PublisherDraft(name: name, url: expected)?.matches(name, origin: origin)) ?? false) {
        observed.removeValue(forKey: name)
        try remembered?.forget(name)
        try publish()
        pendingName = nil
        verifiedDetail = name
        comparison.inserted(name)
        sawAddForm = false
        diagnose("Saved publisher Website differs from the entered endpoint.")
        continue
      }
      let confirmedForm = handoff.take(name, origin: origin)
      if let draft = confirmedForm { try remembered?.remember(draft) }
      // A title and a Website can survive uninstall/reinstall or an account switch.
      // Only this installation's confirmed form or a checked manifest supplies a route.
      if let expected = remembered?.url(for: name, origin: origin), endpointConstraints[name] == nil {
        endpointConstraints[name] = expected
      }
      if let url = confirmedForm?.url, endpointConstraints[name].map({ $0 == url }) ?? true {
        observed[name] = url
        try publish(url)
        diagnose("Verified the remembered publisher address against the installed plugin.")
      } else {
        observed[name] = origin
        marketplaceConnectors[name] = page.marketplaceConnector(name)
        try publish(verifiedCatalog: name)
        diagnose("Verified installed publisher Website; checking its named connector manifest.")
      }
    } else {
      if observed.removeValue(forKey: name) != nil { try publish() }
      incompleteDetail = name
      diagnose("Waiting for an unambiguous Website on the installed publisher detail.")
      // A missing or ambiguous Website cannot retain a live route. Keep inspecting
      // this same view while it is open; seeing its heading does not finish discovery.
      continue
    }
    if inspectingRecovery == name { returnFromRecovery = name; inspectingRecovery = nil }
    comparison.inserted(name)
    verifiedDetail = name
    pendingName = nil
    sawAddForm = false
    continue
  }
  if let name = pendingName, page.has(name), page.has("Details") {
    // The saved URL is authoritative for manually added rows.
    handoff = PublisherFormHandoff()
    let transport = page.field("Transport", { $0 == "HTTP" })
    let source = page.field("Source", { $0 == "Added manually" })
    let url = page.field("URL", acceptsEndpoint)
    guard transport != nil, source != nil, let url, endpointConstraints[name].map({ $0 == url }) ?? true else {
      if followPublic {
        if observed.removeValue(forKey: name) != nil { try publish() }
        incompleteDetail = name
      }
      diagnose(
        "Saved detail fields: transport=\(transport != nil) source=\(source != nil) publicURL=\(url != nil)"
      )
      continue
    }
    incompleteDetail = nil
    let before = baseline ?? []
    if followPublic {
      if let old = remembered?.expectedURL(for: name), old != url, !sawAddForm {
        observed.removeValue(forKey: name)
        try remembered?.forget(name)
        try publish()
        pendingName = nil
        verifiedDetail = name
        inspectingRecovery = nil
        diagnose("Saved publisher address changed; add this publisher again to confirm.")
        continue
      }
      if observed[name] != nil || observed.count < 64 {
        if let draft = PublisherDraft(name: name, url: url) { try remembered?.remember(draft) }
        observed[name] = url
        try publish(url)
      }
      if inspectingRecovery == name { returnFromRecovery = name; inspectingRecovery = nil }
      verifiedDetail = name
      comparison.inserted(name)
      pendingName = nil
      sawAddForm = false
      continue
    }
    var item = row(name)
    item["transport"] = "HTTP"
    item["publicURL"] = url
    try emit([
      "event": "saved-test-detail", "before": before.sorted().map(row),
      "after": before.union([name]).sorted().map(row), "detail": item,
    ])
    restoreAX()
    exit(0)
  }
  guard page.installedRowsVisible else {
    if !page.has("Details") && !page.has("Information") { handoff = PublisherFormHandoff() }
    continue
  }
  let complete = expand.isEmpty && (expectedCount.map({ rows.count >= $0 }) ?? inventory)
  let names = testRows.map { String($0.1.dropFirst(5)) }
  guard Set(names).count == names.count else {
    if followPublic && !complete { continue }
    if followPublic && !observed.isEmpty { observed.removeAll(); try publish() }
    handoff = PublisherFormHandoff()
    sawAddForm = false
    for (name, copies) in Dictionary(grouping: names, by: { $0 }) where copies.count > 1 {
      try remembered?.forget(name)
    }
    diagnose("Ambiguous publisher rows.")
    continue
  }
  // A collapsed list may omit connected publishers. Reconcile removals only
  // against a complete installed list. Never pair a name with a neighboring status.
  let current = Set(names)
  let hadBaseline = baseline != nil
  if followPublic && complete {
    let active = Set(testRows.filter { page.connected($0.0) }.map { String($0.1.dropFirst(5)) })
    connectedNames = active
    let remaining = observed.filter { active.contains($0.key) }
    if remaining != observed { observed = remaining; try publish() }
    guard comparison.ready(current, afterForm: sawAddForm, now: ProcessInfo.processInfo.systemUptime) else {
      continue
    }
    endpointConstraints = endpointConstraints.filter { current.contains($0.key) }
    handoff.inventory(names, connected: active)
    try remembered?.retain(active)
    expectedCount = nil
    if !hadBaseline { try publish(); diagnose("Captured full pre-install inventory.") }
    recoveryCandidates.formIntersection(active)
    if !sawAddForm, pendingName == nil, Date().timeIntervalSince(lastPress) > 1.2,
      let title = recoveryCandidates.subtracting(observed.keys).sorted().first,
      let saved = testRows.first(where: { $0.1 == "Open " + title }) {
      recoveryCandidates.remove(title)
      if press(items[saved.0].element) {
        pendingName = title
        inspectingRecovery = title
        lastPress = Date()
        diagnose("Rechecking a previously observed publisher against its saved connection.")
        continue
      }
    }
  }
  if let before = baseline {
    let additions = (!followPublic || (sawAddForm && complete))
      ? testRows.filter { !before.contains(String($0.1.dropFirst(5))) } : []
    if additions.count > 1 && !followPublic {
      restoreAX()
      quit("Multiple new test publishers.", 6)
    }
    if followPublic && additions.count > 1 {
      comparison.accept(Set(names))
      sawAddForm = false
      diagnose("Several rows changed; no publisher selected.")
      continue
    }
    if followPublic && complete && additions.isEmpty { sawAddForm = false }
    if let item = additions.first {
      let title = String(item.1.dropFirst(5))
      if let draft = formConstraint {
        guard draft.name == title else {
          handoff = PublisherFormHandoff()
          comparison.accept(current)
          sawAddForm = false
          diagnose("The added row does not match the observed form name.")
          continue
        }
        endpointConstraints[title] = draft.url
      }
      if followPublic && item.1 == "Open AgentPolyfill Connected Guides" {
        comparison.inserted("AgentPolyfill Connected Guides")
        sawAddForm = false
        continue
      }
      if followPublic { recoveryCandidates.remove(title); try remembered?.forget(title) }
      guard page.connected(item.0) else {
        diagnose("Found new publisher; waiting for its Connected status.")
        continue
      }
      if Date().timeIntervalSince(lastPress) > 1.2 && press(items[item.0].element) {
        pendingName = String(item.1.dropFirst(5))
        lastPress = Date()
        diagnose("Opened newly connected publisher.")
      }
      continue
    }
  }
  if let all = expand.first, expand.count == 1 {
    comparison.leaveInventory()
    expectedCount = Int(all.1.split(separator: " ")[2])
    if Date().timeIntervalSince(lastPress) > 1.2 && press(items[all.0].element) {
      lastPress = Date()
      diagnose("Expanded installed rows.")
    }
    continue
  }
  guard baseline == nil, followPublic || rows.count >= 2, complete
  else { continue }
  comparison.accept(Set(names))
  if followPublic { try publish() } else { try emit(["event": "baseline-ready"]) }
  diagnose("Captured full pre-install inventory.")
}
restoreAX()
if followPublic { observed.removeAll(); try publish(); exit(0) }
quit("Timed out before a verified saved publisher detail.", 8)
