# app

The agent inbox's iPhone and iPad app. `AgentInboxCore` is a SwiftPM package holding everything that can be decided without a screen; the SwiftUI app target sits on top of it.

## Destinations

Simulator destinations for `xcodebuild`, found on hera with Xcode 27.2 on 2026-11-07 by `xcrun simctl list devices available`. Both devices exist under iOS 26.2, 26.4 and 27.2, so every string names a runtime.

`xcrun simctl` calls the second runtime "iOS 26.4", but its version is 26.4.1 (build 23E254a), and `xcodebuild` with `OS=26.4` stops with `Unable to find a device matching the provided destination specifier`. The strings below name `26.4.1`.

| Device | Destination | Simulator id |
| --- | --- | --- |
| iPhone | `platform=iOS Simulator,name=iPhone 17,OS=26.4.1` | `EF2E4240-8960-4159-932F-978D7CD8BBFF` |
| iPad | `platform=iOS Simulator,name=iPad Pro 13-inch (M5),OS=26.4.1` | `BACC4CE3-5B2E-494D-8C88-480C7A10342B` |

`platform=iOS Simulator,id=<Simulator id>` selects the same device and names no version.
