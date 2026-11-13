import Foundation
import AgentInboxCore
import AgentInboxFixtures

/// The sessions of C3.7's example fleet, which `fleet-full.json` holds, by what each one is there.
enum FleetIDs {
    /// On hera, waiting on John: its open item is C1.7's first example.
    static let ares = "0a1b2c3d-1794000000"
    /// On hera, a Positron session at work.
    static let positron = "9b8a7c6d-1794005000"
    /// The director's session.
    static let director = "3c4d5e6f-1794001200"
    /// The session of the steward `nix-steward`.
    static let steward = "5e6f7a8b-1794003600"
    /// On andoria-08, a background workflow running.
    static let andoria = "7f6e5d4c-1794002400"
    /// On clio, which is unreachable: as of its last listing.
    static let clio = "1a2b3c4d-1794000600"
}

/// The fixtures' now, 2026-11-07T22:20:05Z: where `TestClock` starts, and `fleet-full.json`'s `at`.
let fleetT0 = Date(timeIntervalSince1970: 1_794_090_005)

/// Two Fleet views' names, by which each tells the model the rows it shows.
let fleetViewA = UUID(), fleetViewB = UUID()

/// hera's zone in the contracts' examples, in which a test reads a time: 20:14Z is `12:14`.
let losAngeles = TimeZone(identifier: "America/Los_Angeles")!

/// C3.7's example snapshot, as `fleet-full.json` holds it and the manifest `fleet-basic` serves it.
func fullFleet() -> FleetResponse {
    try! WireCoding.decoder.decode(FleetResponse.self, from: Fixtures.data("fleet-full"))
}

/// A client of `t` with the tests' identity, no journal and `clock`'s time.
func fleetClient(_ t: any HTTPTransport, _ clock: TestClock) -> GatewayClient {
    GatewayClient(transport: t, identity: TestIdentity(), journal: nil, now: { clock.now })
}

/// A fleet model over `t` with the tests' identity and `clock`'s time, whose offline line is `Offline`.
@MainActor
func fleetModel(_ t: any HTTPTransport, _ clock: TestClock, mayRead: @escaping @MainActor () -> Bool = { true }) -> FleetModel {
    FleetModel(client: fleetClient(t, clock), now: { clock.now }, offlineLine: { "Offline" }, mayRead: mayRead)
}
