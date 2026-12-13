# Open Roomba

Local desktop control for iRobot Roomba and Braava robots on your LAN. The app discovers the robot, pairs on the dock, and sends start, pause, resume, stop, and dock. It does not use an iRobot account, Home Assistant, or a cloud relay.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/map-dark.png">
  <img src="docs/images/map-light.png" alt="The map: a model of a home with estimated walls, a heatmap of the last run, and the robot on its base">
</picture>

The map builds up from where the robot has driven while the app was open. Its walls are an estimate made from those drives, because the local protocol does not carry the robot's own rooms. Robots that do not report a position work without a map. The reasoning is [local maps](docs/decisions/local-maps.md).

The app is called Open Roomba and lives in the repository `open-robot`.

Robots released in 2025 and later that only speak Matter or the iRobot cloud are not supported.

## Layout

| Document | What it is for |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Crates, flows, the robot protocol, where data lives |
| [AGENTS.md](AGENTS.md) | Rules for people and agents changing the repo |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to report, change and review something |
| [MAINTAINERS.md](MAINTAINERS.md) | Who looks after what, and how decisions are made |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | How people treat each other here |
| [docs/decisions/](docs/decisions/README.md) | Decisions that are hard to reverse |

| Path | What it holds |
| --- | --- |
| `crates/domain` | Robot identity and mission rules, no I/O |
| `crates/app` | Commands and queries |
| `crates/infrastructure` | Discovery, pairing, MQTT, SQLite, TOML |
| `src-tauri` | Desktop shell and the bridge into the crates |
| `src` | The interface |
| `workbench` | The interface with made-up robots |

## Requirements

- macOS, Windows or Linux. Only macOS has been built and run so far
- Rust 1.88 or newer
- Node 22 or newer, pnpm 10
- On Linux, the [Tauri system packages](https://v2.tauri.app/start/prerequisites/#linux)
- A C compiler and Perl, for the OpenSSL that is built into the app

## Getting started

```bash
git clone https://github.com/ossa-org/open-robot.git
cd open-robot
pnpm install
pnpm tauri dev
```

`cargo run -p open-roomba` builds the interface, then launches the same app without hot reload.

Pair a robot with it on the Home Base:

1. Scan the LAN.
2. Hold HOME until it plays a tune, then let go. The Wi‑Fi light flashes.
3. Pair. The password stays in a local SQLite file and is reused until you forget the robot.

The official iRobot app cannot use the local connection while Open Roomba is connected. It can still reach the robot through the cloud.

Export writes a TOML file that includes each robot password. Treat that file as a secret. The shape of the file is in [ARCHITECTURE.md](ARCHITECTURE.md#data-stores).

## Development

```bash
cargo test -p open-roomba-domain -p open-roomba-app -p open-roomba-infrastructure
pnpm exec tsc --noEmit
pnpm test
```

`pnpm workbench` opens the interface at `http://127.0.0.1:1430` with made-up robots, in every state, theme, and window size. It lives in `workbench` and is not part of the app. System menus and dialogs do not open there.

`unsafe` is forbidden in the workspace. `dbg!`, `todo!`, `unimplemented!`, and stdout prints are denied by Clippy.

## Contributing

Contributions are welcome, also from people without a robot. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in the work by you, as defined in the Apache-2.0 license, shall be dual licensed as below, without any additional terms or conditions.

## License

Licensed under either of

- MIT license ([LICENSE-MIT](LICENSE-MIT) or <https://opensource.org/license/mit>)
- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE) or <https://www.apache.org/licenses/LICENSE-2.0>)

at your option. SPDX: `MIT OR Apache-2.0`.

You pick one and follow only that one. Both let you use, change, sell and redistribute the code, also in a closed product, as long as you keep the notices.

| | MIT | Apache-2.0 |
| --- | --- | --- |
| Good for | The shortest terms, and code that has to combine with GPL-2.0-only projects | Companies that want the patent terms in writing |
| Patents | Not mentioned | Contributors grant a licence to their patents that cover the contribution |
| Changed files | No duty to mark them | Have to say that they were changed |

### Other people's code

The app is built from packages that keep their own licences. [THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt) lists them with their texts and ships inside the app. Five of them are under MPL-2.0, which asks that changes to their own files stay open. The choice above covers the code in this repo, not those packages.

`pnpm licenses:update` writes the list again after a dependency changes. `pnpm licenses:check` fails when the list is out of date, or when a package comes under terms the project does not accept, such as GPL, AGPL or non-commercial.

The robot protocol was learned from [dorita980](https://github.com/koalazak/dorita980), [roombapy](https://github.com/pschmitt/roombapy), [Home Assistant](https://github.com/home-assistant/core/tree/dev/homeassistant/components/roomba) and [Roomba+](https://github.com/johnnyh1975/ha_roomba_plus).

### Trademarks

Open Roomba is an independent project. It is not made, endorsed or supported by iRobot. iRobot, Roomba and Braava are trademarks of iRobot Corporation and are used here only to say which robots the app works with. The licences above do not cover them.
