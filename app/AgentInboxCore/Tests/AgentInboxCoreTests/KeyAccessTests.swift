import Foundation
import Security
import Testing
@testable import AgentInboxCore

/// The access each device key and each keychain item gets (§13.3, C4.4), which no test can watch at work here: the package's
/// test runner has no application identifier, so the data protection keychain refuses it, and hera has no biometry with which
/// to make a `roster` key.
@Suite struct KeyAccessTests {
    @Test func onlyRosterDemandsTheFacesEnrolledNow() {
        // amended for work/mac: the roster guard
        #expect(SecureEnclaveKeyFactory.flags(for: .sig, rosterGuard: .companion) == .privateKeyUsage)
        #expect(SecureEnclaveKeyFactory.flags(for: .roster, rosterGuard: .biometry) == [.privateKeyUsage, .biometryCurrentSet])
        #expect(SecureEnclaveKeyFactory.flags(for: .roster, rosterGuard: .companion) == [.privateKeyUsage, .companion])
        #expect(SecureEnclaveKeyFactory.flags(for: .roster, rosterGuard: .userPresence) == [.privateKeyUsage, .userPresence])
        #expect(Lines.approveRosterChange == "Approve this roster change")
    }

    /// The factory an iPhone and an iPad make their keys with (`SecureEnclaveKeyFactory()`) makes `roster` under Face ID with
    /// the enrolment of when it was made, as before the guard could be chosen.
    @Test func theIPhonesRosterKeyDemandsTheFacesEnrolledNow() {
        #expect(SecureEnclaveKeyFactory().rosterGuard == .biometry)
        #expect(SecureEnclaveKeyFactory.flags(for: .roster, rosterGuard: SecureEnclaveKeyFactory().rosterGuard)
                == [.privateKeyUsage, .biometryCurrentSet])
    }

    @Test func keychainItemsStayOnThisDeviceInTheDataProtectionKeychain() {
        let item = KeychainSecretStore().item("sig")
        #expect(item[kSecClass as String] as? String == kSecClassGenericPassword as String)
        #expect(item[kSecAttrService as String] as? String == "agentinbox.keys")
        #expect(item[kSecAttrAccount as String] as? String == "sig")
        #expect(item[kSecUseDataProtectionKeychain as String] as? Bool == true)
        #expect(item[kSecAttrAccessGroup as String] == nil)
        #expect(item.count == 4)
        #expect(KeychainSecretStore(service: "agentinbox.other").item("roster")[kSecAttrService as String] as? String == "agentinbox.other")

        let values = KeychainSecretStore.values(Data([1, 2]))
        #expect(values[kSecValueData as String] as? Data == Data([1, 2]))
        #expect(values[kSecAttrAccessible as String] as? String == kSecAttrAccessibleWhenUnlockedThisDeviceOnly as String)
        #expect(values.count == 2)
    }

    @Test func theMacsKeychainItemsAreTheLoginKeychainsUnderTheBuildsService() {
        let item = KeychainSecretStore(service: "agentinbox.keys.dev", dataProtection: false).item("sig")
        #expect(item[kSecAttrService as String] as? String == "agentinbox.keys.dev")
        #expect(item[kSecUseDataProtectionKeychain as String] as? Bool == false)
        #expect(item.count == 4)
        #expect(KeychainSecretStore().item("sig")[kSecUseDataProtectionKeychain as String] as? Bool == true)
    }
}
