// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "Tools",
    platforms: [.macOS(.v26)],
    dependencies: [.package(url: "https://github.com/yonaskolb/XcodeGen.git", exact: "2.46.0")],
    targets: [.target(name: "Tools", path: "Sources/Tools")]
)
