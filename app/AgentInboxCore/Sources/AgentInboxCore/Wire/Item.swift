/// An item as the gateway serves it (C1.1): a question, a chat or a notice, in any of its forms.
///
/// The properties are C1.1's fields in the table's order under their camelCase names; `defaultAction` is C1.1's
/// `default`. A field the gateway sends as `null` is optional here, and a missing key reads as `null` too (C0.2). Every
/// string is kept as it arrived, never normalized or trimmed (C0.4). An enumerated value outside the contracts' lists
/// still decodes, because each of those types is a `WireEnum`; `hasUnknownValues` says whether an item holds one.
public struct Item: Codable, Hashable, Sendable {
    public var id: String
    /// The `seq` of the event that carries this snapshot, the item's last change.
    public var seq: Int
    /// From 1, and plus 1 on every change to the item, its context included.
    public var rev: Int
    public var kind: ItemKind
    public var source: ItemSource
    /// `derived` or `declared`.
    public var shape: String
    public var positron: Bool
    /// `true` in every form from which C1.6's text set was removed; `withheldForm()` makes that form.
    public var withheld: Bool
    public var asker: Asker
    /// When the item last began waiting on John, and the sort key.
    public var since: WireTime
    /// The question verbatim, or a notice's text. `nil` when withheld, and for a chat with no open question.
    public var ask: String?
    /// Everything else the asker wrote, whole. Only a fetch of the one item has it; every other form has `nil`.
    public var context: String?
    public var contextFormat: ContextFormat?
    /// In the producer's order: `[]` for a chat or a notice, `nil` when withheld.
    public var options: [ItemOption]?
    public var escapes: Escapes
    public var blocking: Blocking
    public var timeSensitive: TimeSensitive
    /// When the asker acts alone.
    public var deadline: WireTime?
    /// What the asker does at `deadline`: the wire's `default`, a Swift keyword. `nil` when withheld.
    public var defaultAction: ItemDefault?
    public var risk: Risk
    /// A permission dialog's command.
    public var command: Command?
    /// The router's form fingerprint (64 hex), or the discussion id a chat is bound to.
    public var fingerprint: String?
    /// 64 lowercase hex over what the item shows (C5), present even when withheld.
    public var displayDigest: String
    public var native: Native
    /// A multi-question form.
    public var form: Form?
    /// Set when `kind` is `chat`.
    public var chat: ChatInfo?
    public var state: ItemState
    /// The run of the unread stream the item is in, `nil` when it is in none. The gateway decides this, and membership
    /// is never derived from `state` (C1.1).
    public var stream: StreamRun?
    /// Why the item left the unread stream (C1.5).
    public var reason: Reason?
    /// The latest answer given, or the winner.
    public var answer: Answer?
    public var marks: Marks
    /// `review-router` or `review-builds` on the notices that call for a review.
    public var noticeAction: String?
    /// The notification tag (C7.1): 16 lowercase hex.
    public var tag: String
    /// From slice 2 (C1.2); `nil` before. Kept as the JSON it arrived as.
    public var notified: JSONValue?

    /// Lists every property, because one of them has a wire name of its own: the key strategy of `WireCoding` turns the
    /// others from snake_case, and `default` is a Swift keyword.
    enum CodingKeys: String, CodingKey {
        case id, seq, rev, kind, source, shape, positron, withheld, asker, since, ask, context, contextFormat, options
        case escapes, blocking, timeSensitive, deadline
        case defaultAction = "default"
        case risk, command, fingerprint, displayDigest, native, form, chat, state, stream, reason, answer, marks
        case noticeAction, tag, notified
    }

