// The answers of the calls in C3 and the refusal body of C0.6. A response that carries a list of items or messages holds
// `Lossy` elements, so one spoiled element is `nil` and the rest decode (the plan's Review Focus 5); the others decode
// whole or fail whole. Each response has a public initializer that takes every field, so that code outside the package
// can build it (PP-20); the refusal body, which only decodes, has none.

/// `GET /v1/items?state=open` (C3.2): the snapshots, text withheld for Positron items, and the `head` read in the same
/// transaction, which the device resumes `/v1/sync` from after a resync (C2.5).
public struct OpenItemsResponse: Codable, Hashable, Sendable {
    public var items: [Lossy<Item>]
    public var head: Int

    public init(items: [Lossy<Item>], head: Int) {
        self.items = items
        self.head = head
    }
}

/// `GET /v1/items?ids=` (C3.2): the rows on screen, with the text set (`withheld: false`) and `context` `null`.
public struct ItemsResponse: Codable, Hashable, Sendable {
    public var items: [Lossy<Item>]

    public init(items: [Lossy<Item>]) {
        self.items = items
    }
}

/// `GET /v1/items/{item_id}` (C3.2): the item whole, context included.
public struct ItemResponse: Codable, Hashable, Sendable {
    public var item: Item

    public init(item: Item) {
        self.item = item
    }
}

/// `GET /v1/history` (C3.2): snapshots, newest `reason.at` first.
public struct HistoryResponse: Codable, Hashable, Sendable {
    public var items: [Lossy<Item>]
    /// Opaque; `nil` on the last page.
    public var nextCursor: String?
    public var head: Int

    public init(items: [Lossy<Item>], nextCursor: String?, head: Int) {
        self.items = items
        self.nextCursor = nextCursor
        self.head = head
    }
}

/// The 202 of every held write (C3.1): where the hold ends, and what it carries.
public struct HoldAccepted: Codable, Hashable, Sendable {
    public var holdId: String
    /// When the hold ends; `nil` on a replay whose hold hera no longer keeps, pruned 30 days after it was placed (M1, M42):
    /// that hold ended long ago, so there is nothing to count down to or undo.
    public var dueAt: WireTime?
    public var op: HoldOp
    /// An item or chat id (C2.3).
    public var target: String
    /// For an answer.
    public var answerId: String?
    /// For a reply, a held Chat and a message (C3.3, C3.4).
    public var messageId: String?
    /// `true` when the id was already bound and this is the current receipt (C3.1, CC-18).
    public var replayed: Bool
    /// The receipt of an answer, a reply or a held Chat (C3.3); `nil` for the other writes.
    public var receipt: Receipt?
    /// For a held Chat: the session's chat, `chat:<session>`, so that the app can open it at once (C3.3); `nil` for the
    /// other writes.
    public var chatId: String?

    public init(
        holdId: String, dueAt: WireTime?, op: HoldOp, target: String, answerId: String?, messageId: String?, replayed: Bool,
        receipt: Receipt?, chatId: String? = nil
    ) {
        self.holdId = holdId
        self.dueAt = dueAt
        self.op = op
        self.target = target
        self.answerId = answerId
        self.messageId = messageId
        self.replayed = replayed
        self.receipt = receipt
        self.chatId = chatId
    }
}

/// `DELETE /v1/holds/{hold_id}` (C3.3): the hold, undone.
public struct HoldCancelled: Codable, Hashable, Sendable {
    public var holdId: String
    public var state: HoldState
    public var op: HoldOp
    public var target: String

    public init(holdId: String, state: HoldState, op: HoldOp, target: String) {
        self.holdId = holdId
        self.state = state
        self.op = op
        self.target = target
    }
}

/// `POST /v1/items/{item_id}/chat` and `POST /v1/chats` (C3.3, C3.4).
public struct ChatOpened: Codable, Hashable, Sendable {
    /// `chat:<session>`.
    public var chatId: String
    /// `false` when the chat already existed.
    public var created: Bool

    public init(chatId: String, created: Bool) {
        self.chatId = chatId
        self.created = created
    }
}

/// `GET /v1/chats/{chat_id}/messages` (C3.2): newest first, with the text set.
public struct MessagesPage: Codable, Hashable, Sendable {
    public var messages: [Lossy<ChatMessage>]
    public var more: Bool

    public init(messages: [Lossy<ChatMessage>], more: Bool) {
        self.messages = messages
        self.more = more
    }
}

/// `GET /v1/sessions/{session_id}/pane` (C3.2): the pane, masked and read-only.
public struct PaneResponse: Codable, Hashable, Sendable {
    public var sessionId: String
    /// As captured, never normalized (C0.4).
    public var text: String
    public var capturedAt: WireTime
    public var lines: Int

    public init(sessionId: String, text: String, capturedAt: WireTime, lines: Int) {
        self.sessionId = sessionId
        self.text = text
        self.capturedAt = capturedAt
        self.lines = lines
    }
}

/// `GET /v1/fleet` (C3.2): in slice 1 only the conductors the app chats with (§7.8).
public struct FleetResponse: Codable, Hashable, Sendable {
    public var fleetRev: Int?
    public var at: WireTime
    public var conductors: [Conductor]

