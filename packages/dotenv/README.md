# dotenv

Reads and edits `.env` text. An edit keeps comments, blank lines, quoting and order everywhere else in the file.

```blood
let file = dotenv.parse(text)?
file.set("DATABASE_URL", "postgres://localhost/app")?
file.remove("OLD_KEY")
let updated = file.to_text()
```

`$NAME`, `${NAME}`, `$(command)` and backticks are plain text. Nothing is expanded or run, so a value can differ from what a shell gives for the same file.

`dotenv.Reference.parse(value, "warden")` recognises `warden://<item>/<field>`. It returns `.None` for any other value and fails for a reference that is incomplete.
