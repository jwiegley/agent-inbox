import CryptoKit

/// The display digest (C5, §4.9): the SHA-256, as 64 lowercase hex, of the canonical JSON (C5.2) of what the device
/// rendered and what an answer will touch.
///
/// An answer carries it. The gateway recomputes it from the item as it stands and refuses a mismatch with "Item
/// changed: look again", so a tap is bound to the text John read and to the session he thinks he is answering (§13.5).
public enum DisplayDigest {
    /// C5.1's object for `item`, every key present:
    ///
    /// - `v`: 1.
    /// - `id`, `kind` and `ask`.
    /// - `options`: `{key, label}` for every option, enabled or not, in the order the item lists them; `[]` when there
    ///   are none. Descriptions and recommendation marks are left out, as C5.1 lists only keys and labels.
    /// - `command`: `{text, warning}` for a permission dialog that has one, else `null`.
    /// - `asker`: `{session_id, title, host}`.
    /// - `router`: `{row_id, question_index, fingerprint}` for a router card, else `null`. The `question_index` of a
    ///   card that is no form is 0.
    /// - `binding`: the chat's discussion binding, else `null`.
    ///
    /// Text goes in as it arrived (C5.2 rule 5), and a field that is `nil` is written as `null`.
    ///
    /// The result is `nil` when the item cannot be answered from what the device holds, and callers treat it so. That is
    /// a withheld item (a Positron item before its text is fetched, C1.6), or a router card without `native.routerId`
    /// or `fingerprint`, which its `router` member needs.
    public static func document(for item: Item) -> JSONValue? {
        guard !item.withheld else { return nil }
        var router = JSONValue.null
        if item.isRouterCard {
            guard let rowId = item.native.routerId, let fingerprint = item.fingerprint else { return nil }
            router = .object([
                "row_id": .string(rowId),
                "question_index": .int(Int64(item.native.questionIndex ?? 0)),
                "fingerprint": .string(fingerprint),
            ])
        }
        var command = JSONValue.null
        if item.source == .permission, let dialog = item.command {
            command = .object(["text": .string(dialog.text), "warning": stringOrNull(dialog.warning)])
        }
        let options = (item.options ?? []).map { option in
            JSONValue.object(["key": .string(option.key), "label": stringOrNull(option.label)])
        }
        return .object([
            "v": .int(1),
            "id": .string(item.id),
            "kind": .string(item.kind.rawValue),
            "ask": stringOrNull(item.ask),
            "options": .array(options),
            "command": command,
            "asker": .object([
                "session_id": stringOrNull(item.asker.sessionId),
                "title": stringOrNull(item.asker.title),
                "host": .string(item.asker.host),
            ]),
            "router": router,
            "binding": stringOrNull(item.chat?.binding),
        ])
    }

    /// The SHA-256 of `document`'s canonical JSON (C5.2), as 64 lowercase hex.
    public static func compute(_ document: JSONValue) -> String {
        SHA256.hash(data: CanonicalJSON.encode(document)).hex
    }

    /// The digest of `document(for: item)`, or `nil` when the item cannot be answered.
    public static func compute(for item: Item) -> String? {
        guard let document = document(for: item) else { return nil }
        return compute(document)
    }

    private static func stringOrNull(_ text: String?) -> JSONValue {
        text.map(JSONValue.string) ?? .null
    }
}
