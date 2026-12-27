# The agent inbox for iPhone and iPad: design

*Note, 2026-12-12. The native app is archived (John's J20): its code and what only it used stand at the tag `native-final`, on the branch `archive/native`, and the app is the web client. Sections 3.3, 11, 13.1, 13.3 and 14.3 to 14.6 of this design are superseded by the web app's design, `2026-11-16-agent-inbox-web-app-design.md`, and the rest stands. Of the files it cites under `notes/`, this repository held two, `decisions.md` and `john-answers-2026-11-07.md`, in `docs/superpowers/research/`; they are read at that tag, as the plans of `docs/superpowers/plans/` that are finished are.*

*The synthesis of drafts d1 (speed first), d2 (backend first) and d3 (fit and increment) under judgements J1 and J2, revised under three adversarial reviews (security, platform, John's experience), written 2026-11-07 for John and for the builder. It was written read-only against the system. John's conductor repository was read at 57d039d (2026-11-07 09:45 PST), the commit the judges and reviewers read, and agent-mail at c10e9b3.*

*Revision, 2026-11-07 afternoon: this version applies John's twelve answers of that day (`notes/john-answers-2026-11-07.md`) and the calls the coordinator listed with them, the builder check's six questions (`notes/builder-check.md`) and the completeness critic's nineteen findings (`notes/completeness-critic.md`). The conductor repository's head was still 57d039d, and the lines cited for the revision were re-read there.*

*Revision 3, 2026-11-07 late afternoon: this version applies John's answers 13 and 14 of that day. The app is built under his free personal team, with no paid membership (answer 13), and the Home Assistant companion app carries its notifications and their answers (answer 14). It draws on research notes r4, on what a free team allows and how hera keeps the app installed, and r5, on the notification carriers. Notifications (§9) and distribution (§14) are rewritten, and the goals, the constraints, the keys, privacy, the threat model, the build order and §17 follow.*

**Marks.**
- **John**: his own words, quoted from `notes/decisions.md` and `notes/john-answers-2026-11-07.md`, or the option he chose. "The playback" is the coordinator's summary of the design, which John approved with "This is wonderful, let's start with this design." "Answer n" is item n of his answers of 2026-11-07, and §17 lists them.
- **My call**: the coordinator's call. Some were put to John on 2026-11-06 and are recorded in decisions.md; he had asked for them ("come up with suggestions for me on all of those design points") and did not object. The others settle points that the drafts and judges left open, or that decisions.md lists as "not yet asked of John". Where an answer of John's overrides one, the text says so.
- **The drafter's call**: a design choice carried in from a draft or a review, or made in this synthesis or its revision.
- A sentence with none of these marks states a fact and cites its source.

**Sources.** d1, d2, d3, J1, J2, u1 to u3 and r1 to r5 are the files in `notes/`; "u2 F10" is finding F10 of u2. SEC-n, P-Fn and UX-n are the findings of `review-security.md`, `review-platform.md` and `review-ux.md`; "builder check n" and "completeness critic n" are the numbered items of `builder-check.md` and `completeness-critic.md`. Conductor paths (`bridge.py`, `director/…`) are in John's conductor repository, `~/.local/share/agent-deck/conductor`. Line numbers are those of 57d039d, and the director commits to these files often: nine times on the morning of 2026-11-07 (§12.1).

## 1. Intent and the why

John's flow today: "I open Discord -- which opens right up to my #agent-deck channel most of the time -- and then I have to scroll back to the first message from the latest stream of X new messages, and then read through them, one by one, answering as I go, but having to pay careful attention so I don't miss anything. Since each question can use multiple Discord messages (due to sending limits), I have to be careful to make sure I know where each message begins and ends."

The tax, measured on hera:
- The scanner posted 76 to 213 pages a day in the week to 2026-11-06. A card averages 2.4 Discord messages and runs to as many as 7 (u2 F10).
- From card to tap, John's median is 257 s and his p90 3,195 s (u2 F10).
- Reading is the cost. The median question is 95 words with 232 words of context behind it, about 85 s of reading, against 0.1 to 0.5 s for a tap (r2 F1.2, F3).
- About two thirds of cards end "resolved elsewhere" (u2 F10; 284 of 447 in r2 F1.3), so the channel fills with stale questions.
- 73 of the latest 180 question pages carry no question id (J2, counted at 10:13 PST). At 09:38, d3 counted 70 of them as plain pages that no surface can answer.

What he needs: "I usually only need to read the content of the message before I'm ready to answer." What may interrupt him: "Anything that states that it's time-sensitive or is blocking other work. Otherwise, I can wait until I look." What would make him wince: "If it's ugly, awkward to use, requires too many taps or clicks. I want it to be very streamlined: a perfect tool for consuming streams of feedback requests from many sessions, many times a day, that allows me to really gain mastery over the flow of information among my agent teams." What it buys him: "It would simply help me accelerate things and give me confidence that I'm not missing anything."

**Success** (the drafter's call, from those words):
1. One item is one row and one screen. There are no message boundaries to find.
2. Once John is in the stream, a question costs one tap, and the next item appears by itself.
3. A shaped poll, its brief context read, takes a median of under 30 s, measured on the device; one the ask alone settles, under 12 s. r2's model puts a shaped poll with a context of about 60 words at about 27 s, and today's, read whole, at about 86 s (UX-5; §6.12).
4. Nothing leaves the unread stream without a recorded reason, and the stream always says how fresh it is.
5. Every page that the scanner makes reaches the app (d3; the daily comparison with Discord is retired, CC-271).
6. Only blocking or time-sensitive items ring his phone.
7. Within weeks, John stops answering questions in Discord.

## 2. Goals, non-goals, anti-goals

**Goals**
- G1. One stream for everything that needs or informs John, each row showing its kind before it is opened (John), who asked, the host and the age (the playback; §5).
- G2. Each item reads "like an e-mail: I see all the context and then at the bottom the buttons to press; same for boolean questions" (John). The question and its answers stay in view while the context scrolls (John, mockup B; §6).
- G3. Speed. The app is to be "designed to maximize the speed with which I can process and respond to these inputs, since there will be potentially hundreds of them a day, coming to me in a constant stream" (John). One tap per question, and the next unread item opens by itself (the playback).
- G4. "Nothing you did not handle can hide" (the playback). An item leaves the unread stream only for a reason the app knows, and the read history keeps the reason.
- G5. Interruptions only for blocking or time-sensitive items (John), carried by the Home Assistant companion app (answer 14; §9). A notification is answerable in place for yes/no and polls, and it is withdrawn when the item is answered anywhere (the playback). Where the design falls short of that, §17 says so: a poll shows at most three options in place, and withdrawal is best effort.
- G6. Long-form questions open a chat, which John marks "done for now" himself (John; §7).
- G7. A dashboard of conductors, stewards, topics and sessions (John; §10).
- G8. Every answer goes through the fleet's existing fail-closed paths, and the app never shows more certainty than they give (the drafter's call).
- G9. Value within days, and each later slice stands on its own (the drafter's call, d3).
- G10. A native Swift and SwiftUI app, one codebase for iPhone, iPad and the Mac, the Mac's a Mac Catalyst build of the same target (§11), built under John's free personal team (answer 13). It is native for the stream, the item screen, the chats, the dashboard and the device keys in the Secure Enclave. Its own notifications are no longer the reason: a free team has no push, so the Lock Screen and the Watch answer through Home Assistant's companion app, whose Open button reaches the app by its URL scheme (answer 14, which overrides that part of my call; r3 Summary, F44; r4 F4).

**Non-goals** (the drafter's call, except where marked)
- A terminal on the phone. The pane view is read-only.
- A mail client. The app holds no agent-mail name, reads no message and sends no mail.
- Approving agent-cat manager runs. That needs a `control` credential on the phone, which crosses recorded decisions (u3, "What the app may change" 1).
- Standing rules ("and remember this answer") in the app (my call; §16.6).
- Stopping, restarting or pausing sessions from the phone (my call; §10.6).
- Batch answers, a watchOS app, Live Activities and widgets (§16.6).
- Other users, Android, the App Store, and any hosted service of the app's own. Home Assistant's relay is the carrier John chose (answer 14).
- Summaries written by a model. John reads what the agent wrote, laid out well.

**Anti-goals.** Each breaks a recorded rule where a source is given; the rest are the drafter's call.
- Mail sent as John, or mail that carries an answer or an approval (u1 F4; agent-mail README:48-50).
- A second reader of any mailbox name, or running `agent-mail pending NAME`, `steward-signals signals` or `probe`, each of which writes (u1 F5, F9).
- One session's text typed into another ("copy, not custody", u3 Implications 2).
- A second detector beside the director's scanner, or a second deliverer of discussion turns (§7.4).
- A raw "send keys" call, or any answer that bypasses the router's checks or the steward's grammar (u2 F6; r3 Implications).
- An answer John did not give: no timers, no defaults applied by the app, no retry of input whose outcome was uncertain (u2 F6).
- An always-allow permission choice (`director/POLICY.md:46-61`).
- A summary standing in for a risky command (r2 Implications).
- Item text passing through Apple, Discord or any other third party (my call), except an interrupting notification's text through Home Assistant's relay while John is away, which he accepted with answer 14 (§13.6).
- A gateway reachable from the internet (John, answer 2; §13.1).
- Hiding an item by inference: no "seen when scrolled past", no model that sends items away.
- Streaks, scores, confetti, or a cheerful empty state.

## 3. Constraints

### 3.1 The system as it runs today

The research notes describe the conductor repository at e767567 (2026-11-05). It has moved nine commits since, and HEAD is 57d039d. Six facts from that commit shape this design.

1. **Long-form discussions are live** (b002ad9, 05:33 PST; `director/direct_threads.py`, `thread_transcript.py`, `docs/DIRECT-THREADS.md`). An explanatory prose question opens a Discord thread bound to its source session's exact identity. John's reply there is saved as a turn in `direct-threads.sqlite3`. The bridge's worker runs every 5 s. Once the session is not `running` and its composer is empty, the worker sends the turn with `agent-deck session send --json --no-wait --require-input-prompt --no-tag --message-file -` and reads the session's answer to that exact prompt from its transcript. Remote sessions go through `agent-deck remote <remote> …` (`source_cli`). The task behind this document reached the coordinator by that path.
2. **The worker's claim is unconditional.** `_advance` moves a turn to `submitting` through `UPDATE turns SET … WHERE event=?`, with no condition on the turn's state (`direct_threads.py:296-299, 363`). Two processes running `tick()` over one store can send one turn twice (J1 fact 2; J2). Beside that send, the code rejects agent-deck's queue: "No deferred CLI queue: it cannot enforce this saved native identity" (`:365`). The worker waits while `session show` reads `running`. It drops a turn 1,800 s after the turn was saved, a check it makes before it looks at the session, so a turn queued behind another, or sent to a session that works longer, is lost (`:340-353`, the drop recorded as held at `:328-330`). A steward idle with its doorbell can read `running` (u1 Implications).
3. **The standing Yes is narrow** (9e3de05, 08:42; `director/POLICY.md:46-61`). The scanner answers Yes only on "complete native `Bash command` permission dialogs with exactly `1. Yes` and `2. No`". It binds the command to a fresh fingerprint and records a receipt attributed to the policy, `reply = policy:claude-command-approval:<id>` (`discord_qna.py:701`). The policy goes on: "Ordinary questions, questionnaires, clipped commands, remapped controls, unknown surfaces, and dialogs offering persistent permissions retain normal notification or local-interaction handling. Never choose an always-allow permission." A second standing instruction answers Pi idle-checks with one Enter (c835484).
4. **What reaches John.** Each delivery receipt in `state.json` → `attention_delivery` holds the page's location, kind, text and ids, with its Discord receipt (`monitor_sessions.py:1421`). Of the latest 200 pages, 180 were questions, and 73 of those carry no question id (J2 at 10:13 PST; d3 counted 70 at 09:38). Both steward questions so far, `nix-1` and `ares-1`, closed on their defaults (d3 §3.1).
5. **Expiry and state are fragile.** A missing card expires only after a pass with no errors on any host (`discord_qna.py:610`), so clio held 11 cards pending for 3.7 to 7.9 hours (u2 F10). The scanner rewrites `state.json` in place (`monitor_sessions.py:629, 1898`), so a reader can catch half a file.
6. **John's word overtook decisions 9 and 10.** On day three he told the director to "deliver that functionality now". The stewards' handoff records that decisions 9 and 10 of the night before (delivery in reviewable steps, and Codex input through agent-deck) "were overtaken by that word", and that review became post-hoc (agent-mail c10e9b3, `docs/superpowers/handoff-stewards.md:20`). The same record lists three findings still open on the discussion code: the follow-up dedup opens a second thread for a Claude turn with a tool call; discussions opened before a reload are never reused after it; and the prose recogniser over-fires on indented or formatted lines. This design reuses that code and inherits all three (D1 to D3 in §12.3).

### 3.2 The fleet's rules

| Rule | What it means for the app | Source |
|---|---|---|
| Mail comes from sessions, never from John, and authorizes nothing. `john`, `johnw`, `jwiegley` and every `john-*` name are reserved | Answers travel only as input typed into the asking session's pane. The app sends no mail | u1 F1, F4; README:48-50 |
| Each name has one reader, and some reads write | The app holds no name and never runs `receive`, `read`, `watch`, `subscribe`, `pending NAME`, `steward-signals signals` or `probe` | u1 F5, F9 |
| Copy, not custody | The gateway types only John's own taps and text | u3 Implications 2 |
| No typed mail, and no daemon in agent-mail | An item's shape lives in the gateway, the conductor's stores and the stewards' own files | u3 Implications 4 |
| From the pane, only the steward's grammar is taken as John's answer: `<q-id> <letter>`, `<q-id> <letter> <condition>`, `<q-id> more`, `<q-id> drop`, `digest`, `rate`. His controls (`close`, `drop <name>`, `pause`, `D-<n> undo` and the rest) act at once. Other text is an instruction | Text in that grammar is an answer wherever it is typed, a chat included, so it goes only through the answer path; controls need a confirmation (§6.4; SEC-1) | steward/CLAUDE.md:40, 296-319 (u1 F3) |
| Steward files belong to the steward; John may edit BACKLOG.md, POLICY.md and TOPIC.md | The app reads STATUS, LEDGER, DECISIONS, DIGEST, TOPIC and steward-state.json, and writes none of them | u1 Implications |
| Decision 89 keeps the steward's pane line, with conductors decisions 4 and 29 | Steward questions stay pane lines paged by the scanner. A record (S1) is an addition | rollout decision 89 (u3 F23) |
| The relay label "pane or Discord, not distinguishable" is under "What not to change" | John gave his word on 2026-11-07 (answer 3): S3 widens the label to "pane, Discord or app, not distinguishable" before slice 1, and the app answers a steward's questions once that steward has read it (§12.3) | u3 F23; SND §4 |
| Paging is for questions only. John's view of a topic is files, the 07:30 summary and the digest on demand | Notices sit in the stream without a push, except the gateway's health notices and items whose asker states they are time-sensitive (John, answer 6; §8.4) | conductors decisions 4 and 10 (u3 F15) |
| The send log is read by "John, in a terminal, and the stewards' helper" | The app does not read it (my call: no mail data now; §17) | rollout decision 94 (u3 F24) |
| The router fails closed: it re-validates, claims before any key, never retries, and reports `awaiting_confirmation` and `unconfirmed` as they are | Every card answer goes through `discord_qna.answer`, and the app shows its outcomes unchanged | `discord_qna.py:677-773`; u2 F6 |
| Nothing types into an open menu: `session send` refuses with `menu_open` | Menus are answered by the router's keystrokes. Text goes only to a ready composer | u2 F6 |
| Never stop or restart a session unless John asks for that exact action | No lifecycle actions in the first version | `director/POLICY.md`, rule 5 |
| Standing authorizations are John's words in POLICY.md, and nothing chooses always-allow | The app makes no standing rule of its own and never offers always-allow | `director/POLICY.md:46-61` |
| John approves every push, switch and activation, "John alone, in the acting session's pane" | The gateway's nix-config unit and its activation wait for his word. An app answer, typed into the acting session's own pane, stands as that word: John decided on 2026-11-07 that his phone's unlock authenticates it (answer 1) | rollout decision 4; N11 (u3 F10); answer 1 |
| The director owns the bridge, the scanner and the Q&A and discussion code | A build session writes the changes the app needs, the director reviews them against its work in flight, and John gives his word before the reload (answer 5; §12.3) | u2 F1; c10e9b3 |
| agent-deck's `command` field can carry environment exports | The gateway drops it at the reader, so it is never stored, synced or shown | u2 F13; SEC-11 |
| Every agent on hera runs as johnw | Local secrets are guard rails, not boundaries. Only factors no johnw process can produce are gates: the keys in the Secure Enclave of John's devices, Face ID for the roster acts, hera's own factor for pairing, and, for answers from notifications, a secret and a host that are Home Assistant's, not hera's (§12.7) | r3 F5; SEC-7; r5 F11 |

### 3.3 The platform's limits

The app is built under John's free personal team (answer 13), and the Home Assistant companion app carries its notifications (answer 14). These limits follow.

| Limit | Consequence | Source |
|---|---|---|
| A free personal team has App Groups, Background Modes, Keychain Sharing and Data Protection among the capabilities this app could use, and none of the paid ones: no push, no Time Sensitive or communication notifications, no device attestation, no universal links, no iCloud, no Siri and no network extensions. Xcode refuses a profile for a target that asks for them | The app has no push of its own, and interruptions come through Home Assistant's companion app (answer 14; §9). Enrolment rests on pairing alone (§13.3). Links into the app use the custom scheme `agentinbox` | r4 F3, F4; answer 13 |
| Its profiles expire 7 days after issue, and the app then stops launching. It registers 3 devices and 10 App IDs, each for 7 days, and installs 3 of its apps per device. An in-place reinstall with the same bundle ID and team keeps the container and the keychain | hera re-signs and reinstalls the app weekly over the home Wi-Fi (§14.3). The app is one target, with no extensions and no watchOS app, and its bundle ID is chosen once. Discord stays the fallback while a build has lapsed (§16.5) | r4 F1, F2, F10 to F16 |
| Nothing can wake a free-team app when a question arrives. Background App Refresh runs when iOS chooses, for at most 30 s, and a force quit stops even that | The app syncs when it opens and posts no notifications of its own. Home Assistant interrupts and takes the answers in place | r4 F8; r5 F10 |
| Home Assistant's notifications carry buttons set per send: background or `authenticationRequired`, `destructive`, or text input. Apple advises at most four. A double tap on the Watch fires the first nondestructive one, and buttons on the Watch need Home Assistant's Watch app | The order of §9.3: the recommendation first on routine items, Later first on risky and protected ones, and Open last | r5 F2, F5 |
| Home Assistant offers the passive, active, time-sensitive and critical levels under its own capabilities. Time Sensitive is for what happens "now or within an hour", and iOS keeps asking whether to allow it | Time-sensitive only for what its asker states and for the gateway's health notices (John, answer 6). Blocking items stay active, so a Focus holds them. No critical alerts | r2 F4.1; r5 F5 |
| At home, Local Push over Home Assistant's WebSocket; away, its relay through Google's FCM and Apple, at most 500 a day per device. A clear may be ignored unless the companion app ran recently | §9.2's daily count, §9.7's best-effort withdrawal, and §13.6's statement of who sees what | r5 F5 |
| Apple's push service keeps one notification per app for an offline phone, so any carrier can lose one | Notifications are hints. The app syncs on every open and never assumes that one arrived | r5 F2 |
| Liquid Glass gives lists larger rows. Body text grows from 17 pt to 53 pt at AX5. Controls are 44 pt | Plain rows with tightened insets, and a pinned panel that stacks at large sizes | r2 F9, F10 |
| The Simulator has no Secure Enclave | The builder develops in the Simulator against a development gateway, and device builds reach John's iPhone through hera's installs (my call; answer 13) | builder check 4; r4 Implications 4 |
| Installs from Xcode need Developer Mode on the device, a pairing with the Mac on the same Wi-Fi, a new pairing after each OS update, and Apple's PPQ service at first launch | Developer Mode stays on for good on the iPhone and the iPad (§13.12). Refreshes run at home, and a PPQ outage can strand a fresh build (§14.3) | r4 F13, F14, F16 |
| iOS runs one VPN at a time. On Wi-Fi, a connection to a LAN address needs the Local Network permission, and a background action is denied without a prompt while it is undetermined; traffic through a VPN needs none. The app cannot read the Wi-Fi's name | The app asks for the permission at pairing, in the foreground, and knows it is home when hera's LAN address answers. Away from home it reaches hera through John's WireGuard tunnel, and while another VPN runs, hera is out of reach (§9.5) | r3 F8, F14; r4 F4, F5 |

### 3.4 Privacy

- Item text, context, pane text and answers stay on hera and on John's devices, with one exception. While John is away, Home Assistant's push service, Google's FCM and Apple read each interrupting notification's title, body and button labels. Home Assistant says it stores none of it, and the text is not encrypted on FCM. At home, Local Push keeps it on the LAN (John, answer 14; r5 F5; §13.6).
- Today every question's full text passes through Discord's servers. The app removes that third party once Discord stops posting. It also opens flows Discord never carried: live panes, whole contexts, every session's last response, and chats with any session (§13.13; SEC-13).
- Any text the gateway reads can hold credentials. One sanitizer at ingestion masks them in every field it stores, serves or sends to Home Assistant, and neither the audit nor any log holds item text (§13.7; SEC-11).
- Send-log subjects sit on all ten hosts for 7 days and span the Positron and personal data domains (u1 F7). The app adds no copy of them (my call: no mail data now; §17).
- Positron sessions' text reaches John's devices only while it is shown: it is fetched over his own network when he opens an item and never cached, and their notifications say only "Positron item", so no carrier sees it (John, answer 11; §13.13).

## 4. The item model and the question contract

### 4.1 Four kinds

The kinds are John's (decision 2 and the playback). The rules that assign them are the drafter's call.
- **Poll** (`POLL`): a choice among two or more real options. A menu's own escapes, Claude's "Type something." and "Chat about this" and Pi's "Continue chatting", are not options; they become Reply and Chat (r2 Implications). A steward question is a poll with letters.
- **Yes/no** (`YES/NO`): exactly two real options, one affirming and one refusing, shown with their native labels (Yes and No, Submit answers and Cancel, Confirm and Cancel). A permission dialog left to John is a yes/no of its one-time Yes and its No.
- **Chat** (`CHAT`): a conversation with one session (§7). It begins with a question that has no options, with an item John turned into a chat, or with a chat John opened. A prose question is its session's chat, so its label always says what it is (UX-1), and the chat takes John's text by the gateway's direct route (§7.4 step 6): the session sits at its prompt, so his message is his answer.
- **Notice** (`NOTICE`): something that informs and asks nothing (§8).

### 4.2 What an item carries

| Field | Meaning | Source |
|---|---|---|
| `id` | Stable, namespaced by source (§4.9) | gateway |
| `seq`, `rev` | The sync cursor of the item's last change, and its revision | gateway |
| `kind` | poll, yesno, chat or notice | derived (§4.3) or declared |
| `source` | menu, review, goal-draft, prose-yesno, permission, steward, discussion, declared, page or pipeline (d2) | gateway |
| `asker` | Session id and title, tool, host, group, and the conductor, steward and topic where there is one. The group decides whether the item's text may be cached (§13.13) | agent-deck's catalog |
| `since` | When the item last began waiting on John: detection for a question, the agent's latest message for a chat. The sort key | source |
| `ask` | The question, verbatim. It is pinned on screen | source |
| `context` | Everything else the asker wrote, in Markdown, whole | transcript, else pane |
| `options[]` | Key (1 to 4, or A to D), label, a one-line detail, and `recommended` | parsed, escapes removed |
| `escapes` | Which of Reply, Chat, More and Drop work for this form, and how (§6.4) | per source |
| `blocking` | Whether work waits, and how that was known: a modal, a steward row, a declaration | §4.5 |
| `time_sensitive` | Whether its asker stated that it is time-sensitive, or it is a health notice | declared, or the gateway (§4.5) |
| `deadline`, `default` | What the asker will do alone, and when | ledger row or declaration |
| `risk` | routine, risky or protected, with the rule that set it, and as a mark any action word found only in the context. The gateway decides, and fails closed | §4.6 |
| `command` | For a permission dialog, the command and its warning, verbatim | pane, bound by the fingerprint |
| `fingerprint` | The router's form fingerprint, or the discussion's binding | router or discussion store |
| `display_digest` | sha256 of what the app shows and what the answer will touch (§4.9) | gateway |
| `native` | Ids from the asker's world: router id, Claude `tool_use_id`, steward q-id, discussion id, request id (d2) | source |
| `state`, `reason` | Lifecycle state, and why the item left the unread stream (§4.7) | gateway |
| `answer` | Who answered (an app device, Discord, the pane, a policy, a default), the choice or text, the times, and the outcome | gateway |
| `shape` | derived or declared | gateway |
| `tag` | The item's opaque name in its notifications, their buttons and its links: an HMAC of the id (§4.9) | gateway |
| `notified` | What the notifier sent Home Assistant for the item: the level, the buttons with their nonces' hashes, the times and the result (§9, §14.1) | gateway |

**What the notifier sends** for an interrupting item: the title (the kind, the asker and the host); the body (the ask, every option's key and label, the default line, and a risky or protected item's action whole); the level, the tag and the group; at most four buttons, each with its nonce; and the link `agentinbox://item/<tag>`. Never the context, the pane or a chat's body. A Positron item sends only "Positron item", its tag, Later and Open (§9.3, §13.13, §14.1).

### 4.3 Today's sources, mapped

The sources, their answer routes and their receipts are facts cited in §3.1. The kinds and the exit rules are the drafter's call, except rows 6 to 8, which are my call (they settle J1 gap 1).

| # | Source today | Kind and options | Blocking | Answered by | Leaves unread when |
|---|---|---|---|---|---|
| 1 | Claude AskUserQuestion menu (386 of about 440 cards, u2 F10) | Poll. The real options are all but the two escapes: 2 to 4 in 382 of 391 menus (r2 F1.2). The option whose label ends "(Recommended)" is marked, suffix stripped. The question, labels, descriptions and `tool_use_id` are read exactly from the transcript (`thread_transcript.py`, `question` operation; d2). Answerable only while the transcript's question and labels equal the router snapshot's, else "Labels differ: answer in the pane" (§4.9) | yes | the router's keystrokes after re-validation; receipt `recorded`, `awaiting_confirmation` or `unconfirmed` | any surface's answer is recorded, or withdrawal on evidence (§4.8) |
| 2 | Claude "Review your answers"; Pi "Ready to submit" | Yes/no: Submit answers, Cancel | yes | as row 1 | as row 1 |
| 3 | Pi questionnaire; Codex `request_user_input` | Poll, as parsed | yes | as row 1 | the fingerprint or runtime ids change |
| 4 | Pi goal draft | Yes/no: Confirm, Cancel, as §4.1 names them. "Continue chatting" becomes Chat | yes | as row 1 | the proposal changes |
| 5 | Prose yes/no above an empty composer (`parse_binary`; no card yet, u2 F10) | Yes/no, risky on the one-gesture paths (§4.6) | only if declared (§4.5) | the router types "Yes" or "No", checks the draft, presses Enter | as row 1 |
| 6 | Claude Bash permission dialog, complete, exactly `1. Yes` and `2. No` | None: the standing Yes answers it | — | the scanner's policy | never enters the stream; the history shows "Approved by your standing policy" |
| 7 | A permission dialog that offers a persistent permission | Risky yes/no: the one-time Yes and No, with the command verbatim. The always-allow option is never offered, and R8 refuses it in code. "No, and tell Claude what to do differently" becomes Chat, "No, then chat" (§6.9) | yes | the router's keystrokes to the one-time option (R8, §12.3); "Needs the pane" while the approved copy lacks R8 | as row 1 |
| 8 | A permission dialog that is clipped, remapped or of an unknown surface | Risky yes/no, showing what the pane shows, marked "command clipped" where it is | yes | none: "Needs the pane", with Pane one tap away | as row 1 |
| 9 | Explanatory prose question with a discussion binding (`direct_threads`) | Chat | only if declared | the discussion queue (§7.4) | John marks the chat Done for now, or its open question is answered outside the app (§7.3; UX-2) |
| 10 | Any other prose question, a plain page (70 of the latest 180 question pages at d3's count) | The session's chat, the question its newest agent message; it takes John's text. It leaves with Done for now, not Mark read, and joins no batch (UX-1); it leaves as "Answered in the pane" when a clean pass finds its question gone and no send of the gateway's is in flight (contracts CC-9). A question whose session neither the catalog nor the scanner names stays a notice that needs the pane | only if declared | the gateway's direct route (§7.4 step 6) | as row 9 |
| 11 | Steward question: a Questions row of the steward's LEDGER.md with rung `john`. The page of its line `Q <prefix>-<n>: <text>: A <x>, B <y>?` from that steward's own conductor session is the trigger and brings the detail; a `Q` line in any other pane is that pane's question (UX-7; SEC-5) | Poll with letters, in the line's own words. Context from the steward's last response, or the row's summary where no page was captured; `protected` and `default by` from the row; from S1, its record | when an Items row in state `blocked` or `waiting-john` names its q-id (§4.5) | once its steward has read S2 and S3 (§12.3), `<q-id> <letter>` by the conductor route (§7.4); receipt `applied <q-id> <letter> at <HH:MM>Z`, else its DECISIONS.md line. Until then: "Answer in the pane or on Discord" | a DECISIONS.md line names the q-id |
| 12 | Multi-question form | One item, `qna:<first tab's router id>`, with one step per tab and then the review, "1 of 3". Each step is keyed by its tab's router id and the `tool_use_id`, and only the step whose row is `pending` can be answered (P-F2) | yes | step by step | as row 1 |
| 13 | Multi-select menu, feedback editor, other forms the router cannot drive (DISCORD-QNA.md:51-54) | Poll marked "Needs the pane": shown, never hidden (u3, interface precedents) | yes | none | as row 1 |
| 14 | Stall, error, stale steward STATUS, a key the scanner withheld from a session (§8.1), the director's manual page | Notice | no | — | John reads it, or its condition clears |
| 15 | The watchdog; the gateway's health checks | Notice, time-sensitive | no | — | the condition clears |
| 16 | `applied <q-id> <letter> at <HH:MM>Z` | A receipt on the steward's item, not a row | | | |
| 17 | A conductor's reply to John | A message in that conductor's chat | | | |
| 18 | A declared question (R7, slice 3) | Beside a native menu, that menu's own card, which the declaration decorates and which stays one item; prose with options, a poll with letters, `ask:<uuid>`; prose with none, the session's chat (§4.4) | as declared; a menu blocks by itself | a menu by the router; a prose poll by the gateway's direct route, the chosen option's label typed at the session's prompt (§7.4 step 6); a chat by John's own words | as its kind; a prose poll also when its session's last response is no longer the one that asked, or John answers in the chat (contracts C8.12) |
| 19 | A session that has read `waiting` with `interactive-menu` for 3 minutes with no open item and no active viewer (§9.2), the 3 minutes counted from the later of the menu's first sighting and the close of the session's last item that asked a question, so that a form's next tab or a substate that lags an answer raises nothing, from the catalog watch every 10 s on hera and the 60 s listings of remote hosts (UX-3) | Poll marked `needs the pane`: "Menu open 4 min, not read by the scanner", its context the live pane. It answers nothing: the dashboard's own signal brought forward, not a second detector | yes | none: Pane | an item registers, or the substate changes |

Later sources, each on John's word: send-log subjects or a channel reader (§8.1); the front door's `Q wf-<n>` lines, which would arrive as steward-style questions whose option A is "approve in the TUI" (u3 F4); agent-deck's `conductor notify` outbox, which decision 89 holds back.

### 4.4 The question contract

Reading is the cost. Shaped, with a brief context, a poll takes about 27 s, and 7 to 12 s when the ask alone settles it; as posted today, read whole, about 86 s (r2 F3; UX-5). So the askers must declare each item's shape (my call). The contract is the drafter's call (r2 Implications; d2 §4.9). An asker that wants John's answer:
1. asks one decision per item;
2. writes the ask as one sentence of 25 words or fewer;
3. gives two to four real options, each labelled in six words or fewer with an optional one-line consequence, and no "Other";
4. marks the recommended option;
5. puts the background before the ask, in a short paragraph of about 60 words, which is mockup B's "brief description of the context";
6. says whether other work is blocked, and what, and whether the answer is time-sensitive;
7. gives a deadline and a safe default if it will act alone, and the default only holds, waits or skips (steward/CLAUDE.md:294);
8. says whether the answer is protected: whether it authorizes a push, publish, activation or switch, deletion, history rewrite, spending, scope change, or a touch on another session's files (steward/WORKER.md:29);
9. says when it needs John's own words, so that the item becomes a chat.

How each producer meets it:
- **Claude menus, with no change.** Points 1 to 5 are the tool's own fields. From slice 1 the gateway reads them exactly from the transcript (my call; J1 gap 7).
- **F1a, the shape in the fleet's instructions.** "Use your harness's question tool whenever the question has options. Keep the ask to 25 words or fewer, give at most four options of six words or fewer with the recommended one marked, and put the background above the question. Keep that background to a short paragraph of about 60 words; put anything longer in a file you name." It is text only and ships through nix's queue at the end of slice 1, on the word John gave on 2026-11-07 (answer 9).
- **R7, the declaration command, and F1b, the sentence that names it** (slice 3). A session runs it just before it asks, for example `inbox-declare --ask "Push the ingest fix to origin/main now?" --option "A|Push now|CI starts" --option "B|Hold|nothing changes" --recommended A --blocking --deadline 2h --default B --protected`. It takes the caller's identity from its process ancestry: the caller must descend from a pane's `#{pane_pid}` as tmux reports it, and the session is the one the catalog holds for that pane, never a name or a variable the caller sets (SEC-4). It writes the declaration to a file in a spool on its own host. The gateway reads hera's spool; a remote host's is the scanner's to read over ssh in its pass (P-F19), which is not built yet (§16.6), so a remote session's declaration waits unread. `--protected` and `--risky` can raise an item's risk, never lower it (§4.6), and `--time-sensitive` states that the item is time-sensitive (§4.5). The gateway accepts a declaration only when its ask appears word for word in that session's next completed response, the binding `direct_threads.register` already uses (d2). The command is a small script of the app's own repository, `tools/inbox-declare`, and not the director's (the coordinator's ruling of 2026-11-13, a departure from §12.3's owner, for John to confirm): hera's sessions then need no change of the director's, and its packaging onto the hosts is nix-config's, on John's word. Three more rulings of that day shape it (contracts C8.12).
  - **Beside a native menu, the declaration decorates the menu's card.** A menu has no completed response until it is answered, so the declaration is matched against the pending question's text, and adds what it declares to that card, the recommendation, the deadline and its default, time-sensitivity and risk, which only rises. It makes no second item.
  - **A declared poll on a prose question is its own item**, and is answered by the gateway's direct route (§7.4 step 6): the chosen option's label is typed at the session's prompt, under the checks of a chat message, and only while the response that asked is still the session's last. It is pinned in its session's chat as a menu is (§7.1). A declaration with no options says that the asker needs John's own words, and makes the session's chat the declared question.
  - **The guards.** A declaration is validated field by field, and a malformed one changes nothing. Any process of John's account on hera can write one, as it can type into any pane (§13.12), so the ask word for word in the session's own next response is what binds it, and at most one open item of a session is time-sensitive by declaration: a second is taken without it. Nothing a declaration says is logged beyond its id and the names of its fields.
- **F1b's text.** "When you ask John in prose, or your question blocks other work, is time-sensitive, has a deadline after which you will act alone, or authorizes a protected action, run `inbox-declare` just before you ask: give it the ask word for word as you are about to write it, then end your reply with that question. `inbox-declare --help` lists its flags. If the command is missing or fails, ask all the same." It and F1a's text are kept as a file of the app's repository, for John to hand to nix-config (contracts C8.12).
- **Stewards.** The line carries points 1 to 3. The ledger row's own columns carry protection and the default's deadline; the options and what a question blocks are free text there, "not a contract" (u1 F8; P-F11). S1 adds a record with the recommendation, the consequences, what is blocked and whether the question is time-sensitive (§12.3; approved, my call). The gateway validates a record field by field, and a missing or malformed one leaves the item as it is made without it; protection only rises by it; the steward clears its records when a new topic begins, and the gateway passes over one opened before the topic did (the coordinator's rulings of 2026-11-13; contracts C8.11).

The gateway never truncates or rewrites what an asker wrote. It records the length of each ask, and the dashboard lists the sessions whose asks run longest (d2).

### 4.5 Blocking and time-sensitive

John: "Anything that states that it's time-sensitive or is blocking other work."

**Blocking** (the drafter's call, except where marked):
- A native modal is blocking: a menu, a review screen, a goal draft or a permission dialog. While one is open, the session can do nothing else.
- A steward question is blocking when an Items row of its ledger in state `blocked` or `waiting-john` names its q-id, or, from S1, when its record names items it blocks. Otherwise it is not (P-F11).
- A declared item is blocking when its asker says so.
- A prose question at an idle prompt, a prose yes/no card included, is not blocking unless its asker declares it: John chose "Only when the asker declares it" (answer 4), confirming my interim. It sits in the rest of the stream and never rings. From slice 1 the gateway still measures how long sessions sit idle at such questions, and how many turn out to be real questions, steward lines or scanner noise (John's "Not a question" reports, §6.10). Two weeks of these figures go to John before notifications ship (§16.2).
- A notice is never blocking.

**Time-sensitive** (John, answer 6: "Only when stated, plus the health notices"). An item is time-sensitive only when its asker states it, by a declaration (R7's `--time-sensitive`) or a steward's record (S1's `time_sensitive`). At most one open item of a session is time-sensitive by declaration, so that no process can break through a Focus more than once for one session at a time (the coordinator's ruling, 2026-11-13). The gateway's health notices, which say the stream itself may be incomplete, are time-sensitive too (§8.1). Nothing else is. A deadline, however near, never makes an item time-sensitive and never breaks through a Focus: it shows as an orange mark with its time (§5.2). This overrides the earlier draft's rule, which made any item time-sensitive in its last hour by a gateway timer. Being time-sensitive sets the interruption level and the `time-sensitive` mark. It does not move an item between runs: the stream keeps John's two runs exactly (§5.1). Until R7 and S1 land in slice 3, only the health notices are time-sensitive.

### 4.6 Deadline, default and risk

- **What happens if John does nothing** is printed under every question: "Default by 17:00Z: hold" for a steward question, its row's `default by` cell as written, since a default only holds, waits or skips and applies at the steward's first tick after its deadline (steward/CLAUDE.md:98, 294; P-F11); "No deadline. The session waits." for a menu, which is how interactive Claude behaves (r1 F1). The app never applies a default. The question's owner applies its own, and the app reports it.
- **Risk is the gateway's to decide, and it fails closed** (the drafter's call, SEC-4, after r1's warning about rubber stamps). A declaration (R7, S1, a ledger row) can raise an item's risk, never lower it. The gateway records the rule that fired, so the vocabulary is tuned on evidence by John or the builder, never by an asker.
  - **Protected**, narrowed on 2026-11-07 to explicit signals and the words of the answer itself (builder check 1; completeness critic 1): a steward row marked protected, or one whose protection cannot be parsed; anything declared protected; and an ask, an option's label or description, or a permission dialog's command that names in the present tense an action on steward/WORKER.md:29's list (push, publish, activate or switch, delete, rewrite history, spend, change scope, touch another session's files), in those words or in a command vocabulary (`git push`, `force-push`, `--force-with-lease`, `--force`, `reset --hard`, `rm -rf`, `darwin-rebuild`, `nixos-rebuild` or `home-manager switch`, `launchctl`, `gh release`, publish, deploy, merge, delete, drop, rotate, pay). An action word that a hyphen joins to the word before it still names its action (`force-push`, `squash-merge`, `re-deploy`), and one that a hyphen joins to the word after it does not (`pay-per-view`). A past form ("I pushed the fix") does not make an item protected, and neither does a word found only in the context. A context match shows as a mark in the item's header, such as `Context mentions push`.
  - **Risky**: a permission dialog left to John; anything declared risky; and, on the one-gesture paths, every prose yes/no, which asks about an action no option names.
  - **How much this marks.** Measured over the router's store by `agent-inbox risk-report` (a command that went with the router's cards, CC-276), the narrowed rule protects 41% of the 466 cards the store held on 2026-11-07 and 40% of the latest 400 of them; on 2026-11-08 at 16:40 PST, 39% of 544 cards and 35% of the latest 400. The rule it replaces, which also read the last 15 lines of context, marked 230 of the latest 400 on 2026-11-07 (58%); with inflected forms, 249 of 466 (53%) and 278 of 400 (70%) (completeness critic 1; builder check 1).
  - A risky or protected item shows its command or action verbatim, both ends intact. Only routine items take a full swipe, a Watch double tap or a recommendation-first notification.
- **Risky and protected items are answered in the app**, under John's rule: "if I was able to answer, it means that I authenticated myself when I unlocked the phone" (answer 1). This overrides my interim, which kept protected items to the pane and Discord and refused chat text to a session that had one open. Neither kind needs Face ID. Both take the guard of §6.7: no full swipe and no Watch double tap, the action shown whole, and a deliberate tap on a labelled button. Reply and Chat work on them, and chat text reaches their sessions as John's own words.

### 4.7 Lifecycle

The states are the router's where it has them (u2 F6) and the drafter's call otherwise.

| State | In the unread stream? | How it arises | Reason in the history |
|---|---|---|---|
| open | yes | the source registers the item | — |
| held | no; an Undo strip shows | John answered, marked read or closed a chat in the app, inside the hold (§6.6). Each hold is persisted with its due time | returns to open if undone; after a gateway restart, back in the stream with "Not sent: gateway restarted" (UX-16) |
| sending | no | the gateway has called the owner | a receipt chip until the outcome. After a restart, the gateway first settles it from the owner's record: the router's row, DECISIONS.md or the discussion turn (UX-16) |
| answered | no | the router reports `recorded`, the steward `applied`, or a chat turn completes | "Answered A · 9 s", or "Answered (text)" |
| awaiting confirmation | no | the router's `awaiting_confirmation`; later passes settle it without keys | "Sent; the display has not caught up". Uncertain if not settled within 2 minutes |
| uncertain | yes, in its run at its own age, with a `Check` badge | the router's `unconfirmed`; a `submitting` row older than the router call's 90 s timeout (P-F3); a chat turn held after its send, when its input may have landed (§7.6); a steward answer with no D-n by the first of these: the steward's STATUS stamp passes the send, one tick passes, the default's deadline arrives (§12.4 B; UX-4) | "Uncertain: check the session". Never retried |
| refused | no if the question has gone; yes if it is still open | the router refused: changed, answered locally, session changed | "Changed or answered in the pane; nothing sent" |
| not applied | yes, with a `Not applied` badge | the question closed by its default or another answer before John's arrived, or a `by: steward default` line stamped after his send, which also raises a time-sensitive notice (UX-4) | "Default applied 17:00Z: hold; your B was not applied" |
| resolved elsewhere | no | answered in the pane (a chat's open question included, UX-2), superseded, gone, or the session ended | "Answered in the pane", "Superseded", "Question gone", "Session ended" |
| answered on Discord | no | the router's `reply` holds a Discord message id | "Answered on Discord" |
| defaulted | no | a DECISIONS.md line `by: steward default` | "Default applied: hold, 17:00Z" |
| policy | never enters | the scanner's standing Yes | "Approved by your standing policy" |
| marked read | no | John, or his "Not a question" report | "Marked read", or "Noise" |
| done for now | no, until the agent writes again | John closes a chat. With a turn of his unfinished, the chat is parked until that turn's reply, which brings it back once (UX-9) | "Done for now 16:05" |
| cleared | no | a notice's condition cleared | "Progress resumed 14:40" |

- **Uncertain answers** stay in their own run at their own age, with a `Check` badge, and the freshness line reads "1 to check" until John looks (the drafter's call: John's two runs are kept, with no third tier).
- **A question John marks read**, blocking or not, leaves the stream with "the session keeps waiting". It stays answerable from the history, the dashboard still shows a blocking one's session as "Needs you", and it returns to the unread stream once, 30 minutes later, if it is still open (John's J241 of 2026-12-17; until then 4 hours, the stewards' own re-page rhythm: my call; J1 gap 6; UX-1). A steward's re-page, or the item's last hour before its deadline, brings it back sooner, without a push (d3).
- **Policy answers** stay in the history, so every automatic answer can be audited (d3).

### 4.8 Withdrawal

John: "if a question ends up getting answered (for example, outside of the app by talking to the session by some other means), then I just want that item to be marked read or dropped from the inbox." An item leaves only on positive evidence, never because a check failed, and always with a named reason (d2 §4.7). The engine is the drafter's call (d2 §12.8, d3 §4.6):

| Evidence | Reason | From |
|---|---|---|
| The router's status leaves `pending` (its store polled every 5 s, read-only) | answered here, on Discord, by policy; resolved elsewhere | slice 1 |
| The scanner's latest pass read the item's host cleanly and shows no question at its location | "Question gone" | slice 1 in the gateway's own view; R4 makes the router agree |
| A newer question registered at the same location | "Superseded". One registered there within 10 minutes with the same ask and options keeps the first item's `since` and place, marked "re-read 14:22" (UX-15) | slice 1 |
| A DECISIONS.md line names a steward q-id, or its ledger row is gone | answered, default applied, dropped | slice 1 |
| A discussion's source changed, or the session shows a new human request that the gateway did not send | "Resolved in the session"; for a chat, "Answered in the pane" (§7.3) | slice 1 |
| The catalog watch, every 10 s on hera at all times and with each remote host's 60 s listing (§10.7; P-F13), sees the session leave `interactive-menu`, stop or end, and calls the router's `recheck(qid)` (R4), which re-reads the live form and presses no key. The substate is the trigger and the fingerprint the verdict | "Answered in the pane", "Session ended" | with R4, which is not built yet (§16.6) |
| A transcript watch finds that the item's `tool_use_id` is no longer among the calls its session's transcript shows pending: the catalog watch's sight of the session leaving `interactive-menu` is the trigger, and the reader's own read the verdict. A read that the reader held, or that failed, proves nothing | "Answered in the pane", with no option named: today's reader gives the calls still pending and nothing of an answered call's result. "Answered in the pane: B", naming the option the pane chose, waits for a change to the reader, the director's (the coordinator's ruling, 2026-11-13; contracts C1.8) | slice 2 |

A host that cannot be read withdraws nothing. Its items stay in the stream, gathered in one row at the end of their run, "clio unreachable since 13:02 · 11 items, 9 blocking", and cannot be answered, which the router would refuse anyway (d1; UX-8; §5.3). After a router refusal, the row stays in place, dimmed, "Changed in the pane: re-reading", until the next pass settles it (UX-15). A withdrawn item's notification is replaced, then removed (§9.7).

### 4.9 Ids, idempotency, and one answer wins

**Item ids** are the sources' own (the drafter's call):
- a card is `qna:<12 hex>`, the router's id, so Discord and the app name the same question; a multi-question form is `qna:<first tab's router id>`, its steps keyed by each tab's router id (§4.3 row 12);
- a chat is `chat:<agent-deck session id>`, one per session; its discussion bindings keep their own keys inside it (§7.1);
- a steward question is `stq:<steward>:<q-id>`. A q-id is never reused, and the 4-hour re-page maps to the same item, shown "still open 4h";
- a page is `page:<first 32 hex of the scanner's dedupe key>`, the sha256 of `[session identity, item]` (`monitor_sessions.py:1379`). A page that reached Discord is the same item in the app, so the switch re-pages nothing. The scanner never delivers a key twice, so a page never repeats and rows carry no repeat count (P-F15);
- a declared question is `ask:<uuid>`, a menu the scanner missed `menu:<agent-deck session id>` (§4.3 row 19), and a health notice `pipe:<check>:<episode>`.

**Answers.** The device makes an `answer_id` (a UUID) at the tap. Idempotency is keyed by the device and the answer id and bound to the item and the choice: a replay returns the first receipt, the same id with another body gets 422, and a different answer to a claimed item gets 409 with the winner (SEC-14). A chat message carries a device-made `message_id`, inserted as the turn's event `app:<device>:<message_id>` with `INSERT OR IGNORE`, as `direct_threads.py:291` does with Discord message ids.

**Binding an answer to what John read** (the drafter's call, after d2 §4.8). The device sends a `display_digest`: the sha256 of the canonical JSON of what it rendered and what the answer will touch. That is the item id, the kind, the ask, the option keys and labels, the command for a permission dialog, the asker's agent-deck session id, title and host as shown, and the router's row id, question index and form fingerprint, or the discussion binding for a chat (SEC-5; P-F2). The gateway recomputes it from the item as it stands and refuses a mismatch with "Item changed: look again". This binds every tap to the text John saw and the session he thinks he is answering. A notification's buttons are bound the same way: each nonce is recorded with the digest of the text the gateway sent, and an answer is refused when the item's digest has changed since (§12.7).

(Since CC-271 a router card is answered at its terminal alone, whatever copy is approved: what this section says of answering one through the router is the design as it was. No card was ever answered so in production, and the gateway answers a session's own question itself.) Two joins close the gap between what John reads and what is typed (SEC-5; P-F2). A Claude card is answerable only while exactly one transcript question equals the router snapshot's question and its labels equal the pane's in order, comparing without the two escapes, the "(Recommended)" suffix and line wrapping; otherwise it reads "Labels differ: answer in the pane". A Pi or Codex card rests on the router's own parse and fingerprint, since the transcript readers for those tools return no questions (`thread_transcript.py:843, 884, 888`), so a join there would block every one of them (completeness critic 11). And R1 refuses unless the label John chose equals the snapshot's label for that number (`expected_label`). The router then checks the live pane against its own row.

**One answer wins.** For a card, the router's conditional claim is the only arbiter: `UPDATE questions SET status='submitting', reply=? WHERE id=? AND status='pending'` (`discord_qna.py:720`). It decides between a Discord button or reply, a tap in the app, a notification action and the standing policy. An answer typed in the pane changes the fingerprint, so the router refuses every later one. A card the scanner is still `publishing` (it posts at the end of its pass) is transient: the gateway submits once it reads `pending` again, before any claim or key, and R1 never accepts `publishing` (P-F3). The app names the winner from the `reply` prefix: a Discord message id; `app:<device>:<path>:<answer_id>`, where the path is screen, swipe, keyboard or text (SEC-2); `app:ha:<iphone or watch>:<answer_id>` for an answer from a notification through Home Assistant; or `policy:`. Discord learns of an app answer with no new code, because the router's `main()` runs `sync_statuses()` after every answer it handles (J2). For a steward question, the steward applies the first answer it sees. S2, which lands with S3 before slice 1 (answer 3; SEC-14), makes it refuse an answer to a closed question in one line naming the decision; the gateway also re-reads DECISIONS.md and the ledger just before it sends (d3). Chat turns are not a race: each message is its own turn, delivered per session in the order it arrived.

**Notification ids are opaque.** An item's `tag` is an HMAC of its id under a gateway secret, cut to 16 hex. It names the item in Home Assistant's `tag`, in each button's action identifier and in the link `agentinbox://item/<tag>`, and the `group` is a keyed hash of the session (§9.6). So the relay learns from them nothing that the notification's text does not show, and nothing at all of a Positron item (the drafter's call, after d1, d2 and SEC-16).

## 5. The stream

### 5.1 One list in two runs

John replaced his first request's "different inboxes for poll-type questions, boolean questions, long-form questions, and notices" with one: "let's have a single unified Inbox, but different 'streams' in that inbox in the form of tags or labels that distinguish the types of messages I receive. I don't ever want to have to 'break my flow' by jumping around different inboxes. I want to process a single stream, but I want to be aware -- before I select an item -- what kind of item it is." So there are no tabs per kind, although r2 proposed them.

The order is his: "I generally want to go forward from oldest to newest, but with blocking items at the top." The stream has two runs under sticky headers that show their counts: blocking items, oldest first, then the rest, oldest first. Time-sensitive items and uncertain answers stay in their own run at their own age (the drafter's call). One exception reorders it: items on an unreachable host, which no one can answer, gather in one collapsible row at the end of their run (UX-8; confirmed among my calls, §17).

```
Inbox 44 · 11 on clio                             ⌕  ⏲  ⋯
Live · synced 4 s ago · clio unreachable 2h · 1 to check
BLOCKING 12 ──────────────────────────────────────────────
POLL     ares-pipeline · hera                          12m
         Write the migration for file (2) only, or both?
YES/NO ! ingest-worker-2 · andoria-08                   6m
         Bash: sudo systemctl restart ingest-worker
POLL     nix-steward · hera              ⏲ 17:00Z       2m
         Q nix-4: pin nixpkgs to 24.11: A pin, B follow…
▸ clio unreachable since 13:02 · 9 items
THE REST 32 ──────────────────────────────────────────────
NOTICE   director · hera                               3h
         ledger-semantics: no pane progress for 30 min
CHAT     ingest-worker-3 · hera                        48m
         Which constraints matter to you for the archi…
CHAT     mail-dev · hera               needs the pane  31m
         Should the send log keep subjects for 7 days…
▸ clio unreachable since 13:02 · 2 items
```

### 5.2 The row

The playback gives the row its content: "a row with a kind label (poll, yes/no, chat, notice), who asked, the host, and its age". The layout is the drafter's call (d1):
- **Kind label** in SF Mono caption type, uppercase, in a fixed column, so the eye finds it at the same place on every row. It is a word, not a colour, so it survives grey-scale and VoiceOver.
- **Who asked, and the host**: the session's title in semibold, then `· host`. A steward shows under its own name; a scanner page shows under its session.
- **Age**, right-aligned with monospaced digits, counted from `since`.
- **The ask**, up to two lines. For a risky item, the command, start first. For a notice, its text. For a Positron item, its ask once fetched, else `Positron item` (§13.13).
- **Marks**, used sparingly: `!` risky or protected; an orange clock with the deadline, on any item that has one; `time-sensitive`, where its asker stated it (§4.5); `Check`; `Not applied`; `still open 4h`; `re-read 14:22`; `queued` (an answer waiting offline, §9.5); a dimmed row reading `waiting on agent` or `Changed in the pane: re-reading`; `needs the pane`.
- A small dot marks an item John has never opened. Opening an item does not take it out of the stream.

At the default text size a row is about 64 pt tall, so a 6.1-inch iPhone shows about ten (r2 F9).

### 5.3 Counts, the badge and freshness

- **The unread count is the whole count** (my call, in the playback). It counts every row in the unread stream, in both runs: notices, open chats, and chats dimmed while the agent holds the turn. The title shows it, with the share on unreachable hosts ("Inbox 44 · 11 on clio"), and each run's header shows its share. That is the one definition: the count is the rows John can see (my call; J1 gap 6).
- **The app badge counts the open blocking items and the open time-sensitive items in the unread stream, and nothing else** (my call; the playback's badge counted blocking items alone, as Apple Mail counts its Primary category, r2 F2.4; completeness critic 7 added the time-sensitive ones, the other kind that may interrupt). The app sets it at each sync, so between visits it shows the count as of the last one (§9.8). A blocking question John marked read leaves the badge until it returns (§4.7). Items on an unreachable host leave it too, so that clio's 11 stale cards cannot pin it for an evening (UX-8; confirmed among my calls, §17).
- **The freshness line** sits under the title and says whether the stream can be trusted: `Live · synced 4 s ago`; `Offline · last synced 14:02`; `1 alarm`; `Scanner silent 12 min: the stream may be incomplete`; `clio unreachable 2h`; `Answers paused on hera`; `Notifications down since 14:02`; `Build expires in 2 days`; `1 to check`. Tapping it opens the health view. The alarms segment, `1 alarm` or `2 alarms`, counts the device's own alarms that John has not acknowledged (§12.9, §13.3), and it comes second, right after the connection, so that a line cut short still shows it: the app posts no notification of its own, and an alarm nobody sees is no alarm. The health view draws those alarms first, under the line itself, each with Acknowledge. "Nothing you did not handle can hide" holds only while the stream is current, so this line is part of that promise (the drafter's call, d1).

### 5.4 Read history

The clock button opens the history: every item that left the stream, newest first, grouped by day, each with its reason (§4.7). It is the answer to "did I miss one", and it is searchable by session, host, text and id; a Positron item's text is searched on hera (§13.13).
- **Mark unread** puts an item back. An answered question cannot be unanswered, so the history offers Chat, to send a correction, where the item's own Chat is enabled, and for a steward decision **Undo D-3**, which types `D-3 undo`, one of John's own steward controls (my call; J2 gap 8; u1 F3).
- **One line at the top** gives the day so far, from the time-per-item log the device keeps: `Today: 63 handled · 41 answered (median 9.8 s) · 15 elsewhere · 7 read`. There are no charts and no streaks.
- **Recently Answered**, a filter of the history, is the untimed alternative to the undo strip (r2, Undo).
- **Three days.** In the web app the list holds what left the stream in the last three days, 72 hours before now, newest first: its page reads name that bound (`since`), an older item is not kept, and one that passes the bound leaves the list within the minute (John, 2026-12-14: "It should always show me today first and then go into the past in that order ... It should also age items out of this list once they're more than three days past."). The search is over everything hera keeps. A showing asks hera for its first page at once, whatever the sync is doing.

### 5.5 Filters, as secondary

A filter sheet narrows the stream by kind, host, group, steward or topic, or to risky items. A filter never hides anything silently (the drafter's call, d1):
- while a filter is on, a bar reads `Filtered: andoria-08 · 38 hidden (2 blocking) · Clear`;
- the count and the badge ignore filters;
- a filter clears itself after 10 minutes unused and at every launch.

### 5.6 Swipes and the context menu

"A swipe on a row offers the same answers without opening it" (my call, in the playback). The details are the drafter's call (d1):
- **Leading edge, swipe right: the answers.** A partial swipe shows the real options as letter buttons, up to three, and "More" opens the item when there are more. A full swipe commits the recommended option, only on an item the gateway classes as routine that has one (§4.6). As the swipe passes its threshold, the action shows its label, `A · Pin ★`, so John sees what he commits to before he lifts his finger.
- **Trailing edge, swipe left: Read (Done for now on a chat) and Chat.** A full swipe marks a notice read or a chat done for now. On a question, or a chat whose question John has not answered, Read needs a tap, because marking it read leaves an agent waiting (UX-1).
- **Risky and protected items, items that need the pane, Positron items whose text has not loaded, and the rows gathered under an unreachable host** get no full swipe in either direction; the leading edge offers only Open (§6.7). hera would refuse an answer to an unreachable host's item, so its row offers none (UX-8).
- **Long-press** gives the same actions, plus Open pane, Not a question and Copy id. VoiceOver offers them as custom actions, and every gesture has a button (r2 F2.7, F10).

Every swipe answer goes through the undo hold (§6.6). J2 warned that a full swipe answers from a two-line row, the rubber stamp r1 describes. It is held down by four things: routine items only, the label shown before release, the hold, and measurement. The app logs answers later corrected by a chat or by `D-n undo`, and if more than 2% of full-swipe answers are corrected, the full swipe turns off by default (the drafter's call).

### 5.7 Arrivals, stability and what "next" means

The drafter's call throughout (d1):
- **New items arrive live** while the app is in front. While a touch is down, or while the list is scrolled away from its top, arrivals are held and only a `1 new blocking ↑` pill shows; they are inserted when John taps the pill or scrolls to the top. So nothing moves under a swipe, without relying on an anchoring API SwiftUI's `List` does not offer (P-F20). A row that left the stream because of John's own write, as an answer or a Mark read on its way, is no arrival when it comes back, as after an Undo: it shows again at once, in its place, though the list holds.
- **Items resolved elsewhere** fade out in place over 300 ms. If John is mid-swipe on such a row, the swipe is cancelled and the row reads `Answered in pane` for 2 s before it goes.
- **"Next"** is the first unread item in stream order that John has not skipped in this pass and can act on. It passes over chats where the agent holds the turn and items on unreachable hosts. A blocking item that arrives during the pass comes next, ahead of older items in the rest: John's order applied at the moment of the advance.
- **Skipping** (the ∨ chevron, J, or a swipe along the question panel) leaves the item unread and passes over it for the rest of the pass. The pass ends on a line that accounts for everything left, `End of stream · 3 chats waiting on agents · 11 on clio · 2 skipped · 1 marked read, still waiting · Review`, or on `Stream clear · synced 14:32:05` (UX-8).

*Note of 2026-12-14, for the web client (John's J223: "the top item in the inbox should always be made visible the moment a question is answered on the right side"; `web/README.md`, "An item's screen goes on at his act").* "Next" after an answer is as this section has it, the first row of the Inbox, in the order the list shows, that John has not skipped in this pass and can act on; from J104 (2026-12-02) until J223 the web client showed the row under the item he had answered instead, and the chevrons and J still go to the row under. A pass does not end while a row is left: where every row left has been skipped, the pass starts again at his act, an answer then showing the list's top row and a skip going on down the list, and the pane stands clear only over an Inbox that lists nothing. The web client draws no line at a pass's end (J126).

### 5.8 Taps and time from the list

Model estimates from r2 F3 (reading 0.252 s a word, deciding 1.35 s, a tap or swipe 0.3 s):

| Path | Gestures | Estimate |
|---|---|---|
| Routine poll or yes/no, full swipe to the recommendation | 1 swipe | about 5 s |
| Routine poll, partial swipe, then another option | 1 swipe, 1 tap | about 6 s |
| Notice read from the row, full swipe to Read | 1 swipe | about 4 s |
| Mark a question read | 1 swipe, 1 tap | about 5 s |

## 6. The item screen

### 6.1 The mail message with a pinned question and answer bar

John asked that a poll read "like an e-mail: I see all the context and then at the bottom the buttons to press; same for boolean questions", and he chose mockup B: "it shows a brief description of the context followed by the question. Note that in this case, the context should be scrollable, but the questions should always be visible and not part of the scrolling content."

decisions.md's summary of mockup B scrolls the question and pins only the answer bar. Asked on 2026-11-07, John chose "The question and the answers" (answer 8): the question in bold, the default line and the options stay fixed in the pinned panel, directly above the answer bar, and only the header and the context scroll. His words stand over the summary.

The answer bar is mockup B's, which John chose: the real options with the recommended one prominent, then Reply and Chat as the escape hatches to free text (decisions.md, decision 1). Pane and the ⋯ menu sit in the navigation bar, outside the answer bar, so the bar stays as he chose it while the pane stays one tap away (the drafter's call, after J2's note on d1's added Pane button).

```
‹ Inbox                   3 of 44           Pane  ∧  ∨  ⋯
POLL · ares-pipeline · hera · 12m · q-2b3b5c
Waiting at a menu for 12 min · Claude · Positron

I compared the two migration files. File (1) only renames
columns; file (2) also rewrites the archive index, which
the ingest job reads at 02:00, so it has to land first...
                                                (scrolls)
══════════════════════════════════════════════ pinned ════
Write the migration for file (2) only, or both?
No deadline. The session waits.
┌────────────────────────────────────────────────────────┐
│ 1  File (2) only                                    ★  │
│    Rewrites the index; leaves (1) for later            │
└────────────────────────────────────────────────────────┘
  2  Both files
     One migration, a longer lock
  3  Neither
     Stop and report back
        Reply                           Chat
```

A steward's question before S1, in the line's own words; the ★ shows only where the steward's detail names a recommendation (UX-14):

```
POLL · nix-steward · hera · 2m · nix-4             Pane  ⋯
Q nix-4 · blocks 2 items · asked by nix-worker-1
(the steward's detail above its line: each option and its
 consequence, its recommendation, what is blocked) (scrolls)
══════════════════════════════════════════════ pinned ════
pin nixpkgs to 24.11
Default by 17:00Z: hold · in 48 min
[ A  pin ★ ]                       [ B  follow unstable ]
  More          Reply (letter, condition)          Chat
```

A risky yes/no:

```
YES/NO ! · ingest-worker-2 · andoria-08 · 6m       Pane  ⋯
Bash permission · Claude · Positron
(the agent's explanation)                        (scrolls)
══════════════════════════════════════════════ pinned ════
Run this command on andoria-08?
  sudo systemctl restart ingest-worker
No deadline. The session waits.
[ No ]                                         [ Yes, once ]
        Reply                           Chat (No, then chat)
```

A protected item, such as a menu whose recommended option reads `Push to origin/main now`, shows the same kind of panel: the action whole, `!` in the header, and its options taken by a deliberate tap, never by a full swipe or a Watch double tap (§6.7).

### 6.2 What scrolls and what does not

The split is John's, from mockup B and his answer 8. The rules inside it are the drafter's call (d1).
- **Scrolls**: the header, then the context, then an "Options" block with each option's full description. The header holds the kind, the asker, the host, the age and the short id, then a status line from the dashboard ("Waiting at a menu for 12 min · Claude · Positron"). The context is the agent's last response rendered as Markdown when the transcript gives one, as a steward's question has it, else the pane text in a monospaced face. A router card's is pane text: for a Claude menu or a form's review, the agent's latest message above the menu as the pane shows it, at most the 40 lines above the menu, so that the menu does not show twice; else the router's own capture of the menu. The view opens at the top, as a mail message does; Space and ⇧Space page it.
- **Pinned**, in a safe-area bar so the scroll edge effect separates it from the context (r2): (1) the question, in bold; (2) one caption line, the default and its deadline or "No deadline. The session waits."; (3) the options; (4) Reply and Chat.
- **Size.** The question shows whole up to six lines. A longer one scrolls in its own region inside the panel, with the options fixed beneath it, and is never clamped away (J1). Two options sit side by side; three or four stack as two-line buttons, the label in bold and one line of description. At the default size a three-option panel takes about 360 of the 6.1-inch iPhone's 720 usable points. From AX3 the options stack at full width and the panel may fill the screen; the context then opens from a Context button (r2 F10). A short window, as an iPhone's in landscape, offers the Context button too, since a panel of a few options leaves the context almost no room there.
- **Order.** Options keep the producer's order, so a digit or letter means the same thing on the screen, the keyboard, the pane and Discord. The recommended option is marked by a filled style and a ★, never moved, and VoiceOver reads it as "recommended".

### 6.3 Splitting unshaped questions today

Until the producers change (my call; J1 gap 7):
- **Claude menus** split exactly from slice 1: the transcript gives the `question`, each option's `label` and `description`, and the `tool_use_id`. The pinned panel holds the question sentence. Each option shows its label and the first line of its description. The card is answerable only while the transcript and the router's snapshot agree (§4.9).
- **Pi and Codex menus**: the question and the labels as parsed.
- **Prose questions**: the ask is the last sentence ending in `?` in the last response, and everything before it is context.
- **Steward questions**: the line's `<text>` is the ask and its letters are the options, in the line's own words; the detail above the line is context, and a ★ marks an option only where the detail names it as the recommendation (UX-14). With no captured page, the ledger row's summary stands in (§4.3 row 11).

The first week's log measures how the median 95-word question splits between its sentence and its option descriptions (d1 §6.9), and how far John scrolls each context (UX-5). That decides how much of the gain the layout delivers before F1a takes effect.

### 6.4 The answer bar by kind

The drafter's call, within mockup B (d3 §6, corrected):

| Kind | Answer bar |
|---|---|
| poll | One button per option. With more than four real options, the first three show in order, then the recommended one under its own number, then "More options", which opens a sheet (UX-17). Then Reply and Chat |
| yes/no | Two buttons with the native labels, then Reply where the item offers it (a Claude menu's, never a prose yes/no's or a permission dialog's) and Chat; a prose yes/no's Chat opens the session's chat |
| risky yes/no | No first, then the one-time Yes. The command shows verbatim above them, both ends intact. Chat means "No, then chat" where the dialog offers it. Never an always-allow option |
| protected, any source | As its kind, with the action shown whole above the options and `!` in the header; a deliberate tap answers it, never a full swipe or a Watch double tap (§6.7) |
| steward poll | The letters with their text, then More (`<q-id> more`), Reply and Chat (UX-14). Reply sends `<q-id> <letter> <condition>`, the letter chosen in a picker above the text field; the condition may only narrow the option. Drop (`<q-id> drop`, after one confirmation) is in the ⋯ menu. Chat writes to the steward: text in its answer grammar is refused there with "Use the answer bar"; a control (`close`, `drop <name>`, `pause`, `purpose` and the rest) asks for a confirmation that names its effect; other text goes as an instruction, never as an answer (steward/CLAUDE.md:296-319; SEC-1) |
| steward poll, while its steward has not read S2 and S3 | Options disabled under "Answer in the pane or on Discord: the steward has not read the app's label yet", with More and the Pane button: `more` answers nothing and is never relayed (SEC-1) |
| native menu, before R6 | Reply and Chat show disabled with "Needs the pane for now": visible, not left out (u3, interface precedents) |
| needs the pane | No options. "Answer in the pane", with the reason, the Pane button, and Not a question one tap away (UX-1) |
| notice | Next, plus Pane and Chat where the session can take one |

### 6.5 Answering and the advance

The advance comes from the playback John approved: "answering marks it read, and the stream carries you to the next unread item without a trip back to the list". The timings are the drafter's call (d1):
1. John taps an option. The button fills, a light haptic confirms it, and within 100 ms the next item from §5.7, rendered ahead of time, slides in. Under Reduce Motion it cross-fades.
2. A strip at the top of the new item reads `Answered A · ares-pipeline · Undo` for the length of the hold.
3. When the owner reports, the strip shows the outcome for 2 s: `✓ Recorded`; `Sent · the steward applies it at its next turn`; `⚠ Unconfirmed: check the pane`; `Already answered in the pane`; `Not sent: item changed`; `Queued: sends when hera answers` (§9.5). An item that ends uncertain, or refused while still open, goes back into the stream (§4.7). The report arrives while John reads the next item, so he never waits for it. A steward's answer reports twice: `Sent · the steward applies it at its next turn` once the letter is typed, and, when the steward's turn has come, `✓ Applied`, or the line its receipt ends on instead (§12.4 B, step 4), again for 2 s on whatever screen John is reading by then, as a card's `✓ Recorded` shows. Only the device that gave the answer shows these, while it runs; an answer given from a notification or on another device shows on no strip here, and its item reads the line it closed on, `Answered A from the iPhone`.
4. The pass ends as §5.7 says.

### 6.6 Undo

One rule (my call; J2 gap 8, r2 open question 1):
- **Every write John makes in the app is held on the gateway for 3 s** before it takes effect: an answer, a Reply, a Chat that types into a menu or a dialog, a chat message, a steward's More, Drop or Digest, a `D-n undo`, Mark read and Done for now. Each returns a hold id (`hold_ms` on the request; `DELETE /v1/holds/<id>` cancels it; completeness critic 12). Each hold is persisted with its due time, and a restart returns held items to the stream with "Not sent: gateway restarted" (UX-16). The hold is a setting from 0 to 5 s, and it doubles while VoiceOver runs (r2, Undo). It costs John nothing, because he is already reading the next item, and it costs the agent 3 s against John's 257 s median.
- **Undo** is the strip's button, Z or ⌘Z, or a shake. The gateway drops the held write, and the app returns to the item, with a message back in its composer.
- **After the hold**, the answer is in the session. The history then offers Chat, to send a correction, where the item's own Chat is enabled, and for a steward decision `D-n undo`.
- **Answers from a notification, on the iPhone or the Watch, are not held**, because there is nowhere to show an undo. A recorded one sends nothing more. Any other outcome arrives as a quiet replacement under the item's tag (§9.3), and the same corrections apply.

### 6.7 Risky and protected answers

John: "Always having to authenticate with Face ID would be onerous. Wave that requirement, and simply send the messages on my behalf, assuming that if I was able to answer, it means that I authenticated myself when I unlocked the phone." (answer 1). So no answer asks for Face ID, a risky or protected one included, and the app has no lock of its own. That replaces the earlier draft's `sig-bio` signature and its 5-minute app lock. One guard holds on risky and protected items (my call):
- **No full swipe and no Watch double tap.** The leading swipe offers only Open (§5.6), and their notifications put Later first (§9.3).
- **The action shown whole.** The command, or the protected option's words, shows verbatim with both ends intact, on the item screen, in a chat's pinned answer bar even while it is collapsed (§7.2), and in a notification's body. A notification whose action does not fit gets only Later and Open.
- **A deliberate tap on a labelled button**, on the item screen, or as a notification's `destructive` button, which needs the phone unlocked (§9.3, §9.4). On touch that tap sends the answer under its hold, with Undo (§6.6); no second confirmation follows it. On a keyboard, the digit or Y arms the answer, the panel shows the armed option, and Return confirms it. This replaces d1's 0.6 s press-and-hold, which hera could not verify (the drafter's call).

hera enforces what it can see: it refuses a risky or protected answer that arrives by a swipe, and takes one from a notification only with a nonce it issued for a `destructive`, `authenticationRequired` button (§12.7). Reply and Chat work on these items as on any other that offers them; a permission dialog takes no Reply, and its Chat is "No, then chat" (§6.9).

### 6.8 When the item resolves while John reads it

The answer bar disables at once, and the pinned panel states the reason in its place, "Answered in the pane at 14:21: B", "Default applied: hold" or "Question gone", with Next as its primary button. An answer still inside its hold is dropped by the gateway, and the strip reads `Not sent: already answered in the pane (B)` (my call; J1 gap 5). When an open item's revision changes on screen, the panel freezes and reads "Changed · Show new version", and the answer bar stays disabled until John taps it (UX-15).

### 6.9 Reply, Chat and Pane

Reply and Chat are mockup B's escape hatches to free text, which John chose (decision 1).
- **Reply** sends one free-text answer and closes the item, reason "answered (text)". A sheet rises with the keyboard, dictation as its first control (dictation is about three times faster than typing on a phone, r2 F3.4), and the question visible above it.

  | Form | What Reply does |
  |---|---|
  | Claude menu | The router chooses "Type something.", types the text literally, checks the draft and presses Enter (R6). The text is one line: the gateway refuses a line break, a tab or any other control character, and caps it at 2,000 characters until a capture of the real field sets another cap. A draft that does not verify is cleared and nothing is entered: the Reply is refused, Not sent, and never tried again. While the approved copy lacks R6: disabled, with the reason |
  | Prose question | It is its session's chat (§4.3 row 10), whose composer takes John's message as his answer, sent by the direct route (§7.4 step 6) |
  | Steward question | A letter from the picker, with a condition (§6.4) |
  | Form with no text path (Pi and Codex forms, which no change yet gives one) | Disabled, with the reason, and Pane offered |
- **Chat** turns the item into the session's chat, with the agent's question as its first message (§7). (On a router card it types nothing since CC-271, which retired the held write of the next lines.) Where it types into a menu or a dialog it is a held write, undoable like an answer and bound to what John read (§6.6, §4.9). On a Claude menu the router chooses "Chat about this" (R6), and on a Pi goal draft "Continue chatting"; nothing is bound, and the conversation goes on in the session's chat by the direct route (§7.4 step 6), the session's next completed turn joining it. On a permission dialog Chat means "No, then chat" (R8): a sheet takes John's text, what the agent should do differently, one line as a Reply's; the router chooses the dialog's No row and types the text there where the dialog takes text on that row, and otherwise answers No, after which the gateway sends the text by the direct route. Always-allow is never chosen. On a steward question Chat opens the steward's chat, under the grammar check of §6.4, and on a prose yes/no or a session's notice it opens the session's chat; neither types anything, so neither is held.
- **Pane** opens a read-only view of the session's live pane, captured with `agent-deck session output --pane --json` (or its `remote` form), refreshed every 2 s while open, with escape codes stripped and credentials masked (d3). It never takes input. Copy gives the attach command for a terminal app.
- **The ⋯ menu** holds Mark read, Not a question, Copy id, and for a steward question Drop.

### 6.10 Moving without answering, and reporting noise

The ∧ and ∨ chevrons, J and K, and a horizontal swipe on the question panel move between items without marking anything read; the left-edge swipe goes back to the list; the title shows the position, `3 of 44` (d1). **Not a question** marks an item read with the reason "Noise" and records the scanner's dedupe key and the location. The director, who owns the recogniser, reads these reports with a read-only command, `agent-inbox noise --json`; nothing is sent to any session (my call; J2 gap 9).

### 6.11 Multi-question forms

A Claude form arrives one tab at a time, with the review screen last, and the router registers each tab as its own row (u2 F6). The app shows the form as one item, `qna:<first tab's router id>`, with "1 of 3" in the panel; each step is keyed by its tab's router id and the `tool_use_id`, and only the step whose row is `pending` can be answered (P-F2). Today the next tab appears after the scanner's next pass, about a minute later (r3 F3). With R9 (slice 3), the gateway asks the scanner to register that one session again as soon as the router reports `recorded`, so the next tab follows within 0 to 10 s, or about 35 s when a full pass holds the lock, and the advance lands on it (d1 §6.8, d2 §12.3; P-F13).

*Note of 2026-12-14, for the web client (J223).* The advance does not wait for the next tab. A form's question is answered like any other question: the screen leaves it at the tap for the first row of the Inbox (§5.7), and the form's next question is a row of the Inbox when the gateway serves it; where the form was the Inbox's one row, so that his answer cleared the pane, that next question takes the pane by itself, its controls held for 600 ms, but not the review after the form's last question, which is a row where it is one (the coordinator's rulings of 2026-12-14). From 2026-12-03 (J129, "Stay on the box") until J223 the web client kept the step on screen until the next one came, 4 to 6 s; John's word of 2026-12-14 was that it "holds me while it sends the answer until it shows me the next question. It should always instantly show me the next question."

*Note of 2026-12-14, for the web client (J221).* A session's own call of several questions is no longer answered a question at a time. The gateway says every question of such a form on its item, and the item's screen asks them itself: each tap keeps that question's answer on the page and shows the next at once, with no request, and after the last the page shows its own review, every question with the answer chosen, under one button, Submit answers. That press is one write of every answer, held once, with one Undo, and the screen leaves the form at it for the first row of the Inbox (§5.7) while the gateway types the answers into the session. John chose it over the wait of 4 to 6 s a question: "The page gets all of a form's questions up front: you tap through them with no wait, and one Submit sends them all in the background while you go on to the next item, with one Undo for the whole form." A form that arrives a tab at a time by the router's cards, as the first paragraph describes, has no such list of its questions, and is answered a step at a time as the note above has it. The form's row in the Inbox answers nothing and opens the item; offline, Submit is refused and nothing waits in the outbox; what he has answered and not yet submitted is kept in the page's memory alone.

*Note of 2026-12-17, for the web client (J239).* The row of such a form listed its question's options in plain words and took no tap on them. John: "Why even show me the names of the options on the left in the inbox pane if they're not going to be clickable?" He chose: "The option names become buttons. A tap opens the form's screen with that option already chosen for its first question; you answer the rest and Submit there." So the row has the options of the question it reads as buttons, where that question takes one option. A press sends nothing: it keeps the option as that question's answer, in the page's memory as the form's own screen keeps it, and opens the form, which asks its next question. The row still answers nothing (CC-202).

### 6.12 Taps and time per item

Model estimates from r2 F3; the app logs real times so measurements can replace them.

| Kind and path | Taps or keys | Words read | Estimate |
|---|---|---|---|
| Poll, shaped, its brief context read | 1 | about 100 | about 27 s |
| Poll, question and labels only, the context skipped | 1 | about 40 | about 12 s; about 9 s when the question alone settles it |
| Poll as posted today, read whole | 1, plus scrolling | about 336 (p90 about 582) | about 86 s (p90 about 2.5 min) |
| Poll as posted today, question and option descriptions, the context skipped | 1 | about 104 | about 28 s |
| Steward question: line, options, default | 1 | about 25 | about 8 s |
| Steward question with the steward's detail read, before S1 | 1 | about 80 to 150 | about 22 to 40 s (UX-14) |
| Routine yes/no | 1, or Y or N | about 20 | about 7 s |
| Risky or protected yes/no, its action verbatim | 1 | about 60 | about 17 s, plus however long the decision takes |
| Reply instead of an option, about 25 words | 2 and the text | as above | add about 41 s typed, 19 s dictated, 27 s on an iPad keyboard |

The input method moves these figures by about a tenth of a second; the shape of the item moves them by 15 to 75 s (r2, Poll inbox). The screen opens on the context, as mockup B does, so the honest headline is the row with the context read (UX-5). Over a day of 66 polls and 4 yes/no (r2 F1.1), the measured 15 notices (§8.1) and r2's placeholder of 10 chats, that is about 108 to 119 minutes in slice 1 with today's items read whole; about 43 to 54 minutes once F1a's brief context lands; and about 24 to 35 minutes where the ask and labels alone settle most items (r2, daily budget, with its placeholder of 150 notices replaced by the measured 15; completeness critic 19). The device's log of time per item and scroll depth replaces these figures in the first week.

## 7. Chats

### 7.1 What a chat is

John: a long-form question "should take me a chat box where the question is the agent's first message. I can then chat with the agent there directly, and it's up to me to mark the session as 'done for now' so that it no longer shows as unread in that list." He has not been asked how it works. The mechanics are my call (decisions.md, "Not yet asked of John"), built on the discussion code that went live this morning.
- **One chat per session** (my call; J1 gap 2, J2 gap 10), because John speaks of marking "the session" done for now. Its id is `chat:<agent-deck session id>`.
- **Bindings inside it.** Each long-form question the director binds is a discussion row in `direct-threads.sqlite3`, bound to the session's exact identity and to the native request that asked (§3.1). A chat holds all of its session's bindings in time order. So a second thread opened by the dedup defect (D1) shows as one more agent message, not as a second row. John's message goes to the newest active binding; a chat with none, a prose question's, a steward's or any session John opened, sends it by the gateway's direct route (§7.4 step 6).
- **A chat begins** with a bound long-form question; with Chat on a poll or yes/no (§6.9); with Chat on a dashboard row (§7.8); or with a steward's reply to `more` or `digest`.
- **Polls and yes/no from the same session stay their own rows.** While a chat is open on screen, a menu open in its session is pinned above the composer as an answer bar. It is the same item as its row, so answering either answers both. A declared poll on a prose question (§4.4) is pinned the same way, and a message that John sends in the chat instead answers it in his own words. A chat pins its questions by its asker as the newest item event gives it, so that a steward's chat named after its screen opened pins the steward's questions.

### 7.2 The chat screen

```
‹ Inbox           ingest-worker-3 · hera          Pane  ⋯
                  Idle · waiting for you
─────────────────────────────────────────────────────────
ingest-worker-3                                    14:02
I found two ways to lay out the archive. Segments per day
keep appends cheap; one file per source keeps it easy to
read by hand...
Which constraints matter to you for the archive format:
size, append speed, or ease of reading by hand?

                                              You  14:20
          Append speed most, size least. Keep it greppable.
                                             Sent 14:20:05
ingest-worker-3                                    14:29
Working · running tests · 6m                   (live line)
─────────────────────────────────────────────────────────
[ composer ......................................  🎤  ↑ ]
  Done for now
```

The drafter's call (d1 §7.2):
- **Messages are plain blocks.** The agent's run full width under its name and the time, rendered as Markdown. John's are right-aligned, faintly tinted, with the delivery state beneath. No bubbles with tails and no avatars. Older agent messages over about 12 lines fold to their first three; the newest is always open.
- **While the agent works**, one live line shows agent-deck's `substate_detail`. There is no typing animation.
- **The pinned bottom** holds the composer, with dictation one tap away. A menu open in the session is pinned above it as an answer bar, exactly as on the item screen. While John writes, that panel collapses to its question's first line and the answer bar, so that the messages keep their room; a command stays whole, with its warning, and a risky or protected item's question stays whole, since they are §6.7's guard beside the tap that answers.
- **A chat opens at its first unread agent message**, as Messages does, so a question from days ago never fills the screen (UX-9).
- **A chat keeps its newest message in sight.** With nothing unread it opens at its end; the list is brought to its end when the composer takes the keyboard and when John sends, takes a chip or taps Send again; and while it stands at its end it stays there as a message joins, a delivery line changes, the keyboard comes or goes, or the pinned bottom grows or shrinks. Where John has scrolled back to read, nothing moves it. The list's last message always ends above the pinned bottom.
  - *Note of 2026-12-16, for the web client (John's J226: "I need the session to automatically take me to the bottom of the conversation when I click on it, so that I'm always seeing the most recent comment from the agent initially. Then I can scroll up if I want more historical context, but it should never start at the top of that history"; `web/README.md`, "Where a chat opens").* Every chat opens at its end, its newest message in sight over the pinned bottom, whatever John has seen of it, on a phone and beside the list alike: the rule above, that a chat opens at its first unread agent message, is withdrawn. In a chat that he had never opened every message was unread, so it opened at its first message, and what was asked of him stood a long scroll below. The rest of this rule stands: a list at its end stays there through what joins and what changes size, his own acts take it to its end, and where he has scrolled back nothing moves it. The client keeps no mark of the last message he has seen of a chat any more, since only the opening read it.
- **Quick replies.** When the newest agent message's ask, found as §6.3 finds a prose ask, is a yes/no question by a loose rule (it starts "Shall I", "Should I", "Do you want" and the like), `Yes` and `No` chips sit above the composer. A chip sends that word through the discussion queue as John's own message. It types into no menu, so a wrong guess costs nothing (UX-6).
- **Done for now** sits under the composer while it is empty. Once John types, Send becomes the primary control, and after Send the bar offers Next.
- **The screen follows the chat's item events** for its route, its asker, its escapes and its marks, never the snapshot it opened with; a Positron chat held withheld follows them too, without a fetch (contracts CC-9).

### 7.3 Unread, order and "done for now"

- **A chat stays in the stream until John marks it done for now** (John: "it's up to me"). Reading the agent's message does not clear it, and neither does replying. (d2's draft took a chat out of the unread stream on John's reply; J2 found that contradicts his words.)
- **A chat whose open question is answered outside the app leaves without ceremony.** When §4.8's evidence shows it (a human request the gateway did not send, or a changed discussion source), the chat leaves the stream as "Answered in the pane" and stays in the history; a new bound question, or a reply to a message John sent from the app, brings it back. Read together, "it's up to me" governs what the app cannot see resolved, and John's decision 3 ("I just want that item to be marked read or dropped from the inbox") governs what it can (UX-2).
- **Its place** is the time of the agent's latest message: in the blocking run only when that message is a question declared blocking, otherwise in the rest. A menu open in its session is blocking through its own row, which the chat pins above its composer; the chat itself stays in the rest, silent and off the badge, so one wait makes one blocking row, one count and one notification (completeness critic 8). While the agent holds the turn, the row stays in place, dimmed, reading `waiting on agent`. "Next" passes over it, and it still counts.
- **Done for now lives only in the app** (my call). Nothing is typed into the session and nothing is posted to Discord; agent-deck has no such verb and the steward grammar has none (u1 F3; u2 Implications). The chat leaves the stream with "Done for now 16:05" in the history. With a turn of John's still unfinished, Done for now parks the chat until that turn's reply, which brings it back once, unread (UX-9).
- **What follows John's input joins the chat.** Between John's first message and Done for now, each completed agent turn that follows something John did inside the chat (a message, a chip, or an answer on an answer bar pinned there) joins it as the next agent message. After Done for now, only a new bound long-form question from that session, or the reply to a turn still in flight, brings the chat back, at its time. A later message that the session writes under a request the director has bound, and the session's current message shown after a hold of John's turn (§7.5), count as such a question: each brings the chat back when it is the chat's newest agent message (the drafter's call). John can also reopen it from the history or the dashboard (my call).

### 7.4 How John's text reaches the session

**Since CC-271 one route carries it, the direct one, step 6, in every chat** (John's plan of 2026-12-26: no message ever went by the other). Steps 1 to 5 below are the director's queue as it was designed, which its live copy still carries for Discord's turns; the gateway submits nothing to it. What follows is the design as it was made.

Two routes carry it. A chat the director has bound to a discussion goes by the live discussion machinery, steps 1 to 5, and the gateway never sends a discussion turn itself (my call; J1 gap 2). Every other chat, a steward's, a conductor's, a prose question's and any session's that John opened, goes by the gateway's own direct route, step 6 (the coordinator's ruling of 2026-11-12, which takes the route the gateway already had for conductors and stewards to every session of the catalog). One message of a bound chat goes by the direct route too: John's reply under a message that the director does not hold (John's decision of 2026-11-15; step 6).
1. The app signs `POST /v1/chats/<id>/messages` with a `message_id`. With it the app names the newest agent message that the chat listed when John tapped Send, taken at the tap and kept with the message while it waits in the outbox: what he had read when he wrote, whatever the chat holds by the time the message arrives (John's decision of 2026-11-14 that the gateway hands over what the chat showed; that the app names the message is the coordinator's ruling, for John to confirm). A confirmation that the gateway asks for keeps the first tap's reading.
2. After the hold (§6.6), the gateway calls R2's `direct_threads.submit(discussion_id, body, event_id)` by subprocess under the conductor venv, with JSON on stdin, as it calls the router. That inserts the same `turns` row Discord's `receive()` inserts, with the event `app:<device>:<message_id>`. With the turn the gateway hands over what the chat showed. At acceptance, and never at the hold's end, it settles which of the director's questions the named message is: the discussion's opening, the session's answer to a reply, a later message, or the message shown after a hold; a message that came any other way is none of them, and where such a message is the chat's newest, John's reply under it is no turn of the discussion and goes by step 6. It gives `submit` that name while the approved copy carries the handover's marker (contracts C8.4, C8.9). From a build of the app that names no message, and for a reply from a notification (§9.3), it takes the chat's newest agent message as it holds it at acceptance.
3. **The bridge's worker stays the only process that runs `tick()`** while Discord runs. It waits until no earlier turn of that session is unfinished, the session is not working, and a Claude or Pi composer is empty. Today it also drops a turn 30 minutes after the turn was saved, checked before the session's state (§3.1, fact 2). R2 exempts app turns, so they wait while the session lives, and the chat shows the wait and its age (§7.6). With R2, "not working" is judged by substate, as the steward's helper judges it: a session whose only background work is a shell watcher, such as a doorbell, counts as idle, so a turn to a worker on an older agent-deck no longer waits on its doorbell (`steward-signals:383-403`; P-F19). It then takes a transcript baseline, re-validates the session, claims the turn, sends it once and correlates the reply (`direct_threads.py:335-392`). What the reply answers is settled then, once. A turn handed over with what the chat showed is bound by identity, with no clock: it is typed under the surface's newest question only where that is the message the chat showed, or has its request and its words. Where the session has since said something later, or the turn named no question of the discussion's, the turn is held with nothing typed, and Send again hands over what the chat shows at that tap (§7.6, §7.7). A reply written under a message that the director does not hold, while that message is the chat's newest, never becomes a turn: the coordinator's ruling held it, and John decided on 2026-11-15 that it goes by the direct route (step 6). A turn handed over with nothing, by a copy without the handover, is bound by the rule that needs none: an opening or an answer counts once it has stood 20 s before the turn (contracts C8.4).
4. **R2 also makes the claim conditional**: `… WHERE event=? AND state='received'`, going on only when one row changed (J2 gap 2). An accidental second worker can then never send a turn twice. If the bridge's part in discussions is ever retired, the gateway takes over `tick()` by configuration, still as the only worker. Discord's end state keeps that part, since Discord stays the fallback (§16.5).
5. **R2 names the surface and keeps app turns off Discord.** The prompt's first line becomes "John replied in the agent inbox for this session." For an app turn in a discussion that has a Discord thread, `outcome()` posts only "Continued in the agent inbox", with no text of John's or the agent's (SEC-13); Discord's end state, a silent mirror, adds no copy of them (my call, as answer 13 revises it; §16.5). For a discussion with no thread, as R5 makes for app chats, `outcome()` and the 60-second wait notes post nothing: today they would fall back to the parent channel with an @John mention on every turn (`direct_threads.py:301-312`; P-F9). R2 records the wait reason (`queue-prior`, `queue-source`, `queue-editor`) on the turn's row, where the gateway reads it.
6. **The direct route** carries stewards, conductors and every other session the catalog lists, hera's and the remotes', whose chat the director has not bound: the conductor route, not the discussion queue, though not in the bridge's form (`send_to_conductor`, `bridge.py:472-560`). The gateway reads the session again in its catalog, takes a baseline of its own record (contracts C8.17), and sends by session id with `agent-deck session send --json --no-tag --message-file - --no-wait --require-input-prompt -- <session id>`, as the worker sends: the text is typed at once, and agent-deck refuses it before anything is typed when no input prompt shows, with one exception: a Claude session whose turn is running and whose composer is empty takes the text, and Claude queues it for the end of its turn (agent-deck 1.16.38, `busyInputCapabilities`). The message counts as sent when the result says it was submitted, or queued in such a composer, and `tagged: false`, since a tagged line counts as a peer's (steward/CLAUDE.md:40; SEC-5, SEC-10; P-F8); a queued message reads "Queued; the session is working", and its reply is matched as any sent message's. Any other result that may have typed leaves the message uncertain. A Pi session that is working takes John's own words too, put into its editor by the gateway itself since CC-235 (contracts C8.17). A session that agent-deck refuses before typing takes nothing: a Codex or shell session that is working, or a send that another send to it holds back, reads "Not sent: the session is working", and one that shows a menu, a dialog or a draft reads "Not sent: a menu or a draft is open in the session"; Send again is offered, so that John chooses when to try again (the coordinator's ruling 1, whose "Not sent" holds wherever agent-deck refuses; a working Claude session takes the message instead, since agent-deck's guard lets it). Text bound for a steward passes the grammar check of §6.4 first (SEC-1). The route has no readiness gate beyond the input prompt, so a steward whose doorbell makes it read `running` still takes the message and applies it at its next turn (u1 F3). The gateway sends one message at a time to each session (my call; J1 gap 2, J2 gap 3). It needs no change of the director's, which is why it carries dialog with any session (the coordinator's ruling: it is what John reached for, and his own typing is not the director's automation, §7.8). It departs from the earlier rule that kept this route for conductors and stewards, and a chat that goes this way has no Discord thread and is not mirrored to one. **In a session that the director has bound, the direct route carries one thing** (John's decision of 2026-11-15; contracts C3.4, C8.6, CC-75): his reply under a message that the director does not hold, a prose question's page outside the discussion, the session's reply to an earlier message of this route, or a declared question's response, while that message is the chat's newest when the gateway accepts his and the approved copy carries the handover. No question of the discussion's could be bound to such a reply, so it is typed at the session's prompt as in a session with no discussion, under this route's own checks, and nothing is submitted to the director for it; its Send again goes this way too. Everything else in a bound chat stays the discussion's: a reply that names one of the director's questions, and a reply that names none at all, a tap made before the chat had listed its messages among them, which is handed over as naming nothing and held. One writer types into such a session at a time: while a turn of its discussions waits to be sent or for its reply, a Discord turn's as much as the inbox's, or a discussion message of John's is still on its way there, the direct route types nothing, and the reply reads "Held: nothing sent" with Send again. The director's worker would otherwise read the bare words as its own waiting turn's send, or hold the turn that waits for its reply.
7. **Remote sessions** go through `agent-deck remote <remote> …`, as `source_cli` does (J1 fact 4), on both routes. Supervised deliveries to two sessions on andoria-08, one of them running a doorbell, prove the path before anyone relies on it (P-F19). Until then, remote turns read "outcome may be unconfirmed".

Three rules hold everywhere.
- The text is John's own, typed, dictated or chosen as a chip in the app. Before it reaches agent-deck or tmux, the gateway strips C0 and C1 control characters except tab, DEL, ESC, bidirectional overrides and zero-width characters, caps the length, refuses a newline into a menu's free-text field (R6), and asks "Send as a command" before a composer, Claude's, Codex's, Pi's or any other, gets text whose first non-blank character is `!` or `/`. Text always travels on stdin, ids are checked against the catalog, and `--` precedes positional arguments (SEC-10).
- A send is never retried.
- Delivery happens only at a ready composer. On the discussion route, an app turn waits while the session runs, for as long as the session lives (R2); on the direct route, a working Claude session takes the message into its composer's queue, which Claude delivers at the end of its turn, and any other session that shows no input prompt takes nothing, the message waiting for John's Send again. Either way a message held before its send keeps its text, with Send again (§7.6, §7.7; the thread design's item C, u2 F12).

### 7.5 How replies come back

- **Chats the director has bound.** The worker's `thread_transcript.py` poll reads the session's own transcript from the baseline, for the turn that answers that exact prompt, and stores it as the turn's result (`direct_threads.py:376-392`). The gateway reads the result, read-only, and shows it as the next agent message. It is never "the latest response", which is how Codex pane dumps reached Discord as director replies (u2 F7). Two more of the session's messages join such a chat as agent messages, read from the director's own record of them: a later message that the session writes under the same request, and its current message after a hold, each of which the director posts to Discord. Each joins once Discord holds its post, which is when the director counts it as a question that a reply may answer, so a Discord outage keeps it from the chat until the post succeeds (the coordinator's ruling, for John to confirm); and a message after a hold that only repeats the chat's last message adds nothing. They are shown while the approved copy carries the handover (contracts C8.3).
- **After an answer given inside the chat**, and after a held Chat on a menu or a dialog (§6.9), the gateway takes the session's identity and a transcript baseline before the router call, in continuation mode, since the menu's or the dialog's turn is still open and there is no prompt to match, and reads the session's next completed turn after it, read-only (§18). The chat takes what the session said after John's write: the text that the open turn had written before the menu or the dialog, which the baseline already held, is cut from the front of the reply where the reply begins with it (contracts C3.3). A baseline that cannot be had does not stop the call; the chat then takes no agent message from that write, and its turn is John's. While the poll waits the chat's turn is the agent's (contracts C3.3). It reads the same way after the worker holds a sent turn for want of a completion within the hour, so a late reply still joins the chat (§7.6).
- **The direct route**: stewards, conductors and every other session it carries. The reply is the first completed turn that answers John's text after a transcript baseline taken before the send, read with `thread_transcript.py`'s `snapshot` and `poll` as the worker reads it, for Claude, Codex and Pi alike; all four conductors have transcripts (u2 F13; P-F8). Until one matches, the line reads "Sent; no reply matched yet". A send with no reply an hour after it is held, "Held: no reply yet; check the session", and the gateway reads the transcript again from the same baseline every five minutes for up to a day after the send, so a late reply, a director's task that ran long, still joins the chat. The bridge's `session output --json` after `--wait` is not used: `--wait` returns at once when it cannot show the target idle, and the output is then the previous turn. A steward answer's receipt is `applied <q-id> <letter>` in the matched reply, else its DECISIONS.md line.
- **Other input in between** shows as a muted line from slice 2 ("You, in the pane: …"; "Another session sent a message"), and the reply is marked "after other input" (d1 §7.5). Showing it in John's own app relays nothing into any session. In slice 1 no muted line shows. A steward's or a conductor's reply is marked "after other input" in the one case the transcript's reading reports: the session took a human request that the gateway did not send between the gateway's previous send and this one. A compaction summary there counts as such a request, since the transcript does not tell the two apart, and marks the next reply so. When the transcript shows another human request before or after John's own since the baseline, the poll matches no reply, and never takes "the latest response" in its place: the send is held, and his message reads "Held: no reply yet; check the session".

### 7.6 Waits and failures

What John sees under his message, mapped to the discussion code's own states and the wait reason R2 records on the turn's row (d2 §7.6, the drafter's call; P-F9):

| Case | What John sees | Rule |
|---|---|---|
| Saved (`received`) | "Saved" | — |
| An earlier turn of the session is unfinished | after 60 s, "Waiting for your previous message" | one turn at a time per session |
| The session is working | after 60 s, "Saved; the session is working · 12 min", its age kept current | an app turn waits while the session lives (R2) |
| A menu or a draft is open | "Saved; a menu or a draft is open", with the menu pinned | as above |
| On the direct route, a Claude session is working when the send comes | "Queued; the session is working" | Claude queues the message for the end of its turn; its reply is matched as any sent message's (§7.4 step 6) |
| On the direct route, agent-deck refuses the send before typing | "Not sent: the session is working" (no input prompt, or another send holds the session), or "Not sent: a menu or a draft is open in the session", with Send again | nothing was typed; John chooses when to send again (§7.4 step 6) |
| Not picked up within 2 minutes | "Not yet picked up: check the bridge" | the health line shows it too |
| Sent | "Sent 14:20:05" | correlated within an hour of the send (R2) |
| No completion within an hour of the send | "Held: no reply yet; check the session" | no resend; the gateway goes on reading the transcript from the turn's baseline, read-only, so a later completion still joins the chat (§7.5) |
| A turn held before anything was typed: the session restarted or changed conversation, or the director's line refused the reply: the session has said something later than the message the chat showed when John wrote, or that message is no question of the discussion's; or, for a reply handed over without what the chat showed, it came too early or was put to a message the inbox does not show | "Held: nothing sent", with Send again | §7.7; the line names no cause, since the hold's reason is read nowhere |
| The send's outcome is ambiguous | "Held: input may have landed; check the session" | never resent |
| The session stops or errors while a turn is saved or sent | "Session stopped 14:40; your message was not sent", or "… sent; no reply". The chat leaves the stream with "Session ended", the unsent text kept as a draft | the discussion code holds a turn whose session fails validation; nothing is resent (UX-9) |
| John answered the question in the pane | the question closes, and the chat leaves the stream as "Answered in the pane" | §7.3; UX-2 |

A turn held before its send always keeps its text, with Send again (§7.7). The chat counts as uncertain only when a turn is held after its send, since its input may have landed (§4.7).

### 7.7 When a session restarts or compacts

A changed identity holds the pending turn, as the discussion code already does. The chat shows a divider, "Session restarted 14:40: new conversation", and beneath it the held message with **Send again**. Send again is John's new act, and since CC-271 it goes by the direct route, whichever held the message. Before that it went by the route that held it (John's decision of 2026-11-14, which amends the coordinator's earlier ruling that it always went by the direct route). A discussion's turn held before its send is retried in the same discussion, as a new turn of it under a key of its own, which the director takes or holds as any reply from the inbox, so that a hold for a reason that still stands, a changed identity among them, holds it again; nothing of it is typed by the direct route, which would send John's bare words without the question they answer. It hands over what the chat shows at the tap of Send again, never what the original named, which once superseded could not be bound again (the coordinator's ruling, for John to confirm). A message that the direct route held (§7.4 step 6) is sent again by the direct route to the session's current conversation, with a fresh identity and baseline, and its reply joins the chat as any direct-route reply does (R5's binding of the current conversation stays on the director's roadmap). A binding opened before a reload and not reused after it (D2) shows the same way (my call; J2 gap 10). The direct route binds no identity, so for any chat it carries the gateway draws the divider, "Fresh context 14:40", when the catalog's `claude_session_id` changes (UX-9).

### 7.8 Chats begun by John

- **With any session.** `POST /v1/chats` opens the chat of any session the catalog lists, hera's or a remote's, and its messages go by the gateway's direct route (§7.4 step 6), which needs no change of the director's. A working Claude session queues the message for the end of its turn; any other session at work takes nothing until John sends again (§7.6). The text is John's own, so copy-not-custody holds. The director's rule against messaging running sessions (`director/POLICY.md`, rule 6) binds the director's automation, not John (d3).
- **From the dashboard** (my call). Chat on any session row opens that session's chat, by the same call. Its first entry is the session's last response, labelled `Last said 14:02`, and the composer opens ready. The chat counts as unread only once the agent replies.
- **With a steward or conductor**, through the direct route, as it first served them. A steward's open questions are pinned as answer bars inside its chat, and its replies to `more` and `digest` land there. This is also how John reaches the director from the app, while the bridge keeps the director's conversation on Discord (§16.5).

### 7.9 A long-form exchange, from the first question to "done for now"

The walkthrough John asked for, as it runs on the gateway's direct route (§7.4 step 6); the times are illustrative.
1. **14:02:10.** `ingest-worker-3` (Claude, on hera) ends its turn with a question that has no options: "Which constraints matter to you for the archive format: size, append speed, or ease of reading by hand?"
2. **About 14:03.** The scanner's pass sees a question and pages it. It is no menu, so the router declines it. The gateway puts the page into the session's chat, `chat:<id>`, as the agent's message, with the question as its last, bold line (§4.3 row 10). It is undeclared prose, so it sits in the rest and nothing rings (§4.5).
3. **14:20.** John works down the stream. Two polls take about 20 s, and the advance lands him in the chat.
4. **14:20.** He reads the message (about 180 words, about 45 s) and dictates "Append speed most, size least. Keep it greppable." He taps Send. The app signs it, and the gateway holds it 3 s.
5. **14:20:05.** The gateway finds the session at its input prompt, takes the baseline and sends the text once: "Sent; no reply matched yet". The chat dims to `waiting on agent`, and John taps Next.
6. **14:21 to 14:29.** The agent works. The live line reads `Working · running tests · 6m`. Nothing notifies John.
7. **14:29:50.** The agent ends its turn: "Done: day segments in JSONL. Shall I also migrate the 2025 archive now? It takes about forty minutes." The gateway matches this completion to John's text, and it becomes the next agent message. The router's prose yes/no recogniser does not card it, because it needs exactly one `?`, at the very end (`discord_qna.py:310`; P-F7). The chat's own loose rule sees an ask that starts "Shall I", so `Yes` and `No` chips sit above the composer (§7.2). The chat returns to the rest at 14:29, unread. It is undeclared, so no push: John decided that a prose question blocks only when its asker declares it (answer 4).
8. **14:33.** In his next pass John opens the chat's row, reads the reply (about 25 words) and taps `Yes`. After the hold, the gateway sends the word as his message at the empty composer. The agent holds the turn again.
9. **15:14.** The agent completes its turn: "Migration done: 365 segments, 4.1 GB, tests pass." It answers John's message, so it joins the chat. It asks nothing, so the chat waits unread in the rest, and nothing notifies.
10. **16:05.** John reaches it, reads it and has nothing to add. He taps Done for now (E on a keyboard). The chat leaves the stream with "Done for now 16:05", and nothing is typed into the session. If `ingest-worker-3` asks another long-form question tonight, the chat comes back at that question's time. Had he answered the 14:29 question at his desk instead, the chat would have left the stream then, as "Answered in the pane" (§7.3).

One exchange costs five to seven taps over three visits (the microphone, Send and Next; perhaps opening the row, then `Yes`; perhaps opening it again, then Done for now) and the text: about 1.2 to 1.6 minutes of reading, thinking and dictating (r2 F3, Long-form; UX-6). Without the chips, the Yes is dictated, about 19 s more. Chats are the expensive items, and the order already puts most of them after the quick ones.

## 8. Notices

John's first request described them as "an inbox that looks a lot like e-mail: just a series of messages to be read". In the one stream they are rows labelled `NOTICE`. What counts as a notice, and whether notices ever interrupt, are my call (decisions.md, "Not yet asked of John").

### 8.1 What counts

From slice 1:
- every scanner page that asks nothing: stalls, errors, stale steward STATUS lines, the keys the scanner withheld and the director's manual pages, about 15 a day (71 stalls and 69 errors from 2026-10-28 to 2026-11-06, u2 F10). A withheld key is a Continue or a recovery that the scanner was about to type by itself and kept back because the session's composer or a live menu holds input; the scanner pages each such hold once, and the gateway reads it from the pass result as it reads the others (contracts C8.10);
- the gateway's own health notices, one per episode, all time-sensitive (d2 §12.8; John, answer 6):
  - `Scanner has not completed a pass for 5 min`, from `last_full_monitor_pass`, and the watchdog's own page at 10 minutes;
  - `<host> unreachable 15 min with <n> open items`;
  - `Router store changed: answers paused on <path> until you approve the refresh` (§12.1);
  - `Refresh failed on hera: <cause> · the iPhone's build expires <date>`, and `Installed build matches no approved commit` (§14.3, §14.4);
  - `Notifications down: Home Assistant unreachable since <time>`, `Home Assistant's limit: <n> of 500 today`, `Notification answer refused: <secret, host or user>` and `Gateway restarted with <n> unsent notifications`, `1 unsent notification` for one (slice 2), shown in the app. The last three also go through Home Assistant, as any health notice does; the first cannot, and no second path carries it (§9.5, §14.1). `Notification answer refused` is one notice for an episode: any answer refused for its secret, its source host or its user raises it, and the episode closes after 24 hours without one, the notice itself staying in the stream until John reads it, since it is the one sign of a forged call (the coordinator's ruling, 2026-11-13; contracts C7.4);
- `Router changed: <n> files, <m> commits · Review`, which is not time-sensitive: answers go on through the approved copy meanwhile (§12.1).

Not notices: a prose question, which is a chat even before the app can deliver one (§4.3 row 10; UX-1); a menu the scanner missed, which is a poll (row 19); a steward's `applied` line, which is a receipt on its item; a conductor's reply, which belongs in its chat; a session's change of status, which is the dashboard's.

Later, and only on John's word: steward posts (SUMMARY at 07:30, `STEWARD … is on`, `paused` and `resumed`, DECISION, DONE, BLOCKED, DISPUTE), `+fleet` posts and broadcasts, from the send log's subjects or from a channel reader under the app's own name, which takes nothing from any session because posts are never claimed (u1 F5). For now there is no mail data (my call; §17), and the dashboard shows each topic's DIGEST.md on demand, which is conductors decision 10's "the digest on demand" (d3).

### 8.2 How notices are produced

From slice 1 they come from the scanner's pass result and from the gateway's own checks. The pass result, `last_full_monitor_pass` in `state.json`, is saved at the end of every pass (`monitor_sessions.py:1897`) and lists every page the pass found: its questions, stalls, stale steward STATUS lines, held keys and errors. The delivery receipts record a page only after Discord confirms it (`deliver_attention`, `monitor_sessions.py:1347`), so reading the pass result brings in a page that Discord failed to take (completeness critic 9). The gateway keys each page as the scanner does, the sha256 of `[session identity, item]`, so a page that stays through ten passes is one item. R3's attention journal, written before the Discord dispatch, is to replace the parse of a file the scanner rewrites in place (§3.1, fact 5); it is not built yet (§16.6), and the scanner now writes `state.json` whole, so the gateway reads the pass result. A notice's id is the scanner's dedupe key (§4.9).

### 8.3 How a notice is read and leaves

- **It stays unread until John handles it**: Next on its screen, a full trailing swipe, E, or Mark read on a selection made with the two-finger pan or ⇧ and ⌘ clicks (r2 F2.7). Only notices can be marked read in a batch, one call with one hold and one undo (§12.5; UX-11).
- **Neither scrolling past nor merely appearing on screen marks a notice read** (the drafter's call, after d1). r2's feed marks notices seen on scroll and d3 marked them read once on screen; either would let a notice John never read leave the stream.
- **A notice whose condition clears resolves itself** into the history with its reason: "progress resumed 14:40", "running again", "STATUS fresh again", "hold ended". That is the playback's "the session resolved it some other way", applied to notices (d1).
- **A notice that needs a hand offers it**: Pane and Chat on its screen.

```
NOTICE · director · hera · 3h                      Pane  ⋯
ledger-semantics: no meaningful pane progress for 30 min
(since 11:31)
Last said 11:29: "Running the long proof search; this
may take a while."                              (scrolls)
══════════════════════════════════════════════ pinned ════
[ Next ]                                          Chat
```

### 8.4 Interruption

A notice never interrupts unless it is time-sensitive (John: "Anything that states that it's time-sensitive or is blocking other work. Otherwise, I can wait until I look."). The time-sensitive ones are the health notices of §8.1 and anything a producer declares time-sensitive. The health notices mean the stream itself may be incomplete, so they bear directly on John's "confidence that I'm not missing anything". Conductors decision 4 says paging is "questions only, never digests". The watchdog already pages Discord with a mention today, and John confirmed on 2026-11-07 that his rule covers such alerts: he chose "Only when stated, plus the health notices" (answer 6).

## 9. Notifications

### 9.1 The policy

The playback: "Only blocking or time-sensitive items notify; everything else waits quietly. A notification is answerable in place for polls of up to four options and yes/no, and it disappears when the item is answered anywhere." John's first request had him notified when messages arrive (decisions.md's summary of it); his later rule narrows that, and this design follows the later rule.

The app cannot notify by itself. A free personal team has no push of its own, and nothing can wake the app when a question arrives (answer 13; r4 F3, F8). So the gateway sends each interrupting item to Home Assistant, and Home Assistant's companion app notifies John's iPhone (John, answer 14). Items that may not interrupt are never sent: they wait in the app, which syncs whenever it opens (my call, with r5 Implications 4).

| Item | Notifies? | Level | Sound |
|---|---|---|---|
| Blocking poll or yes/no | yes, after §9.2's checks | active for the first in a 3-minute window per stack, passive for the rest; above five, one active summary (§9.2) | the active one only |
| A chat message whose question is declared blocking | yes | as above | as above |
| An item its asker states is time-sensitive, and the gateway's health notices | yes | time-sensitive | yes |
| A question that is not blocking, a chat reply, a notice that is not time-sensitive | no | — | — |
| An answer from a notification whose outcome is not `recorded` | a replacement under the item's tag (§9.3) | passive | none |
| An item resolved after its notification | a replacement under its tag, then a clear (§9.7) | passive | none |

Why blocking is active and not time-sensitive (the drafter's call, d1). Apple reserves Time Sensitive for what is "happening now or will happen within an hour", and iOS keeps asking whether to allow it (r2 F4.1). Used for every blocking question, it would be switched off within a week, and the switch is Home Assistant's, so his home's own alerts would lose it too. With this split, John's Focus modes stay his quiet hours: active notifications wait behind a Focus, and time-sensitive ones break through (§9.6). r5 suggested sending blocking items time-sensitive; this design keeps them active, because answer 6 gives that level only to what is stated and to the health notices. The stewards have no quiet hours (u1 F2), and the app needs none of its own. A deadline alone never breaks through: John chose "Only when stated, plus the health notices" (answer 6), and a deadline shows as an orange mark. No item uses Home Assistant's critical level.

### 9.2 Keeping it quiet

The drafter's call (d1, d2):
- **A 20 s debounce.** An item that resolves within 20 s never notifies. The router's store does not record resolve times, so the gateway records them from the first day, and the debounce is tuned from them.
- **Presence.** No notification for an item whose session John is at: an attached terminal in agent-deck's `viewers` whose `activity` is under about 60 s old (u2 F13). None while John is using the app on any of his devices, judged by a touch in the last 60 s that the app reports on its stream, a key press in the app on any device with a hardware keyboard, text he types into one of its fields on any device, and on a Mac a click in it too; an app left open on an iPad, or on a Mac, does not count. Time-sensitive items are never held back, and when presence lapses with a blocking item still open, the notification held back for it goes out (P-F6).
- **Bursts.** Within a 3-minute window per stack, the first blocking notification is active, with sound, and the rest go passive: answerable from Notification Center, without lighting the screen. Above five in a window, one active summary goes instead, "12 blocking items from andoria-08", with only Open, which opens the stream. When a host returns, the scanner resumes or Home Assistant is back, the items that should have notified meanwhile arrive as one such summary (r2, notification rules; UX-12).
- **One notification per item, and one recorded return.** An item notifies when it arrives, and again only at a steward's 4-hour re-page, its recorded design (u1 F2), under the same tag, so the second replaces the first. A deadline sends nothing (John, answer 6). One more case sends again: when an open item's question changes after its notification, so that its display digest differs from the one the notification showed, the gateway voids its nonces and sends a fresh notification under the same tag with new ones, passive and counted against the day, so that the buttons always match the text beside them (the coordinator's ruling, 2026-11-13; contracts C7.8).
- **The iPhone only.** The notifier addresses John's iPhone through its companion app. The Watch shows what the locked iPhone receives, and the iPad shows items in the app and is never notified (r5 Implications 7).
- **The daily limit.** Home Assistant's relay allows 500 notifications a day per device, reset at midnight UTC. Local Push at home does not count against it, and neither do commands such as a clear (r5 F5). The gateway counts every notification it sends, since it cannot tell which went by Local Push. From 300 in a day, bursts collapse into summaries at once. From 450, only health notices and one summary an hour go out, and the freshness line says so. A rate-limit error that Home Assistant's script reports raises a health notice (§9.5). A report counts as the rate limit only when its detail names it; any other is read as a failed notify, since Home Assistant's package reports every warning of the companion app under that kind (the coordinator's ruling, 2026-11-13; contracts C7.4).

The volume: at most about 70 question notifications on an average day (r2 F1.1), fewer after the debounce and the presence check, plus the replacements of §9.7. Today John is pinged 76 to 213 times a day (u2 F10).

### 9.3 Answering in place

Home Assistant's companion app gives each notification its own buttons, set per send, with nothing registered in advance (r5 F5). A button runs in the background without opening any app, or asks for the unlock first (`authenticationRequired`), or takes text (`behavior: textInput`), and it may be styled `destructive`. A tap fires a `mobile_app_notification_action` event in Home Assistant, and an automation forwards it to the gateway (§14.2). The rules below are the drafter's call, after r5 Implications 5, except where marked.

**The text.** The title is the row's: `POLL · nix-steward · hera`. The body holds the ask, then every option's key and whole label, then the default line: `pin nixpkgs to 24.11? ★A pin · B follow unstable · default by 17:00Z: hold`. A risky or protected item's body holds its command or action whole, both ends intact (§6.7). A notification's text and buttons stay under about 3 KB, inside the 4 KB that Apple's push service carries at the last hop (r2 F4.8). An item whose ask, options or action would not fit whole gets Later and Open only. Nothing is truncated, since the answer is bound to the text John read (§4.9; P-F10). A Positron item says only "Positron item" (§13.13).

**The buttons.** At most four, as Apple's guidelines advise, though Home Assistant allows about ten. Home Assistant's own snooze actions are trimmed in its settings so they do not crowd them (r5 F2, Implications 5). A button's title is its key and its label when the label fits whole in about 20 characters, else its key alone, which the body spells out. A double tap on the Watch fires the first nondestructive button (r5 F2), so the order follows John's answer 12 and the guard of §6.7 (my call):

| Item | Buttons, in order | Watch double tap |
|---|---|---|
| Routine yes/no with a recommendation | the recommended answer ★, the other, Reply where the form takes text (not until R6 takes a notification's message: see Reply, below), Open | the recommended answer |
| Routine poll of 2 or 3 options with a recommendation | the recommended option ★, the others in order, Open | the recommended option |
| Routine poll of 4 or more options with a recommendation | the recommended option ★, the next two in order, Open, which reaches the rest | the recommended option |
| Routine yes/no, or a poll of 2 or 3 options, without one | Later, the answers in order, Open where room remains | Later |
| Routine poll of 4 or more options without one | Later, Open | Later |
| Risky or protected yes/no, its action whole in the body | Later, No, Yes, Open; No and Yes `destructive` and `authenticationRequired` | Later |
| Risky or protected poll of 2 or 3 options, its action whole in the body | Later, the options in order, each `destructive` and `authenticationRequired`, Open where room remains | Later |
| Risky or protected poll of 4 or more options | Later, Open | Later |
| A chat message whose question is declared blocking | Later, Reply, Done for now, Open | Later |
| A time-sensitive notice | Mark read, Open | Mark read |
| A Positron item; an item that needs the pane; an item whose text does not fit whole | Later, Open | Later |

**Which buttons need the phone unlocked** (John, answer 1, with answers 12 and 14). A routine answer, Later, Mark read and Done for now run in the background without an unlock, from the Lock Screen or the Watch. A risky or protected answer, and Reply, are `authenticationRequired`, so iOS asks for the unlock first. The risky and protected answers are also `destructive`, so a double tap never reaches them (r5 F2, F11). Open goes to John's app by its URL scheme, `agentinbox://item/<tag>`, and the app syncs and shows the item (r4 F5). A plain tap on the notification does the same, through its `url` (r5 F5). Later dismisses the notification and sends nothing, because the answer automation drops it (§14.2). Where an item gets only Open, or a poll shows only some of its options, the design falls short of the playback's "answerable in place", and §17 lists those shortfalls.

**Reply.** A text button, offered where a free answer makes sense: on a chat message whose question is declared blocking, and on a yes/no whose form takes text (§6.9). Home Assistant returns the text as `reply_text` (r5 F5), and the gateway treats it as the app's Reply or chat message, through the same sanitizer and the same paths (§7.4). A notification names no message of the chat, so the gateway hands over the chat's newest agent message as it holds it when the reply arrives; the button is bound to the ask and the binding, so the same ask asked again is not told apart (the coordinator's ruling, for John to confirm; contracts C7.3). A steward's question offers no Reply in a notification, because its condition needs a letter picked first (§6.4); Open reaches it. A yes/no card's Reply waits for a change of the director's: R6 takes typed text only under an enrolled device's own message (contracts C8.8), so until it takes a notification's, such a card carries no Reply button, and Open reaches its Reply.

**What a tap does.** The companion app sends the event to Home Assistant over the LAN or the tunnel. The answer automation passes the action, the reply text, the action data and the user to the gateway (§14.2), which runs §12.7's checks for answers from Home Assistant. Each button's action identifier carries the item's opaque tag, the choice and a one-time nonce issued for that button, bound to the item, the choice and the display digest of the text the notification showed (§4.9, §12.7). The answer is not held (§6.6). A recorded answer sends nothing more. Any other outcome sends a passive replacement under the item's tag, such as "Unconfirmed: check the pane" or "Not sent: the question changed", and the item returns to the stream with `Check` where §4.7 says so.

### 9.4 The Lock Screen and the Watch

John's rule governs both: "assuming that if I was able to answer, it means that I authenticated myself when I unlocked the phone" (answer 1). With a Watch with Double Tap (answer 12) and Home Assistant as the carrier (answer 14), it reads this way:
- **Routine answers, Later, Mark read and Done for now** run from the Lock Screen and from the Watch without an unlock, as Home Assistant's background buttons. Anyone holding the phone, locked, can give them. That is the cost of answers from the Watch, which John chose (§13.8).
- **Risky and protected answers, and text,** need the phone unlocked. On the Watch, Later comes first on those items, so a double tap only dismisses.
- **On the Watch,** buttons need Home Assistant's own Watch app (r5 F5). A notification reaches the Watch only while the iPhone is locked or asleep and the Watch is unlocked on the wrist (r5 F2). Apple supports text input there, but Home Assistant does not document it, so it is one of the tests (§16.2). Double Tap works on Series 9, Ultra 2 and later (r5 F2).
- **John's app has no watchOS target.** It would cost an App ID and probably the last of the personal team's three device slots (r4 F1, Implications 7). A wrist flick dismisses a notification and leaves the item in the stream.

Setup turns on the Watch's notification privacy (SEC-12) and turns off Claude's and Codex's own phone pushes, which would ring a second time for the same prompt (r1 F2, F8; completeness critic 15). The app blurs its app-switcher snapshot. On the Mac, which keeps no such snapshot and where another app in front is the normal case, the app covers its windows only when it goes to the background and when the screen locks, so that it stays readable beside a terminal (§11); the Mac is never notified.

### 9.5 When hera or Home Assistant cannot be reached

Nothing about it is silent (my call; J2 gap 4; d2 §12.4; UX-10). Four links can fail.
- **The app cannot reach hera**: away from home with the tunnel down, on a network that blocks the tunnel, while another VPN runs on the phone, or when hera is down (John, answer 2; r3 F8). The freshness line reads `Offline · last synced 14:02`, and so do the pane, a review, the roster and the conductors when their call reaches no listener. The answer bar reads "Offline: sends within 10 min of reconnecting", each answer goes to the device's outbox, and its row reads `queued`. On reconnection, an outbox answer less than 10 minutes old is signed and sent, and the strip reads "Sending A, given 14:02 offline"; the gateway re-checks the item's state and the display digest, and the router re-validates the pane. Older answers gather under one "Not sent (n) · Review" row at the top of their run, each re-sent with one tap after the same checks, never by itself. A risky or protected answer is refused at the tap, and its answer bar reads `Offline: answer it when hera is reachable.` in place of the outbox's line: the outbox never holds one (SEC-3). An answer whose call comes back with no reply, as when the connection drops while it is on its way, may be held on hera all the same. A routine answer to an item that is not Positron's then waits in the outbox under its own answer id, so that a replay is never a second answer, and the strip reads `Queued: sends when hera answers`, with Undo, which takes it out of the outbox and cancels any hold of it that a sync then shows. Any other answer may not wait there: it is uncertain, its item stays sending under `Uncertain: check the session`, and a sync settles it, ending it with `Offline: answer it when hera is reachable.` once a sync served 60 s or more after the request shows the item without the answer. A Positron item shows no text and takes no answer until hera is reachable (§13.13). Text John wrote in the app is never dropped: an unsent message, Reply or No, then chat stays in its composer or sheet with "Not sent · Send"; a Reply and a Chat that types into a menu or a dialog never wait in the outbox, whatever the item's risk (contracts C3.3). A message that waits in the outbox when its chat turns Positron leaves it for the chat's composer, in memory, with "Not sent · Send" there and on the strip for 2 s, and is never sent by itself (contracts C1.6). A message or a Send again whose hold hera drops after applying it shows the drop's reason on the strip for 2 s; it stays in its chat as hera marks it, and nothing goes back to the composer (contracts C2.3).
- **The phone cannot reach Home Assistant** when a button is tapped: away with the tunnel down, or Home Assistant down. Whether the companion app then drops the tap or delivers it later is one of the tests (r5 F5; §16.2). A late answer is accepted only while its nonce is unused and unexpired and the item is open and unchanged. Otherwise it is refused, and a passive notification says "Not sent". A second delivery of a tap that the gateway has already taken is refused in silence, since its first delivery said whatever there was to say (contracts C7.3). The item stays in the stream, so only the tap is lost, with a Reply's text.
- **Home Assistant cannot reach hera.** The answer automation's call fails, and the automation then notifies the phone, passive: "Not sent: hera did not answer" (§14.2). The item stays in the stream.
- **hera cannot reach Home Assistant,** or its script reports an error such as the rate limit. The notifier retries for 2 minutes, then raises a health notice. It shows in the app's freshness line, "Notifications down: Home Assistant unreachable since 14:02". No second push carries it: the Bark server that r5 offered for this (r5 F4, Implications 9) is not built (§16.6), and the freshness line and Discord cover the outage. Until Discord's end state, Discord still rings (§16.5). When Home Assistant returns, the items that should have notified meanwhile arrive as one summary (§9.2).

Revocation empties the revoked device's outbox, and revoking the iPhone voids every unused nonce (SEC-3; §13.8).

### 9.6 Delivery, grouping and Focus

The drafter's call, after r5 Implications 5 and 7:
- **At home, Local Push.** Home Assistant's internal URL is its address on the home LAN, and its companion app lists the home SSIDs. On those networks Home Assistant delivers over its own WebSocket, so no third party carries the notification and it does not count against the daily limit. A local notification not confirmed within 10 s goes again through the relay (r5 F5).
- **Away, the relay.** Home Assistant's push service, Google's FCM and Apple carry the notification (§13.6). Home Assistant's external URL is an address the phone reaches through the WireGuard tunnel. WireGuard's on-demand rules keep the tunnel up on cellular and on Wi-Fi other than the home SSIDs, so a background button can reach Home Assistant from the Lock Screen (r5 F11, Implications 7).
- **`tag`.** The item's opaque tag (§4.9), so a re-send replaces the earlier notification and a withdrawal clears it (r5 F5).
- **`group`.** A keyed hash of the asker's session, so a session's notifications stack together; health notices share one group. Like the tag, it tells the relay nothing the text does not.
- **Focus.** A time-sensitive notification breaks through every Focus that allows time-sensitive notifications. An active one waits behind any Focus that does not list Home Assistant among its allowed apps. So setup keeps time-sensitive notifications allowed in each Focus John uses, leaves Home Assistant off each Focus's "Allow Notifications From" list, and sets Home Assistant's delivery to Immediate. His rule then holds whatever Focus he is in (§16.0; r2 F4.7). There is no relevance score and no Focus filter, since the notifications are Home Assistant's, not the app's.

### 9.7 Withdrawal

The playback: a notification "disappears when the item is answered anywhere". The steps are the drafter's call (r5 Implications 6):
1. The gateway sends a passive replacement under the item's tag, with no buttons: "Answered in the pane · 14:21". The card changes in place, without sound or light, and its buttons are gone.
2. It then sends a clear for the tag (`clear_notification`), which removes the card when iOS lets Home Assistant act on it. On iOS that "may require the companion app to have been recently used" (r5 F5), so removal is best effort. A clear does not count against the daily limit.
3. The item's unused nonces are voided when it closes. A tap that still reaches the gateway is a harmless no-op: it finds its nonce void and is answered by a passive "Not sent" under the tag. One that arrives before the close is recorded, while another surface's answer is held or being sent, gets "Not sent: already answered in the pane (B)", or the winner's line (contracts C7.3, C7.9).

So a quiet "Answered in the pane" card can stay until John clears it, which falls short of the playback's "disappears". It is kept rather than sending no replacement, which would leave the original's buttons in place (my call; §17; UX-13). Two thirds of items resolve elsewhere, so a busy day sends about 50 such replacements, inside the limit (§9.2).

### 9.8 What the badges count

The app's badge counts the open blocking items and the open time-sensitive items in the unread stream, on reachable hosts, and nothing else (my call; UX-8; completeness critic 7). Notices that are not time-sensitive, questions that are not blocking, quiet chats and items on an unreachable host never raise it. The app sets it at each sync. It cannot run in the background to update it (r4 F8), so between visits it shows the count as of the last sync. The notifier sets no badge: Home Assistant's badge sits on Home Assistant's icon, and its app resets the badge at launch (r5 F5, Implications 4).

### 9.9 Taps and time from a notification

Model estimates (r2 F3, with 0.8 s to expand and about 1 s to unlock): a routine yes/no about 8 to 9 s; a poll with its question and labels about 12 to 14 s; a routine item on the Watch about 10 to 15 s, unproven until the tests (UX-13); a risky or protected yes/no, its action whole in the body, about 17 to 20 s with the unlock. Open adds the unlock, the app's sync and the reading times of §6.12. Delivery is direct at home and crosses three cloud services away, best effort, with no stated latency (r5 F12).

## 10. The dashboard

### 10.1 What it shows

John asked for a dashboard "showing me all of my current conductors, stewards, topics/channel (in agent-mail) and sessions, their current status -- whether they are working, waiting, paused, stopped, etc. -- the last thing they said or did, etc." On the iPhone it is the Fleet screen, one tap from the Inbox's toolbar; on the iPad it is a group in the sidebar. What needs John comes first (the drafter's call, d1).

```
Fleet                                              ⌕  ⋯
Live · hera 43 · remotes 13 · clio unreachable 2h
NEEDS YOU 3 ─────────────────────────────────────────────
ares-pipeline · hera            menu open             12m
  said 14:02 "Write the migration for file (2) only…"
ingest-steward · hera           2 waiting on you       4m
  tick 15 · open 6 · active 2 · last post 20m ago
STEWARDS AND CONDUCTORS ─────────────────────────────────
nix-steward   +nix-config  ok · tick 15 · 1 open · 0 you
director      Codex        running · last scan 40 s ago
TOPICS ──────────────────────────────────────────────────
+nix-config   12 posts in 7 days · last 18:48Z · 3 members
SESSIONS · HERA ─────────────────────────────────────────
Working  ledger-semantics   doing: running tests 6m   now
Idle     mail-dev           said: "Pushed a59751f…"   41m
Limited  pi-translate       usage limit, resets 16:00  2h
Stopped  21 ›
SESSIONS · ANDORIA-08 ···
```

Sessions sit under their host, hera first. Needs you lists every session whose word is Needs you, a steward's and the director's included, oldest activity first, and its count counts those sessions; a session listed there is not listed again under its host, and a steward or the director keeps its row in Stewards and conductors too. The director's and the stewards' sessions show under Stewards and conductors, not again under their host, when their conductor names them; a director's or steward's session that no listed conductor names (while conductors are not enabled, for one) shows under its host, marked; a conductor that is neither shows among its host's sessions, marked as a conductor, and a chat with it goes by the direct route like any session's (§7.4; the coordinator's ruling of 2026-11-12). Archived sessions are hidden and counted in their host's line. Hosts carry their own marks, unreachable or mail paused, apart from the sessions' words. A session whose host has no Host row the app can read is drawn in a section of its own after the hosts', headed `Sessions · {host}` from the session's own `host`, and judged by a remote's period, 60 s. The dashboard is the app's second root beside the stream, and the whole of it is held in memory only (§13.13).

### 10.2 The status vocabulary

agent-deck's words map only roughly onto John's, and its "waiting" mostly means idle: 12 of 15 waiting sessions sat at an empty prompt (r1 F28). The dashboard uses nine words of its own for sessions, and marks hosts apart from them. Each carries its reason in small text beside it, and colour never carries the meaning alone (the drafter's call: d1's vocabulary with d3's "Limited"). The gateway derives each session's word and its reason, a fixed line that quotes nothing a session wrote, and the app shows both as they stand. When more than one word applies, the first in the table's order wins: Unreachable, Needs you, Error, Limited, Paused, Stale, Working, Idle, Stopped. Unreachable comes first because every other value of the row is then as of the host's last listing (the coordinator's ruling of 2026-11-12; contracts C3.8 holds the rule and its lines).

| Word | Meaning | Derived from |
|---|---|---|
| Unreachable | Its host did not answer | the latest listing of its host failed; the row keeps that host's last listing, greyed (§10.4) |
| Needs you | Its work stops until John acts | an open poll, yes/no or chat from this session in the unread stream; or a steward's STATUS with `waiting-john` above 0; or substate `interactive-menu`, shown "menu open, not yet in the inbox" when no item exists. A notice never counts: a stall notice makes the session Stale |
| Error | Broken | `error`, or substate `auth-401`, `account-blocked`, `process-exited`, `unknown-exit` or `model-unavailable` (u2 F13), in a session not stopped |
| Limited | Waiting on a usage or model limit | substate `usage-limit` or `model-limit`, with the reset time when the scanner scheduled one |
| Paused | Paused by John's recorded act | a steward's `pause`, once S4 records it (approved, my call; §17). Until S4 lands in the steward's text, a paused steward reads Idle or Stale |
| Stale | Alive, but silent past its rhythm | a steward whose STATUS is older than two ticks; a running session with no pane progress for 30 minutes (an open stall notice) |
| Working | Doing its own work | `running` with substate `running`, or background work that holds the turn: `background_work.kind` naming a workflow or an agent, or work of a kind agent-deck does not define |
| Idle | Turn finished, nothing asked | `waiting` or `idle` at its prompt; or a session whose only background work is a shell, a monitor or a watcher, such as a steward's doorbell or tick or a test run in the background, whose reason still says what runs (u1 Implications) |
| Stopped | Not running | `stopped`, or `queued` for its group's capacity, in a collapsed group |

Working and Idle follow one rule, the one R2 gives a chat's readiness (contracts C8.4): a session that a chat can type into is never called Working (the coordinator's ruling of 2026-11-12). A remote's row carries no `background_work` and no `conductor_name` (agent-deck's `internal/session/ssh.go`), so a remote session's background work is read from the words its `substate_detail` begins with, which is weaker and follows agent-deck's version.

agent-mail's pause file is per host and unsynced, and it stops only that host's sends and doorbells, so it says nothing about whether a session works. It shows as a mark on its host, "mail paused on hera", read from the `paused:` line of `agent-mail doctor` on hera alone: the gateway has no ssh path of its own to run `doctor` on another host, so other hosts show no mark. `doctor` exits 1 whenever it reports anything, which the gateway reads as findings, not failure (agent-mail README:124; P-F18).

### 10.3 The last thing said or did

Each row shows one line, the doing line while the session does work of its own that it names, else the said line (the drafter's call); a background shell, a monitor or a watcher alone is no such work and is not shown in the row, which then shows the said line, while the session's detail shows it (contracts C3.7, C11.9):
- **said**: the first line of the session's last response, from `agent-deck session output --json --if-version`, read only for the rows on someone's screen (§10.7). The version check keeps polling cheap, and a JSON read leaves no "result read" record (u2 F14);
- **doing**: `substate_detail` or `background_work`, sanitized and cut short; for a shell, a monitor or a watcher only its kind, never its task or command line (SEC-11);
- **for a steward**: STATUS's fields and last post (its newest decisions, the D-n, the q-id, the letter and who decided, show in its detail);
- **later, and only on John's word**: the newest send-log row from that sender. For now there is no mail data (my call; §17).

The reader keeps only named fields of agent-deck's output and drops `command` and any environment, so they are never stored, synced or shown (SEC-11). Of `background_work` it keeps only its named sub-keys, and its task passes the sanitizer and a cap, as `substate_detail` does. The parser accepts all three timestamp forms seen in `last_activity_at` (u2 F13).

The snapshot itself carries no said or doing line, for any session: the app asks for them for the rows it shows, and a session's detail serves them with its whole last response. So the snapshot changes only when something the rows show changes, and it holds no Positron session's words but its title (§13.13).

### 10.4 Staleness

Every value shows its age. A value older than three refresh periods of its source turns grey and reads `as of 14:02`; the snapshot names each source's period and the time of its last good read, so that the app judges the age itself. The sessions of an unreachable host keep their last listing, each as of that listing and greyed. The header line carries the feed's own health: hosts listed, hosts unreachable, the scanner when it is silent, mail paused on hera, and any of the fleet's three readers that failed (channels, doctor, session output); a listing that fails shows as its host unreachable, and the scanner's last pass also shows on the director's row (the drafter's call, d1). An age is judged against the snapshot's own time, not the device's clock, and the app reads the snapshot every 30 s while the Fleet is shown, so a quiet fleet neither freezes nor greys (contracts C3.7).

### 10.5 Conductors, stewards and topics

- **Conductors** take only their names, and whether they are enabled, from `agent-deck conductor status --json`; each conductor's session, title, host and running state come from the session of hera's listing whose `conductor_name` is the conductor's (u2 F13). The director and the stewards are listed as conductors; any other conductor is listed among the sessions, marked as one.
- **Stewards** add their STATUS fields (tick, open, active, waiting-john, last post, doorbell), the staleness rule, Paused from S4's stamp, their open questions with answer bars inline, TOPIC.md's purpose and members, their newest decisions, and DIGEST.md on demand, its text read only when John asks for it and cut at 32 KB; the typed Digest of §10.6 stays beside it (the coordinator's ruling of 2026-11-12). Why Read DIGEST.md failed shows under its button.
- **Topics and channels, without reading mail** (my call; J1 gap 8). `agent-mail channels`, run with no name, writes nothing and prints, within 8 KB of text, each channel's purpose, its posts in the last 7 days, its last post and its listed subscribers (u1 F8). Stewarded topics add their files. Its text has no version, so a read whose form the gateway does not know raises a failed source in the health view and keeps the last good topics, rather than showing none. That covers John's "topics/channel (in agent-mail)" and each topic's last activity without opening a message or the send log. The per-topic counts of unread and unanswered mail (`steward-signals traffic --json`) read the send log, so they stay out with it (my call; §17).
- **Never** `agent-mail pending NAME`, `steward-signals signals` or `probe`, because each of them writes (u1 F9).

### 10.6 What the dashboard lets John do

My call (decisions.md, "Not yet asked of John"):
- open a session's detail: its status word and reason, its open items with their answer bars, its whole last response rendered as Markdown with its time, what it is doing, the pane and a composer;
- open a steward's detail: its STATUS, Stale and Paused, its open questions with their answer bars, its purpose and members, its newest decisions, Digest, and DIGEST.md on demand;
- Pane (§6.9);
- Chat (§7.8), by the direct route for any session (§7.4);
- for a steward, Digest: the app types `digest`, one of John's own words in the steward's grammar (u1 F3), and the digest arrives in the steward's chat.

Of a session's open items its detail draws every one but its own chat as a panel; the chat is the foot's Chat. A notice's Next there marks it read; a panel whose answer has settled, or whose item has left the stream, shows its line and no Next, on a steward's detail too.

The first version offers no stop, restart, launch, pause or resume. A tap on a phone that stops an agent mid-task should come later if at all, and `director/POLICY.md` rule 5 reserves stop and restart to John's explicit word. A steward shows Paused when its state says so, and John pauses or resumes it by typing `pause` or `resume` in its chat, behind the control's confirmation (§6.4). The coordinator's ruling of 2026-11-12 keeps this, listed for John as a decision he may reverse. The question is revisited after a month of use.

### 10.7 Refresh

The gateway reads, on hera (the drafter's call):
- `agent-deck list --json` every 10 s at all times, from slice 1, since withdrawal and the missed-menu rows depend on it; a listing took 0.21 s on hera (P-F13). It covers hera only;
- `agent-deck remote sessions <host> --json --with-errors` every 60 s, so remote sessions are seen at that pace;
- `conductor status --json` every 30 s;
- the steward files when their mtime changes, checked with each of hera's listings;
- `agent-mail channels` every 60 s; it writes nothing and costs one local process;
- `agent-mail doctor` every 5 minutes, on hera only. agent-deck's `health --json` is not read: the header's hosts and scanner come from the listings and `state.json` (the coordinator's ruling of 2026-11-12);
- `state.json` when its mtime changes, its usage-limit reset jobs and pane-progress watch included, and the attention journal after R3;
- `session output --json --if-version` only for rows on someone's screen, at most once a minute per session. The app names the rows it shows by asking for their said lines, at most 50 at once, and that request is the only signal; at most four reads to remote hosts run at once, since each crosses ssh. A session is on screen while any of its rows is; a Fleet whose window is covered, in the background or idle has no row on screen.

The snapshot's revision moves only when something it shows changes, never with a session's activity time, which the app ages itself. A stream event carries only the new revision, and a device that shows the Fleet reads the snapshot again, and every 30 s while it is shown, so that ages and greying stay true on a quiet fleet.

Once the director turns on agent-deck's event bus (`[macapp] status_events = true`, u2 F11), status changes can arrive as events instead.

From an item, the session's name in the header opens its detail in one tap. From the Inbox, three taps reach a chat with any session: Fleet, the session, Chat.

## 11. iPad and the Mac

Three columns and keyboard-first operation are my call (decisions.md, "Not yet asked of John"). The layout is d1's, after r2 F8. The iPhone comes first (John, answer 7: "iPhone first"), so the iPad's layout is finished after the iPhone's, in slice 1's hardening week (§16.1).

| Column | Content |
|---|---|
| Sidebar | Inbox and its count; Read; Fleet, with Needs you, Stewards and conductors, Topics and Hosts; later, saved filters |
| Content | The stream, or a Fleet table that sorts by status, host or last activity |
| Detail | The item screen, a chat, a session's or a steward's detail, or a topic |

An inspector, toggled with ⌥⌘I, shows the selected item's session: its status, its last response and its pane, the first two from the session's detail (§10.6). While the detail column shows that session's pane pushed over the item, the inspector draws no second pane of it, so that hera reads the session once every 2 s, not twice. The selection stays highlighted in every column. At narrow widths, in Slide Over or a small Stage Manager window, or a Mac window narrower than the three columns need, the view collapses into the phone's stack with the stream in front (`preferredCompactColumn`). An empty detail column never stays in front of that stack: the stream comes in front in its place.

**How it differs from the phone** (the drafter's call):
- The stream and the item are on screen together. Answering moves the selection to the next item, and the detail follows. The pinned panel sits at the foot of the detail column.
- Keys come first, and every command is also on screen and in the menu bar, which iPadOS hides until it is revealed (r2 F8).
- The pointer highlights rows on hover, and a right-click opens the same menu as the swipes.
- A chat or the Fleet can open in its own window, and the stream can sit in Slide Over beside a terminal, so John can answer and watch a pane together. Closing such a window, by the Fleet's Done, by going on from a chat or at a revocation, destroys its scene session, so that it is not restored at the next launch, and the window draws nothing from the moment it is closed.
- The iPad is never notified: Home Assistant notifies the iPhone only (§9.2).

**The key map** (the drafter's call, d1 §11.3 from r2's proposal). It ships in slice 1 (J1). Bare letters act only while the list or the item has focus and no text field is active. The keys reach the screen in front through a UIKit first responder that the screen holds while nothing in it is being typed, and through its window for a press no responder took, since SwiftUI's keyboard focus was not found to reach a screen of buttons or the iPad's detail column; while a sheet, a dialog or a menu is presented over the window, only Escape acts on the window behind it, and the sheet's own keys, as a Reply's ⌘Return, act in the sheet. Every command also appears in the menu bar through `commands` and `FocusedValue`. A bare key's command takes no automatic repeat, so that a digit held down never answers each item the pass brings. The map is tested with Full Keyboard Access.

In the columns one screen holds the keys, by the screen on top of the detail column: an item or a chat there holds them; under a session's detail, a steward's detail, a topic or any other screen, and with the column empty, the stream or the Fleet beside it holds them, J, K, Return and O acting on the list and C and P going to the session or the steward whose detail is on top; beside the history the screen on top holds its own; in a narrow window the screen in front holds them. In the Fleet, C and P act on the session or the steward the detail column shows on top, over that detail, and with neither there on the selected session's row; a chat asked from the list arrives only if the detail column still shows what it showed when C was pressed.

| Key | Action |
|---|---|
| J or ↓, K or ↑ | Next or previous item, without marking anything read |
| Return or O | Open the selected row |
| 1 to 9 | Choose option 1 to 9 (a steward's A to D, in order; UX-17) |
| Y, N | Yes, No |
| Return, after an answer key on a risky or protected item | Confirm it (§6.7) |
| R, C, P | Reply, Chat, Pane |
| E | Mark read (a notice or a question), or Done for now (a chat) |
| Space, ⇧Space | Page the context down or up |
| Z or ⌘Z | Undo the last write within its hold (§6.6) |
| ⌘Return | Send, in a chat or a reply |
| ⌘⇧Return | Send, then go to the next item |
| ⌘K | Command palette: any action, any session, any item by id. The palette's highlight follows its entry when the fleet's read lists others before it |
| / or ⌘F | Search |
| ⌘1, ⌘2, ⌘3 | Inbox, Read, Fleet |
| ⌥⌘I | Inspector |
| Esc | Close a sheet, leave the composer, go back. Escape goes back from a session's detail, a steward's detail and a topic while something lies under them in a stack: on the iPhone and in a window of its own at any depth, in the columns for a screen pushed over another where the list does not hold the keys, and in a narrow window from the detail column's own screen; from a screen pushed over another in a narrow window Back is the navigation bar's |
| ? | Show the key map |

With a keyboard, a poll is J to look and a digit to answer, while the hold runs as John reads the next item. The time stays bound by reading, about 12 s for a question with its labels; keys save about 0.1 s an item. What the iPad really adds is the stream and the item side by side, the inspector's pane, and typing at about 55 words a minute instead of about 36 for replies and chats (r2 F3.4).

**The Mac** (the coordinator's ruling of 2026-11-12, for John's goal of one app on iPhone, iPad and macOS). The Mac app is a Mac Catalyst build of the same target, one codebase, first with "Scale Interface to Match iPad", so that it is the iPad's layout above: the three columns, the inspector, chat windows and the key map, with every command in the menu bar. It differs where a desktop does:
- **Pairing** takes the `agentinbox://pair` link opened, by `open '<link>'` at hera's terminal or a click, or pasted into the pairing screen, since the Mac has no camera to scan with; the link is the same, and so are the factor at hera and the comparison code (§13.3). With both builds on the Mac, the link is opened by the build meant, `open -a '<its app>' '<link>'`, or pasted, since the two share the scheme (C6.1).
- **Two builds, two gateways.** The Debug build pairs with the development gateway and the Release build with production, each with its own keychain service and store, so that a Debug pairing never replaces the Release build's keys.
- **The roster key** is guarded by Touch ID where the Mac has it; on a Mac without Touch ID, such as hera, by Apple Watch approval where the Mac offers it; and where it can make neither, by the login password, and the roster marks that device so (§13.3).
- **Privacy guards for a desktop.** The cover shows only when the app goes to the background and when the screen locks, not whenever another app is in front (§9.4), and Positron text is dropped then and after 10 minutes with no click or key press in the app (§13.13). Out of the front, a change of network path waits for the app's return, which relearns the path, so that a locked or hidden Mac makes no sync and sends no answer (§13.7).
- **Presence.** A Mac in use counts as present: a click or a key press in the app is a touch, as a key press is on an iPad or an iPhone with a hardware keyboard (§9.2). Text John types into one of the app's fields is a touch on every device, whatever keyboard it comes from; text the app itself puts into a field, as a message put back in the composer, is not, so that it neither reports him present nor ends the idle purge (§13.13). A field's write counts only when it changes the field's text, and the Reply sheet's field is one of these fields.
- **Sandboxed**, with only the network client entitlement, so that its store sits in its own container, which its Debug and Release builds share, each with its own store directory and keychain service.
- **The Dock badge** counts as the app's badge does on the iPhone (§9.8), and asks the system's notification permission for it after pairing, as the iPhone does; the Mac is still never notified.
- **No shake.** Undo is the strip's button, Z or ⌘Z.

The Mac is never notified (§9.2). Its builds run and are tested on hera against the development gateway. Its install by hera's refresh, under §14.4's rule that only approved commits are installed, is the last of its work, and its contract is written with it.

## 12. The gateway on hera

### 12.1 What it is and where it lives

The coordinator recommended it on 2026-11-06 and John did not object: a small gateway on hera that wraps what exists, which is the scanner's typed question records with their 12-hex ids, `discord_qna.answer` and the agent-deck CLIs, at the two Discord seams, publishing and answer intake; a Python service run as a launchd agent like the bridge (my call). Two details of that call have changed. The gateway gets its own repository, shared with the iOS app, and its own venv, not the conductor's (my call, after J1, J2 and d3): it needs `cryptography`, which the bridge's venv lacks, adding it there would put the bridge at risk, and the director commits to its repository several times a day. And where the call bound it to localhost behind a tailnet front end, John's answer 2 puts it on hera's LAN and WireGuard addresses (§13.1).
- **Calling the conductor's code.** The gateway calls the conductor's modules as the bridge calls the router: by subprocess, under the conductor venv's interpreter, with JSON on stdin.
- **The code it types through is a copy John approved** (SEC-9; John, answer 5). The gateway runs a vendored copy of the modules it calls and of those they load at runtime: `discord_qna.py`, `notify_discord.py`, `direct_threads.py` and `thread_transcript.py`, and two that the earlier draft's pin missed (builder check 2). The router imports `monitor_sessions.py` for the identity check before every keystroke (`discord_qna.py:443`, `direct_threads.py:70`), and sends `pi_goal_context.py` to a Pi session's host to read its form (`discord_qna.py:486`). The copy is taken from git objects at a commit John approved, never from a working tree. Each module finds its store beside itself (`discord_qna.py:18-19`, `direct_threads.py:17-18`, `monitor_sessions.py:27-29`), so a launcher keeps the copy's code its own and points its data at the live director directory, and a test proves that the copy and the scanner read and write one store (§18). Before each write the gateway checks the copy's files against the approved commit's hashes, and the live stores' schemas against the ones that commit expects.
- **Refreshing the copy.** Since the repository's first commit on 2026-11-03, the six files have changed in eleven commits: the snapshot that began the repository, one on 11-05, and nine between 05:33 and 09:45 on 11-07 (completeness critic 3). So a director's commit does not pause the app. Answers go on through the approved copy, and the stream gains a notice, `Router changed: 3 files, 4 commits · Review`, whose screen lists the commits, the changed files and their diffs. John approves the refresh there, from his unlocked phone, or at a terminal with `agent-inbox approve-router`. The phone approves the review's head, the commit whose diff the screen shows, and never a commit picked from the list, which names only the commits that change the six files: its question names the head, `Approve 2f9b1d6?`, it is offered even when no listed commit remains, since approving the head is what clears the review, and the review is read again after every attempt. While any diff of the review holds masked or invisible content, the phone offers no Approve, and reads `Masked or invisible content in the diff: approve it at hera's terminal.` in its place. The gateway then takes the new copy from git objects and records the commit in the audit chain. Writes stop only on drift: when a store's schema no longer matches the copy, or the copy's files no longer match their hashes, writes on that path pause, reads go on, and a time-sensitive notice asks for the refresh, which John can approve from the phone. A question whose form the copy no longer reads is refused by the copy's own checks, as any changed form is.
- **A separate process.** A fault in the gateway never stops Discord. A bridge restart stops only chat delivery in the app.
- **Its state** lives in `~/.local/share/agent-inbox/` (mode 0700), outside the vault and outside `~/Mailbox`.
- **Beside Discord.** The app adds a second front end at the two seams rather than replacing Discord's. Discord's end state keeps Discord's, silent, as the fallback for lapsed builds (§16.5).
- **Its listener**, from slice 1: TLS on hera's LAN and WireGuard addresses, under the gateway's own certificate, which the app pins at pairing (§13.1). There is no separate front-end process. Any process on hera can connect too, so the device signature is the gate for the app's requests, and §12.7's checks for Home Assistant's (SEC-15).
- **Its stack**: asyncio with aiohttp, the library the bridge already uses (the drafter's call).

### 12.2 Components

The drafter's call (d1 §12.1, d3 §12.1):
1. **Readers**, all read-only: `discord-qna.sqlite3` and `direct-threads.sqlite3`, opened with `mode=ro` and never `immutable`, retried on a lock; `state.json` when its mtime moves, its pass result included (§8.2), retried on a parse error until R3 lands, and the attention journal after it; the steward files, their question records among them (S1); the declarations in hera's spool (§4.4), the one source it also removes from, each file once judged; agent-deck's listings, keeping only named fields; transcripts, through `thread_transcript.py`.
2. **Sanitizer and shaper**: one sanitizer at ingestion over every text field (§13.7; SEC-11), then §4.3, §4.4 and the risk rules of §4.6.
3. **Item store**, `inbox.sqlite3` in WAL mode, mode 0600: items, the append-only event log, answers, chats and their messages, devices, the notifications sent with their nonces' hashes, noise reports and the audit.
4. **Withdrawal engine**: §4.8.
5. **Executors**: the router caller for cards, through the router copy (§12.1), and the conductor sender for chats and stewards. Each target session takes one answer at a time. The undo hold lives here, persisted (§6.6).
6. **Notifier**, from slice 2: Home Assistant's webhook for interrupting items, with their tags, buttons and nonces, the withdrawals and the daily count (§9, §14.1). It is off until `gateway.toml` carries its whole configuration.
7. **API**: HTTPS on hera's LAN and WireGuard addresses (§13.1), plus server-sent events, and the answer intake for Home Assistant on the LAN address (§14.2).
8. **Fleet collector**: §10.7. It builds one snapshot from agent-deck's listings and `conductor status`, the steward files, `state.json`, the store's open items, `agent-mail channels` and hera's `agent-mail doctor`; derives each session's status word and its reason (§10.2); keeps a revision that moves only when the snapshot's content does; and keeps the cache of last responses that the on-screen reads and the details are served from, each session read at most once a minute for the rows on screen.
9. **Health**: §12.10.
10. **Audit**: §12.9.
11. **Command-line tools**, run by John in his own terminal: `agent-inbox pair` (which needs a factor no johnw process can produce, §13.3) and `pair --rekey`, `revoke`, `disable` and `enable`, `approve-router`, `approve-build`, which names the commit hera's refresh may install (§14.3), `audit verify`, and `noise`.

### 12.3 What each part of the system must change

The changes are the drafter's call (d3 §4.9, with the judges' corrections). How the director's are written and reviewed is John's answer 5: a dedicated build session writes each with tests, the director reviews it against its work in flight, and John gives his word before the reload. His answer names R1 and R2, and R3 to R9 follow the same course (the drafter's reading). Through slice 1 the director keeps the router's JSON input and the discussion store's turn schema stable. Each change lands as its own commit, so it can be reverted alone, R6 and R8 together (§12.11). Nothing changes in agent-mail or agent-deck, the bridge changes only at Discord's end state, and Home Assistant gains only H1. R3, R4, R9 and the scanner's part of R7 are deferred, and §16.6 says why; their rows below say what each is.

| Id | Change | Owner | Slice | Size | Word needed |
|---|---|---|---|---|---|
| R1 | `discord_qna.answer` takes `principal: "app"`. It finds the row by `question_id`, skips the Discord author and channel check because the gateway has verified the device, and refuses unless the label John chose equals the snapshot's (`expected_label`; SEC-5). It records `reply = app:<device>:<path>:<answer_id>` and writes the device's signature material to task-log.md (SEC-2, SEC-8), returns the stored outcome when the incoming reply equals the stored one, and returns `{status, reason}` for every outcome. It never accepts `publishing`, and `publish()` resets only `… WHERE id=? AND status='publishing'`, treating a row already answered as done, not as a Discord failure (P-F3). Everything from the live re-validation on is unchanged. It follows the `policy_approval` path (`discord_qna.py:677-704`) | a build session; the director reviews | 1 | about 50 lines, with tests | John's, before the reload |
| R2 | `direct_threads.submit(discussion_id, body, event_id)` with a command-line entry; the conditional claim `… AND state='received'`; a prompt that names its surface; for an app turn, `outcome()` posts only "Continued in the agent inbox" (SEC-13); for a discussion with no thread, `outcome()` and the wait notes post nothing, and the wait reason is recorded on the turn's row (P-F9); readiness judged by substate (P-F19). App turns are exempt from the 30-minute expiry, which counts from a turn's creation and runs before the worker looks at the session, so today it drops a turn queued behind another as soon as that one completes, and any turn to a session that works longer (`direct_threads.py:340-353`); the hour allowed for a completion counts from the send, not from the turn's creation (`:387`) (completeness critic 4); and the handover of what the chat showed (§7.4 steps 1 to 3): `submit` takes the director's own name of the question the chat ended with and keeps it with the turn, the worker binds a turn that has it by identity and holds it, nothing typed, where that question is superseded or is none of the discussion's, a turn without it keeps the 20 s rule, and a marker tells the gateway that the copy takes it (contracts C8.4, C8.9) | a build session; the director reviews | 1 | about 80 lines, with tests; the handover as a commit of its own | John's, before the reload |
| R3 | An attention journal, `director/attention-journal.jsonl`, appended before the Discord dispatch; `state.json` written to a temporary file and moved into place with `os.replace` | a build session; the director reviews | 2 | small | John's |
| R4 | Per-host expiry in `reconcile()`: expire a pending card when its own host was read cleanly and its location shows no question. And `recheck(qid)`, which re-reads the live form and presses no key | a build session; the director reviews | 2 | small | John's |
| R5 | Bind every prose question the transcript confirms, opening a Discord thread only when `long_answer()` matches; bind a session's current conversation on request. The gateway's direct route (§7.4 step 6) carries what dialog needed of it, prose chats, chats with any session and Send again, so R5 stays on the director's roadmap, with D1 to D3 | the director | 2, after D1 to D3 | medium | John's |
| R6 | Reply and Chat on native menus, two ops on R1's app path: `text` selects "Type something.", types John's one-line text literally, verifies the draft and presses Enter, and clears a draft that does not verify without entering anything; `chat` selects "Chat about this" (Pi's "Continue chatting"), after which the conversation goes on in the session's chat by the direct route and nothing is bound. The snapshot marks the escape rows, and the copy marks the ops it takes (contracts C8.8) | a build session; the director reviews | 3 | medium | John's |
| R7 | The declaration command, `inbox-declare` (§4.4), with identity from process ancestry and a file transport from remote hosts. The command, its spool and the gateway's read of hera's spool are the app's own repository's (the coordinator's ruling of 2026-11-13, for John to confirm); the scanner's collection of remote hosts' spools stays the director's, and is not built yet (§16.6) | a build session, in the app's repository; for the scanner's part, a build session with the director's review | 3 | small | John's, to confirm the owner; its packaging onto the hosts is nix-config's, on his word |
| R8 | One-time answers on the permission dialogs the policy leaves to John: parse the form that offers a persistent permission (J7's three-option parse, taken into R8's commit), offer only its one-time Yes and its No under their native labels, and refuse always-allow in code before any key; and `no-then-chat`, which chooses the No row and types John's text there where the dialog takes it, else answers No and leaves the text to the direct route (contracts C8.8) | a build session; the director reviews | 3 | small | John's |
| R9 | A targeted pass: register one session on request (`director/.scan-request`), checked during the 60 s sleep, waiting for the pass lock instead of skipping (`monitor_sessions.py:1925-1935`), for a form's next tab and for detection of a new `interactive-menu` within 0 to 10 s between passes and about 35 s during one; remote hosts stay at up to 60 s plus a pass (P-F13) | a build session; the director reviews | 3 | small | John's |
| D1 to D3 | The three open findings on the discussion code: the follow-up dedup for Claude turns with a tool call; reusing discussions after a reload; the prose recogniser over-firing | director | before R5 | — | the director's own work |
| S1 | A steward question record, `questions/<q-id>.json` (its shape in d3 §4.9, with a `time_sensitive` flag the steward sets only when it states one), written in the same Bash call as STATUS. The pane line, its cap, the re-page, the grammar and the relays stay as they are | steward text | 3 | small | approved (my call; §17) |
| S2 | An answer to a closed question gets one line naming its D-n, and nothing is relayed | steward text | before 1, with S3 (SEC-14) | small | given (John, answer 3) |
| S3 | The relay label reads "pane, Discord or app, not distinguishable", with the answer clause of conductors spec decision 4. The text gains a version line, and at each fresh context the steward merges the version it read into steward-state.json as `text_version` (completeness critic 5) | steward text | before 1 (SEC-1) | a few lines | given (John, answer 3) |
| S4 | `pause` writes `paused`, the pause's UTC stamp, into `steward-state.json`, and `resume` removes it; the gateway shows Paused while the key holds a stamp, and nothing while it is absent | steward text | 4 | small | approved (my call; §17); the text lands on John's word |
| S5 | The helper's self-test pins S1's keys, and S4's with them | steward | 3 | small | with S1 |
| F1a | The shape of a question, in the fleet's instructions (§4.4) | nix-config; its text a file of the app's repository, for John to hand over | end of 1 | text | given (John, answer 9) |
| F1b | The sentence that names the declaration command (§4.4) | nix-config; its text in the same file | 3 | text | given (John, answer 9) |
| G1 | The gateway's launchd unit in nix-config | nix-config | 2 | small | John's (rollout decision 4) |
| H1 | Home Assistant's notifier script and its two automations, from the builder's YAML (§14.1, §14.2, §18) | John's Home Assistant | 2 | small | John's own act (§16.0) |

Steward text changes land under rollout decision 69 as extended by 85, and each steward picks them up at its next fresh context (steward/CLAUDE.md:475; d3), which the gateway cannot otherwise see. S1 and S4 are one such change, the text's version 2, prepared on a branch of the agent-mail repository and landed only on John's word. So it answers a steward's questions only once that steward's steward-state.json holds a `text_version` that includes S2 and S3. The drafter chose steward-state.json, whose keys the steward merges as its own (steward/CLAUDE.md:406), over STATUS, whose single line the scanner and the helper parse.

### 12.4 A question, end to end

**A. A card: a Claude menu on hera, as slice 1 runs it** (facts cited; the gateway's steps are the drafter's call).
1. **t = 0.** A menu opens. agent-deck's catalog shows `waiting` with `interactive-menu`.
2. **Detection, 0 to 85 s.** The scanner's next pass captures 260 lines. `record_question_once` calls `discord_qna.register`, which binds the session's identity and the form's fingerprint, inserts the `pending` row `2b3b5c56de32`, and supersedes older rows at that location. `deliver_attention` publishes the Discord card at the end of the pass and records its receipt (u2 F2). With R9, detection takes 0 to 10 s between passes (P-F13).
3. **Within 5 s,** the gateway sees the row, reads the transcript for the exact question, labels, descriptions and `tool_use_id`, checks them against the router's snapshot (§4.9), builds `qna:2b3b5c56de32`, appends an event, and streams it to any device with the app in front. While the row reads `publishing`, an answer waits for `pending` (P-F3). From slice 2, after the debounce and the presence check, the notifier sends the blocking item to Home Assistant, which notifies the iPhone (§9, §14.1).
4. **John taps 1.** The device computes the display digest and signs `POST /v1/items/qna:2b3b5c56de32/answer` with `{answer_id, choice: "1", display_digest, hold_ms: 3000}`. The gateway answers 202 with a receipt, and the advance shows the next item.
5. **The gateway** runs the checks of §12.7, waits out the hold, then runs the router copy's `discord_qna.py` by subprocess with `{"principal": "app", "question_id": "2b3b5c56de32", "text": "1", "expected_label": "File (2) only", "message": "app:<device>:screen:<answer_id>", "signature": {…}}` on stdin and a 90 s timeout, as the bridge does (`bridge.py:2535`). A row still `submitting` after that timeout reads "Uncertain: check the session" and is never retried (P-F3).
6. **The router** confirms `pending`, re-validates the live session and the fingerprint, claims the row, presses the keys with a re-validation before each, presses Enter, and waits up to 10 s for two changed screens: `recorded`, or `awaiting_confirmation`, or `unconfirmed`. Its `main()` then runs `sync_statuses()`, which edits the Discord card.
7. **The gateway** mirrors the row's status within 5 s. The strip reads `✓ Recorded`, and from slice 2 the item's notification, if one went out, is replaced and cleared (§9.7).
8. **Timing.** From tap to `recorded` takes about 2 to 5 s on hera after the hold (d2 §12.3). In the traced case of 2026-11-06, registration to Discord post alone took 24 s (u2 F9).

**B. A steward question, as slice 1 runs it once the steward has read S2 and S3** (my call; J2 gap 3; John, answer 3). Until its `text_version` shows them, steps 1 and 2 run, and the item reads "Answer in the pane or on Discord".
1. The ledger's Questions table gains a row with rung `john`, and the scanner pages `NEED(local/conductor-nix-steward): Q nix-4: …?` from that steward's own conductor session (UX-7; SEC-5).
2. The gateway parses the template `Q <q-id>( still open 4h)?: <text>: A <x>, B <y>?`, takes `protected` and `default by` from the row and the blocking flag from the Items rows that name the q-id (§4.5), and reads the steward's last response for the detail above the line. It builds `stq:nix-steward:nix-4`. A row whose page was never captured, because a later turn printed a more urgent line first, still becomes an item from the row alone, with More on its bar. From S1, the question's record adds each option's consequence, the recommendation, what is blocked and whether the question is time-sensitive, and gives the line itself where no page and no response held it; a record that is missing or malformed adds nothing (contracts C8.11).
3. John taps A. If the default's deadline is less than one tick away, the strip warns him so (UX-4). After the hold, the gateway re-reads DECISIONS.md and the ledger. If the question is still open, it sends `nix-4 A` by the conductor route (§7.4).
4. `applied nix-4 A at <HH:MM>Z` in the matched reply means answered. Without it, the strip reads "Sent · the steward applies it at its next turn", and DECISIONS.md decides: a D-n naming John's letter means answered; a `by: steward default` line, stamped before or after John's send, means "Not applied", the item returns to the stream, and one stamped after it also raises a time-sensitive notice; no D-n by the first of the steward's next STATUS stamp, one tick, or the default's deadline means uncertain (UX-4).
5. The 4-hour re-page, "still open 4h", is the same item.

**C. A chat**: §7.

**D. A notice.** A delivery receipt (the journal, after R3) becomes `page:<key>`. It is not sent to Home Assistant unless it is time-sensitive, and it clears when its condition clears.

**E. A declared question** (slice 3). `inbox-declare` records a declaration in its host's spool. The gateway reads hera's, binds the record to the session whose pane the caller descended from, and accepts it when its ask appears verbatim in the session's next completed response, or in the question of the menu it opens next; a record that no such ask follows within ten minutes is dropped. A menu's declaration decorates the menu's card, which the router answers as ever. A prose poll is `ask:<uuid>`: John taps a letter, and after the hold the gateway checks that the response that asked is still the session's last and types the option's label at its prompt by the direct route (§7.4 step 6). A declaration with no options makes the session's chat the declared question, blocking if it says so, and John answers in his own words (§4.4; contracts C8.12).

### 12.5 The API

The drafter's call (d1, d2, d3, with P-F12 and P-F15). Everything is JSON over HTTPS to hera's LAN or WireGuard address, under the pinned certificate. Every request from the app is signed, reads included (§13.4); the two calls from Home Assistant carry its secret instead and take their own checks (§12.7). There is no call that types arbitrary keys: each write is a typed operation on one item, one chat or one steward (r3 Implications). Every write John makes in the app is held (§6.6) and returns a `hold_id` (completeness critic 12). Calls that change the roster or clear the breaker need a `roster` signature, which takes a fresh Face ID (my call; §13.3).

| Call | Purpose | Body → result |
|---|---|---|
| `POST /v1/pair` | Enrol a device, or register a new `roster` key after a Face ID change (§13.3) | pairing code, name, two public keys → device id |
| `POST /v1/devices/<id>/approve` | Approve a new device from an enrolled one, `roster` | → 200 |
| `GET /v1/sync?after=<seq>&limit=500` | Events after a cursor; the device reports its build's commit and its profile's expiry date (§14.3, §14.4) | → events, `next`, `head`, the audit records' hashes since the device's last-seen sequence, the roster, counts, health |
| `GET /v1/stream?after=<seq>` | Server-sent events while the app is in front; the app reports its last interaction on it (§9.2) | events, and a comment every 15 s |
| `GET /v1/items?state=open`, `GET /v1/history?since=&q=` | The open items, and history, for a resync; `q` searches on hera, which reaches Positron items' text (§13.13) | → items |
| `GET /v1/items/<id>`, `GET /v1/items?ids=` | One item with its full context, or the text of the rows on screen; the only source of a Positron item's text | → item, or items |
| `POST /v1/items/<id>/answer` | Answer a poll or yes/no | `answer_id`, `choice`, `condition?`, `display_digest`, `path`, `hold_ms` → 202 with `{answer_id, state, hold_id}` |
| `DELETE /v1/holds/<hold_id>` | Undo any held write within its hold | → 200, or 409 once it has taken effect |
| `POST /v1/items/<id>/reply` | Reply | `message_id`, `text`, `choice` for a steward's condition, `hold_ms` → 202 with `hold_id` |
| `POST /v1/items/<id>/more`, `/drop` | A steward's `<q-id> more`, or `<q-id> drop` after its confirmation | `hold_ms` → 202 with `hold_id` |
| `POST /v1/items/<id>/chat` | Chat; held where it types into a menu or a dialog (§6.9) | → chat id, or 202 with `hold_id` and the chat id |
| `POST /v1/items/<id>/read` | Mark one item read or unread | `read`, `reason` (read or noise), `hold_ms` → 202 with `hold_id` |
| `POST /v1/items/read` | Mark a batch of notices read, one operation with one hold and one undo (UX-11) | ids, `hold_ms` → 202 with `hold_id` |
| `POST /v1/chats` | Open a chat with a session | `session` → chat id |
| `POST /v1/chats/<id>/messages` | John's message | `message_id`, `text`, `hold_ms` → 202 with `hold_id` |
| `POST /v1/chats/<id>/messages/<message_id>/resend` | Send again, after a held turn (§7.7) | `hold_ms` → 202 with `hold_id` |
| `POST /v1/chats/<id>/done` | Done for now | `hold_ms` → 202 with `hold_id` |
| `POST /v1/stewards/<name>/digest` | `digest` in the steward's chat | `hold_ms` → 202 with `hold_id` |
| `POST /v1/decisions/<steward>/<D-n>/undo` | `D-<n> undo`, after a confirmation | `hold_ms` → 202 with `hold_id` |
| `GET /v1/router` | The router copy: its approved commit, the director's commits since to the copy's files, the six and each of the three more that the approved commit or the head holds (contracts C8.7), and their diffs, a file that one side lacks shown whole (§12.1) | → approved, head, commits, files with each diff and whether the sanitizer altered it |
| `POST /v1/router/approve` | Refresh the copy to the review's head, which John has read, signed with `sig` on his unlocked phone (John, answer 5) | `commit` → 200 |
| `GET /v1/builds` | The app's commits since the last one approved for install, with their diffs (§14.3) | → approved, head, commits, the diff and whether the sanitizer altered it |
| `POST /v1/builds/approve` | Approve the review's head for hera's refresh to install, signed with `sig` on his unlocked phone (§14.3) | `commit` → 200 |
| `POST /v1/refresh` | Ask hera to re-sign and reinstall this device's build, sent at home when 3 days or fewer remain (§14.3) | → 202 |
| `GET /v1/fleet` | The dashboard's snapshot: hosts, sessions with their status words, conductors and stewards, topics, and each source's refresh period | → snapshot, under a revision |
| `GET /v1/sessions?ids=` | The said and doing lines of the rows on screen; asking is the only signal of which rows are shown | → each session's said line, its time and its doing line, which is none for a background shell, a monitor or a watcher alone (§10.3) |
| `GET /v1/sessions/<id>` | A session's detail | → its row, its doing line and its whole last response |
| `GET /v1/sessions/<id>/pane` | The read-only pane, masked | → text, `captured_at` |
| `GET /v1/stewards/<name>` | A steward's detail, and its DIGEST.md on request | → its STATUS, members, newest decisions and digest |
| `POST /v1/devices/<id>/revoke` | Revoke another enrolled device, `roster` | → 200 |
| `POST /v1/breaker/reset` | Clear a tripped breaker from an enrolled device, `roster`; the kill switch stays terminal-only (UX-11) | → 200 |
| `POST /v1/ha/answer` | An answer from a notification, sent by Home Assistant's `rest_command` with its secret in a header, on the LAN address only (§14.2) | `action`, `reply_text`, `action_data`, `user_id` → 202, or a refusal with its reason |
| `POST /v1/ha/report` | A failure that Home Assistant's script reports, such as the rate limit (§14.1) | `kind`, `detail` → 200 |

An answer's receipt moves through `accepted`, `held`, `sending`, then `recorded`, `awaiting_confirmation`, `unconfirmed` or `refused` with a reason, and the device follows it through events.

### 12.6 Sync

The drafter's call (d2 §12.4):
- **The event log.** An append-only `events` table with an integer `seq`. Every change to an item, read changes included, appends one event carrying the item's snapshot, its tag included, without its context; the context is fetched with the item, and each chat message is an event of its own (P-F15). A Positron item's snapshot also leaves out its title, ask and options, which the device fetches when it shows them (§13.13). The dashboard is a snapshot outside the log, with its own stream event: a `fleet` event carries only the snapshot's new revision, and a device that shows the Fleet reads the snapshot again.
- **Catch-up.** The device repeats `GET /v1/sync` until `next` equals `head`: on every open, on every return to the foreground, on reconnection and on pull to refresh. An Open link from a notification syncs first, then finds its item by the tag.
- **Live.** While the app is in front, the same events arrive as server-sent events. A dropped stream reconnects with backoff, then syncs.
- **Too old.** Events older than 30 days are compacted away, except the latest event of every item not yet closed. A cursor older than the oldest kept event gets `410 resync`, and the device fetches the open items and 30 days of history (`GET /v1/items?state=open`, `GET /v1/history`) and starts again from `head` (P-F15).
- **Authority.** The gateway's store decides every state. The device marks only "sending", and the next event replaces the mark.
- **The outbox.** Answers and messages carry their own ids, so they are idempotent. One given while the gateway is unreachable waits on the device for at most 10 minutes and is signed only when it is actually sent; after that it waits for John under "Not sent (n) · Review", and text is never dropped (§9.5). The outbox never holds a risky or protected answer, and revocation empties it (SEC-3).
- **On the device**, SwiftUI with a GRDB `DatabasePool` in the app's own container, under complete file protection (§13.7), so the stream draws from the cache in under 100 ms. A Positron item's text never enters it. The app has no extensions, so nothing else opens the database and no App Group is needed (r3 F38; r4 Implications 9).

### 12.7 The answer path's fail-closed checks

The first failure stops the request with a one-line reason, such as "That question changed or was answered locally. No input sent.", and nothing is retried for John (the drafter's call: d2 §12.6, with d3's and this design's additions).

**From the app**, in this order:

0. **Before authentication**, a request is capped in body size and in rate per source address (SEC-15, SEC-17).
1. **Signature.** RFC 9421 over the method, the path and the `content-digest`, with `created` within 60 s, a `nonce` not seen in the last 10 minutes, and a `keyid` naming one key of an enrolled, unrevoked device. It is verified before the body is parsed.
2. **The key fits the call.** `sig` for any request; `roster`, a fresh Face ID, for approving or revoking a device and clearing the breaker (§13.3).
3. **Switches.** The kill switch is off, the device's rate limit holds, the global breaker has not tripped (§13.9, §13.10), and the router copy matches its approved commit's hashes and the live stores' schemas (§12.1).
4. **Idempotency.** An `answer_id` already seen from that device returns its stored receipt if the body matches, and 422 if it does not (SEC-14).
5. **The item.** It exists and is open, its kind can be answered, it does not need the pane, and a steward question comes from a steward whose `text_version` shows that it has read S2 and S3 (§12.3; completeness critic 5).
6. **Binding.** The display digest equals the item's, and a Claude card's transcript still agrees with the router's snapshot (§4.9).
7. **The choice.** It is one of the item's real options and never an always-allow option. The escape hatches have their own calls. Text bound for a steward passes the grammar check of §6.4, and all text the sanitizer of §7.4.
8. **The path.** A risky or protected answer comes from the item screen or the keyboard, never from a swipe (§6.7).
9. **The owner's checks.** For a card, the router's own: `pending`, the live identity, the live fingerprint, the expected label, then its claim. For a steward question, DECISIONS.md and the ledger, then S2. For a chat, the discussion worker's binding, readiness and transcript.

**From Home Assistant** (`POST /v1/ha/answer`; the drafter's call, after r5 F11 and Implications 3), in this order:
- H0. **Before anything else**, the body's size and the rate per source address are capped (SEC-15, SEC-17).
- H1. **The secret.** The header's secret matches the hash the gateway keeps, compared in constant time.
- H2. **The source.** The request reached the LAN listener from Home Assistant's host address.
- H3. **The user.** The event's `user_id` is John's Home Assistant user, recorded at setup. And the iPhone that `gateway.toml` names by its device id is an active iOS device of the roster: while it is not, every answer is refused (the coordinator's ruling, 2026-11-13).
- H4. **The action.** The identifier parses as `AINBOX:<tag>:<choice>:<nonce>`, and the tag names an item.
- H5. **The nonce.** Its hash is in the store, issued for this item and this choice, unused and within its 24-hour expiry. It is consumed here, by one conditional update, before anything is sent, so it works once.
- H6. **The binding.** The item's display digest still equals the one recorded with the nonce, so the item has not changed since the notification showed it (§4.9).
- Then checks 3, 5, 7 and 9, with the iPhone as the device for rate limits, as each kind of button takes them: an answer the answer call's, a Reply a chat message's, without the confirmations that only the app can give, and Mark read and Done for now the switches alone (contracts C7.3). The answer itself is recorded under a pseudo device, `ha`, which is outside the roster and shares the iPhone's rate limits, so that it is never taken for an answer the iPhone signed (the coordinator's ruling, 2026-11-13). In place of check 8, a risky or protected answer is taken only with a nonce issued for a `destructive`, `authenticationRequired` button (§9.3). A Reply's text passes the sanitizer, and the grammar check when it is bound for a steward. The answer is not held (§6.6), and the audit records it as "notification via Home Assistant", from the iPhone or the Watch where the event tells them apart, with the nonce's hash and the `user_id` (§12.9).

### 12.8 Chat delivery

As §7.4 says: for a chat the director has bound, the gateway inserts turns and the bridge's worker delivers them; every other chat, conductors' and stewards' among them, goes by the gateway's direct route.

### 12.9 Audit

The drafter's call (d2 §12.10, with d3 §12.7):
- **An append-only table** records every request (device, operation, item, ids, the answer's path, and the verdict), every call to an owner and its result (a call of R1 or R2 is recorded with the status `calling` in a transaction of its own before it begins, and is not made when that record cannot be written, and again with its result, so that a stop between the two shows the call in flight), every send and its receipt, every notification sent to Home Assistant (the item's tag, the level, the nonces' hashes and the result), every answer from it (the tag, the choice, the nonce's hash, the `user_id`, the iPhone or the Watch, and the verdict), and every pairing, approval, revocation, router refresh, build approval and install (§14.3) and change of a switch. For each write from the app it keeps the `Signature`, `Signature-Input` and `Content-Digest` headers whole, and which of the device's keys signed it, so any answer can be re-verified later, off hera (SEC-8); an accepted answer's record keeps its body too, as signed and in base64, with its tap's time and its outbox flag, so that the digest, and then the signature, ties to the answer id and the choice it carried, a body that holds ids, an option's key, a display digest, a time and a steward's condition where John wrote one. The record keeps that signed body whole for the audit's year, John's condition included: his own words, one line of at most 300 characters, and never a session's. An answer from Home Assistant has no signature to keep; its record is the consumed nonce and the provenance. It names the pseudo device `ha` as its device and carries the iPhone's id beside it, so that the iPhone's own journal check never meets an answer it did not sign. It never records item text, chat bodies or pane text.
- **A hash chain.** Each record holds the hash of the one before, and roster changes are records too. Every sync returns the record hashes from the device's last-seen sequence to the head, and the device recomputes the links, so a rewrite shows as a break and not as an extension (SEC-8). An audit that ends before the device's checkpoint, as a chain rewound or replaced on hera, raises an alarm on the device, `The audit ends before this device's checkpoint at record 412.`, and moves nothing. When John acknowledges that alarm, the checkpoint goes back to the base and the next sync verifies the chain from there; the alarm stays in the store as the record. The checkpoint also goes back to the base at a pairing with another gateway, and a revocation's wipe takes it with the rest of the store (§13.7).
- **Each device keeps a journal of the answer ids it signed**, and checks every answer attributed to it, in the gateway's records and in the router's `app:` rows, against it. An answer it never signed raises a time-sensitive notice: "An answer was recorded in your iPhone's name that it did not send". After R1, any local process could pipe an `app` answer into the router; this is what exposes it (SEC-8). An `app:ha:` row must match a nonce the gateway consumed, or it raises the same notice. (The gateway's own part of this, its notice on the router's rows, is retired by CC-271: it answers no card, so no row bears an answer of its own.)
- **Retention**: one year for the audit, 30 days for item content.
- **The router** keeps writing its own `task-log.md` line for each answer, now naming the principal and carrying the device's signature material, and the gateway reconciles every `app:` row of `discord-qna.sqlite3` with its audit (SEC-8).
- **Operational logs** hold ids and hashes only: no item, chat or pane text, credentials, pairing codes, nonces, signatures, Home Assistant's secret or its webhook's address, and subprocess output only as its length and sha256, through one log handler, unlike the bridge's log, which keeps 100 characters of each message twice (u2 F8; SEC-11).

### 12.10 Health

- **Health**: the scanner's last pass and the hosts it covered and failed (`last_full_monitor_pass`), whether each source can be read, the notifier's failures and the day's count against Home Assistant's limit, each device build's expiry and the last refresh's result (§14.3), the executors' queues, and the router copy: its commit, the director's commits since, and whether the live stores still match it (§12.1). It feeds the freshness line and the health notices.
- **The missed-menu rows** (§4.3 row 19) are the net under the scanner itself: the director's own documentation says "A healthy scan or successful Discord receipt does not prove every question was found" (DISCORD-QNA.md:82-83), and commit 297b4c2 fixed menus the parser had missed. Health counts the day's, as evidence for the director (UX-3).

### 12.11 Living beside Discord, and rolling back

- Both surfaces show every item. The router's claim makes a double answer harmless: the second surface finds the question no longer pending (r3 Implications). The app learns of a Discord answer within 5 s of the router's settling its row (contracts C8.1), and the Discord card follows an app answer through `sync_statuses()`.
- At its first start, the gateway imports only the items still open, marks them unread and never notifies them (d3; d2 §18). The same holds when the notifier is turned on later, as when John writes its configuration weeks after the first start: what is already in the stream is never notified, and only what arrives after that moment is (contracts C7.8).
- **Rolling back the app** is stopping the gateway (`launchctl bootout`). That does not undo the changes elsewhere, because R1 and R2 also change Discord's own paths: R1 the reset in `publish()`, and R2 the discussion worker's claim, its readiness rule and its prompts (completeness critic 10). So each change lands as its own commit and rolls back by its own revert, with John's word before the reload; S2 and S3 roll back the same way, under rollout decision 69. R6 and R8 live in `discord_qna.py`, in the app's path, in the permission dialog's parse and in the helpers that Discord's and the policy's answers share with it (the walk to a row, Enter and its settling, the claim); R8's commit also changes `thread_transcript.py`, which passes over Claude's own interrupt record, and `monitor_sessions.py`, which leaves a three-option dialog to the question path. They build on one another, so they revert together, R8's commits first, with John's word before the reload. For the app, rolling them back is approving an earlier commit as the router copy (`agent-inbox approve-router <commit>`), since the gateway types through its own approved copy and goes on running it whatever the director reverts: at that approval the copy's capabilities read `r6`, `r8` and `no_then_chat` false, and every Reply, router Chat and one-time answer goes back to `Needs the pane for now` (contracts C8.9).

## 13. Security and privacy

### 13.1 Network

John's own network, not a tailnet. John: "The gateway should run on Hera, which I access from my phone over WireGuard when I'm not at home, since Hera has access to every machine -- just as it does now." (answer 2). This overrides my earlier call, Tailscale only.
- **Where it listens.** The gateway serves TLS on two IPv4 addresses: hera's address on the home LAN, and hera's address on his WireGuard network. It binds no public address, IPv6 included, the home router forwards nothing to it, and no relay or tunnel service fronts it (my call). It is never reachable from the internet.
- **How the phone reaches it.** At home, over the LAN; away, through his existing WireGuard tunnel. The app tries hera's LAN address first and its WireGuard address second. For `GET /v1/sessions?ids=` and `GET /v1/sessions/{session_id}` the app's first attempt on the LAN waits 8 s, not 3 s, since the gateway may hold them 5 s. It cannot read the Wi-Fi's name, so an answer from the LAN address is how it knows it is home (r4 F4, Implications 8). On Wi-Fi, a connection to a LAN address needs the app's Local Network permission, and a background action is denied without a prompt while that permission is undetermined, so the app asks for it at pairing, in the foreground. Traffic through the tunnel counts as VPN and needs no permission (r3 F14; r4 F5).
- **Whom the app trusts.** The certificate is the gateway's own, made at its first start. The pairing QR code carries the hash of its public key, and the app pins it for both addresses and accepts no other, so neither the LAN nor the tunnel can stand in for hera. The app takes a pairing code only when both of its addresses are ones hera can have, in 10/8, 172.16/12, 192.168/16 or 100.64/10, with 127/8 only for the development gateway, and refuses any other as an invalid code.
- **Home Assistant.** The gateway reaches Home Assistant's local-only webhook on the home LAN. Home Assistant reaches the gateway's answer intake on hera's LAN address, which accepts it from Home Assistant's host alone (§14.1, §14.2). The phone reaches Home Assistant at its internal URL at home and through the tunnel away (§9.6).
- **Who can connect.** Any device on the home LAN or the tunnel, and any process on hera, can open a connection. So the device signature is the gate for the app's requests, the checks of §12.7 are the gate for Home Assistant's, and requests are capped per source address before authentication (SEC-15, SEC-17).
- **When hera or Home Assistant is out of reach**: §9.5.

### 13.2 Identity

The network names no one: any device on the LAN or the tunnel can reach the port, and so can every agent on hera, since all of them run as johnw (r3 F5). So every request from the app carries a device signature. A signature on every answer is my call (decisions.md); extending it to every request is the drafter's call (d2, d3). An answer from a notification carries no device signature: Home Assistant's own registration of the phone, its secret, its host and a single-use nonce stand in for one (§12.7; r5 F11).

### 13.3 Per-device keys and pairing

The app creates two Secure Enclave P-256 keys at first launch, in its default keychain access group, so that they survive each weekly reinstall under the same bundle ID and team (the drafter's call, d2 §13.3, revised under answers 1, 12, 13 and 14; r4 F2, Implications 3). The first device test confirms that they do (§16.1).
- **`sig`** signs every request the app makes, reads, answers, replies and chat messages alike. It is usable whenever the phone is unlocked (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`), with no biometric condition: under John's rule the phone's own unlock is his authentication, passcode included (answer 1). There is no biometric reuse window and no app lock.
- **`roster`** signs the rare roster acts: approving a device, revoking one, clearing the breaker. It demands current Face ID (`.biometryCurrentSet`), evaluated afresh each time, so its signature proves that Face ID happened, and hera requires it (my call).
- **On a Mac** (§11) the same two keys are made, `sig` with no condition. `roster` demands current Touch ID where the Mac has it: a Mac with Touch ID enrolled keeps it though Touch ID cannot be used at that moment, locked out, the lid closed or the keyboard asleep or away, and when the key cannot be made then the pairing stops with `Touch ID is unavailable: open the lid or wake the keyboard, then pair again.` rather than fall to a weaker guard. A Mac without Touch ID, as hera is, guards it by Apple Watch approval (`.companion`), where the Mac offers that and "Use Apple Watch to unlock apps" is on, which its enrolment watch follows as it follows Face ID. No change of the Mac's companions invalidates a key so guarded, so once they differ from those saved at pairing, acknowledged or not, the app itself refuses every roster act before it signs, until a re-pairing. Where the Mac can make neither key, its roster key is guarded by the login password (`.userPresence`), which proves only that someone who knows that password was at the Mac: a knowledge factor, weaker than Face ID's, which the coordinator ruled acceptable for a Mac and which the roster marks on that device, so that John sees it when he approves it from the iPhone. The device declares which guard it made at pairing, as it declares its key storage, and nothing on hera can prove it (no attestation, answer 13). A rekey whose new key is under a weaker guard than the one it replaces says so beside the code before John confirms it at hera, as `The new roster key is guarded by the login password, no longer by Apple Watch approval.`

The earlier keys `sig-routine` and `enc` are gone (the drafter's call, after answers 13 and 14). The app decrypts no payload and runs no notification button, since Home Assistant carries the notifications and their answers. A routine answer from the Lock Screen or the Watch is authenticated by the checks of §12.7 instead, and it carries the exposure that `sig-routine` carried (§13.8).

**A change to Face ID enrolment** (completeness critic 14). Adding or resetting a face invalidates `roster`, and no other key. At each launch and each return to the front, and whenever a roster act's key cannot sign, the app compares `LAContext`'s domain state with the one saved at pairing. On a change it says `Face ID changed: re-pair to approve or revoke devices`, raises an alarm, and goes on answering. A Mac compares the state of the guard its roster key carries, Touch ID's or the Apple Watch's, and names it in the same line; a key that the login password guards has no such state to watch. A roster act whose key cannot sign for any other reason, as Face ID locked out, reads `Not sent: this device could not sign the request.`; John's own cancel of Face ID shows nothing. `agent-inbox pair --rekey <device>`, which needs hera's factor like any pairing, registers the new `roster` key. The app takes that link as a rekey for as long as it keeps the change of its roster guard's enrolment, Face ID's, Touch ID's or a Mac's Apple Watch's: by its alarm, acknowledged or not, and for the Watch by the change kept beside it, which outlasts the acknowledged alarm once that is pruned.

**Pairing** (the drafter's call, SEC-7). Any johnw process can run a command, so `agent-inbox pair --name iPhone` requires, for every enrolment including the first, a factor no johnw process can produce: Touch ID or Apple Watch approval on hera through LocalAuthentication, or a YubiKey touch, whichever hera has. It then prints a QR code holding a one-time 128-bit code, valid for 5 minutes, the gateway's two addresses and the hash of its certificate's public key, and the same link as text on its own line. The app scans it, or on a Mac, which has no camera, takes the link opened or pasted (§11); it asks for the Local Network permission (§13.1), and posts its two public keys, signed with `sig`. Phone and terminal both show a six-digit code derived from the keys, and John confirms they match. The code is consumed on use. A second device must also be approved, with `roster`, on one already enrolled. The roster rides in every sync, and a device raises an alarm for any device it did not see approved. The approving device records the new one as seen before the approval goes, and forgets it again only when the approval surely never went, so that its own approval raises no alarm; it never takes hera's word for who approved.

A pairing link that reaches the app while it keeps a pairing first asks `Replace this device's pairing?`. When the link's pin is not the kept pairing's, or the kept pairing cannot be read, the question adds `This code is for a different gateway. Replace the pairing only if you just ran agent-inbox pair on hera.`, with the link's gateway and its two addresses under it, `hera · 192.168.1.10:7443 · 10.100.0.1:7443`; a pairing with another gateway then wipes the store at its commit, as a revocation does (§13.7), and a pairing with the same gateway keeps everything. The first link waits for John's answer, and later ones are let go until he gives it. On a Mac, where any process John runs can open or paste a link with no tap, a link that comes while a pairing is in progress waits for the same answer, its gateway and two addresses under the question, unless the build refuses it, when it asks nothing and the pairing goes on, and the confirm step shows the running pairing's gateway and addresses beside the code, for John to compare with hera's terminal.

**Without device attestation** (answer 13). A free team cannot attest the app, so the gateway cannot prove that a key was made in a Secure Enclave, or by this app (r4 F4, Implications 3). The pairing is the proof that the key belongs to John's device: his factor at hera, a QR code that his phone scans in front of it, the pinned certificate, and the comparison code he confirms. The Simulator has no Secure Enclave and pairs only with the development gateway, whose store and roster the production gateway never reads (§18).

### 13.4 Request signing and replay

RFC 9421 over the method, the path, the `content-digest`, `created`, `nonce` and `keyid`, with a 60 s window for `created` and a 10-minute nonce cache (r3 F35). The signature is verified before the body is parsed. Idempotency ids, bound to the device, the item and the choice, stop a replayed answer, and the router's claim before any key is the last guard (u2 F6; SEC-14). Answers from Home Assistant are not signed; their own path in §12.7 checks them, and their single-use nonces stop a replay.

### 13.5 Binding answers to what John read

The display digest (§4.9) means that a stale notification, or a forged one sent through the webhook, cannot produce an answer hera accepts. An answer from the app must carry the digest of what the device rendered, and an answer from a notification must carry a nonce issued for the text the gateway sent; either must match the item as it stands.

### 13.6 What the carriers see

The drafter's call, after r5 Implications 8 (answer 14):
- **At home**, with Local Push on the home SSIDs, no third party: Home Assistant delivers over its own WebSocket on the LAN (r5 F5).
- **Away**, Home Assistant's push service, which runs on Google Cloud, Google's FCM and Apple can read each interrupting notification's title, body, button titles, action identifiers and action data. Home Assistant states that it stores no notification content, only a daily count per device, and that the content is not encrypted on FCM (r5 F5). That text is the kind, the asker and the host, the ask, the options' keys and labels, the default line, and a risky or protected item's action whole. The action identifiers carry an opaque tag, a choice key and a nonce; the nonce is useless without Home Assistant's secret and host (§12.7).
- **Never sent**: the context, the pane, a chat's body, the dashboard, and any text of a Positron item, whose notification says only "Positron item" (§13.13). Answers travel from the phone to Home Assistant directly, over the LAN or the tunnel, so no third party sees what John chose or typed.
- **The volume** is the interrupting items alone, at most about 70 a day, of the 500 Home Assistant allows (§9.2). Today every question's full text sits on Discord's servers.
- **An option John can take**: when the phone's `sensor.ssid` is not a home network, the script sends placeholders, as for Positron items, at the cost of answers in place away (r5 F5, Implications 8). It is off unless he turns it on (the drafter's call).
- **Bark is not built** (§16.6). Had it been, it would have shown Apple only ciphertext, and Bark's maintainers nothing (r5 F4).
- **Apple's PPQ service** sees the app's first launch after each install (r4 F16).

### 13.7 Data at rest

- **On the device**, everything the app stores uses complete file protection (`NSFileProtectionComplete`), since nothing of the app runs while the phone is locked: Home Assistant answers the notifications (§9.3). Content is kept 7 days and metadata 30, and both are wiped at the first sync after revocation. A pairing with another gateway, whose pin differs from the kept pairing's or whose kept pairing cannot be read, wipes them as a revocation does, at its commit: the items, the chats, the outbox, the drafts, the audit checkpoint and the journal; a pairing with the same gateway keeps everything (§13.3). The store's directory is excluded from backups before any file is made in it, and the store does not open if that cannot be set, so that no backup carries content past its 7 days or past a wipe. Every delete overwrites what it frees (SQLite's `secure_delete`), and a wipe then checkpoints the write-ahead log and vacuums the file. A store whose file is damaged is moved aside as a `.broken` file and a fresh one opened, and the device pairs again with its keys kept; the moved-aside files go at a revocation's wipe, at a pairing with another gateway, and at a launch once they are 7 days old. A Positron item's text is never written at all (§13.13). The app has no lock of its own (John, answer 1).
- **On hera**, the store is mode 0600 inside a 0700 directory, on hera's encrypted disk. Home Assistant's webhook address, the tag key, the Apple Development identity and Xcode's account session sit in the login keychain, never in a repository or a plain file (d2, d3; answers 10 and 13), and the gateway reads its secrets as §18 describes. The gateway keeps only hashes of Home Assistant's secret and of the nonces (§12.7). The rest of what the notifier needs sits in `gateway.toml`, none of it a secret: Home Assistant's address on the LAN, the secret's hash, John's Home Assistant user id, the Watch's device id, and the iPhone's device id in the roster (contracts C7.6). The TLS key sits in the state directory, mode 0600.
- **One sanitizer at ingestion** runs over every text field the gateway stores, serves or sends to Home Assistant, the ask, the options, the context, commands, panes and chat bodies alike. It masks recognizable credentials, keeping a value's start, end and length, on the model of Claude's relay sanitizer, and neutralizes control, bidirectional and zero-width characters, so a copy from the app never carries them (r1 F4; d3 §13; SEC-10, SEC-11). The display digest is computed over the sanitized text. agent-deck's `command` field and any environment are dropped at the reader.

### 13.8 Device loss

In this order (SEC-6):
1. Revoke it from the other device, with Face ID (`roster`), or at hera with `agent-inbox revoke <device>`. Its signatures are refused at once, and its outbox is void. Revoking the iPhone also voids every unused nonce and stops the notifier until John names a new phone in `gateway.toml` (§14.1).
2. Remove the phone from Home Assistant: delete its mobile app device, which ends its notifications and its webhook, so its Lock Screen and its Watch can answer nothing more.
3. Run `agent-inbox disable` at hera, which stops every write until he is sure.
4. Erase it with Find My, from any browser, which destroys its keys.
5. Remove its peer from his WireGuard configuration.

Its keys cannot be copied off the device. While it is locked, `sig` cannot sign and its cache cannot be read. But its Lock Screen and its Watch can still give routine answers through Home Assistant until steps 1 and 2, which is why they come first. A lost iPad is never notified, so step 1 suffices for it.

### 13.9 Rate limits

The drafter's call (d1, d2; r3 F17; SEC-17, UX-11). The limits count only operations that type into a session: answers, replies, chat messages and steward sends, from the app or from Home Assistant. Mark read, Done for now and a batch of reads are not typed and count once if at all. John's fastest paths take 5 to 7 s an item.
- per device, 15 typed operations a minute, with bursts of 5, and 2 risky answers a minute; answers from Home Assistant count as the iPhone's. Protected answers, a third or more of today's questions, count only in the first limit;
- pane, item and dashboard reads paced per device, the dashboard's details on a budget of their own so that the inspector never spends the item reads, and requests per source address limited before authentication;
- router refusals pause answers to that host or session, not every write;
- a global breaker that stops every write and raises a time-sensitive notice after more than 30 typed operations in a minute, more than 300 in an hour, 3 digest mismatches within 10 minutes, or 3 answers from Home Assistant refused for their secret or their host within 10 minutes. For scale, John's heaviest day was 213 pages (u2 F10). It is cleared at hera's terminal, with `agent-inbox breaker reset`;
- notifications paced, and counted against Home Assistant's 500 a day (§9.2).

### 13.10 The kill switch

A file on hera, `~/.local/share/agent-inbox/WRITES-DISABLED`, set by `agent-inbox disable`, refuses every write, answers and messages alike, from the app and from Home Assistant, while reads go on. Only the terminal sets or clears it; a device can clear the breaker, never the kill switch (UX-11). The freshness line reads "Answers paused on hera" (d1, d2).

### 13.11 Who may answer what

- Only an enrolled device, or Home Assistant with a nonce the gateway issued; only an open item; only one of its real options, or Reply text where the form has a text path.
- A risky or protected answer only from the item screen, the keyboard's arm and confirm, or a notification's `destructive` and `authenticationRequired` button, which iOS runs only once the phone is unlocked; never from a full swipe or a Watch double tap (my call, under John's answer 1).
- Steward questions only from a steward whose `text_version` shows that it has read S2 and S3 (§12.3; SEC-1).
- Free text only into a session's chat, by its binding or by the direct route, into a menu's "Type something." row through R6, into a permission dialog's No row through R8, or into a steward's pane. Text in the steward's answer grammar is an answer wherever it is typed, so it goes only through the answer path; other text to a steward is an instruction, and a control needs a confirmation (§6.4; SEC-1).
- Never an always-allow choice (`director/POLICY.md:46-61`), and never a lifecycle action in the first version.

**What the app changes** (SEC-2). The session's view does not change: an app answer arrives as the same untagged pane input a Discord answer does today, which the fleet takes as "John or any local process" (steward/CLAUDE.md:40). What changes is the set of sources of John-equivalent input, which gains one with remote and one-gesture paths (u1 Implications: "the companion carries John's authority"). John decided on 2026-11-07 that this source stands as his word, protected actions included, with the phone's unlock as his authentication (answer 1), that the steward's relay label names it (answer 3), and that Home Assistant carries its notifications and their answers (answer 14). Every answer records its path (screen, swipe, keyboard, text, notification or Watch) in the audit and in the router's reply. The audit also records the key that signed it, or for an answer from a notification its nonce's hash and Home Assistant's provenance, so the record shows which answers were given without an unlock.

### 13.12 The honest threat model

Every agent on hera already runs as johnw and can type into any tmux pane, so the gateway gives no local process a keystroke it lacks. What it adds is a remote path into the panes, closed to everything but an enrolled device on John's home LAN or WireGuard tunnel, and Home Assistant with a nonce the gateway issued. That path is stronger than Discord's, which rests on one bot token and one user id (d3), only while four things hold: only John can enrol a device (§13.3); the record proves, off hera, which device or which notification answered, by which path (§12.9); the code that types the answer is the copy John approved (§12.1); and Home Assistant stays John's alone (SEC-7, SEC-8, SEC-9). Attribution is the one power the gateway does add: after R1, any local process could pipe an `app` answer into the router, and the devices' journals and the gateway's record of consumed nonces are what expose it (§12.9). It could edit the store, which the hash chain exposes.

Answers 13 and 14 change what an agent on hera can reach, and what Home Assistant can do:
- **The webhook address.** An agent that reads it from the login keychain can send John notifications through the fixed script, and no more. The script takes only item fields and `agentinbox://` links, and the gateway refuses the buttons of any notification it did not send, since it issued no nonce for them (r5 Implications 2). hera holds no long-lived Home Assistant token, so the webhook opens nothing else in John's home.
- **The nonces.** The store keeps only their hashes, so reading hera's files replays nothing. A process that watched the gateway's sends could learn a nonce, but using it needs Home Assistant's secret and Home Assistant's host, neither of which is on hera (r5 F11). Home Assistant's own recorder could keep them, so the builder keeps the script's calls out of it (§18).
- **Home Assistant itself.** Whoever controls it, through its host, its administrator account or a hostile integration, holds the secret, the host and every nonce it forwards. It could answer any item it was sent, once, with any choice on its buttons, risky ones included, since iOS, not Home Assistant, enforces the unlock. That is the price of answers in place through a carrier, and Home Assistant joins the critical path (r5 F13). Whether any johnw process on hera can reach Home Assistant's secrets or database on its host is for the builder to check (§18).
- **The Apple Development key, Xcode's account session and Developer Mode.** Any process on hera can install code of its own on his paired devices while they are at home, and it runs with the app's keychain, the device keys included; Developer Mode stays on for good. §14.4 states both exposures and what narrows them (answers 10 and 13; r4 F14).

John chose the exposures his answers bring. Whoever holds his phone unlocked answers as John, protected actions included, and whoever holds it locked, or wears his Watch, can give routine answers through Home Assistant (answers 1, 12 and 14; §13.8). A separate macOS user for the gateway would guard its keys and store, but it would not remove the agents' keystroke power, because the router must still type into johnw's tmux sessions. It is deferred until the app is in daily use (r3 F5).

### 13.13 Work content

Positron sessions' text reaches John's devices only as he decided on 2026-11-07: "Positron text fetched on demand, never cached" (answer 11). Discord carries a card's question and options as the pane shows them, and the NEED lines (u2 F4); the app would add live panes, whole contexts, every session's last response and chats with any session (SEC-13). An item is Positron's when its session sits in agent-deck's Positron group or on a Positron-only host, and when the gateway cannot tell, it treats the item as Positron's (the drafter's call). For those items:
- **Notifications** carry only the words "Positron item", the opaque tag, Later and Open, so neither Home Assistant's relay nor anyone else sees their text; Open loads the item over his network (§9.3, §14.1). The replacement that withdraws such a notification (§9.7) keeps the empty title and says only how the item closed, in words that quote nothing of the asker, and a summary that counts a Positron item names no host (contracts C7.2, C7.8).
- **The device** stores only the item's id, kind, host, age, state and marks. The asker's title, the ask, the options, the context, the pane, chat messages and the dashboard's "said" lines, doing lines and last responses are fetched when they are shown, held in memory, and dropped when the app leaves the foreground or the device is revoked; a read begun before the drop keeps nothing when it returns after it. The dashboard's snapshot names a Positron session by its title, marked as Positron's, and carries none of its words; the app holds the whole dashboard, its stream events and every session's and steward's detail in memory only, and drops them, every session's alike, whenever it drops a Positron item's text. A Positron session's detail is titled `Positron item`, as an item is. A Mac's app stays in the foreground while another app is in front, so it drops them when it goes to the background, when the screen locks, and after 10 minutes with no click or key press in it (§11). `Hidden while this Mac is idle`: in the Fleet's list, under its header, while the Mac has idled in front and the fleet is dropped; a click or a key brings the fleet back. At a purge a detail keeps the ids of the open items it drew, ids of stored items alone, until the fleet is read again; a sheet open on a personal item stays open with its text, and a Positron item's closes. The screens fetch them only while they may show them: on an iPhone and an iPad at `.active`, so that an item's or a chat's whole copy that was loading as Notification Center or the app switcher came over the app is fetched again at its return, though nothing held is dropped before `.background`. Nothing of them is written to the cache or the outbox: the store keeps a Positron chat's messages without their text or ask, whatever a page brings, as it keeps the item itself. The navigation title of a Positron item or chat is `Positron item` everywhere, on the item screen, the chat and a chat's own window, its text fetched or not, since iPadOS hands a window's title to App Exposé, the window switcher and the Window menu; the asker shows in the screen's content instead.
- **Offline**, a Positron row reads `POLL · Positron item · hera · 12m`, takes no full swipe and no answer from its leading edge, which offers only Open (§5.6), and its item cannot be answered until hera is reachable (§9.5). Search reaches its text on hera (§12.5).

Personal groups are cached as §13.7 describes. R2 keeps the app's own turns off Discord (§7.4).

## 14. Notifications through Home Assistant, and distribution from hera

### 14.1 The notifier

The drafter's call, after r5 Implications 2 (answer 14):
- **The path.** The gateway posts each interrupting item to a Home Assistant webhook trigger that is local-only, reachable from the home LAN alone (r5 F5). The automation behind it runs one fixed script, which calls `notify.mobile_app_<iphone>` with the item's title, body, level, tag, group, buttons and link. The script also takes a clear for a tag, which it passes on as `clear_notification`.
- **How the call travels** (the coordinator's ruling, 2026-11-13). Over https, with Home Assistant's certificate pinned where `gateway.toml` gives a pin. Over plain http only to a private address on the LAN, and only when `gateway.toml` says so in so many words: the webhook's id is a bearer secret, and it and every nonce then cross the LAN in the clear, which the gateway's README says where John makes the choice, at setup.
- **Off until it is configured.** The notifier does nothing until `gateway.toml` carries its whole configuration: Home Assistant's address, the secret's hash, John's Home Assistant user, the Watch's device id and the iPhone's device id in the roster. A half-written one is refused at the start (contracts C7.6).
- **What hera holds.** Only the webhook's secret address, never a long-lived Home Assistant token. A long-lived token carries its user's rights, so any agent that read it could call Home Assistant's services in John's home. The webhook lets an agent do no more than send John a notification through the fixed script, and the gateway would refuse that notification's buttons, since it issued no nonce for them (r5 Implications 2; §12.7).
- **What the script accepts.** Only item fields: a title and a body of bounded length, a level among passive, active and time-sensitive, at most four buttons whose identifiers match the inbox's pattern, a tag and a group of fixed shape, and links of the form `agentinbox://item/<tag>` or `agentinbox://stream`. It refuses anything else, an arbitrary URL above all, so a forged call cannot send John to a page of its choosing.
- **What it sends** (§4.2): the text and buttons of §9.3, built from the sanitized item (§13.7), and never the context, the pane or a chat's body. A Positron item sends "Positron item", its tag, Later and Open.
- **Delivery is not reported.** A webhook call returns before the notification goes out. So the script reports a failure, such as the rate limit, back to the gateway through the same kind of call that carries answers (§14.2), and the gateway counts its sends against the daily limit itself (§9.2).
- **Health notices about Home Assistant itself** cannot travel through it. They show in the app's freshness line. Bark is not built (the coordinator's ruling, 2026-11-13): r5 offered a Bark server on hera that would push them, encrypted and time-sensitive, straight to Apple as the Bark app (r5 F4, Implications 9), and it is deferred (§16.6), because the freshness line and Discord cover an outage of Home Assistant.

### 14.2 The answer intake

- **In Home Assistant.** A second automation triggers on `mobile_app_notification_action`, keeps only actions with the inbox's prefix, drops Later, and calls the gateway with `rest_command`. It passes `action`, `reply_text`, `action_data` and the event context's `user_id`, with a shared secret in a header (r5 F5, Implications 3). When the call fails, it notifies the phone, passive: "Not sent: hera did not answer" (§9.5).
- **At the gateway.** `POST /v1/ha/answer`, served on hera's LAN address only, runs §12.7's checks for answers from Home Assistant: the secret, the source host, John's Home Assistant user, a hash-stored single-use nonce bound to the item, the choice and the display digest, its expiry, and an open, unchanged item. The secret lives in Home Assistant's own configuration, and the gateway keeps only its hash (the drafter's call).
- **Provenance.** The audit records "notification via Home Assistant", from the iPhone or the Watch where the event tells them apart, beside the app's own paths, the pane and Discord (§12.9; r5 Implications 3). The record's device is the pseudo device `ha`, with the iPhone's id beside it (§12.7).
- **A refused call.** An answer refused for its secret, its source host or its user, an event that no user's device fired among the last, is the one sign of a forged call, since nothing is sent to the phone for it. It raises one health notice for the episode, which stays in the stream until John reads it (§8.1).

### 14.3 Distribution from hera

The app is built and signed under John's free personal team: "This is going to be a personal app for myself, so no Apple subscription is necessary. I already have a free developer account for myself." (answer 13). A personal team's profiles expire 7 days after issue, and the app then stops launching and iOS offers to delete it. The team registers at most 3 devices and 10 App IDs, each for 7 days, and installs at most 3 of its apps on a device (r4 F1, F2). The only signing credential is Xcode's account session on hera; there is no portal, no upload and no API key (r4 F11, F20). The procedure is r4's recommendation (the drafter's call).

**One-time setup**, about 30 to 45 minutes of John's time at home:
1. On hera, Xcode 27, which needs macOS Tahoe 26.6 or later on Apple silicon, signed in with his Apple ID under Xcode > Settings > Apple Accounts, which shows "(Personal Team)" (r4 F10, F13).
2. In the project, "Automatically manage signing" with the personal team, and a bundle ID chosen for keeps, since it may stay reserved to the personal team (r4 F2). No capabilities are added: the app has no extensions and no background work. The project adds the URL scheme `agentinbox` and the Local Network usage string (r4 F3 to F5).
3. On the iPhone and the iPad, Developer Mode on, which restarts the device and asks for the passcode. Each is paired with hera in Device Hub, by "Pair Nearby Device…" on the same Wi-Fi or by a cable once, and then trusts the computer (r4 F13, F14).
4. One run from Xcode on each device. On each, the developer is trusted under Settings > General > VPN & Device Management, which needs internet; then the app is opened, the Local Network permission granted, and the device paired with the gateway (§13.3; r4 F5, F14).
5. On hera, a LaunchAgent in John's GUI login session runs the refresh script, its first keychain prompt answered "Always Allow". Over SSH the keychain is locked and signing fails, and signing as root is to be avoided (r4 F12).

**Each refresh** runs nightly from day 4 of the current build's 7 days, when the app asks at home (r4 Implications 6), and when John approves a new commit:
1. For each paired device that answers on the home Wi-Fi, build the commit John approved last, from git objects, with that device as the destination: `xcodebuild -scheme <app> -configuration Release -destination 'platform=iOS,id=<UDID>' -allowProvisioningUpdates -allowProvisioningDeviceRegistration build`. Device registrations also expire after 7 days, so each build registers its device again (r4 F10).
2. Read `ExpirationDate` from the built app's `embedded.mobileprovision` with `security cms -D -i`, and refuse to install a build with less than 6 days left, since it is unconfirmed whether a rebuild before expiry issues a fresh profile (r4 F15).
3. Install with `xcrun devicectl device install app --device <UDID> <path>/<app>.app`, and confirm with `xcrun devicectl device info apps --device <UDID>` (r4 F13).
4. Post the result to the gateway: the new expiry date, or the cause of failure, which is a health notice (§8.1). A failure retries the next night, which leaves three nights before the old build lapses.

**Who does what** (the drafter's call, after r4 Implications 4). Answer 10's build session becomes "a build session installs and re-signs builds from hera" (answer 13). The build session writes and builds the app's code. John approves each commit before it is installed, from his unlocked phone or with `agent-inbox approve-build` at a terminal, and the approval enters the audit chain. The phone approves the repository's head and offers no Approve while the diff holds masked or invisible content, as for the router copy (§12.1); the terminal approves any commit. The weekly re-sign of an unchanged commit runs from the LaunchAgent alone, a plain script with no agent session in the loop. The script pins the Xcode it uses and refuses any other, so an Xcode update on hera waits until John makes it and follows it with a manual run.

**The app's side** (r4 Implications 6, 8 and 9). The app reads its own `embedded.mobileprovision` and shows "This build expires in 4 days" in its health view, and in the freshness line from 3 days. With 3 days or fewer left, and hera's LAN address answering, which is how it knows it is home, it asks for a refresh (`POST /v1/refresh`). The app is one target with no extensions, so it takes one App ID and one of each device's three app slots, which any other personal-team app John builds shares. The iPhone and the iPad take two of the three device slots.

**The weekly cost** in John's time, as estimates, not measurements (r4):

| Case | Minutes | How often |
|---|---|---|
| A normal week, refreshed automatically | 0: a glance at the notice | most weeks |
| The manual fallback: Xcode's Run on the iPhone and the iPad on the home Wi-Fi | 3 to 5 | when the script fails twice |
| Signing into Xcode again, with two-factor authentication | 2 to 3 | "from time to time" (r4 F11); the interval is unknown |
| Pairing again after an iOS or iPadOS update | about 5 per device | each OS update (r4 F13) |
| Trusting the developer again after a new certificate | about 1 | unconfirmed; perhaps yearly (r4 F1, F14) |
| **Averaged over a quarter** | **about 1 to 3 a week** | |

**Incidents, and what the notice says** (the drafter's call, from r4):
- **The session expired** (`Your session has expired. Please log in.`, r4 F11). The notice reads "Refresh failed: sign in to Xcode on hera", and John signs in, with two-factor authentication on a trusted device.
- **A device needs pairing again** after an OS update, or its connection failed with "The tunnel connection failed" (r4 F13). The notice names the device. John pairs it again in Device Hub, or restarts its networking from the Developer settings, the reported fix.
- **The keychain was locked** (`errSecInternalComponent`), because the script ran outside his GUI session (r4 F12). The notice says so, and his next login fixes it.
- **The build broke** after an Xcode or iOS change (r4 F13). The notice gives the build's last lines. The build session fixes the code, and John approves the fix.
- **Apple's PPQ service is down** on refresh day (r4 F16). A fresh build may not launch until Apple recovers. The notice says so, and nothing on hera can help.
- **A VPN on hera or the phone blocks the link-local IPv6 traffic** that Xcode uses (r4 F13). WireGuard's on-demand rules leave the tunnel down on the home SSIDs, so a refresh at home avoids it.

**Away from home.** A refresh needs the device on the home Wi-Fi (r4 F13). On a trip of more than 7 days the app stops launching and keeps its data, and the next refresh at home brings it back; a refresh just before leaving gives the full 7 days. John must never delete an expired app. An in-place reinstall with the same bundle ID and team keeps its container and its keychain, the device keys included, which the first device test confirms (r4 F2; §16.1). A Mac that travels with him, signed in with the same Apple ID, might refresh on the road; that is unconfirmed for a personal team and is tested before anyone relies on it (r4).

**Discord is the fallback.** While the app has lapsed, Home Assistant's notifications still arrive and still take answers in place, since they do not depend on the app; only Open fails (r5 F1). Everything else waits in Discord, which stays a silent mirror for this case (§16.5).

### 14.4 The exposure, stated plainly

The Apple Development private key and Xcode's account session sit on hera, in John's login keychain, within every agent's reach (r4 Implications 5). They cannot publish anything: they sign only for his personal team, and its builds install only on his registered, paired devices. But any process on hera could build and install code of its own on his iPhone and iPad while they are paired and on the home Wi-Fi. A build with the app's bundle ID and team runs with the app's keychain, the device keys included, and with its cache, so a hostile build could answer as John, or read what the app reads and send it elsewhere. Developer Mode stays on for good on both devices, and Apple warns that it "reduces the security of your device" (r4 F14). John accepted build keys on hera with answer 10. r4 asks that he accept these two points explicitly, so they are put to him at handover (§17).

What narrows it, without closing it, since a hostile build can lie about itself:
- The refresh script builds only a commit John approved, and each approval and each install enter the audit chain (§12.9).
- The app reports its embedded commit and its profile's expiry date at every sync, and an install that matches no approved commit raises a time-sensitive notice.
- An install needs a paired device on the home Wi-Fi, so nothing reaches his phone while he is away.

### 14.5 Costs

None. There is no membership, no push service, no hosting and no VPN service: Home Assistant, its relay within the free daily limit and the WireGuard tunnel are free or John's own (answers 13 and 14; r5 F5).

### 14.6 What a paid membership would add later

Nothing here needs one. A free team has no App Store Connect, and a paid membership (99 USD a year) would add it, with TestFlight builds that live 90 days, an APNs sender of the app's own with .p8 keys and a service extension that decrypts its pushes, the Time Sensitive entitlement, App Attest at enrolment, one-year development profiles and 100 devices; switching would change the team, so each device would enrol again and the bundle ID might stay reserved (r4 F21; §16.6).

## 15. Look and feel

John asked for something "beautiful yet simple and streamlined", and named what would make him wince: "If it's ugly, awkward to use, requires too many taps or clicks." This design reads that as plain, dense and fast: every element on screen says what the item is, what is asked, or how to answer, and nothing else earns space. The whole section is the drafter's call (d1 §15, with d3).

**Type.** San Francisco throughout, always through Dynamic Type text styles, so everything scales to AX5 (r2 F10). In rows, the asker is semibold subheadline, host and age are footnote with monospaced digits so ages line up, and the ask is callout. Kind labels are SF Mono caption, semibold and uppercase, so `POLL`, `YES/NO`, `CHAT` and `NOTICE` read as a column of tags. On the item screen the question is bold, as in mockup B, and the context is body text. Commands, ids and pane text use SF Mono, so a command reads exactly as it will run.

**Colour.** System backgrounds, with light and dark equally first-class. One accent marks the recommended option, the selection and links, and links in rendered Markdown are also underlined. Red appears only on risky items and destructive actions, orange only on deadlines, and green only on a confirmed receipt, beside its check mark. No colour carries meaning alone, and text keeps 4.5:1 contrast.

**Material and density.** Liquid Glass belongs to the bars and to the pinned panel, never to rows or message text (r2 F9). Rows sit plain on the background with hairline separators, and tightened list insets win back what Liquid Glass's larger rows take, so a 6.1-inch iPhone shows about ten rows. There are no thumbnails and no avatars in the stream.

**Motion and touch.** The advance slides in 180 ms, and nothing bounces; under Reduce Motion it cross-fades. Haptics: a light tick when a swipe arms, a success tap on `Recorded`, a warning on `Unconfirmed`, and nothing while scrolling. Targets are at least 44 pt, and every gesture has a button.

**Accessibility.** VoiceOver reads each row's kind, blocking state, risk, asker, host, age and ask, and offers the swipes as custom actions; the undo hold doubles while it runs. Each new line of the strip is announced at a low priority, after what VoiceOver is saying, since the advance moves its reading to the next item and the strip's line, its Undo and its outcome would otherwise go unheard. Voice Control uses the visible labels, and Full Keyboard Access reaches everything. From AX3 up, the item screen stacks (§6.2). Reduce Transparency and Increase Contrast are honoured.

**No AI tropes.** No sparkles, "AI summary" chips, assistant persona, robot avatars, typing dots, gradients, glowing edges or emoji. No cheerful copy: the empty stream says `Stream clear · synced 14:32:05`. Sessions appear under their own titles, the app never speaks in the first person, and it summarizes nothing. The verbs are plain: Answer, Mark read, Done for now.

## 16. What to build first

The slices and their order are the drafter's call: d3's plan, with d1's undo hold and key map moved into slice 1, the question contract brought forward, and prose chats brought into slice 2 (J1). The sizes are the drafts' estimates; both judges found them optimistic, so plan on the upper end.

### 16.0 Before any code: John's acts, and what lands first

- No enrolment and no subscription: the app is built under his free personal team (answer 13).
- On hera, at home: Xcode 27 signed in with his Apple ID, "(Personal Team)"; the LaunchAgent installed in his GUI login session, its first keychain prompt answered "Always Allow"; the first commit approved for install (§14.3).
- On the iPhone and the iPad: Developer Mode on, each paired with hera's Xcode over the home Wi-Fi, the first install run from Xcode, and the developer trusted under Settings > General > VPN & Device Management (§14.3; r4 F14).
- Before slice 2's notifications, Home Assistant's companion app on his iPhone and its Watch app on his Watch. Its internal URL is Home Assistant's address on the home LAN, its external URL an address reached through the WireGuard tunnel, and the home SSIDs are listed for Local Push. Its own snooze actions are trimmed, and its notifications are set to Immediate Delivery with time-sensitive notifications allowed. WireGuard's on-demand rules cover cellular and Wi-Fi other than the home SSIDs (§9.6; r5 Implications 5, 7).
- In Home Assistant, one script and two automations: the notifier's webhook automation with its fixed script, and the answer automation with its `rest_command`, the secret it carries kept in Home Assistant's secrets. The webhook's address goes into hera's login keychain (§14.1, §14.2; §18 has the YAML).
- In each Focus he uses, under "Allow Notifications From": time-sensitive notifications stay allowed, and Home Assistant stays off the allowed apps, so stated items and health notices break through and blocking items wait (§9.6).
- Give his word for R1 and R2 before the reload, once a build session has written them and the director has reviewed them, and approve the router copy's first commit at a terminal (§12.1, §12.3; answer 5).
- S2 and S3 land before slice 1 under rollout decision 69 as extended, on the word he gave on 2026-11-07 (answer 3). Each steward takes them at its next fresh context (§12.3).
- At each device's setup: the Watch's notification privacy on (SEC-12); Claude's "Push when actions required" and "Push when Claude decides" off wherever they are on, and the ChatGPT app's Codex notifications off, so that one prompt rings once (r1 F2, F8; completeness critic 15); then pairing with hera's own factor, the Local Network permission allowed when the app asks, and a check that both paths reach hera, the home Wi-Fi and the tunnel with Wi-Fi off (§13.3).
- Later, at slice 2's switch: Discord's own notifications off on his iPhone (§16.2).

### 16.1 Slice 1: the ordered list, answered in place, with no push

- **Gateway**: the TLS listener on hera's LAN and WireGuard addresses (§13.1); the readers, the sanitizer and the shaper with the risk rules; the item store and event log; sync and server-sent events; pairing with hera's factor and request signatures with both keys; the router caller (R1) through the router copy, with its refresh; the discussion submitter (R2); the steward sender with its grammar check and its `text_version` gate; the persisted undo hold on every write; the catalog watch every 10 s; the withdrawal rows marked slice 1 in §4.8; pages taken from the scanner's pass result (§8.2); health, the daily reconciliation, the audit with the devices' answer journals and the record of approved commits and installs, the logging rule, the kill switch, the breaker and the command-line tools; the refresh request and the refresh results (§14.3). Loaded by hand as a launchd agent. Beside it, the development gateway for the Simulator (§18).
- **Items**: every pending card; every active discussion, as a chat; every prose question, as a chat marked `needs the pane`; every steward question with rung `john`, from its ledger row, its line and the steward's last response, answered in the app once its steward has read S2 and S3; every menu the scanner missed (§4.3 row 19); every other page as a notice; permission dialogs left to John, as risky items that need the pane; protected items, answered under the guard of §6.7; Positron items, their text fetched on demand (§13.13); policy answers in the history.
- **App**: the stream (two runs, kind labels, counts, the freshness line, filters with their bar, swipes); the item screen (the pinned panel, the answer bar by kind, Reply and Chat where they work, the Pane); the advance and the undo strip; the offline outbox; the read history; the chat screen with its chips; the pane view; pairing; the build's expiry and its refresh request (§14.3). It is finished and tested first on the iPhone (John, answer 7: "iPhone first"); the iPad's three columns and key map follow in the hardening week.
- **Builds**: installed from hera from the first device build. The build session builds a commit John approved, the refresh script installs it, and the LaunchAgent re-signs it weekly (answers 10 and 13; §14.3). The builder works in the Simulator against the development gateway between builds (my call).
- **The first device tests**, before anything depends on them: a reinstall over a lapsed build keeps the data and the device keys (r4 F2); the Secure Enclave keys work under the personal team (r4 F5); the app reads its own profile's expiry (r4 Implications 6); home detection by hera's LAN address (r4 Implications 8). If the keys do not survive a reinstall, every refresh would mean pairing again, and the design stops for John's word.
- **Changes elsewhere**: S2 and S3 before slice 1 (answer 3); R1 and R2, written by a build session and reviewed by the director, on John's word before the reload (answer 5); F1a's text at the end of slice 1 (answer 9).
- **Discord** keeps ringing, John answers wherever he likes, and the router decides which answer wins.
- **Measurement from the first day**: time per item and scroll depth on the device; resolve times, waits at idle prose questions, noise reports, missed menus, and the risk rules that fired with the protected share, on the gateway.
- **What John gets**: one list that starts at the oldest blocking item; one item per question, however long, its kind always on its label; items answered elsewhere already gone; every card and every steward question answerable in the app with one tap on the item screen, steward questions included from the first build; a full swipe from the list on routine items with a recommendation, while protected items, 35% to 41% of today's questions by the narrowed rule (§4.6), take their tap on the item screen; chats in the same list; menus the scanner missed shown anyway; and every answer's outcome stated plainly.
- **What he does not get yet** (UX-18): Reply and Chat on Claude menus, 386 of about 440 cards, wait for R6 in slice 3, and Pi and Codex forms have no text path planned; prose questions take text only from slice 2 (R5); permission dialogs left to John are answered in the pane or on Discord until R8; nothing rings his phone until slice 2.

| Piece | Size |
|---|---|
| The gateway | about 2,000 to 2,500 lines, with tests |
| R1 and R2 | about 130 lines, plus about 250 lines of tests |
| The app | about 4,000 lines |
| The refresh script and its LaunchAgent | about 150 lines |

That is a first build on John's phone four to six working days after his acts, and hardening in the week after.

### 16.2 Slice 2: notifications through Home Assistant, and prompt withdrawal (about 1 to 1.5 weeks)

- **The tests come first.** They need no gateway, so they run by hand from Home Assistant's own service calls before slice 1 ships, and their results settle §9.3's details before the notifier is written (r5 Implications 10):
  - text input on the Watch for a Home Assistant notification;
  - a background button tapped while Home Assistant is unreachable: dropped, or delivered late;
  - Double Tap on a notification whose first button is a nondestructive Later and whose answers are destructive, and what an `authenticationRequired` button does on the Watch;
  - a custom-scheme `uri` opening the app from the Lock Screen, and what it does on the Watch;
  - Local Push on a home SSID, and the relay's fallback after 10 s;
  - time-sensitive notifications breaking through his actual Focus modes, and active ones waiting behind them.
- **The notifier** with its webhook, its fixed script and the tags; the answer intake with its checks and nonces (§12.7); the levels, bursts, summaries and the daily count; withdrawal by replacement and clear; the health notices about Home Assistant, in the app. A Positron item's notification says only "Positron item" (§13.13).
- The transcript watch (§4.8), and the scanner's withheld keys as notices (§8.1). R3 and R4, and with R4 the catalog watch's call to `recheck`, are deferred (§16.6); D1 to D3 and R5 stay the director's own, since the gateway's direct route made prose questions chats without them (§7.4 step 6).
- G1, the gateway's nix-config unit, with its activation on John's word.
- John's switch: he turns off Discord's notifications on his iPhone, which is his own setting and no code. Discord keeps ringing on his desktop as a safety net (d3 §16.2).
- Notifications ship once the tests pass and John has the two weeks of figures on idle prose questions (§17.4). That gate is John's to keep or to waive, and the build does not wait for it (the coordinator's ruling, 2026-11-13): the notifier is built whole and stays off until `gateway.toml` carries its whole configuration (§14.1), which John writes when he turns it on, and the gateway's README says what he does first.

### 16.3 Slice 3: shape, and the rest of the answer paths (about 1 to 2 weeks, mostly others' changes)

R6, R7 and R8; S1 and S5, approved (my call); F1b. They bring Reply and Chat on native menus, answerable permission dialogs, declared asks with their recommendations, defaults and time-sensitivity, and steward details from their records. Of R7, the command, its spool and the gateway's read of hera's spool are built in the app's repository, and the scanner's collection from remote hosts is deferred with R9, which would bring a form's next tab within seconds (§16.6). Once the steward records exist, the gateway also reports the signal that would reopen decision 89, a steward line missed or paged twice, as evidence for John and nothing more (d3): counts in `agent-inbox report`, and no notice.

### 16.4 Slice 4: the dashboard (about a week)

The status words, the last thing said or done, conductors, stewards, topics and channels, session and steward detail, the pane, chats begun from the dashboard by the direct route (§7.4), `digest` and DIGEST.md on demand, and S4, approved (my call), which shows Paused once its text lands on John's word. The development fleet reaches every status word, with a remote host that can be made unreachable and a stand-in for `agent-mail`, so that the dashboard is built and tested without the live fleet (§18).

### 16.5 Discord's end state

After slice 3 and one clean week of reconciliation, meaning no gap and no lost answer, Discord becomes a silent mirror, with no mentions, and stays one. It is the fallback while the app cannot launch: after a build lapsed on a trip of more than 7 days, a failed refresh or an outage of Apple's PPQ service (r4 Implications 6; §14.3). Answer 13 overrides my call that Discord stop posting the kinds the app delivers after a month. Home Assistant still rings for blocking and time-sensitive items whatever Discord does, and the bridge keeps conductor routing and the director's conversation (§17). Until slice 3's clean week, nothing about Discord changes except his own notification setting.

### 16.6 Deferred, and why

- **Four changes of the director's, and the parts of the gateway that would read them** (the coordinator's ruling, 2026-11-13). Each is a change to the director's code, and each would queue behind four that are written and not yet landed, R1, R2, R6 and R8, and behind the conductor's own pending work; John's word of 2026-11-11 keeps what the director must review bounded. So the rest of the design is built from what needs nothing outside the app's repository, and these wait:
  - **R3, the attention journal**, and the gateway's reader of it. It would make the app's pages independent of Discord's delivery, which matters at Discord's end state (§16.5) and not before: the gateway reads every page from the pass result meanwhile (§8.2), and the scanner already writes `state.json` whole.
  - **R4, per-host expiry and `recheck`**, and the catalog watch's call to it (§4.8). The gateway's own view already expires a question per location, and the transcript watch covers Claude's menus, which are most cards. R4 would settle the others, Pi and Codex forms, permission dialogs, prose yes/no cards and ended sessions, in about 10 s in place of up to 85 s, and would make the router agree.
  - **R9, the targeted pass**, and the gateway's scan request. It would register a new menu, or a form's next tab, up to 60 s sooner.
  - **The scanner's collection of remote hosts' declarations**, the director's part of R7. `inbox-declare` runs on any host, and only hera's spool is read.
  - **The cost of waiting:** those latencies stay, and a remote session's declaration is not read until the scanner collects it. Naming the option in "Answered in the pane: B" (§4.8) waits likewise, for a change to the transcript's reader.
  - **John's own acts are not deferred work:** G1, the gateway's launchd agent in nix-config, with its activation, and Home Assistant's package after his by-hand tests (§16.0, §16.2).
- **Standing rules in the app** ("and remember this answer"; my call, decisions.md "Not yet asked of John"). John has not asked for them. His standing authorizations already live in POLICY.md, where two landed this morning, and the history shows every answer they give. Any rule the logs suggest goes to John as a POLICY.md change in the director's pane, never into the app. Revisit with a month of logs showing which questions repeat.
- **Stop, restart, pause and resume** from the dashboard (my call; §10.6).
- **Batch answers and snooze.** John has not asked for them, and batching invites rubber-stamping (r1).
- **A watchOS app of its own.** Home Assistant's Watch app carries the answers (§9.4), and a watchOS target would cost an App ID and probably the last device slot (r4 F1, Implications 7).
- **Live Activities, widgets, controls, App Intent snippets and Focus filters.** They are glance surfaces with budgets, not paths for volume (r2 F5, F6). A Home Assistant Live Activity showing "N blocking" is an optional glance for later (r5 Implications 4).
- **The free-team paths by which the app might notify by itself**: keeping it alive with background audio, or a Shortcuts automation that runs an App Intent. Both are unconfirmed, and Home Assistant makes them unnecessary (r4 F8, F9, Implications 1).
- **Pushcut Pro**, r5's second choice, if Home Assistant should ever leave the answer path (r5 F13).
- **Bark, for the health notices about Home Assistant itself.** The freshness line and Discord cover an outage of Home Assistant (§9.5, §14.1), so the encrypted push that r5 offered is not built (the coordinator's ruling, 2026-11-13). r5 F4 has it if John wants it once Discord falls silent (§16.5).
- **A paid membership, and with it the app's own push.** It is the path back if John ever takes one, and it would replace Home Assistant as the app's carrier. Switching teams would make every device enrol again (§14.6; r4 F21).
- **Notices from mail, and the send log on the dashboard**: none for now (my call; §17).
- **agent-cat approvals.** A `control` credential on the phone crosses recorded decisions (u3).
- **agent-deck's `conductor notify` outbox.** Decision 89 holds it until its trigger fires or John says otherwise.
- **`agent-deck ask`.** Its 30-minute expiry and one-line answers fit few of John's items (u2 F11).
- **Summaries on the device.** Never for a risky item, and little needed once asks are short.
- **Event-driven detection.** The director's call; R9 covers most of the gain.
- **A separate macOS user for the gateway and the build keys**: §13.12, §14.4.
- **A Mac companion.** hera's own terminals cover it.

## 17. Decisions John made on 2026-11-07

John answered twelve questions on 2026-11-07, between 12:3x and 12:5x PST, through the Q&A interface, and two more that afternoon: item 13 after the handover, and item 14 through the Q&A interface after the free-account research (r4, r5). All are in `notes/john-answers-2026-11-07.md`. Each item gives his words, or the option he chose, and the sections that carry it. They replace the open decisions of the earlier drafts, and every interim marked "my call" on the same points.

1. **Protected actions and Face ID.** John: "Always having to authenticate with Face ID would be onerous. Wave that requirement, and simply send the messages on my behalf, assuming that if I was able to answer, it means that I authenticated myself when I unlocked the phone." Protected answers are given from the app, and no answer, reply, chat message or read asks for Face ID: the phone's own unlock is his authentication, and the app has no lock of its own (§4.6, §6.7, §13.3). This overrides my interim, which kept protected items out of the app. The narrowed rule marks 35% to 41% of today's questions protected, and those take a deliberate tap on the item screen or on a notification's button, never a full swipe or the Watch's double tap (§4.6, §16.1).
2. **The network.** John: "The gateway should run on Hera, which I access from my phone over WireGuard when I'm not at home, since Hera has access to every machine -- just as it does now." No tailnet and no Tailscale component: the gateway listens with TLS on hera's LAN and WireGuard addresses, never the internet, and the app pins its certificate at pairing (§12.1, §13.1). "Gateway unreachable" means the tunnel or hera is down (§9.5).
3. **Steward questions in the app.** He chose "Yes, widen the label before slice 1". S3 widens the relay label to "pane, Discord or app, not distinguishable", and S2 makes an answer to a closed question draw one line. Both land before slice 1 under rollout decision 69 as extended, and steward questions take one tap from the first build, from each steward that has read them (§4.3, §12.3). This overrides my interim, which kept steward questions out of the app.
4. **Prose questions.** He chose "Only when the asker declares it": an undeclared prose question sits in the rest and never notifies (§4.5). The gateway still measures the waits at such questions, and two weeks of figures reach him before notifications ship (§16.2).
5. **The director's code and the router copy.** He chose "Build session writes, director reviews, pin refreshed from the phone". A dedicated build session writes R1 and R2 with tests, the director reviews them against its work in flight, and John gives his word before the reload. The director keeps the router's JSON input and the discussion store's turn schema stable through slice 1. The gateway runs a vendored copy of the modules it types through, and of the modules they load at runtime, at a commit John approved; when the director changes them, the app shows the changed files and John approves the refresh from his unlocked phone or a terminal (§12.1, §12.3). R3 to R9 follow the same course (the drafter's reading of his answer).
6. **Time Sensitive.** He chose "Only when stated, plus the health notices". An item breaks through his Focus only when its asker states that it is time-sensitive, by a declaration or a steward's record, and the gateway's own health notices do too; Home Assistant's time-sensitive level carries them (answer 14). A deadline alone never does: it shows as an orange mark (§4.5, §8.4, §9.1). The last-hour push is gone, and blocking items stay at the active level.
7. **The daily device.** "iPhone first." The iPhone build is finished and tested first. There is no spare device, so device builds run on his own phone (§11, §16.1).
8. **The pinned panel.** He chose "The question and the answers": the question in bold, the default line and the options stay fixed, and the header and the context scroll (§6.1, §6.2).
9. **The question contract.** He chose "F1a at the end of slice 1, F1b with R7 in slice 3" (§4.4, §12.3).
10. **Builds and keys.** He chose "A build session uploads from hera", against the design's recommendation. Answer 13 turns it into "a build session installs and re-signs builds from hera": the build session builds each commit John approved, and hera's refresh script installs and re-signs it, with the Apple Development key and Xcode's account session on hera, within every agent's reach. §14.4 states the exposure and what narrows it (§14.3, §16.0).
11. **Positron content.** He chose "Positron text fetched on demand, never cached". A Positron item's notification says only "Positron item". Its text loads over his network only while the app shows it, the whole item when he opens it, and nothing of it stays on the device. Personal groups are cached as designed (§13.13).
12. **The Watch.** He chose "Yes, a Watch with Double Tap". Under answers 1 and 14, routine answers come from the Watch through Home Assistant's Watch app, without an unlock. On a routine item the recommended answer comes first, so a double tap accepts it; risky and protected items put Later first. The Watch tests stay (§9.3, §9.4, §16.2).
13. **The Apple membership.** John: "This is going to be a personal app for myself, so no Apple subscription is necessary. I already have a free developer account for myself." There is no paid membership: the app is built and signed under his free personal team. It has no push of its own, so its notifications need a carrier (answer 14). Builds are installed from hera over Wi-Fi and re-signed within seven days, enrolment rests on pairing without device attestation, and answer 10's build session installs instead of uploading (§3.3, §13.3, §14.3, §16.0). It closes the membership question that the last revision held open, and §14.6 says what a paid membership would add later.
14. **The notification carrier.** He chose "Home Assistant companion". The gateway sends each interrupting item, blocking, declared time-sensitive or a health notice, and never a quiet one, to Home Assistant, which notifies his iPhone through the companion app. Its buttons run in the background, one takes a text reply, destructive styling serves the guard, and the time-sensitive level carries what may break through. The Watch answers through Home Assistant's Watch app, and a double tap accepts the recommended answer on routine items. At home Local Push involves no third party; away, Home Assistant's relay, Google's FCM and Apple see the title, the body and the button labels, without storing them, unencrypted on FCM, at most 500 a day. Answers return through a Home Assistant automation, each with a one-time token bound to its item. Positron items are placeholders, and a tap opens the app by its URL scheme (§9, §12.7, §13.6, §14.1, §14.2). The alternatives offered were Bark, Pushcut Pro, and Bark now with Home Assistant later.

**Settled as my calls, to be listed to John at handover.** He was not asked these.
- S1, the steward question record, is approved (§12.3).
- No mail data for now. Topics come from `agent-mail channels` and the steward files, and the send log stays with John's terminal and the stewards' helper (§8.1, §10.5).
- Discord's end state: after slice 3 and one clean week of reconciliation, a silent mirror with no mentions. Answer 13 makes it a lasting fallback for lapsed builds, instead of an end to its posts after a month. The bridge keeps conductor routing and the director's conversation (§16.5).
- S4 is approved, so a steward's `pause` shows as Paused (§10.2).
- The design's shortfalls against the playback are confirmed. A withdrawn notification may leave a quiet "Answered in the pane" card, which is kept, and with Home Assistant even its removal is best effort (§9.7). Some items get no answer buttons, Positron items among them after answer 11 (§9.3). Items on an unreachable host gather in one row and leave the badge and Next (§5.3). The fourth, a Watch that answered nothing, ended with answer 12, though risky and protected items still take no double tap there (§9.3). Answer 14 adds one, the drafter's call within r5's order of four buttons: Open takes a poll's fourth button, so a poll of four or more options shows its recommended answer and two others, and the rest are one tap away (§9.3).
- One guard holds on risky and protected items, without Face ID: no full swipe and no Watch double tap; the action shown whole; a deliberate tap on a labelled button, on the item screen or as a notification's button (§6.7).
- Face ID stays only for the rare roster acts: approving or revoking a device, and clearing the breaker. It is never asked for an answer (§13.3).
- The two exposures that answer 13 brings, Developer Mode on for good and an Apple Development key on hera that can install builds on his paired devices, are stated to him at handover for his explicit acceptance, as r4 asks (§14.4).
- The builder develops in the Simulator against a development gateway, and device builds reach John through hera's Xcode installs, which answer 13 puts in place of the earlier route (§14.3, §18).

**Still open.** None. Answer 13 closed the membership question, the last one open.

## 18. Left to the builder

- **The app's structure**: `NavigationSplitView`, the safe-area bar for the pinned panel, `swipeActions`, menu-bar `commands` with `FocusedValue`, and GRDB or SQLiteData in the app's own container. It is one target, with no extensions and no App Group (r4 Implications 9), and the URL scheme `agentinbox`, whose links name an item by its tag (§4.9). The minimum is iOS 26 and iPadOS 26 (r2 Summary; completeness critic 17); pairing a device with Xcode 27 over the network needs iOS 27 on it, else a cable once (r4 F13). A Positron item's text lives only in memory, never in the database or the outbox (§13.13).
- **Development and devices** (my call; builder check 4; answer 13). The Simulator has no Secure Enclave, so the builder develops there against a development gateway on hera: its own store, port and certificate, enrolment with software keys, and fixture sessions on a dedicated tmux socket with a copy of the router's store, never the live fleet. Without device attestation the production gateway cannot tell a software key from a Secure Enclave key, so the two gateways never share a store or a roster, and only the production gateway's pairing takes hera's factor (§13.3). Device builds reach John's iPhone only through hera's refresh script, from a commit he approved, and the device tests run there, on his own phone and Watch, since there is no spare device. The development fleet carries a fake Home Assistant, which checks each notification by the package's own rules, records it, and taps its buttons as the answer automation would, so that the notifier and the answer intake run end to end there, with its webhook's address and its secret in files and nothing of John's Home Assistant, his devices or the keychain touched (contracts C4.6). The fleet's discussions run the director's own posting code against a stand-in for Discord inside the launcher, which opens no socket and reads none of John's Discord settings, so that a later message and a message after a hold reach a fixture chat as they reach a real one (contracts C4.6, C8.7). Until R7 no chat is blocking, so no notification carries Reply or Done for now, and those two paths run through the same fake in the gateway's tests alone.
- **Device tests, run before anything depends on them** (r4; r5 Implications 10): a reinstall over a lapsed build keeps the data and the keychain, the device keys included (r4 F2); the Secure Enclave keys under the personal team (r4 F5); the app reading its own `embedded.mobileprovision` (r4 Implications 6); the Local Network permission granted at pairing, and home detection by hera's LAN address (r4 Implications 8); an install to a locked phone, which the refresh does not rely on (r4 F13); and r5's six tests, listed in §16.2.
- **The install script and its LaunchAgent** (§14.3): a clean checkout of the last approved commit from git objects, with that commit embedded in the build; the pinned Xcode, through `DEVELOPER_DIR`, refusing any other; one build per device, with automatic provisioning and device registration; the profile's expiry read and the 6-day floor; the install and its confirmation with `devicectl`; the result posted to the gateway; a plist with a nightly calendar interval and a watch on the gateway's refresh-request file; never as root and never over SSH; output kept free of secrets.
- **The Home Assistant YAML** (§14.1, §14.2), handed to John as files to paste:
  - the local-only webhook trigger, POST only;
  - the fixed script, which checks every field against §14.1's patterns (the lengths, the level, at most four buttons, the action identifier's pattern, links only to `agentinbox://item/<tag>` and `agentinbox://stream`, the shapes of the tag and the group) before it calls `notify.mobile_app_<iphone>` or `clear_notification`, and which reports a failure back;
  - the answer automation, filtered on the inbox's prefix and dropping Later, which calls `rest_command` with `action`, `reply_text`, `action_data`, `user_id` and the secret from Home Assistant's secrets, and notifies "Not sent: hera did not answer" when the call fails;
  - how `rest_command` verifies the gateway's own certificate, since `verify_ssl: false` is not an option, and how the gateway reaches the webhook: over https, pinned where `gateway.toml` gives a pin, and over plain http only to a private LAN address and only when `gateway.toml` says so (§14.1);
  - that Home Assistant's recorder keeps no copy of the script's calls, which carry the nonces, and who on Home Assistant's host can read its secrets and its database (§13.12).
- **The nonce scheme** (§12.7): 128 random bits per button, in base64url; the action identifier `AINBOX:<tag>:<choice>:<nonce>`; a stored SHA-256 of the nonce, with the item, the choice, the button's options, the display digest of the text sent, the time issued, an expiry 24 hours on, and its state; consumption by one conditional update from unused to used, so that a nonce works once; every unused nonce of an item voided when the item closes or changes, and all of them when the iPhone is revoked (§13.8). The tag is an HMAC of the item id under a gateway secret, cut to 16 hex (§4.9).
- **With the director**: the details of R1 to R9, including `expected_label`, the conditional reset in `publish()`, R2's quiet `outcome()` and its exemption of app turns from the 30-minute expiry; what "Chat about this" and Pi's "Continue chatting" do in each harness; "No, then chat" per harness; the two discussions d2 found in a `settled` state that the module's code does not write; and whether every process that types into panes (the bridge, the router, the discussion worker, the scanner's recoveries) should take one per-session typing lock (SEC-14).
- **With the stewards' owner**: the version line that S2 and S3 add to the steward's text, and the `text_version` key a steward merges into steward-state.json at each fresh context (§12.3).
- **Remote hosts**: one supervised answer and one supervised chat turn to andoria-08, to a session with a doorbell among them, before anyone relies on remote delivery.
- **Parsers**: the steward line and the ledger rows, the `default by` cell and the Items rows that name a q-id, tested against real lines such as `Q nix-1: no backlog, 2 idle (pi, pi-agent-mail): A wait, B seed backlog?`; the steward grammar and controls, for text bound for a steward; the risk vocabulary, present-tense forms only, with a fixture per rule and a report of its share over the router's store (§4.6); the text of `agent-mail channels` and `doctor`; the three timestamp forms; the permission-dialog forms R8 covers.
- **Rendering**: the last response as Markdown against the pane text; how to spot code in pane text; the sanitizer's masking and character rules; the notification's text within its 3 KB (§9.3).
- **The direct route's details**: newlines and long text (`line_too_long`), timeouts, the `tagged: false` check, the transcript match of a reply for Claude, Codex and Pi, and one send at a time per session.
- **Reading the reply that follows an answer given inside a chat, or that completes after the worker's hour**: the baseline taken before the router call or the send, and the next completed turn after it (§7.5, §7.6).
- **Wire formats**: the JSON of every call and event, versioned and shared by Swift and Python; the RFC 9421 profile; the display digest's canonical form, with cross-language test vectors; the pairing QR code with its one-time code, the gateway's two addresses and the certificate pin; the six-digit comparison code; the webhook's body, the answer intake's body and the action identifier, with test vectors that the YAML's patterns share.
- **Tuning**: the debounce from recorded resolve times; the daily-limit thresholds from the first weeks' counts (§9.2); the time model from the device's log, including how the median question splits between its sentence and its option descriptions, and how far John reads a context.
- **Operations**:
  - the TLS listener on hera's LAN and WireGuard addresses, IPv4 only, and the certificate the app pins (§13.1); the answer intake on the LAN address only, for Home Assistant's host alone;
  - the launchd plist and G1;
  - the router copy: its refresh from git objects, the launcher that keeps its code its own and its data the live director's, `approve-router`, and the phone's approval (§12.1);
  - hera's factor for pairing;
  - the keychain path (completeness critic 18). The gateway runs under launchd, where a prompt on hera's screen would wait for no one. It reads each secret once at start through `/usr/bin/security find-generic-password -w`: the webhook's address and the tag key. Each item is stored with that tool on its access list, because an access list naming the venv's interpreter breaks whenever its nix store path changes. Before G1 the builder confirms under launchd that the secrets read, and that the listener and the subprocesses' ssh to hosts on the LAN raise no keychain, firewall or Local Network prompt (r3 F14);
  - log rotation, schema migrations, and the command-line tools.
- **Tests**: fixtures for R1, R2 and the later changes beside John's suites, with a dedicated tmux socket as the router's own tests use; a test that the router copy and the live scanner read and write one store; a fake Home Assistant webhook and a fake answer automation; each check of §12.7's path for Home Assistant failing in turn, a replayed nonce, a late tap on a resolved item, a changed digest, and a risky item's answer whose nonce was issued for a button without `authenticationRequired`; the notification for the longest ask in the store and for a multi-kilobyte command, kept under 3 KB or sent with Later and Open only (P-F10); the refresh script against a fake `xcodebuild` and `devicectl`; a reconciliation test that replays a day of pass results and delivery receipts; a gateway restart in the middle of a hold and of a send; a fixture for each source in §4.3.
- **The app's name and icon**: a plain glyph, no mascot.
