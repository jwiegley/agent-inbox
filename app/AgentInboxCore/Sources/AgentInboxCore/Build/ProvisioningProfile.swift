import Foundation

/// What the app reads of its own provisioning profile, `embedded.mobileprovision` (§14.3, C9.4).
///
/// The file is a CMS envelope that signs an XML property list, and iOS has no CMS decoder. The plist sits in the envelope as
/// plain text, so it is cut out by its markers and read as any other.
public enum ProvisioningProfile {
    private static let plistStart = Data("<?xml".utf8)
    private static let plistEnd = Data("</plist>".utf8)

    /// The profile's `ExpirationDate`: the moment from which the build no longer launches. `nil` when `data` holds no plist
    /// between `<?xml` and `</plist>`, the plist does not parse, or it has no date under that key.
    public static func expirationDate(in data: Data) -> Date? {
        guard let opening = data.range(of: plistStart),
              let closing = data.range(of: plistEnd, options: [], in: opening.lowerBound..<data.endIndex),
              let plist = try? PropertyListSerialization.propertyList(
                from: data.subdata(in: opening.lowerBound..<closing.upperBound), options: [], format: nil),
              let profile = plist as? [String: Any]
        else { return nil }
        return profile["ExpirationDate"] as? Date
    }
}
