# app

The agent inbox's iPhone and iPad app. `AgentInboxCore` is a SwiftPM package holding everything that can be decided without a screen; the SwiftUI app target sits on top of it.

## Destinations

Simulator destinations for `xcodebuild`, found on hera with Xcode 27.2 on 2026-11-07 by `xcrun simctl list devices available`. Both devices exist under iOS 26.2, 26.4 and 27.2, so every string names a runtime.

The iOS 26.4 runtime that `xcrun simctl` lists is version 26.4.1 (build 23E254a), and `xcodebuild` with `OS=26.4` stops with `Unable to find a device matching the provided destination specifier`. The strings below name `26.4.1`.

| Device | Destination | Simulator id |
| --- | --- | --- |
| iPhone | `platform=iOS Simulator,name=iPhone 17,OS=26.4.1` | `EF2E4240-8960-4159-932F-978D7CD8BBFF` |
| iPad | `platform=iOS Simulator,name=iPad Pro 13-inch (M5),OS=26.4.1` | `BACC4CE3-5B2E-494D-8C88-480C7A10342B` |

`platform=iOS Simulator,id=<Simulator id>` selects the same device and names no version.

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
