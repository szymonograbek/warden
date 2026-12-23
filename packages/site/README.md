# site

Which part of a host belongs to one owner, from the [Public Suffix List](https://publicsuffix.org).

```blood
site.registrable_domain("login.shop.co.uk")  // .Some("shop.co.uk")
site.registrable_domain("co.uk")             // .None
```

Run `node packages/site/update_suffixes.mjs` to take the newest list. The list is under the Mozilla Public License 2.0.
