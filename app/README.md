# app

The agent inbox's iPhone, iPad and Mac app; the Mac's is a Mac Catalyst build of the same target. `AgentInboxCore` is a SwiftPM package holding everything that can be decided without a screen; the SwiftUI app target sits on top of it.

## Destinations

Destinations for `xcodebuild`: two Simulators, found on hera with Xcode 27.2 on 2026-11-07 by `xcrun simctl list devices available`, and the Mac itself (below). Both Simulators exist under iOS 26.2, 26.4 and 27.2, so every string naming one names a runtime.

The iOS 26.4 runtime that `xcrun simctl` lists is version 26.4.1 (build 23E254a), and `xcodebuild` with `OS=26.4` stops with `Unable to find a device matching the provided destination specifier`. The strings below name `26.4.1`.

A UI test run's output carries two lines that are no failure and stand in every run: XCTest's `Failed to send CA Event for app launch measurements` and, on the iPad, `Ignoring failure to get hierarchy for remote element`.

| Device | Destination | Simulator id |
| --- | --- | --- |
| iPhone | `platform=iOS Simulator,name=iPhone 17,OS=26.4.1` | `EF2E4240-8960-4159-932F-978D7CD8BBFF` |
| iPad | `platform=iOS Simulator,name=iPad Pro 13-inch (M5),OS=26.4.1` | `BACC4CE3-5B2E-494D-8C88-480C7A10342B` |
| Mac | `platform=macOS,variant=Mac Catalyst` | none: hera itself |

`platform=iOS Simulator,id=<Simulator id>` selects the same device and names no version.

The Mac's build is Mac Catalyst of the `AgentInbox` target, its interface scaled to match the iPad's (`SUPPORTS_MACCATALYST: YES`, `SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD: NO`, `TARGETED_DEVICE_FAMILY: "1,2"`), under the bundle id of every other platform (`DERIVE_MACCATALYST_PRODUCT_BUNDLE_IDENTIFIER: NO`). Under that scaling `UIDevice.current.userInterfaceIdiom` is `.pad`, so the Mac shows the iPad's layout. VisionKit's scanner is compiled out of it (`#if !targetEnvironment(macCatalyst)`), and so are the UI tests' presses of the Home button, which the Catalyst SDK does not declare; those tests skip on the Mac, and `MacUITests` skips everywhere else. A UI test on the Mac destination takes hera's keyboard and pointer: `xcodebuild build-for-testing` is the check, and a run is made only with John.

Every change builds for `platform=macOS,variant=Mac Catalyst` too: a view that uses an API Catalyst lacks, as VisionKit's scanner, fails it. The compile check, unsigned, and the UI tests' build, signed locally, from the repository's root:

```sh
xcodebuild build -project app/AgentInbox.xcodeproj -scheme AgentInbox -configuration Debug \
  -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath app/build/mac CODE_SIGNING_ALLOWED=NO
xcodebuild build-for-testing -project app/AgentInbox.xcodeproj -scheme AgentInbox \
  -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath app/build/mac \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM=
```

## The generated project

`project.yml` is the source of the Xcode project. XcodeGen generates `AgentInbox.xcodeproj` and `AgentInbox/Info.plist` from it, and both are committed with it: after editing `project.yml`, run `./scripts/generate-project.sh` from `app/`, which runs `xcodegen generate` with the XcodeGen that `Tools/Package.resolved` pins, and commit what it writes. `options.xcodeVersion` names the Xcode the project is built with, so that Xcode offers no upgrade of the generated settings.

The drift check, from the repository's root, regenerates the project and exits 0 only when the committed files are what `project.yml` generates:

```sh
(cd app && ./scripts/generate-project.sh)
git diff --exit-code app/AgentInbox.xcodeproj app/AgentInbox/Info.plist
```

The build settings that the build and hera's refresh script read from `Info.plist` must reach it unexpanded. Each check prints the setting it names:

```sh
/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' app/AgentInbox/Info.plist             # $(CURRENT_PROJECT_VERSION)
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' app/AgentInbox/Info.plist  # $(MARKETING_VERSION)
/usr/libexec/PlistBuddy -c 'Print :AIBuildCommit' app/AgentInbox/Info.plist               # $(AI_BUILD_COMMIT)
```

## The Release build

