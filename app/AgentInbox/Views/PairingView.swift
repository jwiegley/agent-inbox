#if !targetEnvironment(macCatalyst)
import AVFoundation
#endif
import AgentInboxCore
import SwiftUI
import UIKit

/// Pairing (§13.1, §13.3; C6): the line of the step the pairing is at, the comparison code kept beside the waiting line, and,
/// while no pairing is in flight, `Run agent-inbox pair on hera, then scan its code.` over Scan, which opens the camera's
/// scanner (M57); a pairing link the scanner reads goes to
/// `InboxApp.open`, as one the Camera app opens does. A camera the app may not use shows `Lines.cameraDenied` in place of
/// the scanner, asked for first when John has not yet been asked, rather than an empty sheet (ruling on Task 31's scanner,
/// Task 35b). While the device keeps a pairing, as during a rekey, the stream's title leads back to the stream. Every line
/// is `PairingFlow`'s or hera's, shown as it stands. The Mac's build, which has no camera's scanner, shows
/// `Paste the pairing link from agent-inbox pair on hera.` over a Paste button in place of Scan; pasted text goes to
/// `PairingFlow.pasted(_:)`, as does Edit > Paste or ⌘V (`PasteTarget`), and a link opened on the Mac reaches `InboxApp.open`
/// as on the iPhone (C6.1).
struct PairingView: View {
    let app: InboxApp
    let flow: PairingFlow
    #if !targetEnvironment(macCatalyst)
    @State private var scanning = false
    /// Whether the camera turned out not to be the app's to use, so that the screen says how to allow it.
    @State private var cameraDenied = false
    #endif

    /// The stream's link, which the way back follows.
    private static let streamLink = URL(string: "agentinbox://stream")!

    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            stepLines
            if scanAllowed {
                #if !targetEnvironment(macCatalyst)
                Text(verbatim: Lines.scanHint)
                    .font(.body)
                    .foregroundStyle(Theme.secondary)
                    .multilineTextAlignment(.center)
                Button {
                    Task { await scan() }
                } label: {
                    Text(verbatim: Lines.scan)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!QRScannerView.isSupported)
                if cameraDenied {
                    Text(verbatim: Lines.cameraDenied)
                        .font(.body)
                        .foregroundStyle(Theme.secondary)
                        .multilineTextAlignment(.center)
                }
                #else
                Text(verbatim: Lines.pasteHint)
                    .font(.body)
                    .foregroundStyle(Theme.secondary)
                    .multilineTextAlignment(.center)
                // The app's own button: the system's paste control (`PasteButton`) draws nothing in the Catalyst build
                // and takes no click (seen on hera under macOS 27.2), which left the screen with its hint alone.
                Button {
                    Task { await flow.pasted(PasteTarget.pasteboardText()) }
                } label: {
                    Text(verbatim: Lines.paste)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                // Edit > Paste and ⌘V paste too, as the button does.
                .background(PasteTarget { text in Task { await flow.pasted(text) } })
                #endif
            }
            Spacer()
            if app.pairing != nil {
                Button {
                    Task { await app.open(Self.streamLink) }
                } label: {
                    Text(verbatim: app.stream.title)
                        .frame(minHeight: 44)
                }
            }
        }
        .padding()
        #if !targetEnvironment(macCatalyst)
        .sheet(isPresented: $scanning) {
            QRScannerView { link in
                scanning = false
                Task { await app.open(link) }
            } unavailable: {
                scanning = false
                cameraDenied = true
            }
            .ignoresSafeArea()
        }
        #endif
    }

    #if !targetEnvironment(macCatalyst)
    /// Scan: the scanner once the camera is the app's to use, after the system has asked John when it has not yet; else the
    /// line that says how to allow it.
    private func scan() async {
        let allowed: Bool
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: allowed = true
        case .notDetermined: allowed = await AVCaptureDevice.requestAccess(for: .video)
        default: allowed = false
        }
        cameraDenied = !allowed
        scanning = allowed
    }
    #endif

    /// The step's lines: none before a code, a spinner while the keys go, the code to compare, the code and the line that
    /// says what hera waits for, or the line that stopped the pairing.
    @ViewBuilder
    private var stepLines: some View {
        switch flow.step {
        case .scan, .paired:
            EmptyView()
        case .posting:
            ProgressView()
        case .confirm(let code):
            codeLine(code)
            guardNotice
        case .waiting(let line):
            if let code = flow.comparisonCode { codeLine(code) }
            guardNotice
            Text(verbatim: line)
                .font(.body)
                .foregroundStyle(Theme.secondary)
                .multilineTextAlignment(.center)
        case .failed(let line):
            Text(verbatim: line)
                .font(.body)
                .multilineTextAlignment(.center)
        }
    }

    /// Beside the code: on a Mac the gateway and listeners the link named (`PairingFlow.linkGateway`), and a rekey's line
    /// that its new `roster` key is under a weaker guard (`PairingFlow.guardNotice`).
    @ViewBuilder
    private var guardNotice: some View {
        if let gateway = flow.linkGateway {
            Text(verbatim: gateway)
                .font(.body.monospacedDigit())
                .foregroundStyle(Theme.secondary)
                .multilineTextAlignment(.center)
        }
        if let notice = flow.guardNotice {
            Text(verbatim: notice)
                .font(.body)
                .multilineTextAlignment(.center)
        }
    }

    /// `Confirm on hera: 239 620`, whose digits line up with the terminal's.
    private func codeLine(_ code: String) -> some View {
        Text(verbatim: Lines.confirmOnHera(code))
            .font(.title2.monospacedDigit())
            .multilineTextAlignment(.center)
    }

    /// Whether no pairing is in flight, so that a code may be scanned.
    private var scanAllowed: Bool {
        switch flow.step {
        case .scan, .paired, .failed: true
        case .posting, .confirm, .waiting: false
        }
    }
}

#if targetEnvironment(macCatalyst)
/// Takes Edit > Paste and ⌘V on the Mac's pairing screen, which has no text field to take them: a responder that becomes the
/// first one as it joins the window and hands the pasteboard's text, or a link copied as a URL alone, to `pasted`. The paste
/// is John's own act, as a click on the screen's Paste button is, which reads the same.
private struct PasteTarget: UIViewRepresentable {
    let pasted: @MainActor (String) -> Void

    func makeUIView(context: Context) -> TargetView {
        let view = TargetView()
        view.pasted = pasted
        return view
    }

    func updateUIView(_ view: TargetView, context: Context) {
        view.pasted = pasted
    }

    /// The pasteboard's text, or a link copied as a URL alone; empty when it holds neither.
    @MainActor
    static func pasteboardText() -> String {
        let board = UIPasteboard.general
        return board.string ?? board.url?.absoluteString ?? ""
    }

    final class TargetView: UIView {
        var pasted: (@MainActor (String) -> Void)?

        override var canBecomeFirstResponder: Bool {
            true
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window != nil { becomeFirstResponder() }
        }

        override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
            action == #selector(paste(_:)) || super.canPerformAction(action, withSender: sender)
        }

        override func paste(_ sender: Any?) {
            pasted?(PasteTarget.pasteboardText())
        }
    }
}
#endif
