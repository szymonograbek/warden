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
| `packages/dotenv` | reads and edits `.env` files, keeping comments and layout | yes |
| `packages/generator` | random passwords and word passwords | yes |
| `packages/site` | which part of a host is one site, from the Public Suffix List | yes |
| `packages/vault` | the decrypted item types every app shows | no |
| `packages/bitwarden` | key derivation, encrypted strings, API payloads | yes, over `vault` types |
| `packages/autofill` | which logins and passkeys belong to a page | no |
| `packages/session` | sign-in, sync, changes and the encrypted account file | yes, for any Bitwarden server |
| `packages/connection` | sends `session` requests over HTTPS | yes, for any Bitwarden server |
| `packages/leases` | the protocol, types and socket client for the `warden` agent | no |
| `packages/lookup` | finds an item by name and one of its fields | no |
| `packages/asks` | what agents on other machines ask, the sealed answers, and the record of what is always allowed | no |
| `apps/bridge` | the vault behind JSON commands, for the Chrome extension and the Apple AutoFill extensions | no |
| `apps/extension` | the Chrome extension, thin TypeScript around `apps/bridge` | no |
| `apps/client` | carries out what the screens ask for, on the account kept on this device | no |
| `apps/cli` | `warden`: vault commands, background agent, MCP server, and the relay for agents on other machines | no |
| `apps/screens` | the UI shared by Mac and iPhone | no |
| `apps/apple` | the Mac app, the iPhone app and their AutoFill extensions | no |
| `apps/desktop` | the screens with sample data and no vault, to look at a design or take pictures | no |

Packages have no I/O, except `connection` and the socket client in `leases`. The time and network responses are arguments, and random bytes come from the `std.sys.Random` service.

## On this device

`session.SavedAccount` is one text file: the server's address, the email, the wrapped user key, the refresh token sealed with the user key, and the last sync. Nothing in it opens without the master password, so the vault unlocks without a connection. The user key itself is kept only where the system guards it: the Keychain, or Chrome's in-memory session storage.

One rule decides when the vault locks: two days without use, or the person locks it. Closing the app, a restart, a sleeping Mac and a locked screen don't. The system's own lock guards an open vault, so anyone who can use the unlocked device can open it.

- `App.used_at` in `apps/apple` is when the vault was last used. Every job carries it to the vault's thread, and news from the agent brings back what agents, ssh and Chrome used.
- `Client.mark_used` keeps the key and its deadline in a Keychain item that opens without asking while the device is unlocked, and gives the agent the same deadline. `Client.resume` opens the vault from it at the next start. Locking deletes it.
- A second Keychain item, behind Touch ID or Face ID, opens the vault after it has locked.
- Chrome keeps no key on disk. It gets the key from the agent, as the next section says.

## The browser extension and the Mac app

The Mac app signs the extension in, and then an open app opens it, also after the browser restarts. The browser here is Google Chrome or Ardia: `leases.browsers` lists them.

1. The app writes `NativeMessagingHosts/com.ograbek.warden.json` in each browser's folder, so the browser may start the app's `warden` for Warden's extension only.
2. "Connect to the Warden app" in the popup starts `warden`, which brings the app to the front and asks the agent. The agent checks that the browser started it, by its code signature, and holds the question like a lease until the person clicks Connect in the app. The answer is the saved account without items and the user key, once. Both programs then use one sign-in on the server, as the app and its agent already do. The extension reads the items from the server and keeps nothing when that fails.
3. After the extension was opened once, it keeps `session.browser_link` on disk. The link is derived from the user key, one way.
4. When the person opens a menu or the popup of a locked extension, it sends the link through `warden` to the agent. The agent answers with the user key when the vault is open, the link fits, and the process that started `warden` is the browser by its code signature.

Asking counts as use, and the extension also asks once an hour while it is used. A page load never asks, so browsing alone keeps nothing open. After the Lock button, or a time in the popup shorter than two days, the extension waits for the master password or for a new approval in the app.

Whoever can read the browser's profile has the link, but still needs the browser with an extension of Warden's identity to use it. On Linux only the process name is checked.

## Apple apps

The vault runs on its own thread, because unlocking takes a second and the network can take a minute. `apps/apple/worker.blood` receives effects from the screens and sends back answers. When the app locks, an answer that was already on its way is dropped.

