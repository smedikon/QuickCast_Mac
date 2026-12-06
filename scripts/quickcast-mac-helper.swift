import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

func jsonLine(_ dict: [String: Any]) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: dict, options: []),
          let str = String(data: data, encoding: .utf8) else {
        return "{}"
    }
    return str
}

func emit(_ dict: [String: Any]) {
    print(jsonLine(dict))
    fflush(stdout)
}

func primaryScreenHeight() -> CGFloat {
    if let main = NSScreen.screens.first {
        return main.frame.height
    }
    return CGDisplayBounds(CGMainDisplayID()).height
}

func formatKeyEvent(_ event: NSEvent) -> String? {
    let flags = event.modifierFlags
    var prefix = ""
    if flags.contains(.control) { prefix += "⌃" }
    if flags.contains(.option) { prefix += "⌥" }
    if flags.contains(.shift) { prefix += "⇧" }
    if flags.contains(.command) { prefix += "⌘" }

    let specialMap: [UInt16: String] = [
        36: "⏎",
        48: "⇥",
        49: "Space",
        51: "⌫",
        53: "⎋",
        76: "⌤",
        117: "⌦",
        123: "←",
        124: "→",
        125: "↓",
        126: "↑",
        115: "↖",
        119: "↘",
        116: "⇞",
        121: "⇟"
    ]

    if let special = specialMap[event.keyCode] {
        // Only show plain Space if paired with a modifier so typing normal prose isn't noisy,
        // unless modifiers are held or it's an action key.
        if event.keyCode == 49 && prefix.isEmpty {
            return nil
        }
        return prefix + special
    }

    // Function keys
    let fnMap: [UInt16: String] = [
        122: "F1", 120: "F2", 99: "F3", 118: "F4", 96: "F5", 97: "F6",
        98: "F7", 100: "F8", 101: "F9", 109: "F10", 103: "F11", 111: "F12"
    ]
    if let fn = fnMap[event.keyCode] {
        return prefix + fn
    }

    guard let raw = event.charactersIgnoringModifiers, !raw.isEmpty else {
        return nil
    }
    let ch = raw.uppercased()
    // Show modified shortcuts (Cmd+S, Ctrl+C, etc.) and ignore unmodified single character typing
    if !prefix.isEmpty && (flags.contains(.command) || flags.contains(.control) || flags.contains(.option)) {
        return prefix + ch
    }
    return nil
}

let args = CommandLine.arguments
let command = args.count > 1 ? args[1] : ""

switch command {
case "copy-file":
    guard args.count >= 3 else {
        fputs("Missing file path\n", stderr)
        exit(2)
    }
    let filePath = args[2]
    guard FileManager.default.fileExists(atPath: filePath) else {
        fputs("File does not exist: \(filePath)\n", stderr)
        exit(3)
    }
    let fileURL = URL(fileURLWithPath: filePath).standardizedFileURL as NSURL
    let pb = NSPasteboard.general
    pb.clearContents()
    let ok = pb.writeObjects([fileURL])
    emit(["ok": ok, "path": filePath])
    exit(ok ? 0 : 1)

case "check-screen":
    let granted = CGPreflightScreenCaptureAccess()
    emit(["preflight": granted])
    exit(0)

case "request-screen":
    let granted = CGRequestScreenCaptureAccess()
    emit(["preflight": granted])
    exit(0)

case "window-info":
    guard args.count >= 3, let winId = UInt32(args[2]) else {
        emit(["exists": false])
        exit(0)
    }
    let list = CGWindowListCopyWindowInfo([.optionIncludingWindow], CGWindowID(winId)) as? [[String: Any]]
    guard let info = list?.first else {
        emit(["exists": false])
        exit(0)
    }
    let bounds = info[kCGWindowBounds as String] as? [String: Any] ?? [:]
    let x = (bounds["X"] as? NSNumber)?.doubleValue ?? 0
    let y = (bounds["Y"] as? NSNumber)?.doubleValue ?? 0
    let w = (bounds["Width"] as? NSNumber)?.doubleValue ?? 0
    let h = (bounds["Height"] as? NSNumber)?.doubleValue ?? 0
    let onScreen = (info[kCGWindowIsOnscreen as String] as? NSNumber)?.boolValue ?? false
    let ownerName = info[kCGWindowOwnerName as String] as? String ?? ""
    let title = info[kCGWindowName as String] as? String ?? ""
    emit([
        "exists": w > 1 && h > 1,
        "isOnScreen": onScreen,
        "x": x,
        "y": y,
        "width": w,
        "height": h,
        "ownerName": ownerName,
        "title": title
    ])
    exit(0)

case "monitor-input":
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)

    let axTrusted = AXIsProcessTrusted()
    emit(["type": "status", "axTrusted": axTrusted])

    if axTrusted {
        NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]) { event in
            let loc = NSEvent.mouseLocation
            let screenH = primaryScreenHeight()
            let topLeftY = screenH - loc.y
            let btn: Int
            switch event.type {
            case .leftMouseDown: btn = 0
            case .rightMouseDown: btn = 2
            default: btn = 1
            }
            emit([
                "type": "click",
                "x": loc.x,
                "y": topLeftY,
                "button": btn,
                "ts": Int64(Date().timeIntervalSince1970 * 1000)
            ])
        }

        NSEvent.addGlobalMonitorForEvents(matching: [.keyDown]) { event in
            if let label = formatKeyEvent(event) {
                emit([
                    "type": "key",
                    "label": label,
                    "ts": Int64(Date().timeIntervalSince1970 * 1000)
                ])
            }
        }
    }

    // Exit cleanly if stdin closes (parent process terminated)
    DispatchQueue.global(qos: .utility).async {
        while true {
            let data = FileHandle.standardInput.availableData
            if data.isEmpty {
                DispatchQueue.main.async {
                    app.terminate(nil)
                }
                break
            }
        }
    }

    app.run()

default:
    fputs("Unknown command: \(command)\n", stderr)
    exit(1)
}
