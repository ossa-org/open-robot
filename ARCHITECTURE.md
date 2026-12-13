# Open Robot

Open Robot is a desktop app that finds a Roomba on the LAN, pairs with it, and drives it. The interface never opens a socket. Rust crates own the protocol and the database. Tauri is the composition root between them.

## Shape

```mermaid
flowchart LR
  ui["React UI"] --> tauri["src-tauri"]
  tauri --> app["crates/app"]
  app --> domain["crates/domain"]
  app --> infra["crates/infrastructure"]
  infra --> robot["Roomba on the LAN"]
  infra --> sqlite["SQLite"]
```

`crates/domain` has no I/O. `crates/app` is commands and queries behind ports. `crates/infrastructure` implements the ports. `src-tauri` builds those adapters once and exposes them as Tauri commands. `src` calls those commands.

## Codemap

| Path | Holds |
| --- | --- |
| `crates/domain` | Robot id, password, mission phase, allowed commands, runs, and the one notice worth showing |
| `crates/app` | Pair, connect, control, rename, forget, import; list, discover, dashboard, runs, diagnostics, export; the run recorder |
| `crates/infrastructure` | UDP discovery, the pairing handshake, the robot session, SeaORM, the TOML backup |
| `src-tauri` | App state, the command bridge, the menu bar, the `robot-changed` and `menu` events |
| `src` | Sidebar, robot screen with the map, details panel |
| `workbench` | Development page that runs `src` against made-up robots. Not shipped |

The robot session in `crates/infrastructure/src/gateway` is layered. Each layer only knows the one below it.

| Layer | Job |
| --- | --- |
| `registry` | One session per robot. Implements `RobotGatewayPort` |
| `session` | Keeps one robot connected: connect, talk, notice a dead link, retry |
| `twin` | The robot as last reported. No I/O |
| `settings` | Knows which reported fields can be changed, and what to send for each |
| `traffic` | Keeps the last messages both ways for the Log view |
| `protocol` | Commands to payloads, payloads to events |
| `wire` | MQTT packets over any byte stream |
| `transport` | Opens the byte stream over TLS |

`simulator` is a scripted robot that replaces `transport` in tests. A robot that speaks another protocol needs another `RobotGatewayPort`, and nothing above it changes.

## Flows

Discovery broadcasts `irobotmcs` to UDP port 5678 and also walks the local subnet. A reply gives a BLID, an address, and a model. It does not give a password.

A scan also moves a paired robot to the address it was found at.

Pairing opens TLS on port 8883 and asks for the password until the robot answers or 45 seconds pass. The robot answers while HOME has been held long enough. A robot that keeps its password in the cloud says so, and the app stops asking. The password is stored next to the robot. A password that does not match the `:1:` form is unusable and the robot must be paired again.

Connect opens one MQTT 3.1.1 session over that same TLS port. The client id and the username are the BLID. The session does not wait for a subscription acknowledgement, because the 600 series on firmware 3.5 never sends one. The robot publishes its reported shadow; the session deep-merges it and emits `robot-changed`. A dropped or silent session is announced and retried after 1, 2, 4, and up to 30 seconds. A refused password stops the retries. Selecting a robot in the sidebar connects. Forget disconnects and deletes the robot, its password, and its runs. Closing the window only hides it: the sessions stay open and runs are still recorded, and the menu bar icon, the Dock or another start of the app brings the window back. Quitting the app closes every session, which frees the robot's only local slot.

A drive command is published to the topic `cmd`. Pause, resume, stop, dock, and train are the bare action:

```json
{ "command": "dock", "time": 0, "initiator": "localApp" }
```

The robot repeats a command it takes in `lastCommand`, with the same `time`. A command that is not repeated within 4 seconds is reported to the person as ignored.

A whole-home start names no map, as in dorita980 and Home Assistant. Naming one only adds a way to be refused. Explicit nulls are dropped by lewis 22.52.

