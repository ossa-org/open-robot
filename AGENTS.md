# Open Roomba

Open Roomba is a local desktop app for a Roomba on the LAN. The map of the system is [ARCHITECTURE.md](ARCHITECTURE.md).

## Map

Nested `AGENTS.md` files hold area rules and the closest one wins. This repo has none.

| Path | What | Stack | Skill | Risk |
| --- | --- | --- | --- | --- |
| `crates/domain` | Robot identity, mission phase, command rules | Rust | | |
| `crates/app` | Commands and queries behind ports | Rust | | secrets |
| `crates/infrastructure` | Discovery, pairing, MQTT, SQLite, TOML | Rust | | secrets, concurrency |
| `src-tauri` | Composition root and the desktop bridge | Rust | | secrets |
| `src` | The desktop interface | TypeScript | | screen |
| `workbench` | The interface with made-up robots, for looking at states | TypeScript | | |

## Commands

```bash
pnpm install
pnpm tauri dev
cargo test -p open-roomba-domain -p open-roomba-app -p open-roomba-infrastructure
pnpm exec tsc --noEmit
pnpm test
pnpm licenses:check
```

`pnpm tauri dev` runs the app with a reloading interface. `cargo run -p open-roomba` builds the interface, then runs it. The Rust test command is the gate for the crates. `pnpm exec tsc --noEmit` and `pnpm test` are the gate for the interface. `pnpm licenses:check` is the gate for a changed dependency.

## Rules

**Stay on the LAN.** Do not add an iRobot account, a cloud host, or a persistent-map download. [Local maps](docs/decisions/local-maps.md).

**Keep the hexagon.** `crates/domain` and `crates/app` do not depend on Tauri, MQTT, or SQLite. The interface calls Tauri commands only.

**Treat the robot password as a secret.** Do not log it, print it, or commit the database or a TOML export.

**Keep a single local MQTT session per robot.** The robot refuses a second one, so the app runs once: a second copy shows the window of the first. Disconnect before expecting the official app to drive the robot over the LAN.

**Publish drive commands on `cmd`.** The payload is JSON with `command`, `time`, and `initiator`. `command` is `start`, `pause`, `resume`, `stop`, `dock`, or `train`. A start may also carry `pmap_id`, `user_pmapv_id`, and one region. Ask for the current point on `req` and read the reply on `data`. Do not draw room walls from that reply.

**Publish settings on `delta`.** Offer only a setting the robot reports, send paired fields together, and call it changed only when the robot reports the new value. The list is `crates/infrastructure/src/gateway/settings.rs`.

**Read abilities from the robot's reports.** Do not branch on a model name. The one exception is `src/robot/looks.ts`, which picks a drawing and a display name and nothing else.

**Keep the interface grey and symmetric.** Colour is `--ink` on `--paper`, plus `--signal` for a problem. The mark of a status may also be `--energy` (green, ready or charging) or `--active` (blue, at work), and the moving dots under a charging robot are green. Beyond that only the robots have colours of their own. Every screen is centred: a control on the left has one on the right, and the main one is in the middle. The heatmap on the map is the one scale with more hues, `--heat-1` to `--heat-4`, and it is used nowhere else. The view switch with the map tools is the exception, in the bottom right corner, with the run and its legend in the left one.

**Keep the floor under a robot even.** An animation lights the dots of one grid. It draws no ring or outline around the robot, and a robot with nothing going on has no floor at all.

**Do not depend on one system.** The app is for macOS, Windows and Linux. A feature may look native on each, but it has to work on all three, so nothing is built on an engine only one of them has.

**Ship everything inside the app.** A person installs Open Roomba and nothing else: no companion app, no helper program, no download on first use. A library compiled into the app is fine when its licence is on the list in `scripts/licenses.mjs`. After a dependency changes, run `pnpm licenses:update`.

**Keep made-up data in `workbench`.** `src` does not import from it.

**Do not comment code.** Documentation comments on functions, types, and modules are fine. Enum variants, fields, and lines inside a body get none.

**Show the reported shadow in Details.** Do not drop fields the dashboard does not understand. The gateway keeps the whole object.

## Boundaries

Do not read `robots.sqlite3` or a TOML backup into a chat, a log, or a commit. Do not open port 8883 against a robot the person has not paired in this app. Do not force-push `main`.

## Git

Commit only when the person asks. Use a conventional commit subject. The path of a change from issue to merge is [CONTRIBUTING.md](CONTRIBUTING.md). Do not commit `robots.sqlite3`, a TOML backup, or any file that contains a robot password.
