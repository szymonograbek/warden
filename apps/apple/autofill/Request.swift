import AuthenticationServices

/// One thing the system asked Warden for, and how to answer it.
@MainActor
final class Request: ObservableObject {
    enum Want {
        case password(String)
        case code(String)
        case passkey(Signing, id: Data)
        case choice(sites: [String], codes: Bool, Signing?)
        case newPasskey(ASPasskeyCredentialRequest)
    }

    struct Signing {
        let site: String
        let hash: Data
        let verification: ASAuthorizationPublicKeyCredentialUserVerificationPreference
        let allowed: [Data]
    }

    enum Stage {
        case locked
        case choosing([Entry])
        case saving([Entry])
        case confirming(String, (String) async throws -> Void)
    }

    struct Entry: Identifiable {
        let id: String
        let name: String
        let username: String
        var isForSite = true
        var passkey: Data?
    }

    @Published var stage = Stage.locked
    @Published var isWorking = false
    @Published var problem: String?

    let want: Want
    let biometrics: String?
    private let vault = Vault.shared
    private weak var context: ASCredentialProviderExtensionContext?
    /// Whether the person proved who they are since the system asked.
    private var isProven = false

    init(_ want: Want, _ context: ASCredentialProviderExtensionContext) {
        self.want = want
        self.context = context
        biometrics = vault.kindOfBiometrics
    }

    var title: String {
        switch want {
        case .newPasskey: "Save passkey"
        case .choice(_, let codes, _): codes ? "Choose a code" : "Choose a login"
        default: "Unlock to fill"
        }
    }

    /// The site that a new passkey is for.
    var newPasskeySite: String? { if case .newPasskey(let request) = want { identity(of: request).relyingPartyIdentifier } else { nil } }

    func cancel(_ code: ASExtensionError.Code = .userCanceled) { context?.cancelRequest(withError: ASExtensionError(code)) }

    /// Answers with no screen, or tells the system that Warden needs one.
    func answerSilently() {
        if case .passkey(let signing, _) = want, signing.verification != .discouraged { return cancel(.userInteractionRequired) }
        guard vault.isOpen else { return cancel(.userInteractionRequired) }
        Task { do { try await proceed() } catch { cancel(.userInteractionRequired) } }
    }

    func start() async {
        await work {
            if self.vault.isOpen && !self.needsProof { return try await self.proceed() }
            try self.vault.load()
            if self.biometrics == nil { return }
            self.isProven = try await self.vault.unlockWithBiometrics()
            if !self.isProven { return }
            try await self.proceed()
        }
    }

    private var needsProof: Bool {
        switch want {
        case .passkey(let signing, _): signing.verification != .discouraged
        case .newPasskey: true
        case .choice(_, _, let signing): signing != nil
        case .password, .code: false
        }
    }

    func unlock(password: String) async {
        await work {
            try self.vault.unlock(password: password)
            self.isProven = true
            try await self.proceed()
        }
    }

    func confirm(password: String) async {
        guard case .confirming(_, let retry) = stage else { return }
        await work { try await retry(password) }
    }

    func choose(_ entry: Entry) async { await work { try await self.use(entry) } }

    func savePasskey(in entry: Entry?) async {
        guard case .newPasskey(let request) = want else { return }
        await work { try await self.asking(entry?.name ?? "") { try await self.make(request, in: entry, password: $0) } }
    }

    private func work(_ body: @escaping () async throws -> Void) async {
        if isWorking { return }
        isWorking = true
        problem = nil
        await Task.yield()
        do { try await body() } catch let trouble as Trouble { problem = trouble.message } catch { problem = error.localizedDescription }
        isWorking = false
    }

    private func proceed() async throws {
        switch want {
        case .password(let id), .code(let id): try await use(Entry(id: id, name: "This item", username: ""))
        case .passkey(let signing, let id):
            let known = try passkeys(signing).first { $0.passkey == id }
            guard let known else { throw Trouble(code: "no_item", message: "That passkey is no longer in the vault.") }
            try await use(known)
        case .choice(let sites, let codes, let signing): stage = .choosing(try entries(sites, codes: codes) + (signing.map(passkeys) ?? []))
        case .newPasskey(let request): stage = .saving(try logins("logins", ["address": "https://\(identity(of: request).relyingPartyIdentifier)"], codes: false))
        }
    }

    private func passkeys(_ signing: Signing) throws -> [Entry] {
        let found = try vault.ask("passkeys", ["rp_id": signing.site, "allowed": signing.allowed.map(\.base64url)])
        return (found["passkeys"] as? [Fields] ?? []).map {
            Entry(id: $0["id"] as? String ?? "", name: $0["name"] as? String ?? "", username: $0["username"] as? String ?? "", passkey: Data(base64url: $0["credential_id"]))
        }
    }

    private func logins(_ command: String, _ fields: Fields, codes: Bool) throws -> [Entry] {
        let found = try vault.ask(command, fields)["logins"] as? [Fields] ?? []
        return found.filter { !codes || $0["has_code"] as? Bool == true }.map { Entry(id: $0["id"] as? String ?? "", name: $0["name"] as? String ?? "", username: $0["username"] as? String ?? "") }
    }

