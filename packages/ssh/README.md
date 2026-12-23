# ssh

OpenSSH keys and the SSH agent protocol, without I/O. The caller reads and writes the socket.

```blood
let requests = ssh.AgentRequests.new()
requests.push(received)
while requests.next()? is .Some(request) {
    let reply = answer(request)
    send(reply.encode())
}
```

`next` fails with `BadFrameLength` when the other side sends a length the protocol does not allow. Close the connection then, because the next frame cannot be found.

- Ed25519 keys sign with `key.sign(request.data)`.
- For an RSA key, sign `request.data` with PKCS#1 v1.5 and the digest in `request.rsa_digest`, then pass the result to `digest.signature_blob(raw_signature)`. `rsa_digest` is `.None` when the client asked for SHA-1. Reply with `.Failure`.
- `request.purpose()` tells an approval prompt which login or file signature the request is for.
- The host signature in a `SessionBind` is not checked, so do not present its host key as proven.
