import AppKit
import Foundation

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: generate-icons.swift <buildDir>\n", stderr)
    exit(1)
}

let buildDir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let iconsetDir = buildDir.appendingPathComponent("icon.iconset", isDirectory: true)
try FileManager.default.createDirectory(at: iconsetDir, withIntermediateDirectories: true)

func savePNG(_ image: NSImage, pixelSize: Int, to url: URL) throws {
    guard let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: pixelSize,
        pixelsHigh: pixelSize,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    ) else {
        throw NSError(domain: "QuickCastIcon", code: 1)
    }

    rep.size = NSSize(width: pixelSize, height: pixelSize)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    image.draw(in: NSRect(x: 0, y: 0, width: pixelSize, height: pixelSize))
    NSGraphicsContext.restoreGraphicsState()

    guard let data = rep.representation(using: .png, properties: [:]) else {
        throw NSError(domain: "QuickCastIcon", code: 2)
    }
    try data.write(to: url)
}

func makeAppIcon(pixelSize: Int) -> NSImage {
    let s = CGFloat(pixelSize)
    let img = NSImage(size: NSSize(width: s, height: s))
    img.lockFocus()

    let ctx = NSGraphicsContext.current!.cgContext
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)

    // macOS icon padding (~9.75% margin so it sits cleanly alongside system icons)
    let inset = s * 0.095
    let rect = CGRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let cornerRadius = rect.width * 0.225

    let squircle = NSBezierPath(roundedRect: rect, xRadius: cornerRadius, yRadius: cornerRadius)

    // Console graphite housing gradient (#0F1115 -> #171A20)
    let paper = NSColor(calibratedRed: 0x0F / 255.0, green: 0x11 / 255.0, blue: 0x15 / 255.0, alpha: 1.0)
    let paper2 = NSColor(calibratedRed: 0x17 / 255.0, green: 0x1A / 255.0, blue: 0x20 / 255.0, alpha: 1.0)

    if let grad = NSGradient(starting: paper, ending: paper2) {
        grad.draw(in: squircle, angle: 90.0)
    } else {
        paper2.setFill()
        squircle.fill()
    }

    // Precision hairline bezel rim (#4B505B)
    let rimColor = NSColor(calibratedRed: 0x4B / 255.0, green: 0x50 / 255.0, blue: 0x5B / 255.0, alpha: 0.85)
    rimColor.setStroke()
    squircle.lineWidth = max(1.0, s * 0.014)
    squircle.stroke()

    // Tally aperture glyph: Operator Amber reticle ring (#F2B233) + Broadcast Tally Red center dot (#EF4444)
    let center = CGPoint(x: s * 0.5, y: s * 0.5)
    let outerRadius = rect.width * 0.285
    let innerRadius = rect.width * 0.145
    let ringWidth = max(1.5, rect.width * 0.058)

    let amber = NSColor(calibratedRed: 0xF2 / 255.0, green: 0xB2 / 255.0, blue: 0x33 / 255.0, alpha: 1.0)
    amber.setStroke()
    let ringRect = CGRect(
        x: center.x - outerRadius,
        y: center.y - outerRadius,
        width: outerRadius * 2,
        height: outerRadius * 2
    )
    let ring = NSBezierPath(ovalIn: ringRect)
    ring.lineWidth = ringWidth
    ring.stroke()

    let vermilion = NSColor(calibratedRed: 0xEF / 255.0, green: 0x44 / 255.0, blue: 0x44 / 255.0, alpha: 1.0)
    vermilion.setFill()
    let dotRect = CGRect(
        x: center.x - innerRadius,
        y: center.y - innerRadius,
        width: innerRadius * 2,
        height: innerRadius * 2
    )
    NSBezierPath(ovalIn: dotRect).fill()

    img.unlockFocus()
    return img
}

let iconSpecs: [(String, Int)] = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024)
]

for (filename, size) in iconSpecs {
    let icon = makeAppIcon(pixelSize: size)
    try savePNG(icon, pixelSize: size, to: iconsetDir.appendingPathComponent(filename))
}

func makeTrayIcon(pixelSize: Int, recording: Bool) -> NSImage {
    let s = CGFloat(pixelSize)
    let img = NSImage(size: NSSize(width: s, height: s))
    img.lockFocus()

    let color: NSColor = recording
        ? NSColor(calibratedRed: 0xEF / 255.0, green: 0x44 / 255.0, blue: 0x44 / 255.0, alpha: 1.0)
        : NSColor.black

    let outerR = s * 0.36
    let innerR = s * 0.16
    let center = CGPoint(x: s * 0.5, y: s * 0.5)

    color.setStroke()
    let ring = NSBezierPath(ovalIn: CGRect(x: center.x - outerR, y: center.y - outerR, width: outerR * 2, height: outerR * 2))
    ring.lineWidth = max(1.4, s * 0.095)
    ring.stroke()

    color.setFill()
    NSBezierPath(ovalIn: CGRect(x: center.x - innerR, y: center.y - innerR, width: innerR * 2, height: innerR * 2)).fill()

    img.unlockFocus()
    return img
}

try savePNG(makeTrayIcon(pixelSize: 18, recording: false), pixelSize: 18, to: buildDir.appendingPathComponent("trayTemplate.png"))
try savePNG(makeTrayIcon(pixelSize: 36, recording: false), pixelSize: 36, to: buildDir.appendingPathComponent("trayTemplate@2x.png"))
try savePNG(makeTrayIcon(pixelSize: 18, recording: true), pixelSize: 18, to: buildDir.appendingPathComponent("trayRec.png"))
try savePNG(makeTrayIcon(pixelSize: 36, recording: true), pixelSize: 36, to: buildDir.appendingPathComponent("trayRec@2x.png"))

print("Generated iconset and tray icons in \(buildDir.path)")
