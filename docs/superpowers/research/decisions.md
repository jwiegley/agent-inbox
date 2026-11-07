# Decisions for the agent inbox app design (brainstorm with John, 2026-11-06 evening to 2026-11-07 morning PST)

John's own words are quoted; everything else is the coordinator's reading of them. "My call" marks a choice the coordinator made, which the design must state as the coordinator's, never as John's.

## The problem, in John's words

- The flow today: "I open Discord -- which opens right up to my #agent-deck channel most of the time -- and then I have to scroll back to the first message from the latest stream of X new messages, and then read through them, one by one, answering as I go, but having to pay careful attention so I don't miss anything. Since each question can use multiple Discord messages (due to sending limits), I have to be careful to make sure I know where each message begins and ends."
- What he needs to answer: "I usually only need to read the content of the message before I'm ready to answer."
- What may interrupt: "Anything that states that it's time-sensitive or is blocking other work. Otherwise, I can wait until I look."
- What would make him wince: "If it's ugly, awkward to use, requires too many taps or clicks. I want it to be very streamlined: a perfect tool for consuming streams of feedback requests from many sessions, many times a day, that allows me to really gain mastery over the flow of information among my agent teams."
- What mastery buys him: "It would simply help me accelerate things and give me confidence that I'm not missing anything."

## The original request (2026-11-06)

An iOS app, for iPhone and iPad, that streamlines the question/answer dialogs now on Discord:
- poll-type questions that need his answer appear in an inbox or queue with unread messages; answered ones get marked read; he receives notifications when messages arrive;
- "different inboxes for poll-type questions, boolean questions, long-form questions, and notices" (later changed: see "One stream");
- a poll-type question reads "like an e-mail: I see all the context and then at the bottom the buttons to press; same for boolean questions";
- a long-form question "should take me a chat box where the question is the agent's first message. I can then chat with the agent there directly, and it's up to me to mark the session as 'done for now' so that it no longer shows as unread in that list";
- notifications "are an inbox that looks a lot like e-mail: just a series of messages to be read";
- "beautiful yet simple and streamlined", "designed to maximize the speed with which I can process and respond to these inputs, since there will be potentially hundreds of them a day, coming to me in a constant stream";
- a dashboard "showing me all of my current conductors, stewards, topics/channel (in agent-mail) and sessions, their current status -- whether they are working, waiting, paused, stopped, etc. -- the last thing they said or did, etc."

## Decided with mockups

1. **The item screen is the mail message with a pinned answer bar** (John chose B of three mockups): "it shows a brief description of the context followed by the question. Note that in this case, the context should be scrollable, but the questions should always be visible and not part of the scrolling content." So: header (asker, host, badges, id), the brief context, the question in bold, the recommendation and the default with its deadline, all scrolling; the answer bar pinned and always visible: the real options with the recommended one prominent, then Reply and Chat as the escape hatches to free text.
2. **One stream, not four inboxes:** "let's have a single unified Inbox, but different 'streams' in that inbox in the form of tags or labels that distinguish the types of messages I receive. I don't ever want to have to 'break my flow' by jumping around different inboxes. I want to process a single stream, but I want to be aware -- before I select an item -- what kind of item it is."
3. **Order and leaving the stream:** "I generally want to go forward from oldest to newest, but with blocking items at the top. Also, if a question ends up getting answered (for example, outside of the app by talking to the session by some other means), then I just want that item to be marked read or dropped from the inbox."
4. **The playback John approved ("This is wonderful, let's start with this design"):**
   - The inbox is one list. Every item is a row with a kind label (poll, yes/no, chat, notice), who asked, the host, its age. Blocking items at the top in their own order of age; below them the rest oldest to newest. Opening a row shows the message with the pinned answer bar; answering marks it read, and the stream carries him to the next unread item without a trip back to the list. (My call, in the playback: a swipe on a row offers the same answers without opening it.)
   - Nothing he did not handle can hide. An item leaves the unread stream only for a reason the app knows: he answered it, he marked it read, or the session resolved it another way (in a pane, or by its own default). In the last case it simply goes, no ceremony, but stays in a read history with the reason. (My call, in the playback: the unread count is the whole count; the app badge counts blocking items only.)
   - Interruptions: only blocking or time-sensitive items notify; everything else waits quietly. A notification is answerable in place for polls of up to four options and yes/no, and disappears when the item is answered anywhere.

## The build choices (handed to the coordinator with research; John: "come up with suggestions for me on all of those design points")

Presented to John 2026-11-06 ~19:40 PST, not objected to; the design states them as the coordinator's recommendations:
- Native Swift and SwiftUI, one codebase for iPhone and iPad (lock-screen and Watch answer actions need native; Safari web push has no action buttons; ntfy and Pushover cannot carry answers).
- A small gateway on hera wrapping what exists: the director's scanner (typed question records with 12-hex ids), `discord_qna.answer` (types the choice back after identity and fingerprint re-checks), the agent-deck CLIs. The app replaces exactly two Discord seams, publishing and answer intake. A Python service in the conductor's venv, a launchd agent like the bridge, bound to localhost.
- Own APNs sender (Apple Developer Program, 99 USD/yr): alert pushes with up to four actions per category, payload encrypted to a Secure Enclave key so Apple never sees question text, TestFlight internal distribution; silent pushes are capped, so every question is an alert push and the app resyncs on open.
- Tailscale only, never exposed to the internet. **John's decision, still open:** hera is on the Positron tailnet (422 peers); his iPhone and iPad are not on it; iOS runs one tailnet at a time; either the devices join that tailnet or the gateway becomes its own node (tsnet) on a personal tailnet.
- Per-device key signatures on every answer (Tailscale names the user, not the device; every agent on hera runs as johnw).
- Two findings that shape the design: reading is the cost (median question 95 words + 232 of context, ~85 s; shaped as a ≤25-word ask, ≤4 short options, the recommended one marked, context collapsed: 7 to 12 s), so the askers must declare the item's shape (kind, blocking flag, deadline and default, options); and two thirds of cards end "resolved elsewhere", so prompt withdrawal matters.

## Not yet asked of John (the design makes a call, marked as the coordinator's, and the builder check may raise it)

- The long-form chat's mechanics (how the agent's replies arrive, what "done for now" does, whether John can open a chat with any session from the dashboard).
- What counts as a notice and whether notices ever interrupt (John's rule says only if time-sensitive).
- What the dashboard lets him do beyond looking (open a pane, send a message, pause or stop).
- Standing rules ("and remember this answer"): offered by the research as the biggest speed lever at scale; John has not asked for it.
- iPad specifics (three columns, keyboard-first).
- Whether answers typed by the app count as "John, in my session" for the fleet's protected actions (pushes, activations) and how the stewards' by-line names the app.
