# asks

How an agent on another machine asks the person for a login or a key, and how the answer gets back. It decides and seals. Sending, storing and showing belong to its callers.

```blood
let own = asks.OneUseKey.generate()?
let sealed = machine_key.seal_ask(own, ask)                       // machine: PUT with asks.put_ask(own.public, sealed)
let ask = machine_key.open_ask(id, waiting.box)?                  // device: what the person sees
let answer = machine_key.seal_answer(one_use, id, answer)?        // device: only this ask can open it
let answer = machine_key.open_answer(own, ask.scope, answered)?   // machine
```

## Who knows what

| Key | Made from | Held by |
| --- | --- | --- |
| Relay key | the vault's user key | the person's devices and the relay |
| Machine key | the vault's user key and the machine's id | the person's devices and that machine |
| Rule key | the machine key, the agent and what it wants | the same two, and the relay once that is always allowed |

- An ask is sealed under the machine key, so the relay sees only which machine asks.
- An answer is sealed under a key that also takes the asker's one-use key, so it opens for the process that asked and never again.
- The relay recognizes an always-allowed ask by a code only its rule key can make.

## Where the rules live

`Access` is one item in the person's own vault, with every paired machine and every rule. The relay's account can read a shared collection with one copy per rule. `Access.changes_to_copies` makes that collection equal to the record, so a copy that someone put back is removed and never gets a new password.

## What this can't protect

- Whoever runs the relay's server can read every login that is always allowed.
- Whoever holds a machine's key gets what is always allowed there.
- An always-allowed login has no one-time codes in it, so the relay's account never holds their secret.
- The machine names the agent and the reason. The person can trust only which machine asks.