    public init(
        id: String, seq: Int, rev: Int, kind: ItemKind, source: ItemSource, shape: String, positron: Bool, withheld: Bool,
        asker: Asker, since: WireTime, ask: String?, context: String?, contextFormat: ContextFormat?, options: [ItemOption]?,
        escapes: Escapes, blocking: Blocking, timeSensitive: TimeSensitive, deadline: WireTime?, defaultAction: ItemDefault?,
        risk: Risk, command: Command?, fingerprint: String?, displayDigest: String, native: Native, form: Form?,
        chat: ChatInfo?, state: ItemState, stream: StreamRun?, reason: Reason?, answer: Answer?, marks: Marks,
        noticeAction: String?, tag: String, notified: JSONValue?
    ) {
        self.id = id
        self.seq = seq
        self.rev = rev
        self.kind = kind
        self.source = source
        self.shape = shape
        self.positron = positron
        self.withheld = withheld
        self.asker = asker
        self.since = since
        self.ask = ask
        self.context = context
        self.contextFormat = contextFormat
        self.options = options
        self.escapes = escapes
        self.blocking = blocking
        self.timeSensitive = timeSensitive
        self.deadline = deadline
        self.defaultAction = defaultAction
        self.risk = risk
        self.command = command
        self.fingerprint = fingerprint
        self.displayDigest = displayDigest
        self.native = native
        self.form = form
        self.chat = chat
        self.state = state
        self.stream = stream
        self.reason = reason
        self.answer = answer
        self.marks = marks
        self.noticeAction = noticeAction
        self.tag = tag
        self.notified = notified
    }
}

extension Item {
    /// `true` when `kind`, `source`, `state`, `stream`, `risk.level`, `contextFormat`, `chat.route`, `chat.turn`,
    /// `answer.by` or `answer.receipt.state` holds a value the contracts do not list (C0.2), or an escape goes by a `via`
    /// outside that escape's own list (`Escapes.hasUnlistedVia`). The item is then shown as "needs the pane" and never
    /// guessed at. A field that is `nil` is not unknown: an item in the history has no `stream`, and an escape may name no
    /// `via`.
    public var hasUnknownValues: Bool {
        if !kind.isKnown || !source.isKnown || !state.isKnown || !risk.level.isKnown { return true }
        if stream?.isKnown == false || contextFormat?.isKnown == false { return true }
        if let chat, !chat.route.isKnown || !chat.turn.isKnown { return true }
        if let answer, !answer.by.isKnown || !answer.receipt.state.isKnown { return true }
        return escapes.hasUnlistedVia
    }

    /// Whether the device holds all it needs to act on the item (§5.6, §6.4): it holds no value this build does not know,
    /// the item does not need the pane, and its digest can be computed, which a Positron item's can only once its text is
    /// loaded. It is the one source of these three conditions for every path to an answer: the row's swipes, the item
    /// screen's answer bar, the outbox and the flow's refusal. Without it a row offers no full swipe and no answer.
    var deviceCanAct: Bool {
        !hasUnknownValues && marks.needsPane == nil && DisplayDigest.document(for: self) != nil
    }

    /// The form a stored or pushed copy of a Positron item takes (C1.6, §13.13): `withheld` is `true` and the text set
    /// is gone. That set is `asker.title`, `ask`, `context`, `options` (`nil`, not `[]`), `defaultAction`, `command`,
    /// `risk.rule`, `risk.contextWord`, `native.location`, `answer.text`, `answer.condition`, `chat.liveLine` and
    /// `chat.quickReplies` (`[]`). The ids, hashes and every field that is not words stay, among them `risk.level`,
    /// `state`, `stream`, the marks, the fingerprint, the digest and the tag.
    public func withheldForm() -> Item {
        var item = self
        item.withheld = true
        item.asker.title = nil
        item.ask = nil
        item.context = nil
        item.options = nil
        item.defaultAction = nil
        item.command = nil
        item.risk.rule = nil
        item.risk.contextWord = nil
        item.native.location = nil
        item.answer?.text = nil
        item.answer?.condition = nil
        item.chat?.liveLine = nil
        item.chat?.quickReplies = []
        return item
    }

    /// The form retention keeps of an item out of the stream past its content's 7 days (§13.7): its `withheldForm()`, with
    /// the session's title kept for an item that is not a Positron item, as metadata the 30 days keep, so that its history
    /// row still names the session (F18). A Positron item's title is work content (C1.6) and goes.
    public func prunedForm() -> Item {
        var pruned = withheldForm()
        if !positron { pruned.asker.title = asker.title }
        return pruned
    }

    /// `true` for a router card, whose id is `qna:` (C0.5); a multi-question form uses its first tab's id.
    public var isRouterCard: Bool {
        id.hasPrefix("qna:")
    }

    /// `true` when the id is a chat's, `chat:<session>` (C0.5).
    public var isChatId: Bool {
        id.hasPrefix("chat:")
    }
}

