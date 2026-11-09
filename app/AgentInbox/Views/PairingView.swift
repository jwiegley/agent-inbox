import AgentInboxCore
import SwiftUI

/// Pairing (§13.1, §13.3; C6): the line of the step the pairing is at, the comparison code kept beside the waiting line, and,
/// while no pairing is in flight, Scan, which opens the camera's scanner; a pairing link the scanner reads goes to
/// `InboxApp.open`, as one the Camera app opens does. While the device keeps a pairing, as during a rekey, the stream's title
/// leads back to the stream. Every line is `PairingFlow`'s or hera's, shown as it stands.
struct PairingView: View {
    let app: InboxApp
    let flow: PairingFlow
    @State private var scanning = false

    /// The stream's link, which the way back follows.
    private static let streamLink = URL(string: "agentinbox://stream")!

    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            stepLines
            if scanAllowed {
                Button {
                    scanning = true
                } label: {
                    Text(verbatim: "Scan")
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!QRScannerView.isSupported)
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
        .sheet(isPresented: $scanning) {
            QRScannerView { link in
                scanning = false
                Task { await app.open(link) }
            }
            .ignoresSafeArea()
        }
    }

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
        case .waiting(let line):
            if let code = flow.comparisonCode { codeLine(code) }
            Text(verbatim: line)
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        case .failed(let line):
            Text(verbatim: line)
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
