# webauthn

A software passkey authenticator: it makes ES256 passkeys and answers the challenges of sites that use them.

- `make_credential(key, registration)` answers `navigator.credentials.create`.
- `get_assertion(key, request)` answers `navigator.credentials.get`.
- `page_access(rp_id, origin, related_origins)` says whether a page may use a passkey. Check it before either call, with the origin the browser reports. It answers `NeedsList` when only the list of [related origins](https://www.w3.org/TR/webauthn-3/#sctn-related-origins) that the RP ID publishes can tell. The caller fetches that list and asks again.
- `CredentialId.parse` also reads the `b64.` IDs that 1Password exports leave behind.

`PrivateKey.from_pkcs8` and `to_pkcs8` use the form Bitwarden stores.