/// Who is asking (C1.2).
public struct Asker: Codable, Hashable, Sendable {
    /// agent-deck's id; `nil` for the gateway's own notices.
    public var sessionId: String?
    /// As shown: a steward under its own name (`nix-steward`), others by session title. `nil` when withheld.
    public var title: String?
    /// `claude`, `codex` or `pi`.
    public var tool: String?
    /// `hera` for the scanner's `local/` locations, else the remote's name.
    public var host: String
    /// agent-deck's group.
    public var group: String?
    /// The conductor's name when the asker is one.
    public var conductor: String?
    /// The steward's name for a steward question.
    public var steward: String?
    /// That steward's channel without its `+`.
    public var topic: String?

    public init(
        sessionId: String?, title: String?, tool: String?, host: String, group: String?, conductor: String?,
        steward: String?, topic: String?
    ) {
        self.sessionId = sessionId
        self.title = title
        self.tool = tool
        self.host = host
        self.group = group
        self.conductor = conductor
        self.steward = steward
        self.topic = topic
    }
}

/// One option of a poll or a yes/no item (C1.2). The escapes ("Type something.", "Chat about this") are never options;
/// they are `Escapes`.
public struct ItemOption: Codable, Hashable, Sendable {
    /// The router's number, or the steward's letter.
    public var key: String
    /// As shown, with a Claude label's "(Recommended)" suffix stripped. `nil` when withheld.
    public var label: String?
    /// The whole description: the panel shows its first line, the scrolling Options block all of it.
    public var description: String?
    /// Marked with a star, and never moved.
    public var recommended: Bool
    /// `false` for an option the router cannot type, and for every option of a steward question whose steward has not
    /// read S2 and S3.
    public var enabled: Bool
    /// The line shown for a disabled option, from C11.
    public var disabledReason: String?

    public init(key: String, label: String?, description: String?, recommended: Bool, enabled: Bool, disabledReason: String?) {
        self.key = key
        self.label = label
        self.description = description
        self.recommended = recommended
        self.enabled = enabled
        self.disabledReason = disabledReason
    }
}

/// The ways out of a form other than an option (C1.2). Each is `nil` when the form does not offer it.
public struct Escapes: Codable, Hashable, Sendable {
    public var reply: Escape?
    public var chat: Escape?
    public var more: Escape?
    public var drop: Escape?

    public init(reply: Escape?, chat: Escape?, more: Escape?, drop: Escape?) {
        self.reply = reply
        self.chat = chat
        self.more = more
        self.drop = drop
    }
}

extension Escapes {
    /// The `via` values the contracts list for each escape (C1.2).
    private static let replyVias: Set<EscapeVia> = [.routerText, .discussion, .stewardCondition]
    private static let chatVias: Set<EscapeVia> = [.routerChat, .discussion, .conductor, .noThenChat]
    private static let moreAndDropVias: Set<EscapeVia> = [.conductor]

    /// `true` when an escape, enabled or not, goes by a `via` outside that escape's own list (C1.2, C0.2): a value this build
    /// does not know, or one listed for another escape, such as a reply by the conductor (ruling on Task 21's `via`, Task
    /// 25b). A build that does not understand how an escape is carried does not understand the item.
    var hasUnlistedVia: Bool {
        Self.goes(reply, outside: Self.replyVias) || Self.goes(chat, outside: Self.chatVias)
            || Self.goes(more, outside: Self.moreAndDropVias) || Self.goes(drop, outside: Self.moreAndDropVias)
    }

    /// Whether `escape` names a `via` that `listed` does not hold. An escape that is absent, or names none, does not.
    private static func goes(_ escape: Escape?, outside listed: Set<EscapeVia>) -> Bool {
        guard let via = escape?.via else { return false }
        return !listed.contains(via)
    }
}

/// One escape (C1.2).
public struct Escape: Codable, Hashable, Sendable {
    public var enabled: Bool
    /// How it is carried out. For `reply`: `router-text`, `discussion` or `steward-condition`; for `chat`:
    /// `router-chat`, `discussion`, `conductor` or `no-then-chat`; for `more` and `drop`: `conductor`.
    public var via: EscapeVia?
    /// Why it is disabled, from C11 ("Needs the pane for now").
    public var reason: String?

    public init(enabled: Bool, via: EscapeVia?, reason: String?) {
        self.enabled = enabled
        self.via = via
        self.reason = reason
    }
}

