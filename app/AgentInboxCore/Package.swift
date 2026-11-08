// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "AgentInboxCore",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "AgentInboxCore", targets: ["AgentInboxCore"]),
        .library(name: "AgentInboxFixtures", targets: ["AgentInboxFixtures"]),
    ],
    dependencies: [.package(url: "https://github.com/groue/GRDB.swift.git", exact: "7.11.1")],
    targets: [
        .target(name: "AgentInboxCore", dependencies: [.product(name: "GRDB", package: "GRDB.swift")]),
        .target(name: "AgentInboxFixtures", dependencies: ["AgentInboxCore"], resources: [.copy("Resources")]),
        .testTarget(name: "AgentInboxCoreTests", dependencies: ["AgentInboxCore", "AgentInboxFixtures"]),
    ],
    swiftLanguageModes: [.v6]
)
