// Send a physical Mac key only to Simulator's verified receiver window.
import AppKit
import CoreGraphics

guard CommandLine.arguments.count == 3,
      let key = UInt16(CommandLine.arguments[1]), let hold = Double(CommandLine.arguments[2]),
      [19,36,53,48,126,124].contains(key), (0.02...1.5).contains(hold),
      let sim = NSWorkspace.shared.frontmostApplication, sim.bundleIdentifier == "com.apple.iphonesimulator"
else { exit(2) }
guard let down = CGEvent(keyboardEventSource:nil,virtualKey:key,keyDown:true),
      let up = CGEvent(keyboardEventSource:nil,virtualKey:key,keyDown:false) else { exit(3) }
down.postToPid(sim.processIdentifier)
Thread.sleep(forTimeInterval:hold)
up.postToPid(sim.processIdentifier)
