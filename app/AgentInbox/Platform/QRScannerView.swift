import AgentInboxCore
import SwiftUI
import VisionKit

/// The camera's scanner for the pairing QR code (C6.1): VisionKit's `DataScannerViewController`, recognizing QR codes only.
/// It hands the first payload that is a pairing link, `agentinbox://pair?…`, to `onLink`, once, and passes over every other
/// code, as the Camera app would open nothing else in this app either.
struct QRScannerView: UIViewControllerRepresentable {
    let onLink: (URL) -> Void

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
        guard !scanner.isScanning else { return }
        // The scanner refuses to start without the camera's permission; the sheet then shows no image, and the Camera app
        // still opens the link.
        try? scanner.startScanning()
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
