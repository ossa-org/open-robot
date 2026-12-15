export type Finish = "satin" | "gloss" | "metal" | "woven";

export type Paint = { color: string; finish: Finish };

/** What a family of robots looks like. It says nothing about what a robot can do. */
export type Look = {
  id: string;
  outline: "round" | "d" | "square";
  body: Paint;
  bumper: Paint;
  lid: Paint;
  plate: { shape: "disc" | "trench" | "band"; radius: number; z: number; paint: Paint };
  button: { x: number; z: number; radius: number; paint: Paint; sides: boolean };
  camera: "top" | "front" | null;
};

const black: Paint = { color: "#17181a", finish: "satin" };
const graphite: Paint = { color: "#2b2c2f", finish: "satin" };
const glass: Paint = { color: "#08090a", finish: "gloss" };
const steel: Paint = { color: "#c9ccce", finish: "metal" };
const button = { x: 0, z: 0, radius: 0.13, paint: steel, sides: false };

const generic: Look = {
  id: "generic",
  outline: "round",
  body: graphite,
  bumper: black,
  lid: { color: "#3a3c40", finish: "satin" },
  plate: { shape: "disc", radius: 0.56, z: 0, paint: graphite },
  button,
  camera: null,
};

const trench: Look = {
  ...generic,
  id: "i7",
  lid: { color: "#3b3739", finish: "satin" },
  plate: { shape: "trench", radius: 0.38, z: 0.16, paint: glass },
  button: { ...button, z: -0.3, paint: graphite, sides: true },
  camera: "top",
};

const LOOKS = {
  generic,
  r600: {
    ...generic,
    id: "r600",
    lid: { color: "#a9acb0", finish: "satin" },
    plate: { shape: "disc", radius: 0.58, z: 0, paint: glass },
  },
  r694: {
    ...generic,
    id: "r694",
    lid: { color: "#1c1d1f", finish: "gloss" },
    plate: { shape: "disc", radius: 0.2, z: -0.1, paint: black },
    button: { ...button, z: -0.1, paint: graphite },
  },
  r800: {
    ...generic,
    id: "r800",
    lid: { color: "#4d4642", finish: "satin" },
    plate: { shape: "band", radius: 0.6, z: 0, paint: glass },
  },
  r900: {
    ...trench,
    id: "r900",
    lid: { color: "#8f9193", finish: "metal" },
    button: { ...button, z: -0.26, sides: true },
  },
  e: {
    ...generic,
    id: "e",
    lid: { color: "#26282b", finish: "gloss" },
    plate: { shape: "band", radius: 0.62, z: 0, paint: black },
    button: { ...button, sides: true },
  },
  i7: trench,
  i3: {
    ...generic,
    id: "i3",
    lid: { color: "#63676b", finish: "woven" },
    plate: { shape: "disc", radius: 0.6, z: 0, paint: { color: "#5b5e64", finish: "satin" } },
    button: { ...button, z: -0.4, radius: 0.11, paint: graphite, sides: true },
  },
  j: {
    ...generic,
    id: "j",
    lid: { color: "#343537", finish: "satin" },
    plate: { shape: "disc", radius: 0.62, z: 0.04, paint: { color: "#8d9094", finish: "metal" } },
    button: { ...button, z: -0.38, radius: 0.1, paint: graphite },
    camera: "front",
  },
  s9: {
    ...generic,
    id: "s9",
    outline: "d",
    lid: black,
    plate: { shape: "disc", radius: 0.5, z: 0.06, paint: { color: "#c08a68", finish: "metal" } },
    button: { ...button, x: 0.56, z: -0.62, radius: 0.1, paint: glass },
    camera: "front",
  },
  m6: {
    ...generic,
    id: "m6",
    outline: "square",
    body: { color: "#e9e9e6", finish: "satin" },
    bumper: { color: "#f3f3f0", finish: "satin" },
    lid: { color: "#f1f1ee", finish: "satin" },
    plate: { shape: "disc", radius: 0.52, z: 0.04, paint: { color: "#8b8d90", finish: "metal" } },
    button: { ...button, x: 0.6, z: -0.62, radius: 0.1, paint: { color: "#fbfbf9", finish: "satin" } },
    camera: "front",
  },
} satisfies Record<string, Look>;

export type LookId = keyof typeof LOOKS;

export const LOOK_IDS = Object.keys(LOOKS) as LookId[];

const FAMILIES: [RegExp, LookId, (found: RegExpMatchArray) => string][] = [
  [/^r(69[1-9])/i, "r694", (found) => `Roomba ${found[1]}`],
  [/^r([67]\d\d)/i, "r600", (found) => `Roomba ${found[1]}`],
  [/^r(8\d\d)/i, "r800", (found) => `Roomba ${found[1]}`],
  [/^r(9\d\d)/i, "r900", (found) => `Roomba ${found[1]}`],
  [/^e(\d)/i, "e", (found) => `Roomba e${found[1]}`],
  [/^i([678])/i, "i7", (found) => `Roomba i${found[1]}`],
  [/^i(\d)/i, "i3", (found) => `Roomba i${found[1]}`],
  [/^j(\d)/i, "j", (found) => `Roomba j${found[1]}`],
  [/^c([79])/i, "j", (found) => `Roomba Combo j${found[1]}`],
  [/^s(\d)/i, "s9", (found) => `Roomba s${found[1]}`],
  [/^m(\d)/i, "m6", (found) => `Braava jet m${found[1]}`],
];

/** Which look belongs to which stock number, for the plugin, which shows pictures of the robots. */
export const PATTERNS = FAMILIES.map(([pattern, look]) => ({ pattern: pattern.source, look }));

function family(sku: string | null | undefined) {
  for (const [pattern, look, name] of FAMILIES) {
    const found = sku?.match(pattern);
    if (found) {
      return { look, name: name(found) };
    }
  }
  return null;
}

export const lookIdOf = (sku: string | null | undefined): LookId => family(sku)?.look ?? "generic";

/** The drawing for a stock number such as `i755840`. Unknown robots get a plain round one. */
export function lookOf(sku: string | null | undefined): Look {
  return LOOKS[lookIdOf(sku)];
}

/** The name people know a stock number by, or the stock number itself. */
export function modelName(sku: string | null | undefined): string | null {
  return family(sku)?.name ?? sku ?? null;
}
