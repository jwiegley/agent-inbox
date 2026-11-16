import SwiftUI

extension View {
    /// A field John sends from with a button takes his text as he types it on the Mac: macOS's automatic capitalisation
    /// and correction are off for it there. With them on, macOS changes the last word as the pointer goes down outside
    /// the field (`yes` to `Yes`), and under Catalyst that click then presses nothing: the first click on Send only
    /// changed the text, and the second sent it (seen on hera under macOS 27.2). The iPhone and the iPad keep the
    /// keyboard's own.
    func typedAsWrittenOnTheMac() -> some View {
        #if targetEnvironment(macCatalyst)
        autocorrectionDisabled().textInputAutocapitalization(.never)
        #else
        self
        #endif
    }
}
