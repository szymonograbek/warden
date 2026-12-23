# warden

The command line for a Vaultwarden vault. It also lends single items to agents, as an MCP server and as an SSH agent.

```sh
blood build warden.main -o warden
warden login https://vault.example.com ada@example.com
warden items
```

`warden --help` lists every command. `login` and `unlock` start a background agent that keeps the vault unlocked for 2 days, or for as long as `--for` says. Showing a value, changing an item and approving a lease each need the master password, typed at the terminal.

## With the Warden app on a Mac

Unlocking the app unlocks `warden` too, and starts its agent. Using the app keeps both unlocked. If `warden` isn't signed in, it uses the app's account. Requests from agents show up in the app under Agent access, where Touch ID approves them. Locking the app locks `warden`.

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

## Keep secrets out of .env

```sh
warden env import           # moves plain values into a vault item
warden run -- npm start     # reads .env and asks for the master password
```

## SSH keys

`warden ssh setup` prints the lines for `~/.ssh/config`. Each signature waits up to 60 seconds for `warden lease approve`, unless a lease covers the key.

## Files

`~/.config/warden`, or `$WARDEN_HOME`, holds the saved account (encrypted vault data), the device id, both sockets and `audit.log`. Only the user can open it. The protocol for `agent.sock` is in `packages/leases`.

## Limits

- A run lease stops secrets from ending up in a transcript by accident. A hostile command can still send them elsewhere, or print them in a form that Warden does not know.
- Any process of the same user can use an approved lease if it knows the id, and a process that can debug others can read the agent's memory.
- The requester's name on an approval comes from the operating system and shows who asks. It proves nothing.
- After an update of the app, unlocking it replaces the running agent, but not while a lease waits or is active. Without the app, the old agent stays until `warden stop`.
- Wrong passwords and wrong keys share one limit, so another process that guesses can delay your approval by up to 5 minutes.
- For SSH, the purpose is what ssh says. Warden does not verify the host key's signature.
