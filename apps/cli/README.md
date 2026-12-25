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

## Agents on other machines

An agent on any Linux or Mac computer can ask for a login or a key. The request shows in Warden on every device of yours that is open, and an answer on one settles it on the others. **Allow once** gives the secret to that one request. **Always allow** also works later, when none of your devices is on. The agent gets a signed-in browser tab, or a command that ran with the key, and not the secret.

It takes a small relay beside your Vaultwarden, and an account for the agents that can read only what you always allow.

1. In Warden, open **Agent access**, press **Set up** and choose an email for the agents' account. It must not have an account yet.
2. Warden shows a `warden relay setup` command. Run it on the server. It needs `openssl`. If your server sends mail, the agents' account first gets an invitation. Open its link, make the account with a long password, and add `--registered` to the command.
3. Keep `warden relay serve` running there, as the user that ran the setup. It listens on `127.0.0.1:8087`. A systemd unit can be as short as this:

   ```ini
   [Service]
   User=warden-relay
   ExecStart=/usr/local/bin/warden relay serve
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```

4. Send `/warden/` of the vault's address to it, and leave the rest as it is. In Caddy:

   ```
   handle /warden/* {
       reverse_proxy 127.0.0.1:8087
   }
   ```

   In nginx: `location /warden/ { proxy_pass http://127.0.0.1:8087; }`

5. On the agent's machine, run `warden pair https://vault.example.com`. In Warden, press **Pair a machine** and paste the code it shows. The code holds no secret.

Then the agent uses either of these, or `warden mcp`, which offers the same two as tools:

```sh
warden sign-in https://github.com/login --reason "read the new issues"
warden run --reason "open a pull request" --env GH_TOKEN=warden://GitHub/token -- gh pr create
```

`sign-in` needs Chrome on that machine with [Warden's extension](../extension/README.md#signing-in-for-an-agent), which doesn't have to be signed in. Restart Chrome after pairing. If Chrome uses a profile folder of its own, name it with `warden pair --chrome-folder`.

Under Agent access, **Take back** ends an always-allowed login or key, and **Remove** ends a machine with everything it was allowed. The next request asks you again. A secret that was already given out stays known to whoever got it, so change it if you no longer trust the machine.

## Keep secrets out of .env

```sh
warden env import           # moves plain values into a vault item
warden run -- npm start     # reads .env and asks for the master password
```

## SSH keys

`warden ssh setup` prints the lines for `~/.ssh/config`. Each signature waits up to 60 seconds for `warden lease approve`, unless a lease covers the key.

## Files

`~/.config/warden`, or `$WARDEN_HOME`, holds the saved account (encrypted vault data), the device id, both sockets and `audit.log`. A paired machine also keeps its key there in `machine.json`, and a relay its account in `relay.json`. Only the user can open the folder. The protocol for `agent.sock` is in `packages/leases`.

## Limits

- A run lease stops secrets from ending up in a transcript by accident. A hostile command can still send them elsewhere, or print them in a form that Warden does not know.
- Any process of the same user can use an approved lease if it knows the id, and a process that can debug others can read the agent's memory.
- The requester's name on an approval comes from the operating system and shows who asks. It proves nothing.
- After an update of the app, unlocking it replaces the running agent, but not while a lease waits or is active. Without the app, the old agent stays until `warden stop`.
- Wrong passwords and wrong keys share one limit, so another process that guesses can delay your approval by up to 5 minutes.
- Whoever can read `machine.json` gets everything that is always allowed on that machine, and can open an answer meant for it. Every program of that user can, also an agent that sets out to.
- Any program of that user can ask. The agent's name and reason are what it says about itself. Only the machine is certain.
- Always allowing a key for a program such as `curl` lets any command with that program have it, and so send it anywhere. Warden offers it for no shell, interpreter or other launcher it knows, but that list can't be complete.
- A login with a one-time code gets the code only with **Allow once**. When it is always allowed, a site that asks for the code still needs you.
- Whoever controls the server of the relay can read every login and key that is always allowed. What you allow once passes through it sealed.
- After a change of the vault's own encryption key, set up the relay and pair the machines again. A new master password changes nothing.
- For SSH, the purpose is what ssh says. Warden does not verify the host key's signature.
