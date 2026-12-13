import { Color, LinearSRGBColorSpace, Mesh, PlaneGeometry, ShaderMaterial } from "three";

/** What the floor under a portrait shows. Each level runs from 0 to 1. */
export type Ground = {
  travelled: number;
  clock: number;
  strength: number;
  swept: number;
  scan: number;
  charging: number;
  asleep: number;
};

const BREATH_SECONDS = 5;

/** How bright a sleeping robot is right now, from 0 to 1. */
export function breath(clock: number): number {
  return (0.5 - 0.5 * Math.cos((clock / BREATH_SECONDS) * Math.PI * 2)) ** 1.5;
}

const VERTEX = `
varying vec2 spot;
void main() {
  spot = vec2(position.x, -position.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = `
uniform vec3 color;
uniform vec3 energy;
uniform float travelled;
uniform float clock;
uniform float strength;
uniform float swept;
uniform float scan;
uniform float charging;
varying vec2 spot;
const float CELL = 0.27;
const float DOT = 0.022;
const float REACH = 2.4;

float chance(vec2 seed) {
  return fract(sin(dot(mod(seed, 97.0), vec2(12.9898, 78.233))) * 43758.5453);
}

float wave(float far, float phase) {
  float front = mix(0.8, REACH, phase) - far;
  float tail = front > 0.0 ? exp(-front * 3.2) : exp(-front * front * 160.0);
  return tail * (1.0 - phase) * smoothstep(0.0, 0.12, phase);
}

float inflow(float far, float phase) {
  float front = far - mix(REACH, 0.9, phase);
  float tail = front > 0.0 ? exp(-front * 3.2) : exp(-front * front * 160.0);
  return tail * smoothstep(0.0, 0.35, phase) * (1.0 - smoothstep(0.85, 1.0, phase));
}

void main() {
  vec2 grid = vec2(spot.x, spot.y - travelled) / CELL;
  float row = floor(grid.y);
  grid.x += 0.5 * mod(row, 2.0);
  vec2 cell = vec2(floor(grid.x), row);
  vec2 drift = (vec2(chance(cell), chance(cell + 31.0)) - 0.5) * 0.5 * swept;
  vec2 offset = (fract(grid) - 0.5 - drift) * CELL;
  vec2 center = spot - offset;
  float far = length(center);

  float echo = scan * (wave(far, fract(clock * 0.4)) + wave(far, fract(clock * 0.4 + 0.5)));
  float flow = charging * (inflow(far, fract(clock * 0.25)) + inflow(far, fract(clock * 0.25 + 0.5)));
  flow *= 1.0 - smoothstep(1.9, REACH, far);
  echo += 0.8 * flow;
  float size = DOT * mix(1.0, 0.5 + chance(cell + 7.0), swept) * (1.0 + 0.8 * echo);
  float soft = max(length(fwidth(spot)), 0.001);
  float dust = 1.0 - smoothstep(size - soft, size + soft, length(offset));
  float edge = 1.0 - smoothstep(1.0, REACH, far);
  float path = (1.0 - smoothstep(0.86, 0.94, abs(center.x))) * smoothstep(-0.1, 0.1, center.y);
  float light = mix(0.45, 0.26, scan) * mix(1.0, 0.4, charging) * edge + 0.75 * echo;
  float field = dust * light * strength * (1.0 - path * swept);
  gl_FragColor = vec4(mix(color, energy, smoothstep(0.08, 0.45, flow)), min(field, 1.0));
}`;

/** Dots on the floor. They are part of the robot, so they slide against the way it faces. */
export function buildGround(): Mesh<PlaneGeometry, ShaderMaterial> {
  const ground = new Mesh(
    new PlaneGeometry(5.2, 5.2),
    new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        color: { value: new Color() },
        energy: { value: new Color() },
        travelled: { value: 0 },
        clock: { value: 0 },
        strength: { value: 0 },
        swept: { value: 0 },
        scan: { value: 0 },
        charging: { value: 0 },
      },
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.renderOrder = -1;
  return ground;
}

export function layGround(ground: Mesh<PlaneGeometry, ShaderMaterial>, state: Ground, dark: boolean) {
  const { uniforms } = ground.material;
  uniforms.color.value.set(dark ? "#ffffff" : "#000000");
  uniforms.energy.value.setStyle(dark ? "#32d74b" : "#1f9d3a", LinearSRGBColorSpace);
  uniforms.travelled.value = state.travelled;
  uniforms.clock.value = state.clock;
  uniforms.strength.value = state.strength;
  uniforms.swept.value = state.swept;
  uniforms.scan.value = state.scan;
  uniforms.charging.value = state.charging;
}
