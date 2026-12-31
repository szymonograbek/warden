# lookup

Finds an item by its name or id, and one of its fields by name, the way a reference such as `warden://GitHub/token` means it.

```blood
let item = lookup.find_item(items, "GitHub")?
let field = lookup.field_named(item, "token", now)?  // field.value, field.is_hidden
let sites = lookup.sites_to_fill(login, "reddit.com")  // the login's own sites, or the asked one when it has none
```
