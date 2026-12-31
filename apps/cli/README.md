# warden

The command line for a Vaultwarden vault. It also lends single items to agents, as an MCP server and as an SSH agent.

```sh
blood build warden.main -o warden
warden login https://vault.example.com ada@example.com
warden items
```

`warden --help` lists every command. `login` and `unlock` start a background agent that keeps the vault unlocked for 2 days, or for as long as `--for` says. Showing a value, changing an item and approving a lease each need the master password, typed at the terminal.

## With the Warden app on a Mac

Unlocking the app unlocks `warden` too, and starts its agent. Using the app keeps both unlocked. If `warden` isn't signed in, it uses the app's account. Requests from agents show up in the app under Agent access, where Touch ID or the master password approves them. For SSH and Chrome one click is enough. Locking the app locks `warden`.

The app starts its own copy of this program, at `Warden.app/Contents/Helpers/warden`. To use that copy in a terminal, link to it from a folder in your `PATH`.

## Lend items to an agent

```sh
warden lease request GitHub --reason "open a pull request" --for 1h --wait
warden lease approve        # a person, in another terminal
warden run --lease ID --env GH_TOKEN=warden://GitHub/token -- gh pr create
```

`run` puts the values in the command's environment and replaces them with a placeholder in its output, also when they are base64, URL-encoded or JSON-escaped. A lease made with `--read` lets the agent see the values themselves.

For an MCP client:

```json
{ "mcpServers": { "warden": { "command": "warden", "args": ["mcp"] } } }
```

## Agents on any machine

An agent on any Linux or Mac computer can ask for a login or a key. The request shows in Warden on every device of yours that is open, and an answer on one settles it on the others.

You share one "Agents" folder with an account made for the agents. **Always allow** puts a copy of the login or key in that folder, and it then works on every agent machine, also when none of your devices is on. **Take back** removes it. Requests and what you allow once go through the same folder, so nothing else has to run on your server.

1. In Warden, open **Agent access**, press **Set up** and choose an email for the agents' account. It must not have an account yet.
2. Warden shows a `warden login SERVER EMAIL --agents` command. Run it once on each agent machine, with Warden open on a device. It needs `openssl` the first time, when it makes the account. If your server sends mail, the account first gets an invitation. Open its link, make the account there, and then run the command. If you ran the command first, open the link and then sign in on the web page in the same tab.

Then an agent needs one command. It asks, waits up to 10 minutes and goes on by itself:

```sh
warden ask reddit.com --reason "read the new messages"
warden ask --env GH_TOKEN=warden://GitHub/token --reason "open a pull request" -- gh pr create
warden ask --print GitHub/token --reason "why the agent has to see it"
```

