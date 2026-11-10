// Draws the app's icon (§18: a plain glyph, no mascot): a white open tray outline, its stroke 64 wide, on the slate #1C2430,
// with no gradient, at 1024 × 1024. The asset catalog's AppIcon set holds what it draws as icon-1024.png:
//
//     swift app/scripts/make-icon.swift app/AgentInbox/Assets.xcassets/AppIcon.appiconset/icon-1024.png
//
// The image is opaque, since an app icon may have no alpha channel.
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

guard CommandLine.arguments.count == 2 else {
    FileHandle.standardError.write(Data("usage: swift make-icon.swift <out.png>\n".utf8))
    exit(64)
}
let out = URL(fileURLWithPath: CommandLine.arguments[1])

let side = 1024
guard let sRGB = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(
          data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
else {
    FileHandle.standardError.write(Data("make-icon: no bitmap context\n".utf8))
    exit(1)
}

// The slate, flat over the whole square.
context.setFillColor(CGColor(srgbRed: 0x1C / 255, green: 0x24 / 255, blue: 0x30 / 255, alpha: 1))
context.fill(CGRect(x: 0, y: 0, width: side, height: side))

// The tray, centred, in CoreGraphics' coordinates, whose y runs up from the bottom edge. Its walls and floor are one line
// open at the top; its rim crosses it, dipping in the middle where the papers lie.
let left: CGFloat = 232, right: CGFloat = 792, floor: CGFloat = 322, top: CGFloat = 702, corner: CGFloat = 88
let rim: CGFloat = 540, dip: CGFloat = 436

let walls = CGMutablePath()
walls.move(to: CGPoint(x: left, y: top))
walls.addArc(tangent1End: CGPoint(x: left, y: floor), tangent2End: CGPoint(x: right, y: floor), radius: corner)
walls.addArc(tangent1End: CGPoint(x: right, y: floor), tangent2End: CGPoint(x: right, y: top), radius: corner)
walls.addLine(to: CGPoint(x: right, y: top))

let lip = CGMutablePath()
lip.addLines(between: [
    CGPoint(x: left, y: rim), CGPoint(x: 376, y: rim), CGPoint(x: 432, y: dip), CGPoint(x: 592, y: dip),
    CGPoint(x: 648, y: rim), CGPoint(x: right, y: rim),
])

context.setStrokeColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
context.setLineWidth(64)
context.setLineCap(.round)
context.setLineJoin(.round)
context.addPath(walls)
context.addPath(lip)
context.strokePath()

guard let image = context.makeImage(),
      let destination = CGImageDestinationCreateWithURL(out as CFURL, UTType.png.identifier as CFString, 1, nil)
else {
    FileHandle.standardError.write(Data("make-icon: cannot write \(out.path)\n".utf8))
    exit(1)
}
CGImageDestinationAddImage(destination, image, nil)
guard CGImageDestinationFinalize(destination) else {
    FileHandle.standardError.write(Data("make-icon: cannot write \(out.path)\n".utf8))
    exit(1)
}
