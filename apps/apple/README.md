# Warden for Mac and iPhone

One Blood package draws every screen and keeps the vault on both platforms. Objective-C covers what only Apple's frameworks can do, and one small Swift extension fills passwords, codes and passkeys.

| Path | What it holds |
| --- | --- |
| `app.blood` | what the app does with each message, on both platforms |
| `worker.blood` | the vault's own thread |
| `mac.blood`, `mac_menus.blood` | the Mac window, Quick Access, menus and the menu bar item |
| `phone.blood` | the iPhone screen: safe areas, keyboard, VoiceOver |
| `native/` | Keychain, Touch ID and Face ID, pasteboard, app entry points |
| `autofill/` | the AutoFill extension, for Mac and iPhone. Its logic is in `apps/bridge` |
| `signing/` | one file for each way to sign |
| `ui_tests/` | tests that use the iPhone app and Safari in a simulator |

## Build

You need Blood, Xcode 26 or later, and `brew install xcodegen`.

```sh
cd apps/apple
./build.sh mac --release
./build.sh simulator
./build.sh iphone --release
```

The last line of the output is the path of `Warden.app`. `WARDEN_SIGNING` picks who signs it:

| Value | Needs | Touch ID and Face ID | AutoFill |
| --- | --- | --- | --- |
| `local` (default) | nothing | simulator only | simulator only |
| `team` | the free personal team F43U35GPD2 | yes | no: Apple gives it only to paid memberships |
| `member` | the same team with a paid Apple Developer Program membership | yes | yes |

To use another team, change `DEVELOPMENT_TEAM` in `signing/team.yml`.

## Install on your Mac

```sh
./install.sh mac
```

It builds the app, replaces the one in `/Applications` and opens it. Your vault and settings stay. Without an Apple account macOS takes each build for a new app, so Warden asks for the master password once after an update. Until then the old agent keeps answering `ssh` and `git`, and the new one takes over the apps you allowed.

For Touch ID, sign it with your team. Do this once:

1. In Xcode, open Settings, then Apple Accounts, and sign in.
2. Run `WARDEN_SIGNING=team ./build.sh mac --release`. If it stops at signing, that is expected the first time.
3. Open `Warden.xcodeproj`, choose the scheme WardenMac and the destination My Mac, and press Run. Xcode registers this Mac and makes the profile.

After that, `WARDEN_SIGNING=team ./install.sh mac` works by itself. An app signed by a free team stops opening after 7 days, also on a Mac.

## Install on your iPhone

1. On the iPhone, turn on Developer Mode in Settings, under Privacy & Security. Connect it with a cable.
2. In Xcode, open Settings, then Apple Accounts, and sign in.
3. Unlock the iPhone and run this in Terminal:

   ```sh
   ./install.sh iphone
   ```

4. The first time, open Settings on the iPhone, then General, then VPN & Device Management, and trust your developer certificate.

An app signed by a free team stops opening after 7 days. Run the command again to renew it. With several iPhones, add the name of one.

## Turn on AutoFill

This needs a build signed with `WARDEN_SIGNING=member`. Open Warden and sign in once first.

- **iPhone:** Settings, General, AutoFill & Passwords. Turn on Warden.
- **Mac:** System Settings, General, AutoFill & Passwords. Turn on Warden.

Warden gives the system the site, username and item ID of each login after every sync, so suggestions show up without opening it. No password, code or key is in that list.

## `warden` in the terminal and for agents

The Mac app brings the `warden` command and starts its agent when you unlock. To use it in a terminal, link it into a folder in your `PATH`:

```sh
ln -s /Applications/Warden.app/Contents/Helpers/warden /opt/homebrew/bin/warden
```

An MCP client can point straight into the app:

```json
{ "mcpServers": { "warden": { "command": "/Applications/Warden.app/Contents/Helpers/warden", "args": ["mcp"] } } }
```

Requests show up as a number in the menu bar and under Agent access. For SSH keys and Chrome, Warden comes to the front. For anything else, and when an app you didn't allow asks again within ten minutes, you get a notification if macOS may show it. `apps/cli/README.md` describes the command.

"Hide from Menu Bar" in the menu of that icon hides it, and the number with it. "Show in Menu Bar" in the Warden menu brings it back.

Warden opens by itself when you log in, without showing its window, so that `ssh` and agents work after a restart. "Open at Login" in the Warden menu turns that off. It is the file `~/Library/LaunchAgents/com.ograbek.warden.login.plist`, because macOS offers its newer way only to apps signed with an Apple account. A build outside an Applications folder doesn't add it.

## Test

`blood test apps/apple --release` covers the shared logic. The tests in `ui_tests` need a throwaway Vaultwarden with the account in `ui_tests/Warden.swift`, and a simulator that trusts its certificate:

```sh
./build.sh simulator
xcrun simctl keychain booted add-root-cert ca.pem
TEST_RUNNER_WARDEN_SERVER=https://localhost:PORT xcodebuild test-without-building -project Warden.xcodeproj -scheme WardenPhone \
    -derivedDataPath ../../build/apple/xcode -destination 'platform=iOS Simulator,name=iPhone 17 Pro' \
    -only-testing:WardenPhoneTests/PhoneTests
```

`test05Offline` expects the server to be out of reach, so run it by itself.

`AutoFillTests` uses the account that `PhoneTests` signed in to, so run it after them, in its own command. It also needs the test page, with a certificate for `site.localhost` that the simulator trusts:

```sh
python3 ui_tests/site/serve.py cert.pem key.pem
```

It prints its port. Pass it on as `TEST_RUNNER_WARDEN_SITE=https://site.localhost:PORT`.

Run them on iOS 26.5. The iOS 27.0 simulator can't start the system service that holds suggestions ([others see calls to it hang](https://github.com/JunWeiUp/PasswordVault/pull/44)). Safari on iOS 18.6 doesn't suggest codes, and other password managers [report trouble with codes on iOS 18](https://developer.apple.com/forums/thread/771948) too.

A debug build of the Mac app reads these variables, and a release build ignores them: `WARDEN_FOLDER` (where the account is kept), `WARDEN_CA_FILE` (a certificate to trust), `WARDEN_SHARE_SCREEN` (lets screenshots show the window) and `WARDEN_DRIVE` (a file of input to play, see `native/drive_mac.m`).
