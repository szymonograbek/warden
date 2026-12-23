import AuthenticationServices
import SwiftUI

#if os(macOS)
private typealias Host = NSHostingController
#else
private typealias Host = UIHostingController
#endif

@objc(WardenProvider)
final class Provider: ASCredentialProviderViewController {
    private var shown: Request?

    private func show(_ want: Request.Want) {
        let request = Request(want, extensionContext)
        shown = request
        let host = Host(rootView: Picker(request: request))
        addChild(host)
        host.view.frame = view.bounds
        #if os(macOS)
        host.view.autoresizingMask = [.width, .height]
        view.addSubview(host.view)
        preferredContentSize = CGSize(width: 420, height: 480)
        #else
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        #endif
    }

    #if os(macOS)
    override func loadView() { view = NSView(frame: CGRect(x: 0, y: 0, width: 420, height: 480)) }
    #endif

    /// Face ID and Touch ID refuse to ask before this.
    #if os(macOS)
    override func viewDidAppear() {
        super.viewDidAppear()
        start()
    }
    #else
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        start()
    }
    #endif

    private func start() { Task { await shown?.start() } }

    private func addresses(_ sites: [ASCredentialServiceIdentifier]) -> [String] { sites.map { $0.type == .URL ? $0.identifier : "https://\($0.identifier)" } }

    private func want(_ request: any ASCredentialRequest) -> Request.Want? {
        if let passkey = request as? ASPasskeyCredentialRequest, let identity = passkey.credentialIdentity as? ASPasskeyCredentialIdentity {
            let signing = Request.Signing(site: identity.relyingPartyIdentifier, hash: passkey.clientDataHash, verification: passkey.userVerificationPreference, allowed: [identity.credentialID])
            return .passkey(signing, id: identity.credentialID)
        }
        guard let id = request.credentialIdentity.recordIdentifier else { return nil }
        return request.type == .oneTimeCode ? .code(id) : .password(id)
    }

    override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) { show(.choice(sites: addresses(serviceIdentifiers), codes: false, nil)) }

    override func prepareOneTimeCodeCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) { show(.choice(sites: addresses(serviceIdentifiers), codes: true, nil)) }

    override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier], requestParameters: ASPasskeyCredentialRequestParameters) {
        let signing = Request.Signing(site: requestParameters.relyingPartyIdentifier, hash: requestParameters.clientDataHash, verification: requestParameters.userVerificationPreference, allowed: requestParameters.allowedCredentials)
        show(.choice(sites: addresses(serviceIdentifiers), codes: false, signing))
    }

    override func provideCredentialWithoutUserInteraction(for credentialRequest: any ASCredentialRequest) {
        guard let want = want(credentialRequest) else { return extensionContext.cancelRequest(withError: ASExtensionError(.credentialIdentityNotFound)) }
        Request(want, extensionContext).answerSilently()
    }

    override func prepareInterfaceToProvideCredential(for credentialRequest: any ASCredentialRequest) {
        guard let want = want(credentialRequest) else { return extensionContext.cancelRequest(withError: ASExtensionError(.credentialIdentityNotFound)) }
        show(want)
    }

    override func prepareInterface(forPasskeyRegistration registrationRequest: any ASCredentialRequest) {
        guard let passkey = registrationRequest as? ASPasskeyCredentialRequest, let identity = passkey.credentialIdentity as? ASPasskeyCredentialIdentity else { return extensionContext.cancelRequest(withError: ASExtensionError(.failed)) }
        show(.newPasskey(passkey, identity))
    }
}
