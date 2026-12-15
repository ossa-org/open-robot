import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { BlockList } from "node:net";
import { networkInterfaces } from "node:os";
import { join, resolve } from "node:path";
import { test as base } from "@playwright/test";

const ROOT = resolve(import.meta.dirname, "..");
const PORTAL = {
  program: process.env.OPEN_HOME_PROGRAM ?? join(ROOT, "../open-home/target/release/open-home-server"),
  web: process.env.OPEN_HOME_WEB ?? join(ROOT, "../open-home/web/dist"),
};
const BUILT = join(process.env.CARGO_TARGET_DIR ?? join(ROOT, "target"), "release/open-robot-plugin");
const PORT = 8099;
const ROBOT_PASSWORD = ":1:1700000000:onlyForTests0000";
const PATIENCE_MS = 60_000;

/** A program that was started, with everything it said. */
type Program = { process: ChildProcess; log: () => string; end: () => Promise<void> };

/** An empty home with a portal, and a robot on the same machine. */
export type Home = {
  address: string;
  robotAddress: string;
  robotPassword: string;
  package: string;
  portalLog: () => string;
  robotLog: () => string;
  restartPortal: () => Promise<void>;
  memoryOf: (program: string) => number;
};

function run(program: string, ...words: string[]): string {
  return execFileSync(program, words, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function launch(program: string, words: string[], cwd: string, env: Record<string, string>): Program {
  const process_ = spawn(program, words, { cwd, env: { PATH: process.env.PATH ?? "", ...env } });
  let said = "";
  const listen = (bytes: Buffer) => {
    said += bytes.toString();
  };
  process_.stdout.on("data", listen);
  process_.stderr.on("data", listen);
  const over = new Promise<void>((done) => {
    process_.on("exit", () => done());
    process_.on("error", (error) => {
      said += error.message;
      done();
    });
  });
  return {
    process: process_,
    log: () => said,
    end: () => {
      process_.kill("SIGTERM");
      return over;
    },
  };
}

/** An address of this machine that a robot in a home could have. The plugin takes no other. */
function homeAddress(): string {
  const homes = new BlockList();
  homes.addSubnet("10.0.0.0", 8);
  homes.addSubnet("172.16.0.0", 12);
  homes.addSubnet("192.168.0.0", 16);
  const found = Object.values(networkInterfaces())
    .flatMap((all) => all ?? [])
    .find(({ family, address }) => family === "IPv4" && homes.check(address));
  if (!found) {
    throw new Error("this machine is in no home network");
  }
  return found.address;
}

/** Packs the plugin the way a release does, for the machine the test runs on. */
function pack(room: string): string {
  const folder = join(room, "package");
  mkdirSync(join(folder, "bin"), { recursive: true });
  cpSync(BUILT, join(folder, "bin/open-robot"));
  cpSync(join(ROOT, "crates/plugin/open-home.json"), join(folder, "open-home.json"));
  cpSync(join(ROOT, "dist-plugin"), join(folder, "web"), { recursive: true });
  const file = join(room, "open-robot.tar.gz");
  run("tar", "-czf", file, "-C", folder, ".");
  return file;
}

/** The memory of a program that only it holds, in MiB. Only Linux tells it apart from shared memory. */
function memoryOf(program: string): number {
  const all = run("ps", "-axo", "pid=,rss=,command=").split("\n");
  const [id, resident] = all.map((one) => one.trim().split(/\s+/)).find(([, , command]) => command?.endsWith(program)) ?? [];
  if (!id) {
    throw new Error(`${program} does not run`);
  }
  const status = process.platform === "linux" ? readFileSync(`/proc/${id}/status`, "utf8") : "";
  return Number(/^RssAnon:\s+(\d+)/m.exec(status)?.[1] ?? resident) / 1024;
}

async function isReady(portal: Program): Promise<void> {
  const until = Date.now() + PATIENCE_MS;
  while (!(await fetch(`http://127.0.0.1:${PORT}/health`).catch(() => null))?.ok) {
    if (Date.now() > until || portal.process.exitCode !== null) {
      throw new Error(`the portal did not start:\n${portal.log()}`);
    }
    await new Promise((next) => setTimeout(next, 200));
  }
}

export const test = base.extend<object, { home: Home }>({
  home: [
    async ({}, use) => {
      const room = mkdtempSync("/tmp/open-robot-");
      const robotAddress = homeAddress();
      const startPortal = () =>
        launch(PORTAL.program, [], room, {
          OPEN_HOME_ADDRESS: `127.0.0.1:${PORT}`,
          OPEN_HOME_DATA: join(room, "data"),
          OPEN_HOME_WEB: PORTAL.web,
        });
      run("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=robot", "-keyout", join(room, "key.pem"), "-out", join(room, "cert.pem"));
      const robot = launch(process.execPath, [join(import.meta.dirname, "robot.mjs")], room, { ROBOT_PASSWORD, ROBOT_ADDRESS: robotAddress });
      let portal = startPortal();
      let before = "";
      try {
        await isReady(portal);
        await use({
          address: `https://localhost:${PORT}`,
          robotAddress,
          robotPassword: ROBOT_PASSWORD,
          package: pack(room),
          portalLog: () => before + portal.log(),
          robotLog: robot.log,
          restartPortal: async () => {
            await portal.end();
            before += portal.log();
            portal = startPortal();
            await isReady(portal);
          },
          memoryOf,
        });
      } finally {
        await Promise.all([portal.end(), robot.end()]);
        rmSync(room, { recursive: true });
      }
    },
    { scope: "worker", timeout: 120_000 },
  ],
});

export { expect } from "@playwright/test";