    private func entries(_ sites: [String], codes: Bool) throws -> [Entry] {
        var fitting: [Entry] = []
        for site in sites { fitting += try logins("logins", ["address": site], codes: codes).filter { new in !fitting.contains { $0.id == new.id } } }
        let rest = try logins("search", ["text": ""], codes: codes).filter { new in !fitting.contains { $0.id == new.id } }
        return fitting + rest.map { Entry(id: $0.id, name: $0.name, username: $0.username, isForSite: false) }
    }

    /// Runs `body`, and once more with the master password when the item asks for it.
    private func asking(_ name: String, _ body: @escaping (String?) async throws -> Void) async throws {
        do { try await body(nil) } catch let trouble as Trouble where trouble.code == "asks_password" { stage = .confirming(name) { try await body($0) } }
    }

    private func use(_ entry: Entry) async throws {
        try await asking(entry.name) { password in
            if entry.passkey != nil { try await self.sign(entry, password) } else { try self.fill(entry, password) }
        }
    }

    private func with(_ password: String?, _ fields: Fields) -> Fields { password.map { fields.merging(["master_password": $0]) { $1 } } ?? fields }

    private func fill(_ entry: Entry, _ password: String?) throws {
        let secrets = try vault.ask("fill", with(password, ["id": entry.id, "address": "", "chosen": true]))
        if wantsCode {
            guard let code = secrets["code"] as? String else { throw Trouble(code: "no_code", message: "That login has no one-time code.") }
            context?.completeOneTimeCodeRequest(using: ASOneTimeCodeCredential(code: code))
        } else {
            context?.completeRequest(withSelectedCredential: ASPasswordCredential(user: secrets["username"] as? String ?? "", password: secrets["password"] as? String ?? ""))
        }
        noteMemory()
    }

    private var wantsCode: Bool {
        switch want {
        case .code: true
        case .choice(_, let codes, _): codes
        default: false
        }
    }

    private func sign(_ entry: Entry, _ password: String?) async throws {
        let signing: Signing
        switch want {
        case .passkey(let known, _): signing = known
        case .choice(_, _, let known?): signing = known
        default: return
        }
        guard let id = entry.passkey else { return }
        let answer = try vault.ask("use_passkey", with(password, ["rp_id": signing.site, "client_data_hash": signing.hash.base64url, "credential_id": id.base64url, "user_verified": isProven]))
        if let counting = answer["then"] as? Fields { try await vault.finish(counting) }
        guard let handle = Data(base64url: answer["user_handle"]), let signature = Data(base64url: answer["signature"]), let data = Data(base64url: answer["authenticator_data"]) else { return cancel(.failed) }
        await context?.completeAssertionRequest(using: ASPasskeyAssertionCredential(userHandle: handle, relyingParty: signing.site, signature: signature, clientDataHash: signing.hash, authenticatorData: data, credentialID: id))
        noteMemory()
    }

    private func identity(of request: ASPasskeyCredentialRequest) -> ASPasskeyCredentialIdentity { request.credentialIdentity as! ASPasskeyCredentialIdentity }

    private func make(_ request: ASPasskeyCredentialRequest, in entry: Entry?, password: String?) async throws {
        guard request.supportedAlgorithms.isEmpty || request.supportedAlgorithms.contains(.ES256) else { return cancel(.failed) }
        let identity = identity(of: request)
        var fields: Fields = [
            "rp_id": identity.relyingPartyIdentifier, "client_data_hash": request.clientDataHash.base64url, "user_handle": identity.userHandle.base64url,
            "username": identity.userName, "display_name": identity.userName, "user_verified": isProven,
            "allowed": (request.excludedCredentials ?? []).map(\.credentialID.base64url),
        ]
        if let entry { fields["id"] = entry.id }
        let made: Fields
        do {
            made = try await saved(with(password, fields))
        } catch let trouble as Trouble where trouble.code == "already_saved" {
            return cancel(.matchedExcludedCredential)
        } catch let trouble as Trouble where trouble.code == "out_of_date" {
            try await vault.finish(vault.ask("sync"))
            made = try await saved(with(password, fields))
        }
        guard let id = Data(base64url: made["credential_id"]), let attestation = Data(base64url: made["attestation_object"]) else { return cancel(.failed) }
        await context?.completeRegistrationRequest(using: ASPasskeyRegistrationCredential(relyingParty: identity.relyingPartyIdentifier, clientDataHash: request.clientDataHash, credentialID: id, attestationObject: attestation))
        noteMemory()
    }

    private func saved(_ fields: Fields) async throws -> Fields {
        let made = try vault.ask("make_passkey", fields)
        if let saving = made["then"] as? Fields { try await vault.finish(saving) }
        return made
    }

    private func noteMemory() {
        #if DEBUG
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let result = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
        if result == KERN_SUCCESS { NSLog("Warden AutoFill uses %.1f MB, at most %.1f MB", Double(info.phys_footprint) / 1_048_576, Double(info.ledger_phys_footprint_peak) / 1_048_576) }
        #endif
    }
}