Fixture mode is a Debug build's alone: `AppPlatform` imports `AgentInboxFixtures` only under `DEBUG`. Xcode still copies the package's fixtures, `AgentInboxCore_AgentInboxFixtures.bundle`, into every configuration's app, so the app target's one post-build script removes that bundle from a Release build and fails the build if it is still there. In a Release build the script runs outside the user script sandbox (`ENABLE_USER_SCRIPT_SANDBOXING: NO` on the app target's Release configuration alone), since the bundle is Xcode's own copy and cannot be the script's output; a Debug build, whose script only touches its stamp, keeps the sandbox. `FakeGateway`'s code stays linked in Release, unreachable with fixture mode compiled out.

The check, from the repository's root (`app/build/` is ignored): a Release build for the Simulator holds `GRDB_GRDB.bundle` and no other bundle, no `.json` file, and no `AIFixture` string, signs clean, and launches to the pairing screen.

```sh
xcodebuild build -project app/AgentInbox.xcodeproj -scheme AgentInbox -configuration Release \
  -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1' -derivedDataPath app/build/release
APP=app/build/release/Build/Products/Release-iphonesimulator/AgentInbox.app
find "$APP" -name '*.bundle' -o -name '*.json'      # GRDB_GRDB.bundle alone
strings "$APP/AgentInbox" | grep -c AIFixture          # 0
codesign --verify --deep --strict "$APP"
```

The Mac's Release build holds the same, its executable under `Contents/MacOS`, and keeps the bundle id and the iPad's device family (`UIDeviceFamily` holds `2` and no `6`, which would mean "Optimize Interface for Mac"):

```sh
xcodebuild build -project app/AgentInbox.xcodeproj -scheme AgentInbox -configuration Release \
  -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath app/build/mac-release CODE_SIGNING_ALLOWED=NO
APP=app/build/mac-release/Build/Products/Release-maccatalyst/AgentInbox.app
find "$APP/Contents/Resources" -name '*.bundle'                               # GRDB_GRDB.bundle alone
strings "$APP/Contents/MacOS/AgentInbox" | grep -c AIFixture                   # 0
/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Contents/Info.plist"  # com.newartisans.agentinbox
/usr/libexec/PlistBuddy -c 'Print :UIDeviceFamily' "$APP/Contents/Info.plist"      # no 6
```

## Accessibility checks

Two checks run with every change from here on. `scripts/check-copy.sh` (§15, §13.7) exits 1 when the app's sources hold sparkles, party or robot emoji, `AI summary`, cheerful copy (`Great job`, `Awesome`, `Oops`, `all caught up`, `Inbox zero`, each matched in any case), `LocalizedStringKey(` at all, or `markdown:` outside `MarkdownView.swift`, and prints `copy ok` otherwise. `AccessibilityUITests` checks that at AX3 and at AX5 the item screen stacks its options at full width under a Context button; that a row reads its kind, blocking state, risk, asker and host, and `unopened` until its item opens; that every button of the app's own on the stream, a question, a steward's question, a notice and a chat is at least 44 by 44 pt; that a tap anywhere on the composer's capsule puts the cursor in its field; that in light mode the accent's words keep 4.5:1 on each ground its controls stand on, as their screenshots read in the Simulator's settings as they stand: white words on a filled button and on the recommended option's swipe, and the accent on a bordered button's fill on the panel, in a chat and in a list, on the panel's and the strip's glass and on the bar above the list, and, when the Simulator has Reduce Transparency on, on the panels' and the strip's solid ground and a bordered button's fill there, where the accent reads lowest (below, "Increase Contrast and Reduce Transparency"); and that the white words of the rows' other swipe buttons, on the stream and in the history, keep 4.5:1 in both appearances.

The icon (§18: a plain glyph, no mascot) is drawn by `scripts/make-icon.swift`, a white open tray outline on the slate `#1C2430`. From `app/`:

```sh
swift scripts/make-icon.swift AgentInbox/Assets.xcassets/AppIcon.appiconset/icon-1024.png
```

### The manual list

Walked on 2026-11-10 in the iOS 26.4.1 Simulator on iPhone 17, in fixture mode (`-AIFixture stream-basic -AIFixtureNow 2026-11-07T22:20:05.000Z`). Throwaway UI tests opened each screen and kept its screenshot, its accessibility tree (each element's label, value and frame) and the system's accessibility audit, and a screen recording kept the advance. Text sizes came from `-UIPreferredContentSizeCategoryName`, appearance and Increase Contrast from `xcrun simctl ui`, and Reduce Motion and Reduce Transparency from the Simulator's accessibility settings, which were put back afterwards. Neither VoiceOver nor Voice Control runs in the Simulator, so their rows record what the accessibility tree gives them; both run on the iPhone in Task 40's runbook.

| Check | Result on 2026-11-10 |
| --- | --- |
| VoiceOver over the stream | Each row is one button, read as `{kind}, {blocking, }{risky, \| protected, }{title}, on {host}, {age}. {ask}` and then each mark, for example `Yes or no, blocking, risky, ingest-worker-2, on andoria-08, 8 minutes ago. Shall I restart ingest-worker on andoria-08 now?`, with the value `unopened` until its item opens and none after; its long-press actions are its custom actions. A dimmed row's value leads with why it is dimmed (`waiting on agent, unopened`): no fixture row is dimmed, and `StreamModelContractTests` holds the words. A deadline mark is read as written, `⏲ 17:00Z`, so VoiceOver speaks the character's name. The run headers, the freshness line and Select read as they show. |
| VoiceOver over the panel | The question is a header; then the default line; each option is a button read as the answer it gives, `Answer 1: File (2) only, recommended`, with the first line of its description as its value; disabled Reply and Chat have their reason, `Needs the pane for now`, beside them. |
| VoiceOver over the strip | `Answered 1 · ares-pipeline`, then its `Undo` button. |
| The hold doubled while VoiceOver runs (§6.6) | `HoldPolicy.holdMs` gives 6 s for the default 3 s while VoiceOver runs (`MeasureContractTests`, `AnswerFlowTests`); the app sets `InboxApp.voiceOverRunning` from `UIAccessibility.isVoiceOverRunning` at launch and on each `voiceOverStatusDidChangeNotification`. To be seen with VoiceOver on the iPhone. |
| Voice Control naming every button by its label | Every button in the trees has a name, and the audit's element-description check flags none; the one without a name is the system's chevron on an unreachable host's row, whose label opens the group as well. Icon buttons are named for what they do (`Search`, `History`, `More`, `Previous item`, `Next item`, `Send`). The buttons whose VoiceOver name is longer than what they show take their Voice Control names from what they show: an option `File (2) only` (then its key and its VoiceOver name), a swipe's button its key, a row its title. To be tried with Voice Control on the iPhone. |
| Light and dark | In both: the stream, a poll, a risky yes/no, a steward's question, the Positron item, the strip, a notice, a chat, the history, health, settings, conductors and the filter; in light only, the pane, the router's review and pairing. Measured on iOS 26.4.1, the system's secondary label, orange and green keep 3.4:1, 2.3:1 and 2.2:1 on white, short of §15's 4.5:1, so in light mode `Theme.secondary`, `Theme.deadline` and `Theme.confirmed` are darker: 6.0:1, 5.3:1 and 5.3:1 on white, and 5.8:1, 5.0:1 and 5.1:1 on the panel's glass, which renders as (250, 250, 250). In dark mode they are the system's, 6.4:1, 9.4:1 and 10.4:1 on black. The accent is the asset catalog's `AccentColor`, which the system's controls and `Color.accentColor` take. In light mode its words stand on white, on a bordered button's fill on the panel or in a chat, (253, 253, 253), on the panel's and the strip's glass, (250, 250, 250) and (251, 251, 254), on a bordered button's fill in a list, (233, 233, 235), and under Reduce Transparency on the panels' and the strip's solid ground, (242, 242, 247), and a bordered button's fill there, (222, 222, 228), the darkest of them; white words stand on it in a filled button and the recommended option's swipe. The system's tint, (0, 136, 255), keeps 3.4:1 to 3.6:1 on white, on the panel and under white; its increased-contrast tint, (30, 110, 244), 4.6:1 on white and under white but 4.4:1 on the glass and 3.8:1 on the fill in a list; and that tint at 85 % of each component, (26, 94, 207), 4.9:1 on the fill in a list but 4.4:1 on the fill under Reduce Transparency. So in light mode the accent is that tint at 80 % of each component, (24, 88, 195), the same hue: 4.9:1 on the fill under Reduce Transparency, 5.4:1 on the fill in a list, 5.8:1 on the solid ground, 6.2:1 to 6.6:1 on the other grounds and 6.5:1 under white. In dark mode it stays the system's blue until John says which way it gives (below, "The dark-mode accent"). The rows' swipe buttons, but for the recommended option's, stand on `Theme.swipe`, (108, 108, 112), whose white words keep 5.2:1 in both appearances, where the stream's gray kept 3.3:1, and the history's swipes, on the system's (199, 199, 204) in light mode, 1.7:1. The audit still flags the thin secondary text, which renders at (98, 98, 104) on white, 6.0:1, and the disabled Reply and Chat. |
| Increase Contrast and Reduce Transparency | Under Increase Contrast the system's colours take their high-contrast values, and the system raises the accent's own: in light mode it darkens it to (15, 56, 125), which keeps 10.5:1 to 11.3:1 on white, on the panel's and the strip's glass and on a bordered button's fill on the panel or in a chat, and 11.2:1 under white, and on a bordered button's fill in a list, (223, 223, 225) there, to (12, 45, 100), 10.0:1; in dark mode it lightens the system's blue to (133, 202, 255). The swipes' gray stays (108, 108, 112), 5.2:1. The pinned panel, a chat's panel and the strip are edged in the separator's colour, which iOS 26.4.1's glass does not draw of itself. Under Reduce Transparency those three give up their glass for the solid secondary background, (242, 242, 247) in light mode and (28, 28, 30) in dark, edged too when Increase Contrast is on as well. In light mode the accent keeps 5.8:1 on that ground and 4.9:1 on a bordered button's fill there, (222, 222, 228), its lowest reading, where the options but the recommended one, the chips and Done for now stand. Run with Reduce Transparency on, `testTheAccentKeepsItsContrastInLightMode` fails with the accent at (26, 94, 207), which reads 4.4:1 there, and passes with (24, 88, 195). With both settings on, the accent keeps 9.4:1 on the solid ground, (235, 235, 240), and 7.2:1 on the fill, (207, 207, 213). In dark mode the system's blue keeps 5.3:1 on the solid ground and 3.6:1 on the fill, (57, 57, 61) (below, "The dark-mode accent"). |
| Reduce Motion (the advance cross-fades) | Recorded: with Reduce Motion on, an answer's next item fades in over the last one in place; with it off, the same tap pushes it in from the trailing edge. |
| About ten rows on an iPhone 17 at the default size (§5.2) | The rows begin 212 pt from the top, under the title, the freshness line and the run header, and 628 pt are left for them above the home indicator: a row with a one-line ask is 55 pt, one with two lines 78 pt, one with a line of marks as well 98 pt, so rows of the design's 64 pt fill it with ten (9.8). The fixture's asks run mostly to two lines and four of its rows carry marks, so seven of its rows show, an unreachable host's 74 pt row among them, and the next run's header. The run headers are 30 pt, from 38. The unreachable host's row keeps the list's own insets: in the rows' 56 pt, a tap on it in Select no longer opened it (`HistoryUITests.testNoticesBatch`). |
| Dynamic Type, XXXL and AX1 to AX5 | From AX3 up the item screen's options stack at full width under a Context button, the bar's buttons, several lines tall there, being rounded rectangles where a capsule's ends cut their words at AX5. At every accessibility size the stream's rows and the history's stack, the tag and the age on the first line and then the title, the host, the ask and each mark at the row's whole width: in columns, AX1 cut the tag to `YES/…`, AX3 the title to `ares-p…` and AX5 to `a…`. Short of them the tag keeps its column, taking a slightly smaller size at XXL and XXXL rather than lose its end. The run headers stand on the background and the bar above the list has a hard edge, so that rows scrolled under them no longer show through their words, as they did at every size. At AX5 the navigation bar's `1 of 11` is cut to `1 of…` beside its four buttons, whose size the system caps, and a strip several lines tall dims the item's header lines under its soft edge while it shows. |
| Every control at least 44 by 44 pt (§15) | The app's own buttons, by `AccessibilityUITests`; the composer's capsule is 44 pt about a field 24 pt tall, and takes a tap anywhere on it. The system's controls: the navigation bar's buttons sit in its 44 pt glass capsule, their own frames 38 by 36 pt; the settings' stepper has two 47 by 32 pt segments, which `controlSize` does not change on iOS 26.4.1; the history's switch is 63 by 28 pt in its row; menu items are 42 pt tall; an unreachable host's chevron is 10 by 14 pt on its 74 pt row, whose 44 pt label opens the group too. The system's hit-region audit flags none. |

### The dark-mode accent

In dark mode the accent stays the system's blue, (0, 145, 255), until John says which way it gives, for there no one blue keeps §15's 4.5:1 both as words and under white words. White words need a blue whose relative luminance is 0.1833 at most, and words on the panel's glass one whose luminance is 0.1965 at least, or under Reduce Transparency, on the panels' solid ground, 0.2277: the two meet only on black itself, between 0.1750 and 0.1833, where (30, 110, 244), at 0.1796, keeps 4.6:1 both ways, as review 1 of this task found. The grounds, measured on 2026-11-10 in the iOS 26.4.1 Simulator, with the system's blue measured on them and (30, 110, 244) computed:

| Ground | The system's blue | (30, 110, 244) |
| --- | --- | --- |
| Black: the bar above the list | 6.5:1 | 4.6:1 |
| A bordered button's fill on the panel or in a chat, (8, 8, 8) | 6.2:1 | 4.4:1 |
| The panel's glass, (15, 15, 15) | 5.9:1 | 4.2:1 |
| The strip's glass, (19, 19, 19) | 5.7:1 | 4.1:1 |
| A list's cell, (28, 28, 30), computed | 5.3:1 | 3.7:1 |
| Under Reduce Transparency, the panels' and the strip's solid ground, (28, 28, 30): Reply, Chat, Undo | 5.3:1 | 3.7:1 |
| A bordered button's fill in a list, (57, 57, 61): Digest, Approve, Acknowledge | 3.6:1 | 2.5:1 |
| Under Reduce Transparency, a bordered button's fill on a panel, (57, 57, 61): the options but the recommended one, the chips, Done for now | 3.6:1 | 2.5:1 |
| White words on the blue: a filled button, the recommended option's swipe | 3.2:1 | 4.6:1 |

Under Increase Contrast the system's blue becomes (133, 202, 255): 6.1:1 to 11.9:1 as words, 5.3:1 on a bordered button's fill on a panel when Reduce Transparency is on as well, and 1.8:1 under white words. The ways open:

- the system's blue as it is, the middle column;
- one darker blue, such as (30, 110, 244), the last column;
- the system's blue for words, with dark words on it in a filled button and the recommended option's swipe: black on (0, 145, 255) is 6.5:1;
- the system's blue for words, with a darker blue, such as (30, 110, 244), under the white words of a filled button and the recommended option's swipe.

With any of them, a bordered button in a list, and under Reduce Transparency every bordered button on a panel, either takes a lighter blue for its words or becomes a borderless button on its cell or the panel's solid ground, 5.3:1 with the system's blue. Light mode waits on none of this.

### Chats after a resync

A `410 resync` (C2.5) replaces the cache and empties every chat's stored messages, and the syncs after it bring only the messages that change from then on. So a personal chat whose messages a resync emptied is refilled from `GET /v1/chats/{id}/messages` (C3.2) when it opens, or at once when the resync comes while it is open: newest first, a page of 200 at a time, with `before` the oldest `seq` read so far while `more`, merged with what the syncs brought meanwhile. A refill that fails shows the chat's offline or refusal line and runs again once hera is heard. A Positron chat's text never reaches the store (C1.6), so no resync empties it: it holds the latest page of up to 200 messages, in memory only, and in slice 1 is never paged further back.

### What fixture mode cannot run

Fixture mode's stream changes only by the device's own writes, its clock stands still, so no hold falls due, and its gateway refuses nothing it is not scripted to. These checks therefore wait for Task 40: Step 1 against the development gateway, whose fixture sessions move, and Step 3 on the iPhone. Each was recorded on 2026-11-10 as not run here.

| Check | Why it cannot run here | Where it runs |
| --- | --- | --- |
| Holding: arrivals held while a finger is down or the list is scrolled away, and let in after (§5.7) | No item arrives in the fixture's stream. | Task 40, Step 1 |
| The pill, `{n} new ↑` or `{n} new blocking ↑`, and its tap | As above. | Task 40, Step 1 |
| Kept rows: a row whose item leaves while a finger is down stays 2 s, reading its `reason.text` | No item leaves the stream but by the device's own write, made with no finger down. | Task 40, Step 1 |
| Swipe cancellation on a row whose item leaves or changes | No item leaves or changes under a swipe. | Task 40, Step 1 |
| `Changed · Show new version` (§6.8) | No item's display digest changes while it is shown. | Task 40, Step 1 |
| The More options sheet past four options (§6.4) | No fixture item has more than three options. | Task 40, Step 1 |
| A 422 on Chat | The fake gateway answers a chat as asked. | Task 40, Step 1 |
| `{n} marked read, still waiting` at the end of a pass | A question marked read becomes `marked_read` only when its hold falls due. | Task 40, Step 1 |
| The double haptic on the stream's second strip | The Simulator plays no haptics. | Task 40, Step 3 |
| VoiceOver and Voice Control themselves | Neither runs in the Simulator. | Task 40, Step 3 |

### The key map (§11)

Checked on 2026-11-10 in the iOS 26.4.1 Simulator on the iPad Pro 13-inch (M5), in fixture mode. `KeyMapUITests`, which the iPhone skips, types the keys with XCTest's `typeKey`: a digit answers a routine poll on the key, and acts on each item the pass comes to; `?` shows the key map; Y and N arm a risky yes/no's options, which the panel marks, reading `Return to confirm`, until Confirm answers by path `keyboard`; J, K and the arrows move through the pass; Space and ⇧Space page an item's text; Z undoes an answer; O and J open the first row while none is selected; the palette opens an item found by its title; the key map shows §11's table; a chat's composer keeps the letters and digits typed into it; ⌘1, ⌘2 and ⌘3 show the sidebar's entries; and ⌥⌘I shows and hides the inspector.

A key reaches the screen the keys act on in three ways (`takesKeys`): the screen's catcher, which holds UIKit's first responder, takes it; or, when no responder took it, the window gives it to that catcher; or `onKeyPress` takes it as a focused text field lets it go. The menu bar's commands (`KeyCommands`) carry the letters, the digits, `?`, Space, ⇧Space and the ⌘ keys, and act on a key none of these took. UIKit's focus came now and then to a control of the iPad's toolbar once an item showed in the detail column, with no key pressed to move it, and the keys then went along that control's responders, past the catcher: before the window gave the catcher those presses and the menu bar carried the digits, `testADigitActsOnEachItemThePassComesTo` failed so, its first digit answering nothing, and J, K, the arrows and Space failed now and then in the other tests. Space, typed while the toolbar had that focus, pressed nothing there. While a text field or text view is being typed in, its keys stay its own, the menu bar's bare keys included.

XCTest could not show these in the Simulator, which remain to be tried by hand with a hardware keyboard:

- Return, ⌘Return, ⌘⇧Return and Escape. XCTest's Return and Escape reached no app, a text field's included, and a key typed after its Return did not arrive either; `XCUIKeyboardKey.enter` arrived as ⌃C. The tests confirm with the palette's Confirm, send with its Send, and open a row with O.
- A key's ⇧ or ⌘ was now and then lost, so that `?` came as `/`, which opens the search, and ⌘K as K. The tests type a ⌘ key again until its screen shows, and `?` again from the stream when the search opened instead.
- A key XCTest types into the app goes where UIKit's focus is, which stayed now and then on a control of the toolbar after a text field was tapped, and the key then did not reach the field; the chat test types into the composer itself. Whether a hardware keyboard's keys reach a field just tapped while that focus lasts is to be seen.

Full Keyboard Access (§11, §15). Throwaway UI tests turned it on in the Simulator's Settings, Accessibility → Keyboards & Typing → Full Keyboard Access, and off again after. XCTest's Tab, typed 45 times on the stream and 30 times on an item's screen, moved no focus that could be seen: XCTest's `hasFocus` named no element, and neither XCTest's screenshots nor the Simulator's own, `xcrun simctl io <Simulator id> screenshot`, showed the focus ring. XCTest's keys do not drive Full Keyboard Access here, so whether it reaches every control was not seen, and the check by hand, with a hardware keyboard on the iPad or the Mac's keyboard in the Simulator, is still to be made. With it on, the key map's keys acted: after ten Tabs a digit answered the routine poll, after ten more a digit armed the protected poll the pass came to, and `?` showed the key map.

## The Mac

### The roster guard on hera

A Mac's `roster` key is guarded by Touch ID where it has it, else by Apple Watch approval where the Mac offers it, else by the login password (C4.4); `RosterGuardChoice` makes that choice afresh each time a `roster` key is made, by what LocalAuthentication offers and what the Secure Enclave can make. A Watch paired with the Mac counts whether or not it is near: the companion policy's evaluation fails with `companionNotAvailable` whenever no paired companion is near, as when the Watch is off the wrist, so the choice takes a paired one as offered, and a Mac with none paired is offered it only when the evaluation succeeds. Touch ID enrolled is offered whatever its evaluation says at that moment, as while the lid is closed or a Touch ID keyboard sleeps: a `roster` key the Secure Enclave then cannot make under it stops the pairing with `Touch ID is unavailable: open the lid or wake the keyboard, then pair again.`, rather than fall to a weaker guard.

The probe prints, for each guard in order, whether its policy is offered and whether a key with its flags was made, then whether any companion is paired with the Mac and the guard chosen. Each key it makes is CryptoKit's, kept in no keychain, never used to sign, and dropped at once, so it asks nothing. It tries the guards once each, in order, and stops at the first key made, so it makes one key at most, and a guard after the chosen one reads `made=untried`. From the repository's root:

```sh
AI_SE_TESTS=1 swift test --package-path app/AgentInboxCore --filter RosterGuardTests/rosterGuardProbe 2>&1 | grep roster-guard-probe
```

Run on hera on 2026-11-12 at 13:46 PST, on `work/mac` at 128fe3d with this section's `RosterGuard.swift` (the commit that adds this section), at no prompt:

```text
roster-guard-probe biometry policy=false made=false
roster-guard-probe companion policy=false made=false
roster-guard-probe user-presence policy=true made=true
roster-guard-probe companions-paired=false
roster-guard-probe chosen=user-presence
```

hera has no Touch ID, and no companion is paired with it for LocalAuthentication, so it offers no Apple Watch approval and its `roster` key is guarded by the login password: `roster_guard` `user-presence`. Whether John's Watch was on his wrist and unlocked was not seen, since nobody was asked during the run; with none paired, its state could not change the result. No code depends on this result. Task 13 runs the probe again just before its pairing and expects the guard it prints, which reads `companion` only once a Watch is paired with hera for approvals and a key with its flags can be made.

### Signing, the sandbox and the keychain

The Mac build runs in the App Sandbox with the network client alone beside it (§11): `AgentInbox/AgentInbox-mac.entitlements` holds exactly `com.apple.security.app-sandbox` and `com.apple.security.network.client`, both `true`, and `project.yml` gives it to the Mac SDK alone (`CODE_SIGN_ENTITLEMENTS[sdk=macosx*]`), so the iOS build carries no entitlements file, as before. Xcode adds `com.apple.security.get-task-allow`, which lets a debugger attach, to every build but an archive; a Mac Release build leaves it out (`CODE_SIGN_INJECT_BASE_ENTITLEMENTS[sdk=macosx*]: NO` on the Release configuration) and signs with the two alone, under the hardened runtime (`ENABLE_HARDENED_RUNTIME[sdk=macosx*]: YES`), which is what keeps a debugger out of it, while a Debug build keeps it, and its `build-for-testing` adds Xcode's own exceptions for the test runner as well. The checks, from the repository's root, with a local signature:

```sh
xcodebuild build -project app/AgentInbox.xcodeproj -scheme AgentInbox -configuration Release \
  -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath app/build/mac-release \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM=
codesign -d --entitlements - --xml app/build/mac-release/Build/Products/Release-maccatalyst/AgentInbox.app | plutil -p -
# "com.apple.security.app-sandbox" => true and "com.apple.security.network.client" => true, nothing else
codesign -d -v app/build/mac-release/Build/Products/Release-maccatalyst/AgentInbox.app 2>&1 | grep -c 'flags=.*runtime'   # 1
xcodebuild -showBuildSettings -project app/AgentInbox.xcodeproj -scheme AgentInbox \
  -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1' | grep -c 'CODE_SIGN_ENTITLEMENTS = .'   # 0
```

The Mac keeps its two key blobs in the login (file-based) keychain, under its build's service (`agentinbox.keys` in Release, `agentinbox.keys.dev` in Debug, C4.6): `KeychainSecretStore(service:dataProtection: false)` sets `kSecUseDataProtectionKeychain` to `false`. So the app needs no restricted entitlement, no enforced provisioning profile and no device registration for a profile's sake, and its keys stay across rebuilds signed by the same team identity. The login keychain has no access group, and it does not honour `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`, which the store still sets: it locks its items with the login session instead (C4.4). The iPhone and the iPad keep the data protection keychain. This holds only once J2 and J3 pass. If J3 shows a keychain prompt, or the items are lost after a rebuild, stop and report to the coordinator for option (i): the data protection keychain with `keychain-access-groups`.

What the Mac exposes, and what limits each:

- **The key blobs.** Any binary signed by the team identity under this bundle id reads both blobs from the login keychain without a prompt, which is what J3 hopes for. That includes a team-signed Debug build, which has the same identifier and signature, so the same designated requirement, and which carries `get-task-allow`: it can read the Release build's `agentinbox.keys` items. What limits it: the keys themselves never leave the Secure Enclave, so a blob is usable only on hera; the Release build runs under the hardened runtime without `get-task-allow`; and a device whose keys are in doubt is revoked at hera.
- **A prompt that can be faked.** A process holding the `roster` blob can raise LocalAuthentication's prompt with the app's own reason, `Approve this roster change`; on a Mac whose `roster` key the login password guards, John's password typed into a look-alike prompt approves a device. What limits it: the roster marks such a device `login password`, its Approve on the iPhone asks first, and the terminal names the guard at every pairing and rekey.
- **Positron text in sight.** A window left uncovered beside another app can be read by any process John has given Accessibility or Screen Recording, for up to 10 minutes after his last click or key press. What limits it: the idle purge, the cover in the background and under the lock, and revoking the device at hera.

The team-signed build, whether Xcode embeds a profile in it and enforces it, and whether hera must be registered as one of the team's devices, are John's row J2 (Task 13); whether the keys survive a rebuild with no keychain prompt is his row J3. Neither has been run. What they would overturn: J2 decides the Release build's provisioning flags in hera's refresh (Task 14) and whether a Mac build has a profile to report; J3, failing, overturns the login keychain itself, for option (i) above, a `keychain-access-groups` entitlement beside the two here and a profile the build cannot run without, which reshapes Task 14. The builds here are signed locally (`CODE_SIGN_IDENTITY=-`) or not at all (`CODE_SIGNING_ALLOWED=NO`); no committed file names a team.

The Mac's build report (C9.4) reads `ExpirationDate` from `Contents/embedded.provisionprofile` when the bundle holds no `embedded.mobileprovision`, and a build without a profile, such as every locally signed one, leaves `profile_expires=` out.

### The cover, the screen lock and the idle purge

On the Mac another app in front leaves the window `.inactive` and in sight, with the pane following beside it (§11): the cover and the blur lie over the window only in the background and while the screen is locked, and the app leaves the front, purging its Positron text, at those two alone (`FrontRule`; §9.4, §13.13, C1.6). After 600 s in front with no click or key press in the app, the Positron text goes too (`Platform.idlePurgeAfter`, `InboxApp.idle()`), and comes back at the next click, key press or coming to the front; nothing else stops, and hera hears nothing of it. The iPhone and the iPad keep their rules: the cover over every phase but `.active`, and no idle purge.

The screen's lock is learnt from the distributed notification center, `com.apple.screenIsLocked` and `com.apple.screenIsUnlocked` (`ScreenLockObserver`), and, as the app starts, from the login session's record (`CGSessionCopyCurrentDictionary`), so that an app launched behind a locked screen stays out of the front until the unlock. The SDK declares neither function under Catalyst, so the observer looks both up at run time with `dlsym`; if the center is missing, the observer logs that once and hears nothing, a lock read at launch included, since a lock told with no unlock to follow would keep the app out of the front until its next launch: the window is then covered only in the background, and behind a locked screen the Positron text stays until the idle purge, 10 minutes after the last click or key press; if the session's record cannot be had, the log says whether the function is missing or gave no record, and the screen is taken as unlocked at launch. Out of the front, a change of network path does nothing until the app comes back (`FrontDriver`). Each scene phase the app hears is logged under the subsystem `com.newartisans.agentinbox`, category `front`, for the runbook's rows. No other notification stands in for it: `protectedDataWillBecomeUnavailable` follows the data protection class keys, not the screen lock, and may never come on a Mac.

### The UI test pass

`AgentInboxUITests` runs on the Mac as it does on the iPhone and the iPad, under three helpers of `MacUITests.swift`: `openLink(_:in:)` opens a link by the app under test on the Mac (`app.open`) and by the system elsewhere (`XCUIDevice.shared.system.open`), so that a link never goes to another build Launch Services names for the scheme; `openMenu()` opens a row's menu by a right-click on the Mac and by a long press elsewhere (§11); and `waitForTheKeyboard(timeout:)` waits for the on-screen keyboard on an iPhone or an iPad and, on the Mac, which shows none, for a text or search field to hold the keyboard's focus.

The pass takes hera's keyboard and pointer for about 15 minutes, so it is run only in a session scheduled with John, who has enabled UI automation on hera (macOS asks once, with an administrator's password). `MacUITests` replaces John's clipboard and reads nothing of it, since a read made without his gesture may raise macOS's pasteboard prompt mid-pass: John copies anything he needs elsewhere first. `AccessibilityUITests` sets the Mac's own appearance, light then dark, and puts back the light or dark one it found; it skips when the start reads unspecified, and a Mac set to Auto comes back fixed. So before the pass record `defaults read -g AppleInterfaceStyleSwitchesAutomatically` and `defaults read -g AppleInterfaceStyle`, and put Auto back by hand after it (row L27). From the repository's root:

```sh
mkdir -p app/build/mac-ui
xcodebuild test -project app/AgentInbox.xcodeproj -scheme AgentInbox -destination 'platform=macOS,variant=Mac Catalyst' \
  -derivedDataPath app/build/mac-ui CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= 2>&1 | tee app/build/mac-ui/test.log
grep -E '^mac-(contrast|size) ' app/build/mac-ui/test.log
```

Expected: `** TEST SUCCEEDED **`; every `MacUITests` test passed; `IPadUITests` and `KeyMapUITests` passed, as the Mac shows the iPad's layout; and each skip names its reason. The tests skipped on the Mac, at run time, and why:

| Test | Why it skips on the Mac |
| --- | --- |
| `StreamUITests.testTheWindowIsCoveredWhileItsSceneIsNotActive`, `testASheetOnAPositronItemIsCoveredWhileItsSceneIsNotActive`, `testAPositronRowsMenuIsCoveredWhileItsSceneIsNotActive`; `SideUITests.testThePaneReadsAgainWhenTheAppComesBack` | The Mac has no Home button (nor Control Center over the window); `MacUITests.testAnotherAppInFrontLeavesTheInboxUncovered` holds the Mac's cover rule, and `testHidingTheAppCoversItAndShowingItUncovers` and `testThePaneReadsAgainWhenTheHiddenAppComesBack` take the background by ⌘H. |
| `ItemUITests.testAShakeUndoesAndGoesBackToTheItem` | The Mac has no shake; `MacUITests.testZUndoesOnTheMacWithNoShake`. |
| `ItemUITests.testAShortWindowOffersTheContextButton` | The Mac has no orientation to turn. |
| `PairingUITests.testAPairingLinkShowsTheComparisonCode` | The Mac has no camera, so no Scan; `MacUITests` opens and pastes a pairing link there. |
| `HistoryUITests.testMarkUnreadIsForWhatJohnMarkedReadAndGoesThroughTheFlow`, `testUndoDecisionGoesOnlyAfterTheConfirmation`, `testChatFromTheHistoryOpensTheStewardsChat`; `AccessibilityUITests.testTheSwipesWordsKeepTheirContrastInBothAppearances` | A row's swipe is touch's; on the Mac a right-click opens the row's actions (§11). `testTheAccentKeepsItsContrastInLightMode` runs, without its reading of the recommended option's swipe. |
| `AccessibilityUITests.testLargestTextStacksThePanel` (AX5), `testFromAX3TwoOptionsStackAtFullWidth` (AX3); `KeyMapUITests.testSpaceAndShiftSpacePageTheText` (AX3), `testAPageTurnStaysWithItsItem` (AX5) | Dynamic Type's launch argument has not been tried on Catalyst; row L26 tries it once, and these run on the Mac if it takes. |
| `AccessibilityUITests.testTheAppsButtonsAreAtLeast44PointsSquare` | The Mac draws the iPad's controls at 77 % ("Scale Interface to Match iPad"): §15's 44 pt rule is read in the iPad's points, where a 44 pt control measures about 34 pt in the Mac's. `testATapOnTheComposersCapsuleFocusesItsField` runs on the Mac. |

Everywhere else `MacUITests`, `AccessibilityUITests.testTheMacsColoursKeepTheirContrastInBothAppearances` and `testTheMacsButtonSizesAreRecorded` skip: the Mac only.

The Mac's contrast and control sizes (§15, MAC-16) are read in the pass. `testTheMacsColoursKeepTheirContrastInBothAppearances` measures, in light and then dark mode, the accent's words on its controls' grounds (those `testTheAccentKeepsItsContrastInLightMode` reads, the swipe aside), `Theme.secondary` on the bar above the list and on the pinned panel's glass, `Theme.deadline` on the panel's glass and `Theme.confirmed`, `✓ Recorded`, on the strip's glass, and prints each as a `mac-contrast` line. It holds each to 4.5:1 but the accent in dark mode, which is recorded only (above, "The dark-mode accent"), and it fails a pass whose bar above the list does not stand on that appearance's ground on one of its two launches, read under Select on the accent's launch and under the freshness line on the theme colours' launch, so that no light reading is recorded as a dark one. `testTheMacsButtonSizesAreRecorded` prints each named button of the app's own on the stream and on the item beside it as a `mac-size` line, beside the 44 pt rule, and asserts no size.

**The pass has not been run.** Neither has the app on the Mac: what it assumes of macOS waits for the rows of "The Mac's first supervised launch" (below, in the runbook). Its run, its date, commit, destination and macOS version, the `mac-contrast` readings against 4.5:1 and the `mac-size` sizes against 44 pt are recorded here from its log, by the coordinator's session with John (Task 12, Step 3). Until then, the check of every change is the Catalyst `build-for-testing` above ("Destinations"), and the iPhone's and the iPad's measurements stand as the Simulator's (above, "Accessibility checks").

## The dashboard

The Fleet, a session's and a steward's detail, a topic, and on the iPad the sorted table, the inspector and the Fleet's own window (§10, §11) are proven in fixture mode on three kinds of manifest, with nothing live:

| Fixture | What it serves | What it proves |
| --- | --- | --- |
| `fleet-basic` | C3.7's example snapshot (`fleet-full.json`), its dates five days back so that they agree with `-AIFixtureNow 2026-11-07T22:20:05.000Z`, with the said and doing lines, the last responses, the members, the decisions and a DIGEST.md of `fleet-reads.json`, and two open items | The header and the sections in order, a row's word, reason and last line, a session at its watcher showing what it said on its row and both on its detail, the three taps to a chat, a Positron session's titles, a topic with its steward and one with none, the search by title, host and word, a steward's row and the director's opening their details, and an unreachable session's grey head with its `as of` (`FleetUITests`); a session's and a steward's detail and the way into them from an item's header, an answered panel that offers no Next, and a steward's Reply sheet that keeps its letter and its condition across a purge (`FleetDetailUITests`); the 44 pt of the Fleet's, the details' and a topic's buttons (`AccessibilityUITests`); the palette's sessions (`KeyMapUITests`); and on the iPad the sidebar's Fleet group beside the detail, the three sorts, the keys over the rows, the inspector's word and last response, and the Fleet's own window (`FleetIPadUITests`) |
| `fleet-words` | The fleet of every status word (`fleet-every-word.json`): the nine words, a status this build does not know, a stopped and a queued session, a paused steward with no session, whose asks for DIGEST.md are served a refusal, a digest cut at 32 KB and no digest in turn (`fleet-reads.json`'s `digest_asks`), a session not read yet and one read and found silent, a last response hera cut and one that is not Markdown, a Stale session whose open items are its stall notice and an unread chat (`fleet-notice-stall.json`, `fleet-chat.json`), a poll whose session the fleet does not list, topics cut, mail paused on hera, and the fleet's three readers failed | Each word with its reason, the collapsed `Stopped {n} ›`, the header's failure lines and the health view's, `No last response` on the detail of a session hera read and found silent but not of one it has not read yet, `Last response cut at 64 KB` and a plain response shown as sent, the Stale session's notice drawn as a panel whose Next marks it read while its chat is left to the foot's Chat, `Session not listed.` under a bar titled `Positron item`, and the three ends of Read DIGEST.md beside its button (`FleetUITests`), and a sidebar entry scrolling the Fleet to its part |
| every older manifest, as `stream-basic` | `fleet-slice1.json`, `{fleet_rev, at, conductors}` alone: a gateway from before the dashboard (C3.7 "An older gateway") | The Fleet as slice 1's conductors list, with no counts, no topics and no `Item not found.`, and a conductor's chat still opening (`FleetUITests.testAnOlderGatewayShowsTheConductorsList`; `IPadUITests` and `KeyMapUITests` on the same list) |

Fixture mode's clock stands still, so the snapshot's read every 30 s, the on-screen read's pace and the grey of a snapshot read more than 90 s ago never come there: they are Core tests', `FleetModelContractTests` (`aQuietFleetIsReadEveryThirtySecondsAndAtTheFrontAndOnReconnection`, `aLowerRevisionAfterARestartReadsAgain`), `FleetVisibleTests` and `FleetPresentationTests` (`aSnapshotReadNinetySecondsAgoGreysEverything`, `aDeviceClockHoursOffNeitherGreysNorAges`). A UI test therefore reads a said or doing line only on a row of the first screen, the rows the on-screen read's one ask named. What the table's rows open, the sorted run, where J, K, Return and O take the selection, which session C and P act on, and which screen of the columns holds the keys are Core's too (`FleetTableTests`).

The fleet is held in memory only (C1.6, §13.13): the snapshot, the rows' said and doing lines, the details and a digest reach no store, outbox or log, and every purge of Positron text empties them. Two Core tests prove it, each with a read on its way across the purge: `FleetAppContractTests.theFleetNeverReachesTheStoreAndALateReplyKeepsNothing` (the snapshot and the on-screen read's lines) and `FleetAppContractTests.theDetailsAndADigestNeverReachTheStoreAndALateDigestKeepsNothing` (a last response, the members, the decisions and a digest).

On the Mac the dashboard's check is the Catalyst pair above ("Destinations"), `xcodebuild build` and `build-for-testing`: the new views import SwiftUI and `AgentInboxCore` only, so that they compile there unchanged, and `FleetIPadUITests` compiles there with the rest. No UI test runs on the Mac destination and the Mac app is not launched; the Fleet's window on the Mac, never narrower than `WindowSizeLimits.fleet`, waits for the supervised pass ("The UI test pass").

The Fleet's own window closes by Done in its toolbar, never by Escape, which does there what it does in a chat's window: XCTest's Escape reaches no app in the Simulator, so no test could hold a window closed by it.

## Runbook

These are Task 40's steps and the checks that no automated test and no Simulator can make: they need the development gateway on hera, John's iPhone and iPad, a hardware keyboard, or John himself. **Steps 1 and 2 were run on 2026-11-11 in the Simulator, and phase 2A's dialog paths on 2026-11-13 (its table says which rows); nothing else in this section has been run.** Every pairing needs John at hera's terminal. The development gateway asks no factor (C4.6): step 1 needs only the terminal's `y` at the confirmation of the comparison code. A production pairing, from step 3.2 on and in D1 to D4, asks hera's factor (localauth: an Apple Watch approval or Touch ID) at `agent-inbox pair`, before it prints its code, and again at the terminal's confirmation of the comparison code (C6.3). The device rows need his devices in his hands, with Face ID; the iPad's keyboard rows need a hardware keyboard. Each result goes in the last column with its date; a row whose result differs from what is expected stops the rows that depend on it until John has seen it.

### Task 40's steps

| # | Step | Needs | Expected | Result (date) |
| --- | --- | --- | --- | --- |
| 1 | The Simulator against the development gateway: build, install and launch on the iPhone 17 (26.4.1) Simulator, run the development gateway's `agent-inbox pair`, then `xcrun simctl openurl booted '<the printed agentinbox://pair?… link>'` | John at hera's terminal, to answer `y` at the confirmation; no factor | `Confirm on hera: NNN NNN`, the same code at the terminal; after confirming, the stream of the fixture sessions. If it says `Allow Local Network for Agent Inbox in Settings to reach hera at home.`, check macOS's Local Network privacy for the Simulator on hera | 2026-11-11, by the coordinator's session, on the iPhone 17 Pro (26.4.1) Simulator at f13d453, driven by a throwaway UI test since the system's `Open in "Agent Inbox"?` alert needs a tap: as expected. The app showed `Confirm on hera: 278 119`, the terminal the same code; after `y`, `paired`, and the stream showed `Inbox 4`: the fixture menu's poll, the steward's question `dev-1` and two gateway notices, under `Live · synced 6 s ago · Scanner silent 5 min: the stream may be incomplete` (the fixture fleet has no scanner). No Local Network line. The router copy was the R1 and R2 commit 38a1822. |
| 2 | Answer through it: open a fixture session's menu item and tap an option; then Undo another inside its hold | the paired Simulator | `Answered {key} · {title} · Undo`, then `✓ Recorded`, and the fixture pane moved on (read it on the development gateway's tmux socket); nothing of the undone answer reaches its pane | 2026-11-11, same run: as expected. Option 1 on the fixture menu's item gave `Answered 1 · dev-menu` with Undo, then `✓ Recorded`, and the fixture pane read `RECORDED 1`. Answer A on the steward's question gave `Answered A · dev-steward`; Undo inside the hold took the app back to the question, the gateway's hold read `cancelled`, and the steward's pane was unchanged. |
| 3.1 | Keys survive a reinstall: note This device's `sig` and `roster` fingerprints in Health, reinstall the same commit | John's iPhone, after the refresh script's first install | the fingerprints unchanged, and the app syncs without pairing again; if they changed, stop: every refresh would mean pairing again, and the design waits for John's word (§16.1) | |
| 3.2 | Secure Enclave keys under the personal team: pair with the production gateway | John's iPhone; hera's factor at `agent-inbox pair` and at the confirmation | the pairing succeeds, and This device shows `Secure Enclave` | |
| 3.3 | The profile's expiry | John's iPhone; hera's terminal | `This build expires in {n} days` agrees with `security cms -D -i` on the installed build's `embedded.mobileprovision` | |
| 3.4 | Home detection | John's iPhone, at home and away | the Local Network prompt appeared at pairing; on the home Wi-Fi `Listener: LAN`, and with Wi-Fi off and the tunnel up `Listener: WireGuard` | |

