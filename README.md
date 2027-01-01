<p align="center"><img src="assets/icon.svg" width="88" height="88" alt=""></p>

<h1 align="center">Warden</h1>

<p align="center">Your passwords, on your own server.<br>For Mac, iPhone, Chrome and the terminal.</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/mac-dark.webp">
  <img src="docs/images/mac-light.webp" alt="Warden on a Mac: the vault's sidebar, the list of items, and a login with its password, one-time code and passkey">
</picture>

Warden is a password manager for people who run their own [Vaultwarden](https://github.com/dani-garcia/vaultwarden). Your vault stays on your server, and Warden fills your passwords, one-time codes and passkeys from it.

## Everything in one place

Logins, one-time codes, passkeys, cards, notes, identities, bank accounts, passports, driver licenses and SSH keys. Search finds an item as you type, and ⌘⇧Space opens Quick Access over any Mac app. Without a connection, you can still open and read your vault.

## Sign in without typing

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/browser-dark.webp">
  <img src="docs/images/browser-light.webp" alt="Warden's menu under an email field, offering two saved logins" width="720">
</picture>
</p>

Click a field, pick a login, done. Warden fills the password, offers the one-time code on the next step, signs in with passkeys and saves new logins as you make them.

If you use the Mac app, connect the browser to it with one click. You don't type your server, email or master password again.

## The same vault on your phone

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/iphone-dark.webp">
  <img src="docs/images/iphone-light.webp" alt="Warden on an iPhone: the lock screen, the list of items and a login">
</picture>

Unlock with Face ID. Your vault stays open while you use it and locks after two days without use, or whenever you lock it.

## Let AI agents help, on your terms

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/agents-dark.webp">
  <img src="docs/images/agents-light.webp" alt="Agent access: two agents ask for items, each with a reason and a time limit">
</picture>

An agent asks for the items it needs, says why and for how long. You approve or deny it, and you can take access back at any time. By default the agent can use a password in a command without seeing it.

Agents on any machine can ask too, for a login in their browser or a key for a command. You answer on your Mac or iPhone, once or for always. If a password or key ends up in an agent's transcript, Warden marks it so that you can change it. [Set it up](apps/cli/README.md#agents-on-any-machine).

The `warden` command also keeps secrets out of `.env` files and is the SSH agent for the keys in your vault: `ssh`, `git push` and signed commits. [See what it can do](apps/cli/README.md).

## Get Warden

You build Warden yourself. You need a Vaultwarden server with HTTPS, a Mac with Xcode 26, [Blood](https://github.com/anomalyco/blood) and `brew install xcodegen jq`.

```sh
git clone https://github.com/szymonograbek/warden.git
cd warden/apps/apple
./install.sh mac       # builds Warden and puts it in Applications
./install.sh iphone    # builds it and installs it on your iPhone
```

- [Mac and iPhone](apps/apple/README.md): first-time setup, Touch ID and AutoFill
- [Chrome](apps/extension/README.md): build the extension and add it
- [Terminal](apps/cli/README.md): the `warden` command

With a free Apple account, the iPhone app runs for 7 days before you install it again. Filling passwords in other iPhone and Mac apps needs a paid Apple Developer membership.

## Before you trust it

Warden is a personal project. It has its own cryptography, written in Blood, and nobody has audited it. Your vault is encrypted on your device before it goes to your server, and Warden sends it nowhere else.

## For developers

Everything except the thin layers that Apple and Chrome require is written in [Blood](https://github.com/anomalyco/blood). `packages/` holds the parts, most of them usable in other projects, and `apps/` holds what you run. [How it fits together](docs/architecture.md). It needs Blood 0.0.28.

```sh
blood check
blood test --all-reaching
```

Blood 0.0.28 links the tests of `apps/apple` together with calls into Apple's frameworks that they never make, and refuses them. Test with `--release` on a Mac and with `BLOOD_TEST_CC=clang` on Linux.
