# Warden architecture

Warden is a client for a self-hosted Vaultwarden vault, for macOS, iOS, Chrome and the command line. All logic, cryptography and screens are Blood. Swift, Objective-C and TypeScript appear only where the operating system or browser requires an entry point, such as an AutoFill extension.

## Packages

Generic packages know nothing about Warden, so other projects can use them.

| Folder | Holds | Generic |
|---|---|---|
| `packages/cipher` | AES-CBC with HMAC, PBKDF2, RSA-OAEP and RSA signatures | yes |
| `packages/otp` | HOTP, TOTP, Steam codes, `otpauth://` parsing | yes |
| `packages/ssh` | OpenSSH keys and the SSH agent protocol | yes |
| `packages/webauthn` | software passkey authenticator | yes |
| `packages/vault` | the decrypted item types every app shows | no |
| `packages/bitwarden` | key derivation, encrypted strings, API payloads | yes, over `vault` types |
| `apps/cli` | `warden`: vault commands, background agent, MCP server | no |
| `apps/screens` | the UI shared by Mac, iPhone and the Chrome popup | no |
| `apps/desktop` | the Mac window around `apps/screens`, with sample data for now | no |

Packages have no I/O. The time, random bytes and network responses are arguments.

## Leases

`warden agent` keeps the unlocked vault in memory and listens on a Unix socket that only the user can open.

- An AI agent asks for named items, a reason and a duration. It gets a pending request, never a secret.
- A person approves with the master password. Another process of the same user can reach the socket, so reaching it is not proof of a person.
- A lease names its items, expires, can be revoked, and dies when the vault locks.
- The normal way to use a lease is `run`: Warden starts the command with the secrets in its environment and removes their values from the output. Reading a value into the model's context needs a lease that was approved for reading.
- Every request, approval, use and refusal goes to an audit log that holds item names and never values.

A process that runs as the same user and can debug other processes is outside this protection.

## Cryptography risk

Blood's cryptography is unaudited, and so is ours in `packages/cipher`. The owner chose this knowingly. Every algorithm is tested against published vectors and OpenSSL, which finds wrong results but does not prove resistance to side channels.
