import Foundation

public enum Fixtures {
    /// The bytes of `<name>.json`, one of the files in `Sources/AgentInboxFixtures/Resources`. Traps when the file is missing, so a misspelt name fails at once.
    public static func data(_ name: String) -> Data {
        guard let url = Bundle.module.url(forResource: name, withExtension: "json") else {
            fatalError("Fixtures: \(name).json is not in the AgentInboxFixtures bundle; it belongs in Sources/AgentInboxFixtures/Resources")
        }
        return try! Data(contentsOf: url)
    }
}
