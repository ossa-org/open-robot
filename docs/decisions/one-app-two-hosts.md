# One app, two hosts

## Context

Open Home is a portal that gets its abilities from plugins, and robots should be one of them. The desktop app stays a product of its own: it must not need the portal, and the two must not drift apart.

## Decision

The app has two hosts. `src-tauri` is one, `crates/plugin` is the other, and both hold wiring only. Everything a person can ask for is a request in `crates/api`, and the interface sends it through `src/host` without knowing who answers.

The app stores documents instead of tables. A document is JSON with a key, and the SDK of Open Home keeps it in a SQLite file, in Postgres, or behind the bus of the portal. One archive format carries them between the hosts.

## Rejected

- **A second repository for the plugin.** Every change of the robot protocol would have to be made twice.
- **The desktop app as a client of the portal.** It would stop working on its own.
- **Tables with one schema for each database.** Every new database would need work in every app.

## Consequences

- The workspace depends on `open-home-sdk`, and a desktop build contains its document store.
- A change in the shape of a document needs an upgrade step in `MODEL`, because old archives have to stay readable.
- A request without a level in `crates/plugin/src/rights.rs` does not compile.
- Both hosts cannot hold the same robot at once, because it takes one connection.