A room start names its map, a version, `ordered`, and one region. The version is the one the robot last took a room command with, because the version listed in `pmaps` can be a draft it refuses with error 224. After that error another version is tried: the listed one, then those the session log has from earlier. The robot lists only the rooms of its last command, so the app remembers them per map, with the version. Rooms of a refused command are not remembered.

"Recognize Rooms" finds the robot's number for every room, because a robot does not list its rooms. The interface sends the rooms it estimated, and `RecognizeRooms` does the rest in the background, also with the window closed. It goes through the rooms the robot's own schedule names, or through the numbers from 1 when there are none. A robot answers a wrong room or map version with error 224 about nine seconds later and complains out loud, so `TryRoom` waits for each answer, and other map versions are only tried until one is taken. Then `Stay` in the domain tells from the positions in which room the robot works: on its way it gets ahead, at work it goes back and forth, so six metres of path that end near where they began are enough. Then the robot is called home, and the number is kept in the layout with its place. The search ends when every room the robot named, or every room of the app, has a number, when six guessed numbers in a row lead nowhere, or when the robot refuses two rooms it named itself. It waits while the battery is low, stops when the robot needs help, and any command a person gives ends it. A later search goes on with the rooms that are missing.

"Map Every Room" runs the same command with `thorough`: the robot cleans every known room to the end, the least known one first. A run keeps the number of the room it was started for. A robot keeps to the room it cleans, so `src/territories.ts` gives each part of the floor to the room the robot worked in there, and the inner walls are drawn between the rooms, open where the robot drove through. Such rooms replace the estimated ones. They count once every known room was cleaned, and a drive that was called back does not stand for its room. Walls, lines and names a person added stay.

An inner wall has to hold on to the home: `src/standing.ts` drops one with no way along walls and doors to the outer walls. What stands free is an obstacle. `src/obstacles.ts` finds the small places a cleaning drive went all the way around. Walls are estimated from all the drives, but things get moved, so for an obstacle the latest drive at that place decides. It is drawn as a low block in 3D and as a thin outline in 2D. The robot does not report heights, so all blocks are equally high.

In 2D `src/blueprint.ts` draws the map as a plan on the same canvas, without the 3D model: grid, filled walls, openings, lengths, and symbols for the robot and its base.

A cleaning robot takes `dock` and keeps cleaning. The app pauses it first and waits until it stands still. If it has not after 10 seconds, the app stops it.

A paused robot reports the phase `stop` and keeps its `cycle`. `stop` with the cycle `none` is the end of a mission. `charge` with a cycle is a recharge in the middle of one.

`train` is a mapping run from the dock.

The domain phase rules describe what a phase usually allows. The control command still publishes the action the person clicked while the session is up. The robot is the authority for whether it moves. `cleanMissionStatus.notReady` other than 0 is shown after a start.

### Pictures of robots

`src/robot` draws every robot from code, with no photographs and no model files. `looks.ts` maps the stock number a robot reports to one of eleven looks and to a display name. `shapes.ts` and `build.ts` turn a look into a three.js solid. `studio.ts` owns the only WebGL context and takes a still picture on request, which the sidebar, the sheets, the details and the map copy into their own canvas. `floor.ts` paints the driven floor for the map in parts, and the newest metres of a drive are drawn live in its shader because painting is slow. `trail.ts` plays the reported positions back a little over a second late, so the robot moves evenly between them. `passes.ts` counts how often the robot was there, `outline.ts` and `partitions.ts` estimate the outer and inner walls, `plan.ts` decides when that estimate is made again, `rooms.ts` divides the floor into rooms, `layout.ts` applies what a person named, divided or joined, `walls.ts` adds the walls they drew and drops the ones they took away, `dock.ts` builds the base, and `floorGeometry.ts` aims the camera so that it stays between the toolbar and the controls. Nothing is rendered while nothing changes. A robot it does not know gets a plain round one.

### Menu bar

`src-tauri/src/tray` shows the most pressing state among the paired robots: not connected, at rest, working, or in need of help. The icon is drawn in `mark.rs` with the geometry of `icons/logo.svg`, and its ring turns while a robot works. The menu offers the commands the robot accepts now. It is refreshed when a robot reports and when the interface lists the robots again.

