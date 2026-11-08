import Foundation

public enum Fixtures {
    /// The bytes of `Resources/<name>.json` from this module's bundle. Traps when the file is missing, so a misspelt name fails at once.
    public static func data(_ name: String) -> Data {
        guard let url = Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Resources") else {
            fatalError("Fixtures: Resources/\(name).json is not in the AgentInboxFixtures bundle")
        }
        return try! Data(contentsOf: url)
    }
}
