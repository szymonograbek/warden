# Warden for Chrome

A Manifest V3 extension that fills logins, one-time codes and passkeys from a Vaultwarden vault, and saves new ones. The vault, its cryptography and every decision about it are Blood (`apps/bridge`), compiled to WebAssembly. The TypeScript here talks to Chrome and to web pages.

## Build

You need `blood`, `bun` and `wasm-ld-21` (set `WASM_LD` to use another one).

```sh
cd apps/extension
bun install
bun run build                  # the core and the extension, into build/extension
bun run build --skip-core      # only the TypeScript, with the core built before
bun run check                  # types
```

## Install it unpacked

1. Open `chrome://extensions` and turn on Developer mode.
2. Choose "Load unpacked" and pick the `build/extension` folder at the root of the repository.
3. Pin Warden and click it. With the Mac app installed, choose "Connect to the Warden app" and then Connect in the app. Otherwise sign in with your server's address, email and master password.

After a rebuild, press the reload button on Warden's card and reload the open pages. Chrome 127 or newer is needed. The server needs a certificate that Chrome trusts.

## Where things are

| Folder | Runs | Does |
|---|---|---|
| `src/worker` | the service worker | owns the vault, judges every sender, locks and syncs |
| `src/content` | each page, isolated from its scripts | finds fields, opens overlays, fills |
| `src/page` | each page, among its scripts | answers `navigator.credentials` |
| `src/ui` | Warden's own pages | the menu, save prompt, passkey chooser and popup |
| `src/bridge.ts`, `src/commands.ts` | the worker | the typed way into the core |

## Filling for an agent

`warden ask SITE` on this computer hands over a login that you allowed on another device. The extension doesn't have to be signed in. It keeps a connection to the `warden` program open while this computer is signed in for agents. Anywhere else the program ends at once and nothing happens.

- Warden fills the login form in the open tabs at that login's site, as if you had picked it from the menu. It fills only the top page, not a form in a frame of it.
- The agent presses the site's button. For the next 5 minutes Warden also fills the password or one-time code that the site asks for next, each once.
- The page holds the password after that, as with every password manager. An agent that reads the field sees it.

## What protects the vault

- The encrypted account is in `chrome.storage.local`. The vault key is only in `chrome.storage.session`, which Chrome keeps in memory and content scripts cannot read. Locking, two days without use, and closing the browser remove it. While the Warden app on the same Mac is open, the extension gets the key from it instead of asking for the password ([how](../../docs/architecture.md#the-browser-extension-and-the-mac-app)). The popup can set a shorter time. Opening the popup or a menu and filling count as use.
- The worker takes a page's address from Chrome, never from a message. A frame from another site than the page around it gets only the logins that fit both. Passkeys are answered only when every frame shares one origin. Facebook uses the passkeys of another domain, `accounts.meta.com`. Warden allows this only when that domain lists the page at `/.well-known/webauthn`, and so does Chrome.
- Overlays are Warden's own pages in iframes, in a closed shadow root in the top layer. Each works only with a ticket for the document that opened it. A choice counts only when `IntersectionObserver` v2 says that nothing covers or fades the overlay, and it has neither appeared nor moved in the last 250 ms. This answers [DOM-based extension clickjacking](https://marektoth.com/blog/dom-based-extension-clickjacking/).
- A menu opens for a press on the field or a key. It opens by itself only on the next step of a login the person just filled.
- A submitted password waits in the worker's memory until it is saved or dismissed.
- A login for an agent stays in the worker's memory for at most 5 minutes, and is filled only at its own sites.

## Permissions

| Permission | Why |
|---|---|
| all `http` and `https` sites | fields can be on any page, and the vault can be on any server |
| `storage`, `unlimitedStorage` | the encrypted vault can be larger than the usual 10 MB |
| `alarms` | syncing every five minutes and locking when unused |
| `nativeMessaging` | signing in and opening together with the Warden app, and hearing from the `warden` program when an agent may use a login |
| `privacy` | while you are signed in, the browser's own password manager doesn't offer to save passwords, so only Warden asks. Signing out or removing Warden gives the setting back |
| `clipboardWrite`, `clipboardRead`, `offscreen` | a copied secret is removed after a minute, only if it is still on the clipboard |

## Test

`test/browser.live.ts` drives a real Chrome with an empty profile against the test server in `SERVER` and pages it serves itself. Branded Chrome may refuse to load extensions this way, so use Chrome for Testing.

```sh
CHROME=/path/to/chrome-for-testing \
NODE_EXTRA_CA_CERTS=/path/to/ca.pem \
TEST_TLS=/folder/with/key.pem-and-cert.pem \
SERVER=https://localhost:PORT EVIDENCE=/folder/for/screenshots-and-log \
bun run test
```

With `WARDEN` set to the `warden` program and `WARDEN_HOME` to the folder of an unlocked agent on the same account, it also checks signing in and opening together with the app. That locks the agent at the end.

`ONLY='passkey|split'` runs the steps whose names match, on a session kept in `build/test-session.json`. Vaultwarden allows about one sign-in a minute, so prefer it while working. The test removes the items it made and leaves its Chrome profiles in the temporary folder.