AutoFill is a separate process that the system starts, and Blood can't draw inside it, so its picker is SwiftUI. It reads the same account file through `apps/bridge` and gets the vault key from the shared Keychain group behind Touch ID or Face ID. After each sync the app gives the system the site, username and item ID of each login for its suggestions, and no secret.

The iPhone app and AutoFill send requests with Apple's `NSURLSession`. The Mac app and `warden` use Blood's HTTP client, which needs a server with TLS 1.3 and IPv4.

## Changes

The screens show a change at once, then `client` sends it. A refused change puts the stored item back. When another device changed the item first, saving is refused once with an explanation, and saving the same edit again replaces the other version.

An item keeps the format it was stored in. New items on an account with a newer key use Bitwarden's sealed format.

## Leases

`warden agent` keeps the unlocked vault in memory and listens on a Unix socket that only the user can open.

- An AI agent asks for named items, a reason and a duration. It gets a pending request, never a secret.
- A person approves with the master password, or in the Warden app with Touch ID or the master password. Another process of the same user can reach the socket, so reaching it is not proof of a person.
- A lease names its items, expires, can be revoked, and dies when the vault locks.
- The normal way to use a lease is `run`: Warden starts the command with the secrets in its environment and removes their values from the output. Reading a value into the model's context needs a lease that was approved for reading.
- Every request, approval, use and refusal goes to an audit log that holds item names and never values.

The Mac app and the agent work as one:

- `apps/client` talks to the agent through its `Agent` service. `LocalAgent` is the real one, and `NoAgent` is for the iPhone. A call gives up after two seconds, and a missing agent only means that there is nothing to show.
- Unlocking the app starts the agent from `Warden.app/Contents/Helpers/warden` and unlocks it. Using the app moves the agent's deadline, and what the agent reads out moves the app's. An agent that a terminal gave less time is left alone. Locking the app locks the agent. Quitting the app leaves the agent as it is.
- An agent notices when its program file was replaced and says so in its status. At the next unlock the app stops it and starts the new one, unless a lease waits or is active.
- The app proves itself with the vault's user key, which it holds after Touch ID. Whoever has that key can already open the whole vault, so it is worth as much as the master password. The agent compares it in constant time, and wrong keys count as wrong passwords, so guessing either makes both wait.
- When the agent has no account, the app gives it the saved account and the key, so `warden` needs no second sign-in. An agent that is signed in to another account gets no key.
- The app shows requests, leases and the last 50 events from the audit log.

A process that runs as the same user and can debug other processes is outside this protection.

## Agents on other machines

A lease works where the vault is open. On any other machine, the agent asks through a relay at the vault's own address, under `/warden/v1`.

- `warden relay serve` keeps waiting asks in memory: 30 seconds after the machine last polled, and 20 for each machine. Losing them in a restart costs nothing, because the machine sends its ask again.
- The devices read the waiting asks every two seconds while Warden is open. The first answer ends the ask, so it leaves the other devices too.
- An ask and its answer are sealed for the machine and the person's devices. `packages/asks` says which key opens what.
- The relay has its own Vaultwarden account, a member of the organization "Warden agents" that Warden makes. It reads one collection, which holds one copy for each login or key that is always allowed. For each ask the relay syncs that account again, so what was taken back stops at once, and without Vaultwarden nothing is given out.
- The record of machines and rules is the item "Warden agent access" in the person's own vault, hidden from every list. The collection is only made from it: after each sync a device writes what is missing, removes what is extra and updates changed passwords.
- For an always-allowed ask, the relay recognizes a code in it, opens the copy and seals the answer for the machine. An allowed-once secret never opens there.

To sign in, `warden sign-in` hands the login to the extension in Chrome on the same machine, through the socket of the native messaging program that Chrome started. [What the extension does with it](../apps/extension/README.md#signing-in-for-an-agent).

The separate account limits what a broken-into server gives away to what is always allowed. It is not end-to-end for those: whoever controls the relay's server reads them.

## Cryptography risk

Blood's cryptography is unaudited, and so is ours in `packages/cipher`. The owner chose this knowingly. Every algorithm is tested against published vectors and OpenSSL, which finds wrong results but does not prove resistance to side channels.