### Phase 2A's dialog run

The dialog paths of phase 2A (the app plan's Task 13), run on 2026-11-13 by the coordinator's session: the app at b91a1b2 in the iPhone 17 Pro Max (26.4) Simulator, paired with the development gateway on `127.0.0.1:7444` (the comparison code `907 657` on both sides), whose approved router copy was the director's 565da63 (R1, R2, R6, R8 with No, then chat) and whose fixture fleet ran under `dev-fleet run`. It was driven by a throwaway UI test, as Task 40's steps were. Rows 8, 11 and 13 were not run, and say why; they stay open.

| # | Path | Needs | Expected | Result (date) |
| --- | --- | --- | --- | --- |
| 1 | Health | the paired Simulator | `Capabilities` reads `R1 R2 R6 R8` (or what the approved copy carries) | 2026-11-13: as expected, `R1 R2 R6 R8`. |
| 2 | Reply on `dev-menu`'s card | the same | `Replied · dev-menu` with Undo, then `✓ Recorded`; the text in the pane's field; the item in the history as `Answered (text)` | 2026-11-13: as expected. The pane read `⏺ Using Strict, with the audit log on for the evaluation.` after the reply `Strict, with the audit log on`. |
| 3 | Reply, Undo inside the hold | the same | back on the item; Reply reopens with the text; nothing reaches the pane | 2026-11-13, with the hold at 3 s: as expected. The gateway's hold read cancelled and the pane's menu was untouched. |
| 4 | Chat about this on a `dev-menu` card opened again by `dev-fleet menu` | the same | `Chat · dev-menu` with Undo; the chat opens; after the hold the menu closes, the chat shows the question, then the session's next turn | 2026-11-13: as expected on the fleet's first menu. On a menu opened again it failed in the first run: the question joined and no follow-up did, because `dev-fleet menu` wrote the new call with no request before it and the router copy's continuation found no turn to follow (a defect of the development fleet, not of the app or the gateway's dialog; fixed in the gateway as 9612443 with an end-to-end test). Run again the same day against the fixed fleet: as expected, the question and `What would you like to clarify about the policy?` joined the chat. |
| 5 | `dev-permission`: Yes | the same | `Answered 1 · dev-permission`, then `✓ Recorded`; the dialog's row 2 never chosen | 2026-11-13: as expected. The pane read `⏺ The fixture tests pass.`; the pane's always-allow tripwire file was absent. On touch the option's tap sends the answer under its hold with Undo; the keyboard's Y then Return is row 13's. |
| 6 | `dev-permission`: No, then chat with `Run only the fast tests.` | the same | `No, then chat · dev-permission` with Undo; the chat shows the question and the command, John's text, then the reply; `Answered 3, then chat` in the history | 2026-11-13: as expected. The pane read `⏺ Understood: Run only the fast tests.` |
| 7 | `dev-prose`'s question | the same | a chat whose last agent message is the question in bold; a message sent shows `Sent; no reply matched yet`, then the reply joins | 2026-11-13: as expected. The pane's prompt took `Append speed matters more here.` and the reply joined the chat. |
| 8 | A message to a Claude session at work | a fixture session that can be set working | `Queued; the session is working`, then the reply | Not run: the phase 2A fleet has no way to set a session working (`dev-fleet set` comes with the dashboard's fleet). |
| 9 | Chat with the session on `dev-menu` while its menu is open, then a message | the paired Simulator | `Not sent: a menu or a draft is open in the session`, with Send again | 2026-11-13: as expected. |
| 10 | Answer that menu, then Send again on row 9's message | the same | `Message to dev-menu` with Undo; after the hold `Sent; no reply matched yet`, then the reply; the old message no longer offers Send again | 2026-11-13: the message went and the reply joined (`Noted. The evaluation runs with the policy you chose.`); the old message read Not sent with no Send again. The strip's `Message to dev-menu` was not captured by the driver. |
| 11 | Chat with the session from an item's ⋯ menu | the same | an empty chat with Next; back sends nothing (the gateway's log shows no `done`) | Not run as written: every fixture session's chat already held messages by then. The entry point itself was used in row 9. |
| 12 | The same paths with the gateway unreachable | the same, the development gateway stopped | `Not sent · Send` in the sheet, the text kept; nothing in the outbox (`Not sent (n) · Review` never shows for them) | 2026-11-13: as expected. The freshness line read `Offline · last synced 04:50 · 1 to check`. |
| 13 | Rows 2, 5 and 6 on the iPad with the hardware keyboard (R, C, Y, Return, ⌘Return, Esc) | John's iPad and its keyboard | as on the iPhone | Not run: the Simulator delivers neither Return nor Escape to the app, and a second device needs approval on the first. It is one of the device rows below. |

