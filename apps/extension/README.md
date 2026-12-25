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

## Signing in for an agent

An AI agent that drives this Chrome may need to be signed in to a site. You approve it in Warden on another device, and the `warden` program on this computer passes the login to the extension. The extension keeps a connection to that program open while the computer is paired. Anywhere else the program ends at once and nothing happens.

For each sign-in Warden opens a new tab and does this:

1. It attaches Chrome's debugger to the tab and opens the login page, which must be `https` and on the approved site.
2. It types your username and a stand-in, a random text that looks like a password, and presses Enter.
3. When the page sends the stand-in in a `POST` or `PUT` to the approved site, Warden puts the real password in its place, once. The page itself never holds the real password.
4. If the site asks for a one-time code and Warden has one, it types the code. The page can read this code.
5. It detaches and leaves the tab open for the agent.

Warden tells the program how it ended: signed in, refused, no login form, failed, or a person is needed. A person is needed for a captcha, a passkey, a code Warden doesn't have, and a site that changes the password in the page before sending it. The last kind never sends the stand-in, so Warden has nothing to replace. A sign-in takes at most a minute.

Warden judges the result by what the page shows. A site that keeps its login form after a good sign-in is reported as refused, and one that asks for approval in words alone can be reported as signed in.

## What protects the vault

- The encrypted account is in `chrome.storage.local`. The vault key is only in `chrome.storage.session`, which Chrome keeps in memory and content scripts cannot read. Locking, two days without use, and closing the browser remove it. While the Warden app on the same Mac is open, the extension gets the key from it instead of asking for the password ([how](../../docs/architecture.md#the-browser-extension-and-the-mac-app)). The popup can set a shorter time. Opening the popup or a menu and filling count as use.
- The worker takes a page's address from Chrome, never from a message. A frame from another site than the page around it gets only the logins that fit both. Passkeys are answered only when every frame shares one origin. Facebook uses the passkeys of another domain, `accounts.meta.com`. Warden allows this only when that domain lists the page at `/.well-known/webauthn`, and so does Chrome.
- Overlays are Warden's own pages in iframes, in a closed shadow root in the top layer. Each works only with a ticket for the document that opened it. A choice counts only when `IntersectionObserver` v2 says that nothing covers or fades the overlay, and it has neither appeared nor moved in the last 250 ms. This answers [DOM-based extension clickjacking](https://marektoth.com/blog/dom-based-extension-clickjacking/).
- A menu opens for a press on the field or a key. It opens by itself only on the next step of a login the person just filled.
- A submitted password waits in the worker's memory until it is saved or dismissed.
- In a sign-in for an agent, the page, its scripts and other extensions that watch the tab see only the stand-in. The real password goes only to `https` addresses of the approved site. Chrome repeats a sent form when a site redirects it with 307 or 308, so Warden stops such a redirect to any other site. It also cancels a request that is still unanswered when the time is up.
- This keeps the password out of what an agent normally reads. It does not stop a program that sets out to steal it. An agent that controls Chrome through a remote debugging port can attach to anything in it, including Warden's worker, and can change requests after Warden did. An agent that can run scripts in the page can send the stand-in to a part of the approved site that shows it back. Someone who approves a sign-in trusts the site and the computer with the password.

## Permissions

| Permission | Why |
|---|---|
| all `http` and `https` sites | fields can be on any page, and the vault can be on any server |
| `storage`, `unlimitedStorage` | the encrypted vault can be larger than the usual 10 MB |
| `alarms` | syncing every five minutes and locking when unused |
| `nativeMessaging` | signing in and opening together with the Warden app, and hearing from the `warden` program when an agent needs a sign-in |
| `debugger` | signing in for an agent: replacing the stand-in with the password on its way to the site. Warden attaches only to the tab it opened for that, and Chrome shows a bar meanwhile |
| `privacy` | while you are signed in, the browser's own password manager doesn't offer to save passwords, so only Warden asks. Signing out or removing Warden gives the setting back |
| `clipboardWrite`, `clipboardRead`, `offscreen` | a copied secret is removed after a minute, only if it is still on the clipboard |

## Test

`bun run test:units` checks which requests get the password, how it is encoded and how a sign-in for an agent is judged. It needs no browser.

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
