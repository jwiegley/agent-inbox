// One constructor for each call of C3.1 the app makes, each in an extension for the response that call answers with, so that
// `client.call(.sync(…))` knows what it decodes. The bodies are Task 6's; ids go into paths as they are (C0.5).
//
// The key follows C4.4: `roster` for the three roster calls, `pair:` for the pairing (`<device>.sig` for a rekey), and `sig`
// for every other call. A call is idempotent when an attempt that may have reached hera can go again: every read, and the
// writes that a repeat leaves as they were, the answer, the message and the resend, which hera replays by their ids (CC-18),
// the presence report, the undo of a hold, and opening a chat. The other writes go once.

/// How long the first attempt of a read that hera may hold waits on the LAN (`Endpoint.firstLANWait`): the on-screen read
/// and a session's detail are answered only once hera has waited, at most 5 s, for the reads of the sessions they name
/// (C3.7 "Its pace"), so their wait stays above that.
private let heldReadLANWait: Duration = .seconds(8)

extension Endpoint {
    /// `GET path` with `query`, signed with `sig`; a read can always go again. `firstLANWait` is the endpoint's, 3 s unless
    /// hera may hold the read.
    static func get(_ path: String, _ query: [QueryItem] = [], firstLANWait: Duration = .seconds(3)) -> Self {
        Self(
            method: "GET", path: path, query: query, body: nil, signWith: .sig, idempotent: true, journal: nil,
            firstLANWait: firstLANWait)
    }

    /// `POST path` with `body`.
    static func post(
        _ path: String, _ body: some JSONBody, signWith: SignWith = .sig, idempotent: Bool,
        journal: (id: String, kind: JournalKind)? = nil
    ) -> Self {
        Self(method: "POST", path: path, query: [], body: body.json, signWith: signWith, idempotent: idempotent, journal: journal)
    }
}

// MARK: Sync, the stream and presence (C2.4)

extension Endpoint where Response == SyncResponse {
    /// `GET /v1/sync`: the events after `after`, at most `limit`, and the audit records after `auditAfter`. `build` reports
    /// the commit, and `profile_expires` goes only when the build knows its profile's expiry, which the Simulator's has not.
    public static func sync(after: Int, limit: Int, auditAfter: Int, build: BuildReport) -> Self {
        var query = [
            QueryItem("after", String(after)), QueryItem("limit", String(limit)), QueryItem("audit_after", String(auditAfter)),
            QueryItem("build", build.commit),
        ]
        if let expires = build.profileExpiresAt {
            query.append(QueryItem("profile_expires", expires.string))
        }
        return get("/v1/sync", query)
    }
}

extension Endpoint where Response == NoContent {
    /// `GET /v1/stream?after=`: the live stream, which `GatewayClient.lines` opens.
    public static func stream(after: Int) -> Self {
        get("/v1/stream", [QueryItem("after", String(after))])
    }

    /// `POST /v1/presence` (CC-16).
    public static func presence(_ body: PresenceBody) -> Self {
        post("/v1/presence", body, idempotent: true)
    }
}

// MARK: Reads (C3.2)

extension Endpoint where Response == OpenItemsResponse {
    /// `GET /v1/items?state=open`.
    public static func openItems() -> Self {
        get("/v1/items", [QueryItem("state", "open")])
    }
}

extension Endpoint where Response == ItemsResponse {
    /// `GET /v1/items?ids=`, the ids joined by commas; the caller sends at most 50 (CC-24).
    public static func items(ids: [String]) -> Self {
        get("/v1/items", [QueryItem("ids", ids.joined(separator: ","))])
    }
}

extension Endpoint where Response == ItemResponse {
    /// `GET /v1/items/{item_id}`.
    public static func item(id: String) -> Self {
        get("/v1/items/\(id)")
    }
}

extension Endpoint where Response == HistoryResponse {
    /// `GET /v1/history`, with `q`, `limit` and `cursor` only when given.
    public static func history(since: WireTime, q: String? = nil, limit: Int? = nil, cursor: String? = nil) -> Self {
        var query = [QueryItem("since", since.string)]
        if let q { query.append(QueryItem("q", q)) }
        if let limit { query.append(QueryItem("limit", String(limit))) }
        if let cursor { query.append(QueryItem("cursor", cursor)) }
        return get("/v1/history", query)
    }
}

