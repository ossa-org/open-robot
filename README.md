<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.svg">
  <img src="docs/images/banner-light.svg" width="100%" alt="Open Robot. Your Roomba, from your desktop. A desktop computer, a laptop, Open Home and a phone let go of lines that lead far away, and connect to the Open Robot mark, a robot seen from above, instead.">
</picture>

On your own network. No account, no cloud.

[![CI](https://github.com/ossa-org/open-robot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ossa-org/open-robot/actions/workflows/ci.yml)
[![Release](https://github.com/ossa-org/open-robot/actions/workflows/release.yml/badge.svg)](https://github.com/ossa-org/open-robot/releases)
[![Licence](https://img.shields.io/badge/Licence-MIT%20or%20Apache--2.0-555?labelColor=333)](#license)
[![Platforms](https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-555?labelColor=333)](#getting-started)

[Why](#why) · [How it works](#how-it-works) · [What it does](#what-it-does) · [Supported robots](#supported-robots) · [Getting started](#getting-started) · [Contributing](#contributing)

</div>

## Why

A Roomba sits a few metres away, on the same Wi‑Fi as your computer. The official app still goes through an account and a server on the internet to reach its full set of features. When Amazon's cloud failed on 20 October 2025, [the app, the login and Smart Maps went with it](https://status.irobot.com/pages/history/6009d1de31d97c052fce18d7), while the robots themselves were fine.

Many of these robots also answer on the local network. Open Robot is a desktop app built on that. It talks to the robot directly, keeps what it learns on your computer, and works when the internet does not.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/how-dark.svg">
  <img src="docs/images/how-light.svg" alt="The robot and Open Robot talk directly inside your home network. Commands go to the robot, its state and position come back. Passwords, runs and the log stay on the computer.">
</picture>

| 1. Find | 2. Pair | 3. Talk | 4. Draw |
| :---: | :---: | :---: | :---: |
| The app asks your network which robots are there | You hold HOME, and the robot hands over its password | Commands go out, and the robot reports its state | Its positions become a run, and the runs become a map |

Rust does the talking and the storing. The interface is React and three.js in a [Tauri](https://tauri.app) window. [ARCHITECTURE.md](ARCHITECTURE.md) has the details, [local maps](docs/decisions/local-maps.md) says why the map is drawn this way, and the [research](docs/research/local-map/README.md) lists what these robots do and do not share.

## What it does

### See where it has been

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/map-dark.jpg">
  <img src="docs/images/map-light.jpg" alt="The map: a model of a home with estimated walls and furniture, the rooms with their size, a heatmap of one cleaning run, and the robot on its base">
</picture>

Open Robot records the robot's position while it drives and builds a model of the floor from it. The heatmap shows where it passed once and where it kept coming back. Turn the model, zoom in, or go back to an earlier run.

The walls are an estimate. They are worked out from the drives, because the robot does not share its own room map locally. They can be switched off. Furniture that stands free is drawn as a low block, and goes by the latest run when it was moved.

### Follow a run as it happens

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cleaning-dark.jpg">
  <img src="docs/images/cleaning-light.jpg" alt="A cleaning run in progress, drawn behind the robot on the map">
</picture>

Start, pause, stop, or send it home. The path grows behind the robot as it goes.

### Map a new home

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/mapping-dark.jpg">
  <img src="docs/images/mapping-light.jpg" alt="A mapping run: the robot follows the walls and the rooms take shape">
</picture>

Send the robot on a mapping run and watch the rooms take shape. It drives without cleaning.

### Know what is wrong

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/help-dark.jpg">
  <img src="docs/images/help-light.jpg" alt="A notice that the robot cannot tell where it is, with what to do about it">
</picture>

When the robot is stuck, lost or unreachable, the app says so in plain words, with the thing to try first.

### Look under the hood

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/log-dark.jpg">
  <img src="docs/images/log-light.jpg" alt="The log of messages between the app and the robot">
</picture>

Every message to and from the robot is in the log, in words and as it was sent. Filter it, copy it, or export it for a bug report.

There is more: several robots side by side, a 3D view of each, its settings, rooms it has already learned, a menu bar icon with its state, and a backup file for moving to another computer or into Open Home.

## Supported robots

| Robots | Control | Map |
| --- | --- | --- |
| Roomba i7 | **Tried with this app** | Yes |
| Roomba i3, i7+, i8, s9, j7, j8, Combo j9 | Expected | Expected, except on the i3 |
| Roomba 960, 980, 985 | Expected | Expected |
| Roomba 600 and 800 series with Wi‑Fi, such as 675, 690, 694, 890 | Expected | No |
| Roomba e5, e6, Vac Essential, Combo Essential | Expected | No |
| Braava jet m6 | Expected | Not certain |
| Roomba 105, 405, 505, Max 705 and other robots that only speak Matter or the iRobot cloud | No | No |
| Any robot without Wi‑Fi | No | No |

**Expected** means that other projects control these robots over the same local connection, and nobody has tried them with Open Robot yet. The sources are [dorita980](https://github.com/koalazak/dorita980), [Home Assistant](https://www.home-assistant.io/integrations/roomba/) and [Roomba+](https://github.com/johnnyh1975/ha_roomba_plus). [Tell us about yours](https://github.com/ossa-org/open-robot/issues/new/choose), whether it works or not, and the table gets better.

- Some robots, such as the j7, may refuse to hand over their password on the base. Open Robot cannot pair with those.
- A map needs a robot that says where it is. An i3 stayed silent when [others asked it](docs/research/local-map/README.md#the-robot-answers-with-a-point), and a Braava jet m6 answered without a position.
- The app reads abilities from what a robot reports, not from this list, so a model that is missing here may still work.

## Getting started

The [releases](https://github.com/ossa-org/open-robot/releases) have an installer for macOS, Windows and Linux, with checksums. So far the app has been used only on macOS.

The installers are not signed with an Apple or Microsoft certificate, so the system warns you the first time. On macOS, allow the app under System Settings, Privacy & Security. On Windows, choose **More info**, then **Run anyway**.

Put the robot on its Home Base and choose **Add robot**. Hold HOME until it plays a tune, let go, and pair.

Two things to know:

- The robot takes one local connection at a time. While Open Robot is connected, the official app reaches the robot only through the cloud.
- An export contains the robot passwords. Treat that file as a secret.

### In Open Home

Open Robot is also a plugin of [Open Home](https://github.com/ossa-org/open-home), a portal for your home that runs in a container and opens on a phone. In Open Home, choose **Add plugin** and take it from the catalog. A dashboard there can hold its live map, its controls, and a button that cleans one room.

To try your own build there, run `pnpm package:plugin` and drop the file from `package` on **Settings, Plugins** in Open Home. It needs Docker.

To bring your robots and maps along, choose **Export** in the desktop app and **Import** on the page of the plugin. The same file works the other way. A robot takes one connection, so quit the desktop app once the plugin has the robot.

### Building from source

You need:

- Rust 1.94 or newer, Node 22 or newer, and pnpm 12
- A C compiler and Perl, for the OpenSSL that is built into the app
- On Linux, the [Tauri system packages](https://v2.tauri.app/start/prerequisites/#linux)

```bash
git clone https://github.com/ossa-org/open-robot.git
cd open-robot
pnpm install
cargo run -p open-robot
```

## Contributing

Contributions are welcome, also from people without a robot: `pnpm workbench` opens the interface with made-up robots in every state. `pnpm tauri dev` runs the app and reloads the interface as you edit it.

| Document | What it is for |
| --- | --- |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to report, change and review something |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Crates, flows, the robot protocol, where data lives |
| [AGENTS.md](AGENTS.md) | Rules for people and agents changing the repo |
| [docs/decisions/](docs/decisions/README.md) | Decisions that are hard to reverse |
| [docs/research/](docs/research/local-map/README.md) | What is publicly known about the local map |
| [docs/images/](docs/images/README.md) | How the pictures on this page are made |
| [MAINTAINERS.md](MAINTAINERS.md) | Who looks after what, and how decisions are made |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | How people treat each other here |

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in the work by you, as defined in the Apache-2.0 license, shall be dual licensed as below, without any additional terms or conditions.

## License

Open Robot is a project of [OSSA](https://github.com/ossa-org), Open Source Software Anything.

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

Open Robot is an independent project. It is not made, endorsed or supported by iRobot. iRobot, Roomba and Braava are trademarks of iRobot Corporation and are used here only to say which robots the app works with. The wallpaper behind the window in the pictures is from macOS and belongs to Apple. The licences above do not cover any of them.

## Contributors

Everyone who has changed something here. Reports from robots we do not own count just as much.

<a href="https://github.com/ossa-org/open-robot/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=ossa-org/open-robot&max=100&columns=12" alt="The people who have contributed to Open Robot">
</a>