    public init(fleetRev: Int?, at: WireTime, conductors: [Conductor]) {
        self.fleetRev = fleetRev
        self.at = at
        self.conductors = conductors
    }
}

/// The director or a steward (C3.2 `conductors[]`).
public struct Conductor: Codable, Hashable, Sendable {
    /// `director`, or `<topic>-steward`.
    public var name: String
    /// `director` or `steward`.
    public var role: String
    /// agent-deck's id.
    public var sessionId: String?
    public var title: String?
    public var host: String?
    /// A steward's channel without its `+`.
    public var topic: String?
    /// The number on the steward's `Text version:` line (C8.5); `nil` when it has recorded none.
    public var textVersion: Int?
    public var answersEnabled: Bool
    public var running: Bool
    /// The chat that exists for it, `nil` when none. Opening one goes through `POST /v1/chats` (C3.4).
    public var chatId: String?

    public init(
        name: String, role: String, sessionId: String?, title: String?, host: String?, topic: String?, textVersion: Int?,
        answersEnabled: Bool, running: Bool, chatId: String?
    ) {
        self.name = name
        self.role = role
        self.sessionId = sessionId
        self.title = title
        self.host = host
        self.topic = topic
        self.textVersion = textVersion
        self.answersEnabled = answersEnabled
        self.running = running
        self.chatId = chatId
    }
}

/// `GET /v1/router` (C3.2): the approved copy, the conductor repository's `head`, the commits since the approved one that
/// change the six vendored files, and those files with their diffs. The phone approves only `head`, which a commit outside
/// those files can make no listed commit, and only while no file's diff is altered (C3.5; F5, F6, F15, F20). `drift` is not
/// decoded: no screen reads it.
public struct RouterResponse: Codable, Hashable, Sendable {
    /// The approved copy's commit, `nil` before the first approval, which only the terminal makes (§16.0).
    public var approved: ReviewApproval?
    /// The repository's HEAD, 40 hex: the one commit the phone may approve.
    public var head: String?
    public var commits: [CommitInfo]
    public var files: [FileDiff]

    public init(approved: ReviewApproval?, head: String?, commits: [CommitInfo], files: [FileDiff]) {
        self.approved = approved
        self.head = head
        self.commits = commits
        self.files = files
    }
}

/// `GET /v1/builds` (C3.2): the approved build, the app repository's `head`, the commits since the approved one that change
/// `app/`, and the diff of `app/` from it. The phone approves only `head`, and only while the diff is not altered (C3.5; F5,
/// F6, F15, F20).
public struct BuildsResponse: Codable, Hashable, Sendable {
    /// The approved build's commit, `nil` before the first approval.
    public var approved: ReviewApproval?
    /// The repository's HEAD, 40 hex: the one commit the phone may approve.
    public var head: String?
    public var commits: [CommitInfo]
    /// A unified diff, as sent.
    public var diff: String?
    public var diffTruncated: Bool
    /// Whether the sanitizer changed the diff, masking a span or removing a code point, or git's diff could not be shown
    /// whole (C3.2): only the terminal approves such a review.
    public var diffAltered: Bool

    public init(
        approved: ReviewApproval?, head: String?, commits: [CommitInfo], diff: String?, diffTruncated: Bool, diffAltered: Bool
    ) {
        self.approved = approved
        self.head = head
        self.commits = commits
        self.diff = diff
        self.diffTruncated = diffTruncated
        self.diffAltered = diffAltered
    }
}

/// A review's `approved` (C3.2): the commit approved last. Its `approved_at` and `approved_by` are not decoded: no screen
/// reads them.
public struct ReviewApproval: Codable, Hashable, Sendable {
    /// 40 hex.
    public var commit: String

    public init(commit: String) {
        self.commit = commit
    }
}

/// A commit a review lists (C3.2 `commits[]`).
public struct CommitInfo: Codable, Hashable, Sendable {
    /// 40 hex.
    public var commit: String
    public var subject: String
    public var at: WireTime

    public init(commit: String, subject: String, at: WireTime) {
        self.commit = commit
        self.subject = subject
        self.at = at
    }
}

/// A vendored file of the router copy and how it changed (C3.2 `files[]`). hera lists each file that the approved copy or
/// HEAD holds, so one of the two may lack it, as an optional copy file HEAD adds or drops: that side's hash is `nil`, and
/// the diff is git's of a file added or deleted, which says so itself. No screen reads the hashes: the review shows the
/// path and the diff as sent, for such a file as for any other, and what the phone may approve does not turn on them.
public struct FileDiff: Codable, Hashable, Sendable {
    public var path: String
    /// 64 hex; `nil` when the approved copy lacks the file.
    public var approvedSha256: String?
    /// 64 hex; `nil` when HEAD lacks the file.
    public var headSha256: String?
    /// A unified diff, capped at 256 KiB by the gateway.
    public var diff: String
    public var diffTruncated: Bool
    /// Whether the sanitizer changed this file's diff (C3.2): only the terminal approves a review with such a file.
    public var diffAltered: Bool