- With a website, Warden fills the login form that is open in Chrome on that machine. The agent opens the page first and presses the site's button itself. This needs [Warden's extension](../extension/README.md#filling-for-an-agent), which doesn't have to be signed in. If Chrome uses a profile folder of its own, add `--chrome-folder PATH` to the login command.
- With `--env`, the command runs with the key, and Warden hides the key in the output.
- `--print` shows the value to the agent. Warden marks it as exposed.

When a command is cut off, the agent runs it again and gets the same answer. The person isn't asked twice.

When nothing matches a request, or the wrong item does, press **Search your vault** or **Search for another item** in the request and pick the item it gets. The search stays on your device. The agent gets that one item and never learns the names of the others. With **Always allow**, the item also answers the name the agent used, until you take it back.

A login that has websites saved is filled only at those, and the request says so when you pick a login of another site. A login with no website is filled at the site the agent asked for.

To tell an agent about it, put this in its instructions: "For a login or an API key, use `warden ask --help`. Never ask for a password in the chat."

### Exposed values

Warden marks a password or key that ended up in an agent's transcript. You see it under Agent access and on the item, and the mark goes away once you change the value. Warden stores where and when, never the value.

- `--print` marks the value before it shows it.
- Each `warden ask` also searches the transcripts of Claude Code and Codex on that machine that changed since the last time, for the values that are always allowed.

It can't catch:

- a value allowed once that slipped in another way than `--print`
- a value shorter than 8 characters, or one that was encoded, split or shown in a screenshot
- transcripts of other agents, and of agents that run elsewhere, such as on the web
- a transcript that didn't change since the last check, and one from before the machine signed in
- anything after the last `warden ask`, until the next one
- a value read through a lease on your own machine, as under [Lend items to an agent](#lend-items-to-an-agent)

## Keep secrets out of .env

```sh
warden env import           # moves plain values into a vault item
warden run -- npm start     # reads .env and asks for the master password
```

## SSH keys

Warden can be the SSH agent of your Mac or Linux computer, for `ssh`, `git push` and signed commits, in a terminal and in other apps.

1. `warden ssh setup` prints two lines. Put them at the top of `~/.ssh/config`. If another agent is there, such as 1Password's `IdentityAgent`, remove it, because ssh uses the first one.
2. `warden ssh git` prints four `git config --global` commands that sign every commit with the SSH key in your vault. With several keys, add the name of one. They replace 1Password's `op-ssh-sign`. Add the same key to GitHub as a signing key.

Git signs through `ssh-keygen`, which ignores `~/.ssh/config`, and apps outside a terminal don't know Warden's socket. So git calls `warden` instead, and Warden runs `ssh-keygen` with the socket set.

The first time an app needs a key, Warden comes to the front and names the app. **Allow** takes one click. Until the vault locks, that app and the programs it starts can use every SSH key without asking. That also holds after a restart of the computer or an update of Warden. Agent access lists the allowed apps, and **Revoke** takes one back. Without the Warden app, `warden lease approve` answers in a terminal.

- While the vault is locked, `ssh` and `git` fail at once. For a commit, Warden also says why.
- A request that nobody answers fails after 60 seconds.
- Keys come from the copy of the vault on this computer, so no connection to the server is needed.
- A request that another computer sends through `ssh -A` is asked for each time, for one signature.
- On a Mac, a request from someone who is logged in to that Mac over SSH is refused at once, also when an app is allowed or a lease covers the key. Agent access shows it as "An SSH login to this Mac was refused".

## Files

`~/.config/warden`, or `$WARDEN_HOME`, holds the saved account (encrypted vault data), the device id, both sockets and `audit.log`. `approved-apps` lists the apps that may use SSH keys, sealed with the vault's key, until the vault locks. A machine that is signed in for agents keeps that account in `agents-account.json`. Only the user can open the folder. The protocol for `agent.sock` is in `packages/leases`.

## Limits

- A run lease stops secrets from ending up in a transcript by accident. A hostile command can still send them elsewhere, or print them in a form that Warden does not know.
- Any process of the same user can use an approved lease if it knows the id, and a process that can debug others can read the agent's memory.
- The requester's name on an approval comes from the operating system and shows who asks. It proves nothing.
- After an update of the app, unlocking it replaces the running agent, but not while a request waits or a lease on items is active. Without the app, the old agent stays until `warden stop`.
- Wrong passwords and wrong keys share one limit, so another process that guesses can delay your approval by up to 5 minutes.
- `warden ask` prevents accidents, where a secret ends up in a transcript without anyone meaning it to. It doesn't stop an agent that sets out to get them: it can read a filled field in the page, or use `--print`.
- Every agent machine reads everything in the Agents folder, and so does whoever can read `agents-account.json`. Put nothing there that no agent should have.
- One tap allows a request, without Touch ID, also for an item that asks for the master password.
- Warden finds the folder by its name. If you rename the "Agents" organization, agents stop working until you name it that again.
- If you answer on two devices within about a second, both answers may count.
- A secret that was given out stays known to whoever got it, also after **Take back**. Change it if you no longer trust the machine.
- Other Bitwarden apps show the copies in the Agents folder as second items.
- An app is known by its path, as the operating system tells it. Allowing Terminal or an editor allows everything that runs in it, also an AI agent.
- A program that no longer has its app as a parent, such as one in `tmux`, counts as an app of its own.
- Warden recognises an SSH login by `sshd` or `sshd-session` above the program that asks. It prevents a wrong click and doesn't stop a program that hides where it came from. These look like local apps, and Warden asks for them as usual:
  - `tmux`, `screen` and `mosh`, and anything else that goes on in the background without the login, such as a remote editor's server. If you allow `tmux`, that also covers whoever attaches to it over SSH.
  - An app or job that the login starts through macOS, with `open` or `launchctl`.
  - A login through a server that isn't OpenSSH, such as Tailscale SSH.
- Each signature counts as use of the vault. An app that fetches in the background keeps the vault open past the 2 days, until you lock it.
- If the server can't be reached at all, the app may show a request some seconds late.
- For SSH, the purpose is what ssh says. Warden does not verify the host key's signature.
