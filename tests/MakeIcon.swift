// Run from the project root with swift tests/MakeIcon.swift.
// The center mark is Lucide's Feather (0.577.0), converted to cubic Bézier paths.
// Copyright (c) 2013-2026 Cole Bemis (MIT) and 2026 Lucide Contributors (ISC).
// See node_modules/lucide/LICENSE for the complete notices.
import AppKit

let colors = CGColorSpace(name: CGColorSpace.sRGB)!
func rgb(_ hex: Int, _ alpha: CGFloat = 1) -> CGColor {
    let channels = [16, 8, 0].map { CGFloat((hex >> $0) & 255) / 255 }
    return CGColor(colorSpace: colors, components: channels + [alpha])!
}

func plate() -> CGPath {
    let result = CGMutablePath()
    result.move(to: CGPoint(x: 512, y: 100))
    for i in 0...3 {
        let angle = CGFloat(i) * .pi / 2
        let t = CGAffineTransform(translationX: 512, y: 512).rotated(by: angle)
            .translatedBy(x: 412, y: -412)
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y).applying(t) }
        result.addLine(to: p(-285, 0))
        result.addCurve(to: p(-106, 14), control1: p(-195, 0), control2: p(-143, 0))
        result.addCurve(to: p(-14, 106), control1: p(-63, 30), control2: p(-30, 63))
        result.addCurve(to: p(0, 285), control1: p(0, 143), control2: p(0, 195))
    }
    result.closeSubpath()
    return result
}

func feather() -> CGPath {
    let f = CGMutablePath()
    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y) }
    f.move(to: p(12.67, 19))
    f.addCurve(to: p(14.086, 18.412), control1: p(13.2, 19), control2: p(13.71, 18.788))
    f.addLine(to: p(20.24, 12.24))
    f.addCurve(to: p(20.24, 3.75), control1: p(22.585, 9.895), control2: p(22.585, 6.095))
    f.addCurve(to: p(11.75, 3.75), control1: p(17.895, 1.405), control2: p(14.095, 1.405))
    f.addLine(to: p(5.586, 9.914))
    f.addCurve(to: p(5, 11.328), control1: p(5.21, 10.29), control2: p(5, 10.797))
    f.addLine(to: p(5, 18))
    f.addCurve(to: p(6, 19), control1: p(5, 18.552), control2: p(5.448, 19))
    f.closeSubpath()
    f.move(to: p(16, 8))
    f.addLine(to: p(2, 22))
    f.move(to: p(17.5, 15))
    f.addLine(to: p(9, 15))
    return f
}

func png(_ size: Int) -> Data {
    let scale = CGFloat(size) / 1024
    let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
                        bytesPerRow: 0, space: colors,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.translateBy(x: 0, y: CGFloat(size))
    ctx.scaleBy(x: scale, y: -scale)
    let body = plate()
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -14 * scale), blur: 29 * scale,
                  color: rgb(0x0D3029, 0.23))
    ctx.addPath(body)
    ctx.setFillColor(rgb(0x057462))
    ctx.fillPath()
    ctx.restoreGState()
    ctx.addPath(body)
    ctx.clip()
    let paint = CGGradient(colorsSpace: colors,
        colors: [rgb(0x19BFAA), rgb(0x0AA58E), rgb(0x057462)] as CFArray,
        locations: [0, 0.4, 1])!
    ctx.drawLinearGradient(paint, start: CGPoint(x: 292, y: 90), end: CGPoint(x: 700, y: 927), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    if size > 32 {
        ctx.addPath(body)
        ctx.setLineWidth(7)
        ctx.setStrokeColor(rgb(0xFFFFFF, 0.32))
        ctx.strokePath()
        ctx.setShadow(offset: CGSize(width: 0, height: -8 * scale), blur: 15 * scale, color: rgb(0x00473B, 0.28))
    }
    let markScale: CGFloat = size <= 32 ? 26 : 24.5
    ctx.translateBy(x: 497, y: 527)
    ctx.scaleBy(x: markScale, y: markScale)
    ctx.translateBy(x: -12, y: -12)
    ctx.setLineWidth(size <= 32 ? 2.45 : 2.1)
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    ctx.setStrokeColor(rgb(0xFFFFFF))
    ctx.addPath(feather())
    ctx.strokePath()
    return NSBitmapImageRep(cgImage: ctx.makeImage()!).representation(using: .png, properties: [:])!
}

// ICNS: a sequence of named image resources. Writing PNG payloads directly keeps
// all ten scales reproducible on hosts where iconutil has no system services.
func resource(_ name: String, _ contents: Data) -> Data {
    var size = UInt32(contents.count + 8).bigEndian
    return Data(name.utf8) + Swift.withUnsafeBytes(of: &size) { Data($0) } + contents
}
let scales = [
    ("icp4", 16), ("ic11", 32), ("icp5", 32), ("ic12", 64),
    ("ic07", 128), ("ic13", 256), ("ic08", 256), ("ic14", 512),
    ("ic09", 512), ("ic10", 1024)
]
var payload = Data()
for (name, size) in scales {
    payload.append(resource(name, png(size)))
}
let icon = resource("icns", payload)
guard let image = NSImage(data: icon),
      image.representations.contains(where: { $0.pixelsWide == 1024 }) else {
    fatalError("AppKit could not decode the icon")
}
try icon.write(to: URL(fileURLWithPath: "src/AppIcon.icns"), options: .atomic)
print("AppIcon.icns", image.representations.map { $0.pixelsWide }.sorted())