    public init(
        path: String, approvedSha256: String?, headSha256: String?, diff: String, diffTruncated: Bool, diffAltered: Bool = false
    ) {
        self.path = path
        self.approvedSha256 = approvedSha256
        self.headSha256 = headSha256
        self.diff = diff
        self.diffTruncated = diffTruncated
        self.diffAltered = diffAltered
    }
}

/// `POST /v1/router/approve` and `POST /v1/builds/approve` (C3.5).
public struct ApprovedResponse: Codable, Hashable, Sendable {
    public var commit: String
    public var approvedAt: WireTime
    public var auditSeq: Int

    public init(commit: String, approvedAt: WireTime, auditSeq: Int) {
        self.commit = commit
        self.approvedAt = approvedAt
        self.auditSeq = auditSeq
    }
}

/// `POST /v1/refresh` (C3.5): the 202.
public struct RefreshAccepted: Codable, Hashable, Sendable {
    public var requestId: String
    public var requestedAt: WireTime

    public init(requestId: String, requestedAt: WireTime) {
        self.requestId = requestId
        self.requestedAt = requestedAt
    }
}

/// `POST /v1/pair` (C6.2): the 202. The device is `pending` until the terminal confirms.
public struct PairAccepted: Codable, Hashable, Sendable {
    public var deviceId: String
    public var state: DeviceState
    /// `terminal`, and `device` for a second device.
    public var awaiting: [String]
    /// Six digits, which the app computes for itself and compares (C6.3).
    public var comparisonCode: String
    public var gateway: String
    /// `prod` or `dev`.
    public var env: String

    public init(deviceId: String, state: DeviceState, awaiting: [String], comparisonCode: String, gateway: String, env: String) {
        self.deviceId = deviceId
        self.state = state
        self.awaiting = awaiting
        self.comparisonCode = comparisonCode
        self.gateway = gateway
        self.env = env
    }
}

/// `POST /v1/devices/{device_id}/approve` and `…/revoke` (C3.6).
public struct DeviceResponse: Codable, Hashable, Sendable {
    public var device: Device

    public init(device: Device) {
        self.device = device
    }
}

/// `POST /v1/breaker/reset` (C3.6).
public struct BreakerResponse: Codable, Hashable, Sendable {
    public var breaker: Breaker

    public init(breaker: Breaker) {
        self.breaker = breaker
    }
}

/// The answer of a call that has no body: 204 on `POST /v1/presence`, and the stream's opening 200, whose content is
/// its lines. It reads nothing, so any body, an empty object included, decodes.
public struct NoContent: Decodable, Sendable {
    public init() {}

    public init(from decoder: Decoder) throws {}
}

/// The body of every refusal (C0.6): `error`, and beside it `winner` on 409 `already_answered` (C3.1) and `receipt` on a
/// replay. `error.reason` and `receipt.text` are the gateway's lines and are shown as they stand (C11.0).
public struct GatewayErrorBody: Decodable, Sendable, Equatable {
    public var error: ErrorDetail
    /// `nil` when the key is missing or `null`, or when it cannot be read.
    public var winner: Winner?
    /// `nil` when the key is missing or `null`, or when it cannot be read.
    public var receipt: Receipt?

    private enum CodingKeys: String, CodingKey {
        case error, winner, receipt
    }

    /// Reads `error` as it must be, and `winner` and `receipt` leniently: either one that cannot be read, a `winner.at` of
    /// `null` among them, costs only itself, and `error.reason`, the line the app shows, survives it (C0.6, C11.0).
    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        error = try container.decode(ErrorDetail.self, forKey: .error)
        winner = try? container.decodeIfPresent(Winner.self, forKey: .winner)
        receipt = try? container.decodeIfPresent(Receipt.self, forKey: .receipt)
    }
}

/// `error` in a refusal (C0.6).
public struct ErrorDetail: Decodable, Sendable, Equatable {
    /// C11's code, such as `already_answered`.
    public var code: String
    /// The line the app shows, as it stands.
    public var reason: String
    /// The values substituted into `reason`, and for a 410 `resync` the `oldest` and `head` seqs (C2.5). `nil` when the
    /// key is missing, `.null` when it is `null`; the contracts send an object, `{}` when there is nothing to name.
    public var args: JSONValue?
    public var retryAfterS: Int?

    private enum CodingKeys: String, CodingKey {
        case code, reason, args, retryAfterS
    }

    /// Reads `args` itself, because a synthesized `decodeIfPresent` turns `null` into `nil` and the two cases above
    /// would then be one.
    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        code = try container.decode(String.self, forKey: .code)
        reason = try container.decode(String.self, forKey: .reason)
        args = container.contains(.args) ? try container.decode(JSONValue.self, forKey: .args) : nil
        retryAfterS = try container.decodeIfPresent(Int.self, forKey: .retryAfterS)
    }
}

/// Who won an item already answered (C3.1 `winner`).
public struct Winner: Decodable, Sendable, Equatable {
    public var by: AnswerBy
    public var deviceId: String?
    public var via: String?
    public var choice: String?
    public var at: WireTime
}