// MARK: Answers and the other held writes (C3.3, C3.4)

extension Endpoint where Response == HoldAccepted {
    /// `POST /v1/items/{item_id}/answer`, journalled under its `answer_id`.
    public static func answer(itemId: String, body: AnswerBody) -> Self {
        post("/v1/items/\(itemId)/answer", body, idempotent: true, journal: (body.answerId, .answer))
    }

    /// `POST /v1/items/{item_id}/reply`, journalled under its `message_id` (C3.1).
    public static func reply(itemId: String, body: ReplyBody) -> Self {
        post("/v1/items/\(itemId)/reply", body, idempotent: true, journal: (body.messageId, .message))
    }

    /// `POST /v1/items/{item_id}/chat` via `router-chat` or `no-then-chat`, the held Chat, journalled under its
    /// `message_id` (C3.1, C3.3).
    public static func heldChat(itemId: String, body: HeldChatBody) -> Self {
        post("/v1/items/\(itemId)/chat", body, idempotent: true, journal: (body.messageId, .message))
    }

    /// `POST /v1/items/{item_id}/more`.
    public static func more(itemId: String, body: HoldBody) -> Self {
        post("/v1/items/\(itemId)/more", body, idempotent: false)
    }

    /// `POST /v1/items/{item_id}/drop`.
    public static func drop(itemId: String, body: DropBody) -> Self {
        post("/v1/items/\(itemId)/drop", body, idempotent: false)
    }

    /// `POST /v1/items/{item_id}/read`.
    public static func read(itemId: String, body: ReadBody) -> Self {
        post("/v1/items/\(itemId)/read", body, idempotent: false)
    }

    /// `POST /v1/items/read`.
    public static func readBatch(body: ReadBatchBody) -> Self {
        post("/v1/items/read", body, idempotent: false)
    }

    /// `POST /v1/chats/{chat_id}/done`.
    public static func done(chatId: String, body: HoldBody) -> Self {
        post("/v1/chats/\(chatId)/done", body, idempotent: false)
    }

    /// `POST /v1/stewards/{name}/digest`.
    public static func digest(steward: String, body: HoldBody) -> Self {
        post("/v1/stewards/\(steward)/digest", body, idempotent: false)
    }

    /// `POST /v1/decisions/{steward}/{decision}/undo`.
    public static func undoDecision(steward: String, decision: String, body: UndoDecisionBody) -> Self {
        post("/v1/decisions/\(steward)/\(decision)/undo", body, idempotent: false)
    }

    /// `POST /v1/chats/{chat_id}/messages`, journalled under its `message_id`.
    public static func postMessage(chatId: String, body: MessageBody) -> Self {
        post("/v1/chats/\(chatId)/messages", body, idempotent: true, journal: (body.messageId, .message))
    }

    /// `POST /v1/chats/{chat_id}/messages/{message_id}/resend`, journalled under its `resend_id`, which becomes the new
    /// turn's message id (CC-20).
    public static func resend(chatId: String, messageId: String, body: ResendBody) -> Self {
        post("/v1/chats/\(chatId)/messages/\(messageId)/resend", body, idempotent: true, journal: (body.resendId, .resend))
    }
}

extension Endpoint where Response == HoldCancelled {
    /// `DELETE /v1/holds/{hold_id}`.
    public static func cancelHold(id: String) -> Self {
        Self(method: "DELETE", path: "/v1/holds/\(id)", query: [], body: nil, signWith: .sig, idempotent: true, journal: nil)
    }
}

// MARK: Chats (C3.2 to C3.4)

extension Endpoint where Response == ChatOpened {
    /// `POST /v1/items/{item_id}/chat` via `conductor` or `discussion`, which is not held.
    public static func chatFromItem(itemId: String) -> Self {
        post("/v1/items/\(itemId)/chat", EmptyBody(), idempotent: true)
    }

    /// `POST /v1/chats`, for an agent-deck session.
    public static func openChat(session: String) -> Self {
        post("/v1/chats", OpenChatBody(session: session), idempotent: true)
    }
}

