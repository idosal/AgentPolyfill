import AppKit
import Foundation

// The only input is the connector's header value on a private pipe.
guard let header = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8),
      header.range(of: #"^Bearer [A-Za-z0-9_-]{43}$"#, options: .regularExpression) != nil else { exit(1) }
let clipboard = NSPasteboard.general
clipboard.prepareForNewContents(with: .currentHostOnly)
let item = NSPasteboardItem()
item.setString(header, forType: .string)
item.setData(Data(), forType: .init("org.nspasteboard.ConcealedType"))
item.setData(Data(), forType: .init("org.nspasteboard.TransientType"))
guard clipboard.writeObjects([item]) else { exit(1) }
let change = clipboard.changeCount
print("Paste the connector header in Grok within 90 seconds. It will clear automatically.")
fflush(stdout)
Thread.sleep(forTimeInterval: 90)
if clipboard.changeCount == change { clipboard.clearContents() }