## Robot protocol

The session speaks the local protocol documented by [dorita980](https://github.com/koalazak/dorita980). Known topics in that protocol are `cmd` and `delta`. State arrives as publishes of `state.reported`. The gateway keeps the whole reported object. The details panel lists every leaf.

The app reads what a robot can do from what it reports, never from its model. `pmaps` means it keeps maps, so it gets mapping runs, rooms, and position requests. `pose` in the shadow means it pushes its position. A robot with neither still cleans, pauses, and docks, without a map on the screen.

A Clean Base bag is named from `dock.state` only when the dock also reports `fwVer` or `pn`. A mop tank comes from `tankLvl`, `mopReady`, or `tankPresent`, a dock water tank from `dock.tankLvl`, and a pad from `detectedPad`. Anything else stays visible in Details.

The session subscribes to `data` and asks on `req` for the current point, once a second while the robot drives and every 15 seconds otherwise. A robot that has never answered is given up on for the session after ten requests. One that has answered is asked on every 30 seconds, because it can fall silent for a minute and then answer everything at once. Answers older than 5 seconds are dropped. The reply is x, y, and theta in the dock frame, or `"type": "unknown"` when the robot does not know where it is. A robot that drives for 45 seconds without knowing is shown as lost, except a mop that has never known, which is how the Braava jet m6 behaves. How the points become a map is [local maps](docs/decisions/local-maps.md).

Only one local MQTT client can be connected. While this app holds the session, the official app reaches the robot through the cloud.

## Data stores

SQLite file `robots.sqlite3` lives in the Tauri app data directory. It holds paired robots, their passwords, the last 60 runs of each robot, remembered rooms, and the layout of each map: names, lines and walls a person added, and the robot's room numbers. The file is readable by its owner only.

`session.jsonl` in that same directory is the session log, one JSON object per line. View → Show Log opens it. At 5 MB it moves to `session.jsonl.1`, which replaces the one before.

| Event | Written when |
| --- | --- |
| `connected`, `closed`, `error` | The link changes. An error names its cause and is written once until it changes |
| `cmd`, `accepted`, `ignored`, `refused` | A command is sent, repeated by the robot, not repeated, or given while offline |
| `state` | The mission, map list, or last command changes. Carries battery, signal, dock, and navigation figures |
| `battery` | The charge the robot reports changes |
| `setting` | A setting was sent. The detail is the changed fields |
| `position`, `position_requests` | The robot finds or loses its place or its map, or the app starts or stops asking |
| `unreadable` | A topic sends something the app does not understand, once per session |
| `app` | The app starts, scans, or pairs, and every failed request, interface fault, and panic |

"Export Map" writes one JSON file: the stored drives, the estimated walls and rooms with their names, and the room numbers the robot named. `src/mapFile.ts` leaves out the robot id, its address, the password, map ids, and dates. The shape of the home is in it, so it is written readable by its owner only.

The log does not contain the robot password. It does contain the robot id, its LAN address, and map and room ids. The path the robot drove is in the database, not here. The database file stays closed when reading the log.

The Log view shows the raw conversation instead: every message both ways and the steps of the session. The gateway keeps the last 5,000 messages of a robot in memory, and nothing reaches the disk unless the person exports it. The login is never in it, and the password is blanked if a message repeats it.

A TOML export is a portable copy of those rows, passwords included:

```toml
version = 1

[[robots]]
id = "BLID"
name = "Kitchen"
model = "i715820"
address = "192.168.1.50"
password = ":1:..."
```

The backup file is written by Rust and never passes through the interface. Runs and the sidebar width are not part of it.

## Invariants

- A stored password matches the `:1:` form or the robot shows as needing a new pair.
- The MQTT writer flushes each packet. A command left in the TLS buffer never reaches the robot.
- No line is drawn across ground the robot was not seen to cross.
- The UI does not import the MQTT client or the database.
- Logs and commits do not contain the SQLite file or a TOML export.
