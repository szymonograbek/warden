# otp

One-time codes: HOTP, TOTP and Steam.

```blood
let generator = otp.parse("otpauth://totp/Shop:me?secret=GEZDGNBVGY3TQOJQ&period=30")?
let code = generator.code_at(unix_seconds)
code.text          // "492039"
code.seconds_left  // 12
```

`parse` takes an `otpauth://` link, a `steam://` link or a bare base32 secret, with the odd spacing and lengths real services use.
