import AgentInboxCore
import SwiftUI

/// The conductors John chats with from the app (§7.8, CC-22): the director and the stewards, as hera's fleet lists them, read
/// each time the screen appears, each with its name over its role, its host and whether it runs (`ConductorsModel`). A tap on
/// one opens its chat, which hera holds once `POST /v1/chats` has answered (C3.4); a conductor with no session has none, and
/// the screen says so, `Chat with this session in the pane for now.`, as it says hera's refusal or the offline line, as they
/// stand. A steward's row also offers Digest, a held write with no item that the strip shows and undoes like any other
/// (`WriteOp.digest`, C3.4). Views call `Lines` members and compose no text (C11.0).
struct ConductorsView: View {
    let app: InboxApp
    @Binding var path: [Destination]

    /// The fleet's model, made from the pairing's client (`InboxApp.client`); `nil` without a pairing, which lists nothing.
    @State private var model: ConductorsModel?
    /// Whether a chat is being opened, so that a second tap opens nothing more.
    @State private var opening = false

    init(app: InboxApp, path: Binding<[Destination]>) {
        self.app = app
        _path = path
        _model = State(initialValue: app.client.map { ConductorsModel(client: $0, offlineLine: { app.offlineLine }) })
    }

    var body: some View {
        List {
            if let line = model?.line {
                Text(verbatim: line)
                    .font(.footnote)
            }
            ForEach(model?.conductors ?? [], id: \.name) { conductor in
                row(conductor)
            }
        }
        .navigationTitle(Text(verbatim: Lines.conductors))
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaBar(edge: .top) {
            StripView(app: app)
                .padding(.horizontal)
        }
        .task { await model?.load() }
    }

    /// A conductor's name over its line, a button that opens its chat, and a steward's Digest beside them.
    private func row(_ conductor: Conductor) -> some View {
        HStack(spacing: 12) {
            // A plain-styled button, so that VoiceOver reads the row as one and Full Keyboard Access can reach it (ruling on
            // Task 36's conductor rows); the bordered Digest beside it stays a control of its own.
            Button {
                open(conductor)
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: conductor.name)
                        .font(.headline)
                    Text(verbatim: Lines.conductor(role: conductor.role, host: conductor.host, running: conductor.running))
                        .font(.footnote)
                        .foregroundStyle(Theme.secondary)
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("conductor-\(conductor.name)")
            if conductor.role == "steward" {
                Button {
                    digest(conductor)
                } label: {
                    Text(verbatim: Lines.stewardDigest)
                        .frame(minWidth: 44, minHeight: 44)
                }
                .buttonStyle(.bordered)
            }
        }
    }

    /// Opens the chat with `conductor` over this screen, once hera holds it; else the model's line says why.
    private func open(_ conductor: Conductor) {
        guard let model, !opening, path.last == .conductors else { return }
        opening = true
        Task {
            let chatId = await model.openChat(conductor)
            opening = false
            if let chatId, path.last == .conductors { path.append(.chat(chatId)) }
        }
    }

    /// The steward's Digest (`POST /v1/stewards/{name}/digest`): held, with no item, its line and Undo on the strip.
    private func digest(_ steward: Conductor) {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(.digest(steward: steward.name)) }
    }
}
