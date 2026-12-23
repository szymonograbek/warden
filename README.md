<img src="assets/icon.svg" width="64" height="64" alt="">

# Warden

A personal client for a self-hosted [Vaultwarden](https://github.com/dani-garcia/vaultwarden) vault, for Mac, iPhone, Chrome and the command line, written in [Blood](https://github.com/anomalyco/blood).

- [How it fits together](docs/architecture.md)
- `packages/` holds the parts, most of them usable in other projects. `apps/` holds what you run.

```sh
blood check
blood test --release packages/bitwarden packages/session apps/client
```

The cryptography is Blood's and ours, and nobody has audited it.
