*The builder check of the web app design, 2026-11-16 (agent builder-check); recovered from its final text.*

Six questions are left; the first two would change the plan's shape, the rest change one module or one phase each. I read the design whole and the cited parts of the worktree; I did not read anything outside it.

## 1. Which gateway do John's devices meet before the switch-over, and when do the two nginx entries and the packaging requests get written?

The phases and John's acts form a cycle as written:

- **W7** is proved by "John's device rows have results" (section 13).
- **The device rows** are act 12, which follows act 7, "After W7: the packaged gateway on hera" (section 15).
- **The packaged gateway** needs the bundle derivation, hera's route and Vulcan's vhost, which 12.3 says are "Written in W8".
- **W8** depends on W7 and on the switch-over word, which is act 13, after the device rows.

W0 has the same problem in small: S3 and S5 need the vhost and the route (act 4, "may front the spike pages alone"), but nothing says who drafts those requests in W0 or what on hera they point at.

I need to know which of these is meant:

- **A staging arrangement:** the development gateway, with its fixture fleet, is fronted by `inbox.vulcan.lan` for the spikes and the device rows. Its consequences then need settling:
  - `origin` set to the production name on a development gateway;
  - Home Assistant's `link_re` literal;
  - a re-pairing of every browser at the real switch (E4);
  - HSTS already pinned on the name.
- **Production first:** the device rows run on the production gateway and the live fleet. They are then the first use, and cannot be W7's exit criterion.

Why it changes the plan: it fixes the phase boundaries, moves the nginx and packaging requests from W8 to W0 or W7, and decides whether the builder sees a real iPhone before W7. Playwright's WebKit is not iOS Safari for standalone mode, the keyboard, visibility or push. Finding those differences only at the parity pass is the largest schedule risk I see.

## 2. How does the one notification policy keep its state across two carriers that fail independently?

Section 10.2 says the policy is one and that the sender "queues one for each device whose subscription is `ok`". Section 3 lists C7.5, C7.8 and C7.9 as unchanged. But the existing state is Home Assistant's alone, written at its acceptance (`gateway/agent_inbox/notify/sender.py:300-331`):

- the tag's `notifications` row and the item's `notified`;
- `_card_stands`, which gates replacements and clears;
- the day's count and its modes at 300 and 450;
- the outage that "concerns every item" and sends items to the summary.

The document does not say:

- **Push alone:** when Home Assistant is unconfigured or `ha_iphone` is not active, does anything set `notified`, count the day, or make a card "stand"?
- **Home Assistant's outage:** does it turn web push cards into the summary too? Does a push failure do the reverse?
- **The day's count:** at which carrier's acceptance does it take a notification "once"? Do the relay's thresholds govern push when push is the only carrier?
- **Replacements:** does one go to a push device only where that device received the card? `push_queue` as given has no column for a replacement's line.

Why it changes the plan: the answers decide the schema, whether `notified` on the wire changes meaning, and whether C7.8 and C7.9 are really unchanged. A wrong guess shows up as wrong withdrawal behaviour on John's devices, and as a rewrite of `policy.py`'s 829 lines and its tests.

## 3. How does `/item/<tag>` resolve when the item is not in the cached unread stream?

The tag is a keyed HMAC, so the page cannot derive it. C7.1's rule is to sync, find the item by tag, and open the stream for an unknown tag. The native app searched a store holding 30 days of history. The web cache holds the unread stream only (7.3), and no call reads by tag.

Three places then arrive cold with a tag the cache cannot resolve:

- a chat between turns, whose state is `answered` and whose `stream` is null, opened in a second tab  -  the stated replacement for the native chat windows;
- a tap on a web push replacement of a resolved item, which 10.2 says "opens the item as it stands";
- a Home Assistant card for an item since read or answered.

The options I can see are a new read by tag (not in 5.6's list of server changes), a tag-to-id index kept in IndexedDB beyond the unread cache, or accepting the fall to the stream and striking 10.2's sentence.

Why it changes the plan: the first is an API and contract addition, the second changes what the cache holds, and the third breaks the second-tab chat.

## 4. Are several tabs or windows of one browser a supported daily mode, or only something that must not corrupt state?

Section 8 offers a second tab as the replacement for native windows. Section 7.3 specifies only the shared database and the outbox lock. The server's budgets are per device (C3.2), and a single pane view at 2 s spends the whole pane budget of 30 a minute. So two windows on panes, or a pane and an inspector in another window, refuse each other with 429.

Presence is also one report per device, last writer wins (`gateway/agent_inbox/api/reads.py:122`). And 9.3's reload on a controller change would reload a second tab that holds a Positron draft.

Why it changes the plan: "supported" means a cross-tab coordinator (shared pacing, one presence voice, per-tab update rules) and two-page Playwright tests in W2 to W5. "Must not corrupt" means none of that, and a stated limit.

## 5. Will the builder have the sources the document rests on that are not in the worktree?

- **The decisions and recon notes.** 16.1 says each of D1 to D11 "stands as written in `web-app-decisions.md`", and the recon notes are cited for the API surface, the nginx pattern and Home Assistant's host. `notes/scope-3/` is not in the repository. D9 ("scope and order") and D11 may bear on question 1.
- **Files of other repositories.** The nginx and packaging requests of 12.3 cite `nix/config/launchd.nix:139-247`, `nixos/modules/services/hera-llm-proxy.nix`, `nixos/pkgs/stock-trader-frontend.nix` and "The pattern to follow" in the lan recon.

Why it changes the plan: without them I can build the gateway and the client from this document, but I can only write the requests to the other two sessions from section 4's table, not from the patterns they are meant to follow.

## 6. For P9 and the Positron anti-goal, are steward names, topic names and item ids "agent-written"?

Section 8 puts "which session, steward or topic a deeper screen shows" in `history.state`. P9 forbids anything agent-written there, and the anti-goal forbids Positron text there. Item ids carry steward names (`stq:<steward>:<q-id>`), and C1.6 treats a Positron conductor's words as memory-only.

Why it changes the plan: if such names may sit in `history.state`, deeper screens survive a reload and iOS's tab discards. If they may not, I keep opaque tokens over an in-memory map, and every deeper screen falls back to its root after a reload. Because this touches an anti-goal I would rather not guess; absent an answer I would take the second.
