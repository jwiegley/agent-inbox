// VisionKit's scanner is unavailable in Mac Catalyst, where pairing takes a link opened or pasted (C6.1): the Mac's build
// leaves the scanner out.
#if !targetEnvironment(macCatalyst)
import AgentInboxCore
import SwiftUI
import VisionKit

/// The camera's scanner for the pairing QR code (C6.1): VisionKit's `DataScannerViewController`, recognizing QR codes only.
/// It hands the first payload that is a pairing link, `agentinbox://pair?…`, to `onLink`, once, and passes over every other
/// code. A scanner that cannot start, as without the camera's permission, says so to `unavailable`, once, so that the sheet
/// is not left empty (ruling on Task 31's scanner, Task 35b).
struct QRScannerView: UIViewControllerRepresentable {
    let onLink: (URL) -> Void
    let unavailable: @MainActor () -> Void

    /// Whether this device can scan: the scanner needs a camera and the Neural Engine, which the Simulator has not.
    static var isSupported: Bool {
        DataScannerViewController.isSupported
    }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
        guard !scanner.isScanning, !context.coordinator.unavailable else { return }
        do {
            try scanner.startScanning()
        } catch {
            // The scanner is unavailable, as without the camera's permission: the screen says so, once the update is over.
            context.coordinator.unavailable = true
            let unavailable = self.unavailable
            Task { @MainActor in unavailable() }
        }
    }

    static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator: Coordinator) {
        scanner.stopScanning()
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(onLink: onLink)
    }

    /// Takes the scanner's codes as they are recognized.
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        private let onLink: (URL) -> Void
        private var handed = false
        /// Whether the scanner could not start, which is said once.
        var unavailable = false

        init(onLink: @escaping (URL) -> Void) {
            self.onLink = onLink
        }

        func dataScanner(
            _ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]
        ) {
            guard !handed else { return }
            for item in addedItems {
                guard case .barcode(let barcode) = item, let payload = barcode.payloadStringValue, let url = URL(string: payload),
                      case .pair = DeepLink.parse(url)
                else { continue }
                handed = true
                dataScanner.stopScanning()
                onLink(url)
                return
            }
        }
    }
}
#endif
