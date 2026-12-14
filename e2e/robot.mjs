import dgram from "node:dgram";
import fs from "node:fs";
import tls from "node:tls";

const BLID = "E2E0000000000001";
const PASSWORD = process.env.ROBOT_PASSWORD;
const ADDRESS = process.env.ROBOT_ADDRESS;
const SOFTWARE = "lewis+22.52.10";
const SKU = "i755840";
const PASSWORD_REQUEST = 0xf0;
const MAGIC = [0xef, 0xcc, 0x3b, 0x29];
const NOT_HELD = 3;
const PACKET = { connect: 1, publish: 3, subscribe: 8, ping: 12, goodbye: 14 };
const PHASES = {
  start: ["run", "clean"],
  resume: ["run", "clean"],
  pause: ["stop", "clean"],
  train: ["run", "train"],
  dock: ["hmUsrDock", "dock"],
  stop: ["stop", "none"],
};
const HOME_AFTER_MS = 2000;
const STEP_M = 0.45;

const sessions = new Set();
const path = walk([0, 0], [0.4, 0.4], [0.4, 3.4], [-3.6, 3.4], [-3.6, 0.4], [0.4, 0.4], [0.4, 1.2], [-3.6, 1.2], [-3.6, 2], [0.4, 2], [0.4, 2.8], [-3.6, 2.8]);
const settings = { noAutoPasses: false, twoPass: false, childLock: false };
let [phase, cycle] = ["charge", "none"];
let mission = 1;
let driven = 0;
let refusals = 1;

/** The places between the corners, as far from each other as a robot drives between two answers. */
function walk(...corners) {
  return corners.slice(1).flatMap(([x, y], at) => {
    const [fromX, fromY] = corners[at];
    const steps = Math.max(1, Math.round(Math.hypot(x - fromX, y - fromY) / STEP_M));
    return Array.from({ length: steps }, (_, step) => {
      const share = (step + 1) / steps;
      return [fromX + (x - fromX) * share, fromY + (y - fromY) * share];
    });
  });
}

/** A length as MQTT writes it, seven bits in a byte. */
function lengthOf(size) {
  const bytes = [];
  for (let rest = size; bytes.length === 0 || rest > 0; rest >>= 7) {
    bytes.push((rest & 127) | (rest > 127 ? 128 : 0));
  }
  return Buffer.from(bytes);
}

function say(socket, topic, body) {
  const head = Buffer.alloc(2);
  head.writeUInt16BE(topic.length);
  const packet = Buffer.concat([head, Buffer.from(topic), Buffer.from(JSON.stringify(body))]);
  socket.write(Buffer.concat([Buffer.from([PACKET.publish << 4]), lengthOf(packet.length), packet]));
}

function report(socket, reported) {
  say(socket, `$aws/things/${BLID}/shadow/update`, { state: { reported } });
}

function state() {
  return {
    batPct: 100,
    sku: SKU,
    softwareVer: SOFTWARE,
    pmaps: [{ home: "v1" }],
    ...settings,
    bin: { present: true, full: false },
    cleanMissionStatus: { phase, cycle, missionId: `m${mission}`, error: 0, notReady: 0 },
  };
}

/** Gives the password only while somebody holds the button, which the first time nobody does. */
function answerPassword(socket) {
  if (refusals > 0) {
    refusals -= 1;
    console.log("password refused");
    socket.write(Buffer.from([PASSWORD_REQUEST, 5, ...MAGIC, NOT_HELD]));
    return;
  }
  console.log("password given");
  const password = Buffer.from(PASSWORD);
  socket.write(Buffer.concat([Buffer.from([PASSWORD_REQUEST, password.length + 5, ...MAGIC, 0]), password]));
}

function connect(socket, body) {
  const isOwner = body.includes(PASSWORD);
  if (sessions.size > 0) {
    console.log("second session refused");
    socket.destroy();
    return;
  }
  socket.write(Buffer.from([0x20, 2, 0, isOwner ? 0 : 4]));
  if (!isOwner) {
    socket.end();
    return;
  }
  console.log("connected");
  sessions.add(socket);
  report(socket, state());
}

function obey(socket, order) {
  console.log("command", order.command);
  if (order.command === "start") {
    mission += 1;
    driven = 0;
  }
  [phase, cycle] = PHASES[order.command] ?? ["stop", "none"];
  report(socket, { ...state(), lastCommand: order });
  if (order.command === "dock") {
    setTimeout(() => {
      [phase, cycle] = ["charge", "none"];
      sessions.forEach((session) => report(session, state()));
    }, HOME_AFTER_MS);
  }
}

function place() {
  if (phase !== "run") {
    return [0, 0];
  }
  driven = Math.min(driven + 1, path.length - 1);
  if (driven === path.length - 1) {
    console.log("whole floor driven");
  }
  return path[driven];
}

function receive(socket, body, flags) {
  const size = body.readUInt16BE(0);
  const topic = body.subarray(2, 2 + size).toString();
  const message = JSON.parse(body.subarray(2 + size + ((flags >> 1) & 3 ? 2 : 0)));
  if (topic === "cmd") {
    obey(socket, message);
  } else if (topic === "delta") {
    Object.assign(settings, message.state);
    console.log("setting", JSON.stringify(message.state));
    report(socket, message.state);
  } else if (topic === "req") {
    const coords = [{ type: "current", xyt: [...place(), 0] }];
    say(socket, "data", { reqId: message.reqId, data: [{ pmap_id: "home", pmapv_id: "v1", coords }] });
  }
}

/** The first whole packet in the bytes, or nothing while one is still on its way. */
function firstPacket(bytes) {
  let size = 0;
  for (let at = 1; at < bytes.length; at += 1) {
    size |= (bytes[at] & 127) << (7 * (at - 1));
    if (bytes[at] < 128) {
      const end = at + 1 + size;
      return bytes.length < end ? null : { head: bytes[0], body: bytes.subarray(at + 1, end), end };
    }
  }
  return null;
}

function answer(socket, { head, body }) {
  if (head === PASSWORD_REQUEST) {
    answerPassword(socket);
    return;
  }
  switch (head >> 4) {
    case PACKET.connect:
      connect(socket, body);
      break;
    case PACKET.publish:
      receive(socket, body, head);
      break;
    case PACKET.subscribe:
      socket.write(Buffer.from([0x90, 3, body[0], body[1], 0]));
      break;
    case PACKET.ping:
      socket.write(Buffer.from([0xd0, 0]));
      break;
    case PACKET.goodbye:
      socket.end();
      break;
  }
}

const discovery = dgram.createSocket("udp4");
discovery.on("message", (message, { port, address: asking }) => {
  if (String(message) === "irobotmcs") {
    const about = { hostname: `iRobot-${BLID}`, robotname: "Testbot", ip: ADDRESS, sw: SOFTWARE, sku: SKU };
    discovery.send(JSON.stringify(about), port, asking);
  }
});
discovery.bind(5678, ADDRESS);

tls
  .createServer({ key: fs.readFileSync("key.pem"), cert: fs.readFileSync("cert.pem") }, (socket) => {
    let waiting = Buffer.alloc(0);
    socket.on("error", () => undefined);
    socket.on("close", () => sessions.delete(socket));
    socket.on("data", (bytes) => {
      waiting = Buffer.concat([waiting, bytes]);
      for (let packet = firstPacket(waiting); packet; packet = firstPacket(waiting)) {
        waiting = waiting.subarray(packet.end);
        answer(socket, packet);
      }
    });
  })
  .listen(8883, ADDRESS, () => console.log("robot ready"));
