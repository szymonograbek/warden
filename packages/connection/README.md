# connection

Sends `session` requests over HTTPS.

```blood
provide { http.DnsLookup, tls.Unaudited, http.ClientFetch(connection.fetch_config()), connection.Https("https://vault.example.com") } {
    let outcome = session.sign_in(address, email, password, device, .None)?
}
```

Only TLS 1.3 servers work, over IPv4. For a server with a private certificate authority, add `connection.CertificateFile(path)`.
