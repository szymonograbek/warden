# asks

What agents and the person write to each other in the shared "Agents" folder. It decides what an item in the folder means and what has to change there. Sending, storing and showing belong to its callers.

```blood
let request = asks.Request { query, purpose, reason, machine, asked_at: now, state: .Waiting }.to_item()   // agent: a question
let answered = stored.with_state(.Allowed { copy: copy_id })                                              // device: the answer
let allowed = asks.always_allowed(open.items, open.internal, organization)                                // agent: what needs no question
for change in asks.settle(open.items, open.internal, now) { ... }                                         // device: tidy up after a sync
```

## What is in the folder

Vaultwarden calls the folder an organization with one collection. Each item below is an ordinary encrypted note or login with the hidden field "Warden internal", so Warden leaves it out of lists, searches and AutoFill.

| Item | Written by | Gone when |
| --- | --- | --- |
| Request: what is asked, why, on which machine, and the answer | the agent, then the device that answers | it was used, or 10 minutes after the time to answer or to pick up the answer ends |
| Copy, always | the device that answers | the person takes it back or deletes the original |
| Copy, once | the device that answers | it was used, or 20 minutes later |
| Mark: which field was exposed, where and when, with a salted digest of the value | the agent's machine | the value in the person's vault is another one |

An item that the person put in the folder without Warden counts as always allowed, and Warden never deletes it.

`settle` compares the folder with the person's vault. It updates copies whose original changed and deletes what is over. A second run finds nothing to do.
