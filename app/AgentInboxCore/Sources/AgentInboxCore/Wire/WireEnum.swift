/// A value the gateway takes from a list its contracts publish (C0.2).
///
/// Each one is a struct over its wire string, with the listed values as static members, instead of a Swift `enum`. A
/// value that a newer gateway adds then still decodes, and stays visible as what it is; `isKnown` tells the two apart,
/// and a model that meets an unknown value shows "needs the pane" and never guesses.
///
/// `Codable` is the standard library's for any `RawRepresentable` over `String`: one JSON string, whatever its value.
public protocol WireEnum: RawRepresentable, Codable, Hashable, Sendable, ExpressibleByStringLiteral where RawValue == String {
    /// The values the contracts list, as they appear on the wire.
    static var knownValues: Set<String> { get }
}

extension WireEnum {
    /// `false` for a value this build's contracts do not list.
    public var isKnown: Bool {
        Self.knownValues.contains(rawValue)
    }

    /// `let kind: ItemKind = "poll"`. A conformer's `init(rawValue:)` accepts every string, so this cannot fail.
    public init(stringLiteral value: String) {
        self.init(rawValue: value)!
    }
}
