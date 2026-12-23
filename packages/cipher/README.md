# cipher

The ciphers Blood's `std.crypto` lacks and password vaults need. No I/O: keys, nonces and random bytes are arguments.

- AES-256-CBC with HMAC-SHA-256, encrypt-then-MAC (`cbc_hmac_seal`, `cbc_hmac_open`)
- XAES-256-GCM and XChaCha20-Poly1305 with 24-byte nonces
- PBKDF2-HMAC-SHA-256
- RSA: OAEP decryption, PKCS#1 v1.5 signatures and PKCS#8 parsing

> **Unaudited.** The code avoids secret-dependent branches and table lookups, and its results are tested against published vectors and OpenSSL. Nobody has reviewed it or measured it for side channels.
