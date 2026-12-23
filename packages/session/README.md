# session

Signs in to a Bitwarden server, reads the vault and changes it. It does no I/O: `session.Server` is a service you provide, and `packages/connection` has one over HTTPS.

```blood
let .Done(live) = session.sign_in(address, email, password, device, .None)? else { return }
let open = live.open_vault()?
live.perform(open.update_item(item)?)?
live.sync()?
let text = live.account.to_text()  // encrypted; keep it to unlock offline
```

`Session.unlock` and `Session.unlock_with_key` open a kept account without a connection.