/// Whether the item blocks its asker (C1.2).
public struct Blocking: Codable, Hashable, Sendable {
    public var value: Bool
    /// `modal`, `steward-items`, `steward-record`, `declared` or `nil`.
    public var how: String?
    /// The number of items it blocks, or `nil`.
    public var blocks: Int?

    public init(value: Bool, how: String?, blocks: Int?) {
        self.value = value
        self.how = how
        self.blocks = blocks
    }
}

/// Whether the item is time-sensitive (C1.2).
public struct TimeSensitive: Codable, Hashable, Sendable {
    public var value: Bool
    /// `declared`, `steward-record`, `health` or `nil`.
    public var how: String?

    public init(value: Bool, how: String?) {
        self.value = value
        self.how = how
    }
}

/// What the asker does at the item's deadline (C1.2). The whole object is `nil` when withheld.
public struct ItemDefault: Codable, Hashable, Sendable {
    /// The default's own words as written (`hold`).
    public var text: String
    /// The deadline cell as the asker wrote it (`17:00Z`), shown in place of a formatted `deadline`.
    public var byText: String?

    public init(text: String, byText: String?) {
        self.text = text
        self.byText = byText
    }
}

/// How risky answering is (C1.2).
public struct Risk: Codable, Hashable, Sendable {
    public var level: RiskLevel
    /// The rule that set the level (`permission-dialog`, `prose-yesno`, `vocab:git push`, ...), `nil` when routine and
    /// when withheld.
    public var rule: String?
    /// An action word found only in the context, shown as "Context mentions push". `nil` when withheld.
    public var contextWord: String?

    public init(level: RiskLevel, rule: String?, contextWord: String?) {
        self.level = level
        self.rule = rule
        self.contextWord = contextWord
    }
}

/// A permission dialog's command (C1.2).
public struct Command: Codable, Hashable, Sendable {
    /// The command verbatim, both ends intact.
    public var text: String
    /// The dialog's warning.
    public var warning: String?
    /// Shown as "command clipped".
    public var clipped: Bool

    public init(text: String, warning: String?, clipped: Bool) {
        self.text = text
        self.warning = warning
        self.clipped = clipped
    }
}

/// The asker's own identifiers for the item (C1.2).
public struct Native: Codable, Hashable, Sendable {
    /// `questions.id` in the router's store; for a form, the current step's tab.
    public var routerId: String?
    /// `questions.status` as last read (C8.1).
    public var routerStatus: String?
    /// The question's 0-based index in its AskUserQuestion `questions`; the review step's index is the number of
    /// questions; 0 for a router card that is no form.
    public var questionIndex: Int?
    /// Claude's tool use id.
    public var toolUseId: String?
    /// A steward question's steward.
    public var steward: String?
    /// A steward question's q-id (`nix-4`).
    public var qId: String?
    /// A chat's bindings, oldest first; `[]` otherwise.
    public var discussionIds: [String]
    /// The discussion's native request.
    public var requestId: String?
    /// The scanner's whole key, 64 hex, for a page.
    public var dedupeKey: String?
    /// The scanner's `where` (`local/ares-pipeline`). It holds the session's title, so it is `nil` when withheld.
    public var location: String?

    public init(
        routerId: String?, routerStatus: String?, questionIndex: Int?, toolUseId: String?, steward: String?, qId: String?,
        discussionIds: [String], requestId: String?, dedupeKey: String?, location: String?
    ) {
        self.routerId = routerId
        self.routerStatus = routerStatus
        self.questionIndex = questionIndex
        self.toolUseId = toolUseId
        self.steward = steward
        self.qId = qId
        self.discussionIds = discussionIds
        self.requestId = requestId
        self.dedupeKey = dedupeKey
        self.location = location
    }
}

/// Where a multi-question form stands (C1.2). The item's `ask`, `options` and `native.routerId` describe the current
/// step, and only it can be answered.
public struct Form: Codable, Hashable, Sendable {
    /// 1-based.
    public var step: Int
    /// The questions plus the review.
    public var steps: Int
    public var review: Bool

    public init(step: Int, steps: Int, review: Bool) {
        self.step = step
        self.steps = steps
        self.review = review
    }
}