extension Endpoint where Response == MessagesPage {
    /// `GET /v1/chats/{chat_id}/messages` (CC-21), with `before` and `limit` only when given.
    public static func messages(chatId: String, before: Int? = nil, limit: Int? = nil) -> Self {
        var query: [QueryItem] = []
        if let before { query.append(QueryItem("before", String(before))) }
        if let limit { query.append(QueryItem("limit", String(limit))) }
        return get("/v1/chats/\(chatId)/messages", query)
    }
}

// MARK: The side views (C3.2)

extension Endpoint where Response == RouterResponse {
    /// `GET /v1/router`.
    public static func router() -> Self {
        get("/v1/router")
    }
}

extension Endpoint where Response == BuildsResponse {
    /// `GET /v1/builds`.
    public static func builds() -> Self {
        get("/v1/builds")
    }
}

extension Endpoint where Response == FleetResponse {
    /// `GET /v1/fleet` (CC-22).
    public static func fleet() -> Self {
        get("/v1/fleet")
    }
}

extension Endpoint where Response == SessionsRead {
    /// `GET /v1/sessions?ids=`, the on-screen read, the ids joined by commas; the caller sends at most 50 (CC-53). hera may
    /// hold it 5 s, so its first attempt waits 8 s on the LAN.
    public static func sessions(ids: [String]) -> Self {
        get("/v1/sessions", [QueryItem("ids", ids.joined(separator: ","))], firstLANWait: heldReadLANWait)
    }
}

extension Endpoint where Response == SessionDetail {
    /// `GET /v1/sessions/{session_id}`, a session's detail (CC-54). hera may hold it 5 s, so its first attempt waits 8 s on
    /// the LAN.
    public static func session(id: String) -> Self {
        get("/v1/sessions/\(id)", firstLANWait: heldReadLANWait)
    }
}

extension Endpoint where Response == StewardDetail {
    /// `GET /v1/stewards/{name}`, a steward's detail (CC-55), with `digest=1` only when DIGEST.md's text is asked for.
    public static func steward(name: String, digest: Bool = false) -> Self {
        get("/v1/stewards/\(name)", digest ? [QueryItem("digest", "1")] : [])
    }
}

extension Endpoint where Response == PaneResponse {
    /// `GET /v1/sessions/{session_id}/pane`.
    public static func pane(sessionId: String) -> Self {
        get("/v1/sessions/\(sessionId)/pane")
    }
}

// MARK: Approvals and refresh (C3.5)

extension Endpoint where Response == ApprovedResponse {
    /// `POST /v1/router/approve`.
    public static func approveRouter(commit: String) -> Self {
        post("/v1/router/approve", CommitBody(commit: commit), idempotent: false)
    }

    /// `POST /v1/builds/approve`.
    public static func approveBuild(commit: String) -> Self {
        post("/v1/builds/approve", CommitBody(commit: commit), idempotent: false)
    }
}

extension Endpoint where Response == RefreshAccepted {
    /// `POST /v1/refresh`.
    public static func refresh(_ body: RefreshBody) -> Self {
        post("/v1/refresh", body, idempotent: false)
    }
}

// MARK: Pairing and the roster (C3.6, C6)

extension Endpoint where Response == PairAccepted {
    /// `POST /v1/pair`, signed under `pair:` and the `sig` key's point, or under `<device>.sig` when `body.rekey` is set.
    public static func pair(_ body: PairBody) -> Self {
        post("/v1/pair", body, signWith: body.rekey == nil ? .pairing : .rekey, idempotent: false)
    }
}

extension Endpoint where Response == DeviceResponse {
    /// `POST /v1/devices/{device_id}/approve`, signed with `roster`.
    public static func approveDevice(id: String) -> Self {
        post("/v1/devices/\(id)/approve", EmptyBody(), signWith: .roster, idempotent: false)
    }

    /// `POST /v1/devices/{device_id}/revoke`, signed with `roster`.
    public static func revokeDevice(id: String) -> Self {
        post("/v1/devices/\(id)/revoke", RevokeBody(), signWith: .roster, idempotent: false)
    }
}

extension Endpoint where Response == BreakerResponse {
    /// `POST /v1/breaker/reset`, signed with `roster`.
    public static func resetBreaker() -> Self {
        post("/v1/breaker/reset", EmptyBody(), signWith: .roster, idempotent: false)
    }
}
