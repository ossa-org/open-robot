# Security

## Reporting a vulnerability

Use [private vulnerability reporting](https://github.com/ossa-org/open-robot/security/advisories/new). Do not open an issue or a pull request for it.

Say what an attacker can do, what they need for it, and how to repeat it. Do not send a real robot password, an export, or a map of a home.

You get an answer within a week. A fix is published together with an advisory that names you, unless you prefer not to be named.

## Supported versions

Only the newest version and `main` get fixes.

## What matters most

- A robot password that leaves the computer, or shows up in a log or an error
- A command that reaches a robot without the person asking for it
- Reading from or writing to a robot the person has not paired
- Anything that makes the app talk to a host outside the LAN

The password is stored in a local SQLite file, or in the database of Open Home, and the export contains it in plain text. Both are known and described in [ARCHITECTURE.md](ARCHITECTURE.md#data-stores). Weaknesses in the robot's own firmware belong to iRobot.
