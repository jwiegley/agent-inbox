# The parity table

Every row of the native runbooks, the tables of `app/README.md` and of `gateway/README.md` that were run by hand in the Simulator and against the development gateway or that wait for John's devices, has one line here, under the id that `test/parity.test.ts` builds for it, with the tests that hold its expectation in the web client or the reason none does. `Applies` reads `yes` where every clause of the row that a page can show is held by a test, `part` where something of it is held and the note says what is left, to a row of John's own or to nothing, and `no` where the row does not apply to a page and the note says why, an entry there being what stands nearest to it. `Held by` is `-` or entries joined by `; `, each a test by its file under `web/` and its title, a file of the gateway's tests from the repository's root, or a row of John's in `web/README.md` (`john:<id>`), and `test/parity.test.ts` holds every such name of the table, those in a note among them, to a file that exists and to a title that stands in that file.

| Row | Applies | Held by | Note |
|---|---|---|---|
| `T40.1` | yes | `e2e/pair.spec.ts#aBrowserPairsAndItsFirstSyncGoesLive`; `e2e/stream.spec.ts#theFixtureStreamShowsAfterPairing` | a browser pairs by its link, the terminal confirms the page's six digits, and the stream of the fixture sessions follows |
| `T40.2` | yes | `e2e/item.spec.ts#anOptionTapIsHeldThenRecordedAndThePaneMovesOn`; `e2e/item.spec.ts#anUndoInsideTheHoldSendsNothing` | |
| `T40.3.1` | part | `e2e/spikes/s1-key.spec.ts#aNonExtractableKeySurvivesAReloadAndARelaunchAndHeraVerifiesIt`; `e2e/pair.spec.ts#aReloadKeepsThePairing`; `e2e/zzzz-restart.spec.ts#aPairedPageNeverReadsUnpairedAcrossARestart`; `john:J8.8` | there is no reinstall: the key's life is the browser's storage (5.4). A reload, a relaunch and a restart of hera are held; a tab left for a week is John's row |
| `T40.3.2` | no | - | no Secure Enclave: the key is the browser's own, made non-extractable (5.1, 5.5) |
| `T40.3.3` | no | - | no profile and no build that expires (section 8, "Not carried over") |
| `T40.3.4` | no | `john:J8.2` | one name and the browser's TLS: no listener to choose and no Local Network prompt (5.5). The name reached on the tunnel is John's row |
| `2A.1` | yes | `e2e/health.spec.ts#healthDrawsTheSnapshotAsHeraServedIt` | Health reads the capabilities of the approved copy as served: `R1 R2 R6 R8 (answers only) Handover` under the director's line that every run takes |
| `2A.2` | yes | `e2e/dialog.spec.ts#row2ReplyOnTheMenusCard` | |
| `2A.3` | yes | `e2e/dialog.spec.ts#row3ReplyUndoneInsideItsHold` | |
| `2A.4` | yes | `e2e/dialog.spec.ts#row4ChatAboutThis` | |
| `2A.5` | yes | `e2e/dialog.spec.ts#row5ThePermissionDialogsYes` | |
| `2A.6` | part | `e2e/dialog.spec.ts#row6NoThenChat`; `e2e/dialog.spec.ts#aHeldNoThenChatPushesTheChatAndLeavesOneAnsweredRecord`; `test/core/item/screenModel.test.ts#aHeldNoThenChatIsLoggedAnsweredOnceAndThePassStays`; `test/core/item/flowText.test.ts#aReplayedNoThenChatHeraRecordedClosesTheSheet` | NOT PROVED END TO END. The director's line that every run takes (01a6eb0) carries No, then chat off, so both specs run their branch without it: the dialog's Chat drawn disabled, nothing written and no record logged. That a held No, then chat pushes the chat and leaves one answered record is held by the two unit tests alone, by the coordinator's ruling of 2026-11-27, until a run's router copy carries the capability; `Answered 3, then chat` in the History has no browser case |
| `2A.7` | yes | `e2e/chat.spec.ts#row7AProseQuestionsChat` | |
| `2A.8` | yes | `e2e/chat.spec.ts#row8AQueuedMessageReadsHerasLine` | not run natively; here for real since the parity pass: `dev-prose` is set to queue, and the message reads hera's own `Queued; the session is working` |
| `2A.9` | yes | `e2e/chat.spec.ts#row9AMessageIntoASessionAtItsMenuIsNotSent` | |
| `2A.10` | yes | `e2e/chat.spec.ts#row10AnsweredInThePinnedBarThenSentAgain` | |
| `2A.11` | yes | `e2e/chat.spec.ts#row11ChatWithTheSessionOpensAChatWithNextAndLeavingWritesNothing` | not run natively as written; here from the menu of a notice of `dev-limited`'s, whose chat lists no agent message |
| `2A.12` | part | `e2e/dialog.spec.ts#row12TheSamePathsWithHeraUnreachable` | the Reply's half is held. The No, then chat's sheet with hera out of reach is run under no commit a run takes (`2A.6`): there the dialog's Chat is drawn disabled offline as it is with hera in reach |
| `2A.13` | part | `e2e/dialog.spec.ts#row13TheKeys`; `e2e/dialog.spec.ts#returnConfirmsTheArmedAnswerWhereverTheFocusIs` | in the two desktop projects: Playwright types Return, Cmd-Return and Escape, which the Simulator could not. C opening the No, then chat's sheet is run under no commit a run takes (`2A.6`): there the bar's Chat is disabled and C opens nothing |
| `2B.1` | yes | `e2e/fleet.spec.ts#row1TheFleetOpensWithItsHeaderAndSections` | `Live` and `Offline` stand on the frame's freshness line and the rest of the native header on the Fleet's own line (E18) |
| `2B.2` | yes | `e2e/fleet.spec.ts#row2EveryWordWithItsReasonAsServed` | |
| `2B.3` | yes | `e2e/fleet.spec.ts#row3RowsOnScreenAreAskedForAloneAndKeepTheirLines`; `e2e/fleet.spec.ts#anIdleFleetAsksOnlyForItsSnapshotAndItsRowsOnScreen`; `e2e/parity.spec.ts#herasLogReadsOnlyTheRowsOnScreenAndNoneTwiceInAMinute` | a row left on screen keeps its said or doing line: held by `e2e/fleet.spec.ts#row3RowsOnScreenAreAskedForAloneAndKeepTheirLines`; the page asks for the rows on screen alone: held by `e2e/fleet.spec.ts#anIdleFleetAsksOnlyForItsSnapshotAndItsRowsOnScreen`; hera's log shows a read for the rows on screen alone, each at most once a minute: held by `e2e/parity.spec.ts#herasLogReadsOnlyTheRowsOnScreenAndNoneTwiceInAMinute`, in the desktop projects |
| `2B.4` | yes | `e2e/fleet.spec.ts#row4ASetShowsWithinTwentySecondsWithNoReload` | |
| `2B.5` | yes | `e2e/fleet-stale.spec.ts#row5AnUnreachableHostGreysItsRowsAtOnce`; `e2e/fleet.spec.ts#theDashboardMeetsSectionEightsRulesForControlsAndGrey` | the second test holds the grey reason's contrast |
| `2B.6` | yes | `e2e/fleet-stale.spec.ts#row6MailPausedShowsInTheHeader` | within 5 minutes the Fleet's line holds `mail paused on hera`: held by `e2e/fleet-stale.spec.ts#row6MailPausedShowsInTheHeader`, hera's own reading of the pause in `chromium-desktop` alone and, in the four projects, the pause put into hera's snapshot on its way to the page |
| `2B.7` | yes | `e2e/fleet-stale.spec.ts#row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds`; `e2e/zzzz-restart.spec.ts#aRestartedGatewayBringsAFreshSnapshot` | the ages advance: held by `e2e/fleet-stale.spec.ts#row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds`; nothing greys while the gateway answers: held by `e2e/fleet-stale.spec.ts#row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds`; with the gateway stopped every value greys at 90 s and the line reads `as of` its time: held by `e2e/fleet-stale.spec.ts#row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds`; started again, the first frame's lower revision brings a fresh snapshot: held by `e2e/zzzz-restart.spec.ts#aRestartedGatewayBringsAFreshSnapshot`, in `chromium-desktop` alone |
| `2B.8` | yes | `e2e/fleet-detail.spec.ts#row8ThreeTapsReachASessionsChat`; `e2e/fleet.spec.ts#aMessageToASessionAndItsReplyShowInItsChat` | three taps to the composer: held by `e2e/fleet-detail.spec.ts#row8ThreeTapsReachASessionsChat`; a message goes by the direct route and the reply joins: held by `e2e/fleet.spec.ts#aMessageToASessionAndItsReplyShowInItsChat` |
| `2B.9` | part | `e2e/fleet.spec.ts#row9APositronSessionsRowDetailAndTitle`; `e2e/positron.spec.ts#aPositronSessionsDetailAndPaneLeaveNothingBehind`; `john:J8.5` | the row shows its title: held by `e2e/fleet.spec.ts#row9APositronSessionsRowDetailAndTitle`; the detail's and the chat's titles read `Positron item`: held by `e2e/fleet.spec.ts#row9APositronSessionsRowDetailAndTitle`; Home, then back, and the Fleet reads again: held by `e2e/fleet.spec.ts#row9APositronSessionsRowDetailAndTitle`, a hidden page under its cover standing for Home; the app switcher's card: does not apply to a page, which has no say in the picture a system keeps of it, and what the card shows on the phone is John's row |
| `2B.10` | yes | `e2e/fleet-detail.spec.ts#row10ASessionsDetail` | |
| `2B.11` | part | `e2e/fleet-detail.spec.ts#row11TheStewardsDetail`; `e2e/zz-steward.spec.ts#row11TheDecisionJohnGaveIsListed`; `e2e/zz-steward.spec.ts#sentThenAppliedShowsOnAStewardsDetailPanel`; `gateway/tests/test_devfleet.py` | STATUS's line, the purpose, the members and the `D-n` lines: held by `e2e/fleet-detail.spec.ts#row11TheStewardsDetail`; its open question answered inline: held by `e2e/zz-steward.spec.ts#sentThenAppliedShowsOnAStewardsDetailPanel`, with the decision then listed in `e2e/zz-steward.spec.ts#row11TheDecisionJohnGaveIsListed`, both in `chromium-desktop` alone; `Read DIGEST.md` shows the file: held by `e2e/fleet-detail.spec.ts#row11TheStewardsDetail`; `Digest` holds: held by `e2e/fleet-detail.spec.ts#row11TheStewardsDetail`, which undoes it inside its hold; its reply lands in the steward's chat: held elsewhere, in no browser, since a Digest let through its hold opens the steward's chat for every spec behind it: what the fixture steward replies to `digest` is `gateway/tests/test_devfleet.py`'s, and that reply joining the chat on a page is what is left |
| `2B.12` | yes | `e2e/fleet-detail.spec.ts#row12ThePausedSteward` | |
| `2B.13` | yes | `e2e/fleet.spec.ts#row13AConductorThatIsNeithersIsASessionWithItsMark`; `e2e/fleet.spec.ts#aMessageToAConductorWithNoPaneIsHeldAndSaysSo` | among hera's sessions with the mark `conductor`: held by `e2e/fleet.spec.ts#row13AConductorThatIsNeithersIsASessionWithItsMark`; its chat opens by the direct route: held by `e2e/fleet.spec.ts#row13AConductorThatIsNeithersIsASessionWithItsMark`, and a message sent there by `e2e/fleet.spec.ts#aMessageToAConductorWithNoPaneIsHeldAndSaysSo`, which reads hera's `Held: nothing sent`, the fleet's stand-in refusing a session with no pane as it did in the native run |
| `2B.14` | yes | `e2e/fleet.spec.ts#row14ATopic` | |
| `2B.15` | yes | `e2e/fleet-detail.spec.ts#row15AnItemsHeaderOpensItsSessionOrItsSteward` | |
| `2B.16` | yes | `e2e/fleet-wide.spec.ts#row16TheWideFleetWithAKeyboard`; `e2e/keys.spec.ts#theFleetsChordOpensTheFleetFromAnotherRoot`; `e2e/fleet-wide.spec.ts#theInspectorFollowsTheSelectedItem` | not run natively; here in the two desktop projects. The sidebar's four Fleet entries: held by `e2e/fleet-wide.spec.ts#row16TheWideFleetWithAKeyboard`; Cmd-3: held by `e2e/keys.spec.ts#theFleetsChordOpensTheFleetFromAnotherRoot`, the event made in the page, since a tab's browser keeps the real press; J, K and Return: held by `e2e/fleet-wide.spec.ts#row16TheWideFleetWithAKeyboard`; the sort: held by `e2e/fleet-wide.spec.ts#row16TheWideFleetWithAKeyboard`; the selection kept: held by `e2e/fleet-wide.spec.ts#row16TheWideFleetWithAKeyboard`; the inspector's word and last response: held by `e2e/fleet-wide.spec.ts#theInspectorFollowsTheSelectedItem`, I standing for Opt-Cmd-I; the Fleet in its own window: does not apply to a page, whose window of its own is a second tab (7.8) |
| `2B.17` | yes | `e2e/fleet.spec.ts#row17NothingOfTheFleetIsInAnyStore` | the page's one database stands for the Simulator's `inbox.sqlite` |
| `2D.1` | yes | `e2e/phase2d.spec.ts#row1ADeclaredProtectedPollWithADeadlineAndADefault` | |
| `2D.2` | yes | `e2e/phase2d.spec.ts#row2AnAnswerIsRecordedAndReadsInTheHistory` | |
| `2D.3` | yes | `e2e/phase2d.spec.ts#row3UndoInsideTheHoldSendsNothing` | |
| `2D.4` | yes | `e2e/phase2d.spec.ts#row4ThePollAnsweredFromTheChatsBar` | |
| `2D.5` | yes | `e2e/phase2d.spec.ts#row5AMessageOfHisOwnAnswersThePollAsText` | |
| `2D.6` | yes | `e2e/phase2d.spec.ts#row6ThePollLeavesWhenTheSessionMovesOn` | |
| `2D.7` | yes | `e2e/phase2d.spec.ts#row7ADeclaredChatIsBlockingUntilHeReplies` | the badge is the sync's count and the Inbox's badge in the navigation |
| `2D.8` | yes | `e2e/phase2d.spec.ts#row8ADeclarationBesideAMenuIsOneCard` | |
| `2D.9` | yes | `e2e/phase2d.spec.ts#row9AMenuAnsweredInThePaneLeavesByThatLine` | by the native run's ruling the card that reads `Answered in the pane` has no option left to tap, so `Already answered in the pane.` is asked of no tap; the tap that races the pane is `2D.10` |
| `2D.10` | part | `e2e/phase2d.spec.ts#row10ATapInsideItsHoldIsNotSentOnceAPassFindsItsQuestionGone`; `test/core/item/answerFlow.test.ts#eachFinalReceiptShowsForTwoSecondsInItsTone`; `gateway/tests/test_holds.py` | restaged by the parity pass, since the row as the native run made it raced hera's clock: the device's hold is doubled to 10 s, option 2 is tapped and taken, and then, with the fleet's loop held still and the run's gateway stopped where it stands, `1` and Enter go into the pane and one pass is made. The strip then reads `Not sent` and the History `Question gone`, and nothing of the tap is in the pane. What it no longer reads is the native row's `Not sent: already answered in the pane`: that line is hera's for a hold dropped on her own read of the session, held in the gateway's tests, and that the strip shows a dropped hold's line as served is the unit test's; no browser reads it |
| `2D.11` | yes | `e2e/phase2d.spec.ts#row11AHoldIsANoticeAndItsEndReadsInTheHistory` | |
| `2D.12` | yes | `e2e/phase2d.spec.ts#row12TheStewardsQuestion` | |
| `2D.13` | yes | `e2e/phase2d.spec.ts#row13APositronPollIsFetchedAndFetchedAgain` | a hidden page stands for Home |
| `2D.14` | yes | `e2e/phase2d.spec.ts#row1ADeclaredProtectedPollWithADeadlineAndADefault`; `e2e/phase2d.spec.ts#row8ADeclarationBesideAMenuIsOneCard` | the iPad's row: rows 1 and 8 assert the layout they stand in, one column in the phone projects and three in the desktop ones |
| `2D.15` | yes | `e2e/phase2d.spec.ts#row15NothingOfThePositronPollIsInAnyStore` | |
| `HO.1` | yes | `e2e/zzz-handover-rows.spec.ts#row1AReplyUnderTheOpeningIsTypedUnderIt`; `e2e/handover.spec.ts#whatWasSentIsWhatTheDomListedAtTheClick`; `test/core/chat/modelSend.test.ts#aSendAndAChipNameTheNewestAgentMessageListedAtTheirTap` | the handover's rows run in `chromium-desktop` alone, since they need a fleet as new and their own order (decision 14). That a message is named from what was drawn is held in Vitest and, in a browser, by `e2e/handover.spec.ts#whatWasSentIsWhatTheDomListedAtTheClick` alone, in the four projects, since no page test can stop a render before a click |
| `HO.2` | yes | `e2e/zzz-handover-rows.spec.ts#row2AStaleReplyIsHeldAndSendAgainGoesUnderTheNewerMessage`; `e2e/handover.spec.ts#aMessageQueuedOfflineCarriesTheValueOfItsTap`; `test/core/chat/modelSend.test.ts#aQueuedMessageAnotherWindowMovedAtItsExpiryComesBackToTheOpenComposer`; `test/core/chat/modelSend.test.ts#aQueuedMessageAnotherWindowMovedAtItsExpiryComesBackToTheOpenComposerWithANewerDraftInTheComposer` | in `chromium-desktop` alone (decision 14); the queued message's own half in the four projects. A queued message that another window moved at its 600 s is held by the two-flow unit cases of `test/core/chat/modelSend.test.ts`, since a context's clock is shared and which visible tab ticks first cannot be staged |
| `HO.3` | yes | `e2e/zzz-handover-rows.spec.ts#row3ALaterMessageBringsTheChatBackToTheStream` | in `chromium-desktop` alone (decision 14) |
| `HO.4` | yes | `e2e/zzz-handover-rows.spec.ts#row4AMessageShownAfterAHoldIsAnswered` | in `chromium-desktop` alone (decision 14) |
| `HO.5` | yes | `e2e/zzz-handover-rows.spec.ts#row6AReplyUnderAMessageTheDirectorDoesNotHoldGoesByTheDirectRoute` | in `chromium-desktop` alone (decision 14); the spec numbers its rows by the gateway's table, whose row 6 this is |
| `HO.6` | yes | `e2e/zzz-handover-rows.spec.ts#row7ADirectReplyWaitsForTheDiscussionsOwnWriter` | in `chromium-desktop` alone (decision 14); the gateway's row 7 |
| `FM.1` | yes | `e2e/stream.spec.ts#arrivalsWaitBehindThePillWhileAPointerIsDown` | |
| `FM.2` | yes | `e2e/stream.spec.ts#arrivalsWaitBehindThePillWhileAPointerIsDown` | |
| `FM.3` | yes | `e2e/stream.spec.ts#aQuestionAnsweredInThePaneLeavesWithItsReason` | |
| `FM.4` | yes | `e2e/stream.spec.ts#aQuestionAnsweredInThePaneLeavesWithItsReason` | the swipe in the two phone projects |
| `FM.5` | yes | `e2e/digest.spec.ts#aTapOnAVersionHeraNoLongerHoldsIsRefusedAndTheBarThenReadsChanged` | |
| `FM.6` | yes | `e2e/states.spec.ts#pastFourOptionsTheBarShowsFourAndTheSheetAll`; `e2e/form.spec.ts#aMenuOfSevenShowsFourOnItsBarAndAnswersFromItsSheet`; `e2e/states.spec.ts#underMoreOptionsAndUnderDropsConfirmationADigitAndESendNothing` | the third test is the sheet's half of a title that stands in two specs: its other half, Drop's confirmation on the steward's question, is `e2e/zz-steward.spec.ts#underMoreOptionsAndUnderDropsConfirmationADigitAndESendNothing` |
| `FM.7` | yes | `e2e/parity.spec.ts#aChatHeraCannotOpenShowsHerLine` | |
| `FM.8` | yes | `e2e/states.spec.ts#aQuestionMarkedReadIsCountedAtTheEndOfThePass` | |
| `FM.9` | no | - | no haptics in a browser (section 8) |
| `FM.10` | no | `john:JD.1` | neither runs in a headless engine. VoiceOver on the iPhone and the Mac is John's row; Voice Control has no row of his, and the names it would speak are `ML.5`'s |
| `ML.1` | part | `e2e/parity.spec.ts#everyControlHasANameOnEveryScreen`; `john:JD.1` | every control of the stream has a name; what VoiceOver reads of a row and of its actions is John's row |
| `ML.2` | part | `e2e/parity.spec.ts#everyControlHasANameOnEveryScreen`; `john:JD.1` | every control of an item's panel has a name; the reading is John's row |
| `ML.3` | part | `e2e/parity.spec.ts#everyControlHasANameOnEveryScreen`; `e2e/fleet.spec.ts#theDashboardMeetsSectionEightsRulesForControlsAndGrey`; `john:JD.1` | the strip is a polite live region, and its Undo has a name; that Undo is reached inside the hold under VoiceOver is John's row |
| `ML.4` | yes | `e2e/settings.spec.ts#theHoldIsWhatTheNextAnswerCarries` | a page cannot tell that VoiceOver runs: Settings' `Double the hold` stands for its doubling (E17), and the next answer carries the doubled hold |
| `ML.5` | part | `e2e/parity.spec.ts#everyControlHasANameOnEveryScreen` | every control has a name on every screen. Voice Control itself runs on a device alone and no row of John's names it: that is what is left |
| `ML.6` | yes | `e2e/look.spec.ts#theShellMeetsTheFloors`; `e2e/gallery.spec.ts#everyStateOfEveryComponentMeetsTheFloorsInBothThemes` | each theme is measured against the addendum's floors (A10.1), and not against the native palette |
| `ML.7` | no | - | the page has no glass and no second palette: each theme meets the floors as it stands (A10.1) |
| `ML.8` | yes | `e2e/gallery.spec.ts#reducedMotionDrawsNoCountdownBarAndMovesNothing`; `e2e/fleet.spec.ts#theDashboardMeetsSectionEightsRulesForControlsAndGrey` | the web has no push to cross-fade: under reduced motion nothing moves and no countdown bar is drawn |
| `ML.9` | no | `e2e/look.spec.ts#noWidthScrollsThePage` | a count of rows on one device. The addendum sets the row's scale (A4.3), and what is held is that every screen fits at five widths |
| `ML.10` | part | `e2e/parity.spec.ts#aShortWindowPutsTheLongPanelBehindItsContextButton`; `john:JD.5` | a page has no Dynamic Type: the layout that the large sizes forced is held by the short window, and the phone on its side at its own large type is John's row |
| `ML.11` | yes | `e2e/gallery.spec.ts#everyControlIsAtLeastFortyFourByFortyFour`; `e2e/look.spec.ts#noWidthScrollsThePage` | every state of every component, and every control of every screen at five widths |
| `KM.1` | yes | `e2e/stream.spec.ts#theKeysOfTheStream`; `e2e/keys.spec.ts#aQuestionMarkShowsTheHelpTheMapGenerates`; `e2e/keys.spec.ts#thePaletteFindsAnActionASessionAndAnItemById`; `e2e/keys.spec.ts#commandOneToThreeActWhereThePageReceivesThem`; `e2e/fleet-wide.spec.ts#theInspectorFollowsTheSelectedItem` | in the two desktop projects; I stands for Opt-Cmd-I, and Cmd-1 to Cmd-3 are made in the page, since a tab's browser keeps the real press |
| `KM.2` | yes | `e2e/dialog.spec.ts#row13TheKeys`; `e2e/dialog.spec.ts#returnConfirmsTheArmedAnswerWhereverTheFocusIs`; `e2e/dialog.spec.ts#yArmsAndEscapeDisarmsWithNoRequestAndASecondEscapeGoesBack`; `e2e/chat.spec.ts#theKeysOfAChat` | Playwright types the four keys that XCTest could not |
| `KM.3` | no | - | an artefact of XCTest's typing: Playwright sends a key with its modifiers |
| `KM.4` | no | - | an artefact of UIKit's focus: a key goes to the element of the page that has the focus |
| `KM.5` | yes | `e2e/parity.spec.ts#tabReachesEveryControlOnEveryScreen` | Tab is a browser's Full Keyboard Access |
| `D.1` | no | - | no Developer Mode, no Release install and no build to match an approved commit (section 8, "Not carried over") |
| `D.2` | no | `john:JW6.1` | no Local Network and no camera prompt, and none at pairing: the one prompt is the browser's own for web push, asked from Settings, which is John's row |
| `D.3` | part | `e2e/health.spec.ts#pairingASecondBrowserRaisesTheAlarmHere` | no browser approves another: Approve is the terminal's (5.5, J19). What a page shows of a second pairing is the alarm, which is held; an Approve from a device is what is left, to nothing |
| `D.4` | yes | `e2e/pair.spec.ts#aSecondLinkAsksBeforeItReplaces` | a browser holds one pairing, of the one name it is opened at: a second link asks before it replaces, and every new pairing wipes the store (E4) |
| `D.5` | yes | `e2e/pair.spec.ts#aSecondLinkAsksBeforeItReplaces` | no scanner: the link is opened or pasted, and the question rises over the paired page |
| `D.6` | part | `e2e/outbox.spec.ts#aQueuedAnswerSurvivesAReloadAndGoesOnce` | a page ended in the middle of an answer keeps its outbox and sends once; the store's file protection is the device's and the browser's (5.5) |
| `D.7` | no | `john:J8.2` | no listener to choose (5.5); the name on the tunnel is John's row |
| `D.8` | part | `e2e/look.spec.ts#theCoverIsOpaqueAndOverEverything` | the cover is opaque and over everything the page draws; the page raises no system prompt to stand under, and the browser's own prompt for web push is the browser's |
| `D.9` | yes | `e2e/positron.spec.ts#noTextOfAPositronItemOutlivesItsScreen`; `e2e/chat-positron.spec.ts#noTextOfAPositronChatOutlivesItsScreen`; `e2e/policy.spec.ts#theUrlTheTitleAndTheStateHoldNoWord` | the title is `Positron item` in every tab, which is all that a tab strip, a window list or the browser's history shows |
| `D.10` | yes | `e2e/parity.spec.ts#losingTheFocusAloneCoversNothing` | |
| `D.11` | part | `e2e/parity.spec.ts#everyControlHasANameOnEveryScreen`; `e2e/settings.spec.ts#theHoldIsWhatTheNextAnswerCarries`; `john:JD.1` | the names, the polite strip and the hold's doubling by Settings' own control are held; VoiceOver's reading and its custom actions are John's row |
| `D.12` | part | `e2e/parity.spec.ts#everyControlHasANameOnEveryScreen` | every control has the name it shows; Voice Control itself is left, and no row of John's names it |
| `D.13` | yes | `e2e/parity.spec.ts#tabReachesEveryControlOnEveryScreen` | |
| `D.14` | yes | `e2e/dialog.spec.ts#row13TheKeys`; `e2e/dialog.spec.ts#returnConfirmsTheArmedAnswerWhereverTheFocusIs`; `e2e/chat.spec.ts#theKeysOfAChat`; `e2e/keys.spec.ts#zUndoesOnEveryScreen` | Z stands for Cmd-Z, which stays the browser's and a field's own (section 8) |
| `D.15` | yes | `e2e/stream.spec.ts#aHeldDigitAnswersOnce`; `e2e/keys.spec.ts#aKeyHeldDownActsOnce` | |
| `D.16` | part | `e2e/stream.spec.ts#theKeysOfTheStream`; `e2e/stream.spec.ts#aSwipeAnswersARoutineRowAndOnlyThat`; `e2e/phase2d.spec.ts#row2AnAnswerIsRecordedAndReadsInTheHistory` | the paths `keyboard`, `swipe` and `screen` are held as sent; there is no menu bar to click |
| `D.17` | no | - | no window of its own (7.8): a chat in a second tab has the keys of any tab |
| `D.18` | no | - | UIKit's focus and the iPad's toolbar: neither is in a page |
| `D.19` | yes | `e2e/parity.spec.ts#thePinnedPanelCollapsesWhileHeWritesAndKeepsACommandWhole` | |
| `D.20` | no | - | no shake (section 8) |
| `D.21` | no | - | no shake (section 8) |
| `D.22` | yes | `e2e/parity.spec.ts#aResizeAcrossTheLayoutsKeepsTheScreen` | a resize across the layouts stands for the size-class flip; the narrowed window keeps its screen and its sheet since the parity pass's mend |
| `D.23` | yes | `e2e/tabs.spec.ts#eachTabHasItsOwnStreamAndItsOwnHolding` | a tab stands for a window (7.8) |
| `D.24` | no | - | no transparency setting in a page; a change of scheme is CSS alone |
| `D.25` | yes | `e2e/fleet-wide.spec.ts#theInspectorFollowsTheSelectedItem` | with the pane pushed in the detail the inspector draws none, and the reads are one view's |
| `D.26` | part | `e2e/stream.spec.ts#aRowsButtonsAndMenuWithoutTouch`; `e2e/parity.spec.ts#selectMarksSeveralNoticesReadInOneCall`; `e2e/parity.spec.ts#aResizeAcrossTheLayoutsKeepsTheScreen` | a narrow window, hover, a row's menu and Select's picks are held. Select is checkboxes: there are no shift-click and no Cmd-click picks, and a two-finger pan is the browser's own scroll |
| `D.27` | part | `e2e/zzzz-notifier.spec.ts#row14WrongCallsAreRefusedThreeWrongSecretsTripTheBreakerAndTheTerminalClearsIt` | Approve, Revoke and the breaker's reset are the terminal's, with hera's factor and no Face ID (5.5, E10). What a page shows of them is held: Health reads the breaker tripped, says where it is reset, and offers no control |
| `D.27a` | yes | `e2e/health.spec.ts#pairingASecondBrowserRaisesTheAlarmHere`; `e2e/health.spec.ts#aDoubleClickOnAcknowledgeLeavesTheNextAlarmStanding`; `e2e/health.spec.ts#aRewoundAuditOffersANewPairingAndNoAcknowledge` | Acknowledge asks nothing and the alarm leaves the line and Health at once. The row's last clause is turned for a web device by John's J51: a rewound audit takes no Acknowledge and asks for a new pairing, so no checkpoint is reset |
| `D.28` | no | - | no Face ID: a web device makes no roster act (5.5) |
| `D.29` | no | - | no Face ID (5.5) |
| `D.30` | no | - | no Face ID (5.5) |
| `D.31` | part | `e2e/review.spec.ts#approveNamesTheHeadAndSendsItOnlyAfterTheAnswer`; `e2e/zzzz-review-approve.spec.ts#aChangeIsReviewedAndApprovedAndAnswersGoOn`; `john:JU.3` | the router copy's approval is held: the question names the head, and one change is approved from the page for real, in `chromium-desktop` alone. There is no build to approve; the first Approve on production is John's row |
| `D.32` | yes | `e2e/parity.spec.ts#aDiffPastItsCapSaysSo`; `e2e/review.spec.ts#eachDiffIsOneTextNode` | |
| `D.33` | yes | `e2e/parity.spec.ts#aChatHeraCannotOpenShowsHerLine`; `e2e/parity.spec.ts#thePanesRefusalsShowHerLines`; `e2e/settings.spec.ts#theTimeLogIsAFileMadeInThePage`; `test/core/settings/rules.test.ts#theTripsLineKeepsTheCountsThatTrippedIt` | the time log is a file made in the page, with no share sheet; the full swipe's trip line is the unit test's |
| `D.34` | yes | `e2e/stream.spec.ts#arrivalsWaitBehindThePillWhileAPointerIsDown`; `e2e/stream.spec.ts#aQuestionAnsweredInThePaneLeavesWithItsReason`; `e2e/digest.spec.ts#aTapOnAVersionHeraNoLongerHoldsIsRefusedAndTheBarThenReadsChanged`; `e2e/form.spec.ts#aMenuOfSevenShowsFourOnItsBarAndAnswersFromItsSheet`; `e2e/parity.spec.ts#aChatHeraCannotOpenShowsHerLine`; `e2e/states.spec.ts#aQuestionMarkedReadIsCountedAtTheEndOfThePass` | the row is `FM.1` to `FM.8` again, each of which has its own line |
| `D.35` | no | - | no haptics (section 8) |
| `D.36` | yes | `e2e/parity.spec.ts#aLinkIsUnderlined` | |
| `D.37` | yes | `e2e/parity.spec.ts#aShortWindowPutsTheLongPanelBehindItsContextButton` | a window as short as the phone on its side; the phone itself is `ML.10`'s row of John's |
| `D.38` | no | - | the addendum's measured palette took the accent's place (A2.1, A10.1) |
| `D.39` | no | - | no window of its own: a tab, with nothing of the app's to close or to restore (section 8) |
| `D.40` | no | - | no window of its own (section 8) |
| `D.41` | no | - | no window of its own, and no scene that a launch restores (section 8) |
| `D.42` | no | - | no window of its own (section 8); the Fleet's keys in a tab are `D.44`'s |
| `D.43` | yes | `e2e/parity.spec.ts#escapeGoesBackAtEveryWidth` | the browser's history is one stack at every width, so Escape goes back in a narrow window too |
| `D.44` | yes | `e2e/fleet-wide.spec.ts#row16TheWideFleetWithAKeyboard`; `e2e/keys.spec.ts#theFleetsChordOpensTheFleetFromAnotherRoot`; `e2e/fleet-wide.spec.ts#theInspectorFollowsTheSelectedItem` | `2B.16` again, in the two desktop projects |
| `L.1` | no | - | no roster key and no guard on a web device: nothing for another device to approve by (5.5) |
| `L.2` | no | - | no guard: the factor is hera's own, at the terminal (5.5) |
| `L.3` | yes | `e2e/harness.spec.ts#aHiddenPageStopsItsStream`; `e2e/tabs.spec.ts#theDeviceIsInFrontWhileAnyTabIsVisible`; `e2e/parity.spec.ts#losingTheFocusAloneCoversNothing` | visibility is the one phase a page has: hidden is out of the front, and a window that lost the focus alone is still in it |
| `L.4` | yes | `e2e/positron.spec.ts#hidingThePageCoversItAndDropsTheText`; `e2e/positron.spec.ts#aPositronReplysTextIsGoneAfterAHiddenPageAndAfterTheIdlePurge` | a lock hides the page: the cover, the text gone, and the Reply's field empty when opened again |
| `L.5` | yes | `e2e/parity.spec.ts#aPageOpenedHiddenAsksForNoTextAndIsNotInFront` | |
| `L.6` | yes | `e2e/tabs.spec.ts#theDeviceIsInFrontWhileAnyTabIsVisible`; `e2e/positron.spec.ts#afterTheIdlePurgeAKeyAloneBringsAPositronItemsTextBack`; `test/core/app/session.test.ts#touchesReportPresenceAtMostEveryTenSecondsWhileInFront` | a key is a touch, reported at most once in 10 s; the pace is the unit test's |
| `L.7` | yes | `e2e/stream.spec.ts#aHeldDigitAnswersOnce`; `e2e/keys.spec.ts#commandKWorksInsideAFieldAndABareKeyDoesNot`; `e2e/keys.spec.ts#slashReachesTheSearchOfTheListInFront`; `e2e/keys.spec.ts#zUndoesOnEveryScreen` | slash stands for Cmd-F and Z for Cmd-Z, which are the browser's (section 8) |
| `L.8` | no | - | no menu bar (section 8) |
| `L.9` | no | - | Catalyst's window overrides: none in a browser |
| `L.10` | yes | `e2e/look.spec.ts#noWidthScrollsThePage`; `e2e/parity.spec.ts#aResizeAcrossTheLayoutsKeepsTheScreen`; `e2e/pair.spec.ts#theLayoutFollowsTheWidth` | a browser's window has no first size and no least size of the app's: the layouts are held at five widths, and a resize across them |
| `L.11` | yes | `e2e/item.spec.ts#aLinkToAnItemThePageDoesNotHoldIsReadByItsTag`; `e2e/push.spec.ts#aRecordedCardIsShownAndItsTapOpensTheItem` | a link is a page of the origin; which window a link opens in is the browser's |
| `L.12` | part | `e2e/positron.spec.ts#noTextOfAPositronItemOutlivesItsScreen`; `e2e/parity.spec.ts#aPageOpenedHiddenAsksForNoTextAndIsNotInFront`; `john:J8.5` | nothing of a Positron item is stored, and a page that opens hidden draws none of it; the picture a system keeps of a tab is John's row |
| `L.13` | yes | `e2e/look.spec.ts#theCoverIsOpaqueAndOverEverything` | the cover is an element of the page, over everything it draws, and no window |
| `L.14` | yes | `e2e/pair.spec.ts#pastedTextIsALinkACodeOrNeither` | |
| `L.15` | yes | `e2e/settings.spec.ts#theDeviceListIsReadOnly` | a browser's name is the one given at the terminal (`--name`), and Settings lists it as served |
| `L.16` | part | `e2e/look.spec.ts#theTitleTheBadgeAndTheCountsAgree` | no prompt at pairing. The badge's count is held in the page's title and in the navigation; the installed app's own badge on a Dock or a Home Screen is left, and no row of John's names it |
| `L.17` | no | - | no keychain: the key is in the browser's storage (5.1) |
| `L.18` | no | - | no signing and no profile (section 8, "Not carried over") |
| `L.19` | no | - | no build to rebuild and no keychain (5.1; section 8) |
| `L.20` | no | - | no file protection of the app's own (5.5); a locked screen is a hidden page, which is `L.4` |
| `L.21` | yes | `e2e/positron.spec.ts#aPositronReplysTextIsGoneAfterAHiddenPageAndAfterTheIdlePurge`; `e2e/positron.spec.ts#afterTheIdlePurgeAKeyAloneBringsAPositronItemsTextBack`; `test/core/app/session.test.ts#tenIdleMinutesPurgeAndTheTextWaitsForTheNextInput` | a hidden page drops its text at once and needs no timer (`L.4`). In front and untouched, the ten minutes are the page's own clock moved, and the read after them is answered by the test, since a page that far from hera's clock signs outside her 60 s (decision 12) |
| `L.22` | no | - | no Touch ID and no guard (5.5) |
| `L.23` | no | - | no roster key to rekey (5.5) |
| `L.24` | no | - | no guard and no roster act (5.5) |
| `L.25` | no | - | XCUITest on Catalyst: no rule of the product |
| `L.26` | no | - | no Dynamic Type's launch argument; the large sizes' layout is `ML.10` |
| `L.27` | no | - | a note for the Mac's UI test pass: headless Playwright changes neither hera's appearance nor her clipboard |
| `L.28` | no | - | no window of its own (section 8) |
| `G2B.1` | yes | `e2e/fleet.spec.ts#row2EveryWordWithItsReasonAsServed` | |
| `G2B.2` | yes | `e2e/parity.spec.ts#herasLogReadsOnlyTheRowsOnScreenAndNoneTwiceInAMinute` | in the two desktop projects |
| `G2B.3` | yes | `e2e/fleet.spec.ts#row4ASetShowsWithinTwentySecondsWithNoReload` | |
| `G2B.4` | yes | `e2e/fleet-stale.spec.ts#row5AnUnreachableHostGreysItsRowsAtOnce` | |
| `G2B.5` | yes | `e2e/fleet-stale.spec.ts#row6MailPausedShowsInTheHeader` | hera's own reading of the pause in `chromium-desktop` alone |
| `G2B.6` | yes | `e2e/zzzz-restart.spec.ts#aRestartedGatewayBringsAFreshSnapshot` | in `chromium-desktop` alone; the lower revision, which the native run could not see from outside, is staged and read |
| `G2B.7` | yes | `e2e/fleet-detail.spec.ts#row12ThePausedSteward`; `e2e/fleet-detail.spec.ts#row11TheStewardsDetail`; `e2e/zz-steward.spec.ts#row11TheDecisionJohnGaveIsListed` | the decision after the inline answer in `chromium-desktop` alone |
| `G2B.8` | yes | `e2e/zzzzz-gateway-log.spec.ts#theLogHoldsNoWordOfAPositronSessionOrOfASearch` | the run's last file, in `chromium-desktop` alone, over the log of the whole run |
| `G2B.9` | yes | `e2e/zzzzz-gateway-log.spec.ts#noLoopFailedAndNothingFailedToShape`; `e2e/health.spec.ts#healthDrawsTheSnapshotAsHeraServedIt` | |
| `G2C.0` | yes | `e2e/zzzz-notifier.spec.ts#step1TheNotifierIsOnForThePhoneAndPostsNothingForWhatStood` | the notifier's rows run in `chromium-desktop` alone, against the fleet's fake Home Assistant, on a port of the run's own |
| `G2C.1` | yes | `e2e/zzzz-notifier.spec.ts#row1ACardsLinkIsAPageOfThisOriginAndItsAnswerReadsFromTheIPhone`; `e2e/zzzz-notifier.spec.ts#theCardsLinkOpensItsItemAndLaterItsSettledBar` | |
| `G2C.2` | yes | `e2e/zzzz-notifier.spec.ts#row2ARiskyAnswerWaitsForTheUnlock` | |
| `G2C.3` | yes | `e2e/zzzz-notifier.spec.ts#rows3And4LaterPostsNothingAndTheWatchAnswers` | on `dev-permission`'s card: a routine card with a recommended option carries no Later (C7.2) |
| `G2C.4` | yes | `e2e/zzzz-notifier.spec.ts#rows3And4LaterPostsNothingAndTheWatchAnswers` | |
| `G2C.5` | yes | `e2e/zzzz-notifier.spec.ts#row5APaneAnswerWithdrawsTheCardAndTheRow` | |
| `G2C.6` | yes | `e2e/zzzz-notifier.spec.ts#rows6And7AVoidedAndAUsedNonceAreRefused` | |
| `G2C.7` | yes | `e2e/zzzz-notifier.spec.ts#rows6And7AVoidedAndAUsedNonceAreRefused` | |
| `G2C.8` | yes | `e2e/zzzz-notifier.spec.ts#row8TheStewardsCardTakesALetter`; `e2e/zz-steward.spec.ts#theStewardsQuestionFromMoreToApplied`; `e2e/zz-steward.spec.ts#sentThenAppliedShowsOnAStewardsDetailPanel` | by the native run's ruling an answer given from a notification shows the winner's line, `Answered A from the iPhone`, after `Sent`, and never `Applied`: the first test holds that. `Sent` and then `Applied` for an answer of the page's own is the other two |
| `G2C.9` | yes | `e2e/zzzz-notifier.spec.ts#row9WhileAnswersArePausedBothSaySo` | |
| `G2C.10` | yes | `e2e/zzzz-notifier.spec.ts#rows10And11AnOutageSaysSoAndARestartCountsWhatWasUnsent`; `e2e/parity.spec.ts#theFreshnessLineSaysWhatTheNotifierSays` | |
| `G2C.11` | yes | `e2e/zzzz-notifier.spec.ts#rows10And11AnOutageSaysSoAndARestartCountsWhatWasUnsent` | |
| `G2C.12` | part | `e2e/parity.spec.ts#theFreshnessLineSaysWhatTheNotifierSays`; `gateway/tests/test_policy.py` | the page's half is held from a staged health, both segments; the day's count is set in the gateway's own store, which no test of a page writes, so the modes themselves are the gateway's test |
| `G2C.13` | yes | `e2e/zzzz-notifier.spec.ts#row13AReportShowsAsANoticeAndInTheLine` | |
| `G2C.14` | part | `e2e/zzzz-notifier.spec.ts#row14WrongCallsAreRefusedThreeWrongSecretsTripTheBreakerAndTheTerminalClearsIt`; `gateway/tests/test_e2e_ha.py` | the four refusals, the trip, Health's reading of the breaker and the strip's line are held, and the reset is the terminal's, not the app's (E10). The automation's `Not sent: hera refused the answer` on the phone and the `ha-refused` notice's word are read by no page test: they are the gateway's |
| `G2C.15` | no | `gateway/tests/test_ha_intake.py` | the gateway's alone: a call refused for its source shows nothing on a page |
| `G2C.16` | yes | `e2e/zzzz-notifier.spec.ts#row16RevokingThePhoneEndsThePath` | Settings reads the notifier `off`, which the native run could not read |
| `G2D.0` | yes | `e2e/stream.spec.ts#theFixtureStreamShowsAfterPairing` | |
| `G2D.1` | yes | `e2e/phase2d.spec.ts#row9AMenuAnsweredInThePaneLeavesByThatLine` | the stale card's tap as `2D.9` has it |
| `G2D.2` | yes | `e2e/phase2d.spec.ts#row11AHoldIsANoticeAndItsEndReadsInTheHistory` | |
| `G2D.3` | yes | `e2e/phase2d.spec.ts#row12TheStewardsQuestion`; `e2e/zz-steward.spec.ts#theStewardsQuestionFromMoreToApplied` | the answer, `Sent` and then `Applied`, in `chromium-desktop` alone, where the fleet's one question is spent; the record's own file is the gateway's to read |
| `G2D.4` | no | `gateway/tests/test_steward_lines.py` | the terminal's `report`: nothing of it shows on a page |
| `G2D.5` | yes | `e2e/phase2d.spec.ts#row1ADeclaredProtectedPollWithADeadlineAndADefault`; `e2e/phase2d.spec.ts#row2AnAnswerIsRecordedAndReadsInTheHistory`; `e2e/phase2d.spec.ts#row4ThePollAnsweredFromTheChatsBar` | |
| `G2D.6` | yes | `e2e/phase2d.spec.ts#row7ADeclaredChatIsBlockingUntilHeReplies`; `e2e/zzzz-notifier.spec.ts#g2dRow6ADeclaredChatsCardTakesAReply` | the card's half in `chromium-desktop` alone |
| `G2D.7` | yes | `e2e/phase2d.spec.ts#row8ADeclarationBesideAMenuIsOneCard`; `gateway/tests/test_declared_cards.py` | the row's mark `time-sensitive` and its deadline are read on the page; the phone's card is no page's to show, and a declared card's level is the gateway's test |
| `G2D.8` | yes | `e2e/phase2d.spec.ts#row6ThePollLeavesWhenTheSessionMovesOn` | the tap's words as `2D.9` has them |
| `G2D.9` | no | `gateway/tests/test_declarations_read.py` | the gateway's alone: a declaration never asked shows nothing on a page |
| `GHO.1` | yes | `e2e/zzz-handover-rows.spec.ts#row1AReplyUnderTheOpeningIsTypedUnderIt` | in `chromium-desktop` alone (decision 14) |
| `GHO.2` | yes | `e2e/zzz-handover-rows.spec.ts#row2AStaleReplyIsHeldAndSendAgainGoesUnderTheNewerMessage` | in `chromium-desktop` alone (decision 14) |
| `GHO.3` | yes | `e2e/zzz-handover-rows.spec.ts#row2AStaleReplyIsHeldAndSendAgainGoesUnderTheNewerMessage`; `e2e/zzz-handover-rows.spec.ts#row3ALaterMessageBringsTheChatBackToTheStream` | in `chromium-desktop` alone (decision 14); row 2's test holds the later message joining, and row 3's the chat's return to the stream |
| `GHO.4` | yes | `e2e/zzz-handover-rows.spec.ts#row4AMessageShownAfterAHoldIsAnswered` | in `chromium-desktop` alone (decision 14) |
| `GHO.5` | yes | `e2e/zzzzz-gateway-log.spec.ts#theHandoversHeldLinesHoldIdsAlone`; `gateway/tests/test_e2e_handover.py` | the run's log read after the handover's rows, in `chromium-desktop` alone; what the fleet posted is no page's to show, and is read by the gateway's test |
| `GHO.6` | yes | `e2e/zzz-handover-rows.spec.ts#row6AReplyUnderAMessageTheDirectorDoesNotHoldGoesByTheDirectRoute` | in `chromium-desktop` alone (decision 14) |
| `GHO.7` | yes | `e2e/zzz-handover-rows.spec.ts#row7ADirectReplyWaitsForTheDiscussionsOwnWriter` | in `chromium-desktop` alone (decision 14) |