/// The chat part of a `chat` item (C1.2).
public struct ChatInfo: Codable, Hashable, Sendable {
    public var sessionId: String
    /// Where the chat's messages go: `discussion` (the bridge's worker delivers), `conductor`, or `pane` (no text path
    /// yet: "needs the pane").
    public var route: ChatRoute
    /// The newest active discussion id, where John's message goes.
    public var binding: String?
    /// Whose turn it is: `agent` (waiting on the agent) or `john`.
    public var turn: ChatTurn
    /// Done for now with a turn of John's unfinished.
    public var parked: Bool
    /// agent-deck's `substate_detail` while the agent works. `nil` when withheld.
    public var liveLine: String?
    /// `["Yes", "No"]` when the newest agent message's ask passes the loose rule of §7.2, else `[]`; `[]` when withheld.
    public var quickReplies: [String]
    public var lastAgentAt: WireTime?

    public init(
        sessionId: String, route: ChatRoute, binding: String?, turn: ChatTurn, parked: Bool, liveLine: String?,
        quickReplies: [String], lastAgentAt: WireTime?
    ) {
        self.sessionId = sessionId
        self.route = route
        self.binding = binding
        self.turn = turn
        self.parked = parked
        self.liveLine = liveLine
        self.quickReplies = quickReplies
        self.lastAgentAt = lastAgentAt
    }
}

/// The latest answer given to the item, or the winner (C1.2).
public struct Answer: Codable, Hashable, Sendable {
    /// The device's, or the gateway's for an answer from Home Assistant.
    public var answerId: String?
    public var by: AnswerBy
    /// For `app`.
    public var deviceId: String?
    /// `iphone` or `watch`, for `ha`.
    public var via: String?
    /// `screen`, `swipe`, `keyboard`, `text`, `notification` or `watch`.
    public var path: String?
    /// An option key.
    public var choice: String?
    /// A steward's condition. `nil` when withheld.
    public var condition: String?
    /// A reply's text. `nil` when withheld.
    public var text: String?
    /// The tap, by the device's clock; for an answer from Home Assistant, its arrival at the gateway.
    public var givenAt: WireTime
    /// While held.
    public var holdId: String?
    /// While held.
    public var dueAt: WireTime?
    public var receipt: Receipt
    /// The steward's `D-n`, once known.
    public var decision: String?

    public init(
        answerId: String?, by: AnswerBy, deviceId: String?, via: String?, path: String?, choice: String?, condition: String?,
        text: String?, givenAt: WireTime, holdId: String?, dueAt: WireTime?, receipt: Receipt, decision: String?
    ) {
        self.answerId = answerId
        self.by = by
        self.deviceId = deviceId
        self.via = via
        self.path = path
        self.choice = choice
        self.condition = condition
        self.text = text
        self.givenAt = givenAt
        self.holdId = holdId
        self.dueAt = dueAt
        self.receipt = receipt
        self.decision = decision
    }
}

/// Where an answer stands (C1.2). `code` and `text` are the gateway's, from C11.2, and are shown as they stand.
public struct Receipt: Codable, Hashable, Sendable {
    public var state: ReceiptState
    public var code: String?
    public var text: String?
    public var at: WireTime?

    public init(state: ReceiptState, code: String?, text: String?, at: WireTime?) {
        self.state = state
        self.code = code
        self.text = text
        self.at = at
    }
}

/// Why an item left the unread stream (C1.5). `text` is the gateway's and is shown as it stands.
public struct Reason: Codable, Hashable, Sendable {
    public var code: String
    public var text: String
    public var at: WireTime

    public init(code: String, text: String, at: WireTime) {
        self.code = code
        self.text = text
        self.at = at
    }
}

/// The marks an item carries beyond its own fields (C1.2).
public struct Marks: Codable, Hashable, Sendable {
    /// The reason line when the item needs the pane, else `nil`.
    public var needsPane: String?
    /// A steward's 4-hour re-page.
    public var stillOpen: Bool
    public var rereadAt: WireTime?
    /// "Changed in the pane: re-reading", after a refusal while the question is open.
    public var rereading: Bool
    /// Back after Mark read, 4 hours on.
    public var returned: Bool

    public init(needsPane: String?, stillOpen: Bool, rereadAt: WireTime?, rereading: Bool, returned: Bool) {
        self.needsPane = needsPane
        self.stillOpen = stillOpen
        self.rereadAt = rereadAt
        self.rereading = rereading
        self.returned = returned
    }
}