Seen in the run and worth knowing: after `dev-fleet reset` the gateway's own store still holds the old fleet's cards, so the app shows them (an old question pinned in a chat, an old steward's item reading `Uncertain: check the session`) until each is settled; the gateway's README says how to start with a new store.

### Further checks on the devices

| # | Check | Needs | Expected | Result (date) |
| --- | --- | --- | --- | --- |
| D1 | The order of acts: use Xcode's Run only to turn on Developer Mode and trust the developer, and pair the production gateway on the refresh script's Release install of an approved commit | John's iPhone | a Debug build reports `build=dev`, which production meets with `Installed build matches no approved commit` (C9.4); the Release install raises none | |
| D2 | The prompts at pairing: answer the Local Network prompt within 10 s of the scan; the notification prompt right after pairing, which is for the badge only (§9.8), with Allow; the camera prompt | John's iPhone | the pairing goes on; a Local Network prompt left past 10 s ends it with `Allow Local Network…` though nothing was denied, and the fix is to scan again | |
| D3 | The second device: confirm at hera's terminal first, then on the iPhone the freshness line, Health, Roster, Approve with Face ID within 10 minutes | John's iPhone and iPad; hera's factor at hera | the iPhone's roster offers Approve on the iPad only once its `awaiting` is `["device"]`; after the approval no `A device you did not approve is enrolled: …` alarm follows on the iPhone | |
| D4 | A pairing link for another gateway while a pairing is kept | John's iPhone and a second gateway's link | `Replace this device's pairing?` with `This code is for a different gateway. Replace the pairing only if you just ran agent-inbox pair on hera.` and the link's gateway and listeners; Replace wipes the store, and a link with the same pin keeps it | |
| D5 | A pairing link scanned while a pairing is kept | John's iPhone | the confirmation rises while the scanner's sheet goes | |
| D6 | Lock the iPhone, and kill the app, in the middle of an answer (Review Focus 4) | John's iPhone | the outbox and the strip as they were, no crash, and the store's `-shm` file under complete protection, which only a device enforces | |
| D7 | The network away from home, Wi-Fi off | John's iPhone, away | `Listener: WireGuard`, which also proves the tunnel's AllowedIPs do not carry hera's LAN address (else the app would think itself at home and ask for refreshes); time the first sync after each return to the front (the LAN try waits 3 s) | |
| D8 | The cover under every system prompt: Face ID, the camera, Local Network | John's iPhone and iPad | the window is covered while each prompt shows | |
| D9 | Positron titles on the iPad: a Positron item and a Positron chat, the chat also in a window of its own | John's iPad | App Exposé, the window switcher and the Window menu show `Positron item`, never the asker's title | |
| D10 | The inbox beside another app in Split View and in Slide Over (§11) | John's iPad | the cover does not blank the inbox while John types in the other app | |
| D11 | VoiceOver over the stream, the panel and the strip | John's iPhone | a row's double tap opens it; its custom actions work; each new strip line is announced once, politely, with a pager or a chat pushed over the stream too; the hold is doubled while VoiceOver runs | |
| D12 | Voice Control | John's iPhone | each button answers to the label it shows | |
| D13 | Full Keyboard Access, with a hardware keyboard (§11, §15) | John's iPad and a keyboard | the walk reaches every control | |
| D14 | The keys XCTest cannot type: Return, ⌘Return, ⌘⇧Return, Escape and ⌘Z | John's iPad and a keyboard | Return confirms an armed answer and opens a row; ⌘Return sends, ⌘⇧Return sends and goes next; Escape does what §11's table says; ⌘Z undoes outside a text field and stays the text's undo inside one | |
| D15 | A held key: hold a digit, then Y, on items that a pass brings one after another | John's iPad and a keyboard | each answers one item only: the menu bar's bare keys do not repeat | |
| D16 | A pointer's path: choose an option, and Confirm, by a tap in the palette and by a click in the menu bar | John's iPad, a keyboard and a pointer | the time log records path `screen` for the palette's tap, and `keyboard` for the menu bar's click (UIKit tells the app nothing of what chose a menu command), for Return and for the keys | |
| D17 | A chat's own window: ⌘K, `?`, Escape, Z | John's iPad and a keyboard | the palette, the key map, Escape and Undo act in that window | |
| D18 | A hardware keyboard and a field just tapped while the toolbar holds UIKit's focus | John's iPad and a keyboard | the keys reach the field | |
| D19 | The chat's pinned panels while writing, with a hardware keyboard | John's iPad and a keyboard | the panels collapse while John writes; a risky dialog's command stays whole | |
| D20 | A shake on the item screen after an answer | John's iPhone | the answer is undone and the screen goes back to the item | |
| D21 | A shake while typing in the composer during a hold | John's iPhone | the last write is not undone | |
| D22 | The size-class flip of an app switch | John's iPad | the detail column keeps what it showed | |
| D23 | Two windows of the inbox, a finger down in one while arrivals come | John's iPad | each window holds its arrivals by its own fingers | |
| D24 | Reduce Transparency turned on and off while composing | John's iPhone | the composer keeps its focus and its text | |
| D25 | The inspector hidden while a pane is pushed in the detail | John's iPad | the session's pane is read once, by the pushed pane | |
| D26 | Narrow iPad windows, hover, the two-finger pan and ⇧-click and ⌘-click picks | John's iPad and a pointer | the stream, the selection and the detail behave as §11 says | |
| D27 | The roster's acts with Face ID: Approve, Revoke (with its question), Clear the breaker | John's iPhone; a tripped breaker or a test device on the development gateway | each asks Face ID with `Approve this roster change`, and the roster and the health follow | |
| D27a | Acknowledge an alarm | John's iPhone; a standing alarm | no Face ID is asked; the alarm leaves the freshness line and Health at once; acknowledging `The audit ends before this device's checkpoint at record {seq}.` resets the checkpoint, and the next sync verifies from the base | |
| D28 | Cancel Face ID at a roster act | John's iPhone | nothing is sent, and no line shows | |
| D29 | Add a face in Settings, then make a roster act | John's iPhone | `Face ID changed: re-pair to approve or revoke devices`, and the `faceid` alarm | |
| D30 | A roster act with Face ID locked out | John's iPhone | `Not sent: this device could not sign the request.` | |
| D31 | Phone approval of the router copy, and of a build, when `head` is a commit not in the review's list | John's iPhone; a commit outside the reviewed paths on hera | Approve asks `Approve {first 7 of head}?`, the approval goes, and the review is left with nothing to approve | |
| D32 | A review whose diff is near 256 KiB | John's iPhone | it renders and scrolls; past the cap, `Diff truncated at 256 KiB` | |
| D33 | The lines fixture mode cannot reach: the full swipe's trip line, `Chat with this session in the pane for now.`, the pane's 503 and 429 lines, and the Export time log share sheet | John's iPhone, the development gateway | each shows as appendix A and C11.1 say | |
| D34 | What fixture mode cannot run (above): holding, the pill, kept rows, swipe cancellation, `Changed · Show new version`, the More options sheet, a 422 on Chat, `{n} marked read, still waiting` | the development gateway | each as §5.7, §6.4 and §6.8 say | |
| D35 | The double haptic on the stream's second strip | John's iPhone | a double haptic | |
| D36 | Markdown links in an agent's context and messages | John's iPhone | each link reads underlined, not by its colour alone | |
| D37 | The iPhone in landscape on an item with a long panel | John's iPhone | the Context button shows | |
| D38 | The dark-mode accent and the red destructive labels | John | his choice among "The dark-mode accent"'s ways; the build keeps the system's tint until then | |
| D39 | A chat's own window: Open in New Window from a chat's ⋯, then Done for now in that window, again after many launches of the app | John's iPad | the window closes each time, and the stream's window shows; in the Simulator, told to close, it sometimes stays open; `IPadUITests.testAChatOpensInAWindowOfItsOwn` fails so in full iPad runs, its cause not found | |

### The Mac's first supervised launch

Nobody has run the Mac app. Each row below is something the code, this README or the plan assumes of macOS and Mac Catalyst that only a launch on hera can show, checked in the coordinator's session with John before the Mac is used against production (Task 13, with the UI test pass above). The Debug build pairs with the development gateway; open each link by the build meant (`open -a '<the build's app>' '<link>'`), since both builds share the scheme (C6.1). Presence and the front are read in the development gateway's log, and the app's phases with `log stream --level info --predicate 'subsystem == "com.newartisans.agentinbox" AND category == "front"'`. A row whose result differs from what is expected stops the rows that depend on it, and goes to the coordinator with what it overturns.

| # | Check | Expected | If not, what it overturns | Result (date) |
| --- | --- | --- | --- | --- |
| L1 | Before any Mac pairs: John's iPhone, and his iPad, refreshed to the merged build | the iPhone's roster shows a Mac's `macos` and its guard's word, and Approve on a login-password Mac asks `Its roster key is guarded by the login password only.` first | an iPhone on an earlier build shows neither and approves a login-password Mac unasked: refresh it before the Mac pairs | |
| L2 | hera's guard: "Use Apple Watch to unlock apps" in System Settings, then the probe ("The roster guard on hera") | with it on and a Watch paired for approvals, `chosen=companion`; with it off, `chosen=user-presence`, the login password, as on 2026-11-12 | the guard the Mac declares at pairing; the same setting gives hera's gateway its factor | |
| L3 | Scene phases, read in the `front` log, for: another app frontmost, ⌘H, minimise to the Dock, closing the last window, Mission Control, a Spaces switch, display sleep, system sleep, fast user switching, the screen saver | another app frontmost gives `inactive` and no cover; ⌘H and minimise give `background`, the cover and `{"foreground":false,"touched_at":null}`; each of the others recorded as seen | `FrontRule`'s desktop rule reads `.inactive` as in front and `.background` as out: a phase Catalyst gives otherwise moves the cover and the purge with it | |
| L4 | The screen lock, signed and sandboxed: lock and unlock hera's screen with a Positron item showing, once more with its Reply sheet open and a word typed, and once by fast user switching | the cover shows, the Positron text goes, `foreground:false` reaches the gateway; after the unlock the app comes back and syncs, and the Reply sheet is closed, its field empty when opened again; the lock's order against the phase recorded | the lock is not heard (the `front` log says the center is missing, or nothing arrives): the window is covered only in the background, and the idle purge alone bounds the text | |
| L5 | A launch behind a locked screen: with hera's screen locked, `open -a '<the Debug app>' 'agentinbox://stream'` over ssh | no `foreground:true` and no Positron fetch in the gateway's log until the unlock | the `front` log names what is missing, a line each. `CGSessionCopyCurrentDictionary is missing` or `gave no session record`: the launch's lock cannot be read in the sandbox, and the app comes to the front behind the lock until a lock is heard. `CFNotificationCenterGetDistributedCenter is missing`: no lock or unlock is heard, so the launch's lock is not told either, which would keep the app out of the front until its next launch; behind a locked screen the text then goes only at the idle purge, 10 minutes after the last click or key press, and in the background | |
| L6 | Key presence, each key at least 10 s after the last key or click, since presence is posted at most once every 10 s: J (a menu bar key); ↓, which matches no menu command; Return on the stream's selected row, which opens it; a letter typed into a chat's composer; one into a steward's reply condition; and one into a Reply sheet's field | each shows in the gateway's log as its own `POST /v1/presence`, with a `touched_at` after the key before it | a key that reports nothing reaches none of `KeyActivity`'s paths: fix the path in code (as `allowedPressTypes` on the recognizer, or a responder that sees it), not the row | |
| L7 | Each key acts once: a digit on a routine poll; bare letters, digits and Space typed into the composer, the search and the reply condition; ⌘F; ⌘Z outside a field | the digit answers one item (count the gateway's answers); the fields keep what is typed; ⌘F opens the app's search, not Edit > Find; ⌘Z undoes the last write | the menu bar's bare keys and the key catcher both acting, or a field losing its keys, reopens §11's key routing | |
| L8 | The menu bar | Go and Item; no Format, no Help (`MacMenus`) | the delegate's `buildMenu` is not reached under SwiftUI: report, and `testADebugLaunchPassesTheWindowOverridesCheckAndShowsTheMenus` fails | |
| L9 | A Debug launch | no assertion from `WindowOverrides.check()` (expected by the macabi probe) | Catalyst's UIWindow holds its own press or motion method: stop, and report the selector (§11's key routing) | |
| L10 | Window sizes: the stream window's first size; narrow it to its least, then widen it; a chat's window to its least | 1280 by 820 pt at first; no narrower than 375 by 500 pt (a chat's 375 by 400); below about 850 pt the stream alone, the phone's stack, with no sidebar beside it, usable at 375 pt; wider, the three columns again | the stack does not show at a narrow width: the width class override is not reaching the split (`SplitColumns`); if Catalyst compacts the class itself, the override is redundant and stays harmless | |
| L11 | Links: one opened while the app runs; one that launches it, also with windows restored; `open` without `-a` with both builds registered | each reaches the one stream window, opening the item it names; a launch opens one window; which build `open` alone picks is recorded | a second window, or a link lost: C6.1's one stream window does not hold on the Mac | |
| L12 | Snapshots: quit with a Positron item shown and relaunch; then, with one shown, minimise the window and hide the app | no Positron text drawn before the app is in front; no `window_*.data` holding it under the container's `Saved Application State`; the Dock tile and App Exposé show no Positron text | text in a snapshot: cover the scene before it deactivates, or amend design §9.4, which says the Mac keeps no such snapshot | |
| L13 | The cover's own window (`SceneCover`) through a lock, a minimise and their undoing | it covers its window, is not a window of its own in the Window menu, and leaves no stray window | a stray or uncovered window: the cover needs another form on the Mac | |
| L14 | Pasting a pairing link: copied in Terminal; copied as a URL alone, as from Messages; by the Paste button, Edit > Paste and ⌘V | Paste reads `Paste` and is enabled each time; all three show `Confirm on hera: NNN NNN` | Paste disabled for a URL-only copy, or ⌘V doing nothing: the pairing screen's paste paths need another form | |
| L15 | The Mac's name: the pair body's `name` in the gateway's log; the iPhone's roster row; the Revoke question; Health's This device; a stranger alarm raised on the Mac | the host's name without its domain, `hera`, read by `gethostname()` in the sandbox; `Revoke hera?`; never `iPad` | `iPad` or an empty name: the sandbox hides the host's name, and the Mac enrols as `Mac` | |
| L16 | The prompts at pairing: the Local Network prompt (J6; loopback asks none); the notification prompt right after pairing, for the Dock badge alone | Local Network allowed; notifications allowed; the Dock tile's badge counts as the iPhone's icon does (§9.8) | a prompt that ends the pairing, or no badge | |
| L17 | The keychain at the first pairing, from the sandbox | both items in the login keychain under `agentinbox.keys.dev`, with no prompt; an ad hoc rebuild's prompt is not J3's answer; Debug and Release opening the shared container in turn raise no prompt | a refused write or a prompt each launch: J3's question comes early | |
| L18 | J2: a team-signed build; whether a profile is embedded and enforced, and whether hera must be registered as the team's device | recorded | Task 14's provisioning flags, and whether a Mac build has a profile to report (C9.4) | |
| L19 | J3: the keys survive a team-signed rebuild, with no keychain prompt | This device's fingerprints unchanged, and the app syncs without pairing again | the login keychain itself: option (i), the data protection keychain with `keychain-access-groups` and a profile, which reshapes Task 14 | |
| L20 | The store across a lock: lock, toggle Wi-Fi, wait, unlock | no request in the gateway's log while locked; after the unlock the store opens, syncs and writes under `FileProtectionType.complete` | a store that cannot be read after an unlock, or requests while locked | |
| L21 | App Nap: the window occluded, the app behind others, for more than 10 minutes with a Positron item showing; and once in front and untouched for as long, with the item's Reply sheet open and a word typed | the item withheld on return, before any click, the purge near 600 s; the Reply sheet closed by itself, its field empty when opened again | a napped tick keeps the text longer: the purge needs a timer App Nap does not hold back | |
| L22 | Touch ID out of reach, on a Mac with Touch ID (hera has none): pair with the lid closed or the Touch ID keyboard asleep | the key made under Touch ID, or `Touch ID is unavailable: open the lid or wake the keyboard, then pair again.`; never a weaker guard | a weaker guard declared: `RosterGuardChoice` misreads LocalAuthentication there | |
| L23 | A rekey under a weaker guard (turn Apple Watch unlock off on a Watch-guarded Mac, then re-pair) | beside the code, `The new roster key is guarded by the login password, no longer by Apple Watch approval.` and the link's gateway line; the terminal asks `Confirm on hera (macos, roster key: login password, was Apple Watch): …` | the change of guard approved unseen | |
| L24 | `Apple Watch changed: re-pair to approve or revoke devices` on a Watch-guarded Mac after pairing another Watch | the line, and Approve, Revoke and Clear send nothing until a re-pairing | a roster act signed by the new Watch | |
| L25 | XCUITest on Catalyst: the `hasFocus` predicate, `swipeUp` scrolling a list, `rightClick` opening a row's menu, `app.windows.count` with the cover's window, `XCUIDevice.appearance` read and restored, no pasteboard prompt | each as the UI test pass assumes | the tests that rest on it prove less: record which | |
| L26 | Dynamic Type's launch argument, tried once on Catalyst with AX3; the `mac-size` lines | recorded; if the text grows, the four Dynamic Type tests may run on the Mac | the skips stay, with the reason recorded | |
| L27 | After the pass: hera's appearance and clipboard | Auto, if it was, put back by hand from the values recorded before; the clipboard as John left it before the pass | | |
