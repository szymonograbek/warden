# leases

What the `warden` command, its background agent and the Warden app say to each other: the requests and replies, the lease and activity types, the folder with the sockets, and a client for the agent's socket.

```blood
let home = leases.Home.find()?
match leases.ask_within(home, .Overview, std.time.seconds(2))? {
    .Overview { overview } => show(overview.leases, overview.activity)
    _ => {}
}
```

- `ask` waits as long as the agent needs, such as for a person's approval. `ask_within` gives up after a time you choose.
- `start_agent` starts the agent and waits until it answers. `run_detached` starts any program that outlives the caller.
- A failure is a `Trouble`: a `Problem` to decide on and a sentence to show. `NoAgent` means that nothing listens on the socket.

A request is one JSON value after its length in four bytes, and so is its reply. The agent itself is in `apps/cli`.
