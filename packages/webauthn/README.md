# webauthn

A software passkey authenticator: it makes ES256 passkeys and answers the challenges of sites that use them.

- `make_credential(key, registration)` answers `navigator.credentials.create`.
- `get_assertion(key, request)` answers `navigator.credentials.get`.
- `rp_id_allowed(rp_id, origin)` says whether a page may use a passkey. Check it before either call, with the origin the browser reports.
- `related_origin_allowed(rp_id, list, origin)` says the same for a page on another domain, from the list of origins the RP ID publishes ([related origins](https://www.w3.org/TR/webauthn-3/#sctn-related-origins)). The caller fetches the list.
- `CredentialId.parse` also reads the `b64.` IDs that 1Password exports leave behind.

`PrivateKey.from_pkcs8` and `to_pkcs8` use the form Bitwarden stores.
