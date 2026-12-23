# generator

Makes passwords and memorable word passwords from the system's secure random source.

```blood
let password = generator.characters(generator.Characters { length: 20, uppercase: true, digits: true, symbols: true })?
let words = generator.words(generator.Words { count: 4, capitals: false, digit: true })?
```

Every allowed character is equally likely, and a password holds at least one of each kind you ask for when it is long enough. Words come from the EFF large word list (7,776 words, about 12.9 bits each).
