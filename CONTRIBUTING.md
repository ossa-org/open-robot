# Contributing

Thank you for helping. A report from a robot model nobody here owns is worth as much as code.

## Ways to help

| You have | What helps |
| --- | --- |
| A robot | A [robot report](https://github.com/ossa-org/open-robot/issues/new?template=robot-report.yml): what works and what does not on your model |
| Windows or Linux | Building and running the app there. Only macOS has been used so far |
| No robot | The interface. `pnpm workbench` runs it with made-up robots |
| An idea | An issue before the code, so nobody builds something that cannot be merged |

Questions and ideas are issues too. A vulnerability is not: follow [SECURITY.md](SECURITY.md).

## Before you share a log

A log or an export can identify your home. Remove these from anything you post, pictures included:

- the robot password, and the TOML export as a whole
- the Wi‑Fi name, the BSSID and MAC addresses
- the serial number and the robot id
- a map of your home, unless you are fine with it being public

## Making a change

1. Fork the repository and make a branch from `main`.
2. Set it up as in [README.md](README.md#getting-started).
3. Read [ARCHITECTURE.md](ARCHITECTURE.md) for the part you change, and the rules in [AGENTS.md](AGENTS.md). They are the same for people and for coding agents.
4. Make the change with a test. A small pull request with one purpose is reviewed first.
5. Run the checks below.
6. Open a pull request and fill in the template.

A change to the interface needs a look at the screen in both themes and in the smallest window, and a screenshot in the pull request. A change to how the app talks to a robot needs the model and software version it was tried on.

A change that is hard to reverse, adds a service outside the LAN, or goes against a record in [docs/decisions](docs/decisions/README.md) starts as an issue.

## Checks

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm exec tsc --noEmit
pnpm test
pnpm licenses:check
```

The same checks run on every pull request. After a dependency changes, run `pnpm licenses:update` and commit the result.

## Commits

Use a [conventional commit](https://www.conventionalcommits.org) subject, such as `fix(map): keep the base square to the wall`. Say why in the body when the change does not show it.

## Coding agents

You may use one. You answer for what it wrote: read it, run it, and say in the pull request that you used it.

## Licence of your contribution

Your contribution is licensed as the project is, under MIT or Apache-2.0 at the user's choice. The terms are in [README.md](README.md#contributing). There is no agreement to sign. Do not copy code from the official app, its firmware, or a project whose licence does not allow it.
