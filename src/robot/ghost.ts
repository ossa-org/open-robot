import { Color, NoBlending, ShaderMaterial } from "three";

/** How far a portrait has loaded, from 0 to 1, and where the light is that passes over it. */
export type Loading = { shown: number; clock: number };

const EDGE = 1.25;
const SWEEP_SECONDS = 1.7;

const VERTEX = `
varying vec3 facing;
varying vec3 eye;
varying float depth;
void main() {
  vec4 seen = modelViewMatrix * vec4(position, 1.0);
  facing = normalize(normalMatrix * normal);
  eye = normalize(-seen.xyz);
  depth = (modelMatrix * vec4(position, 1.0)).z;
  gl_Position = projectionMatrix * seen;
}`;

const FRAGMENT = `
uniform vec3 color;
uniform float front;
uniform float light;
varying vec3 facing;
varying vec3 eye;
varying float depth;
void main() {
  if (depth < front) discard;
  float rim = 1.0 - abs(dot(normalize(facing), normalize(eye)));
  float behind = light - depth;
  float glow = behind > 0.0 ? exp(-behind * 2.6) : exp(-behind * behind * 220.0);
  float seam = exp(-(depth - front) * 14.0);
  float alpha = clamp(0.05 + 0.4 * rim * rim + 0.26 * glow + 0.6 * seam, 0.0, 1.0);
  gl_FragColor = vec4(color * alpha, alpha);
}`;

/** The outline of a robot that is not there yet. It stands in for every material at once. */
export function buildGhost(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    blending: NoBlending,
    uniforms: {
      color: { value: new Color() },
      front: { value: 0 },
      light: { value: 0 },
    },
  });
}

/** The line between the finished part and the outline, from the far edge to the near one. */
export function frontOf({ shown }: Loading): number {
  return shown === 0 ? -10 : (shown * 2 - 1) * EDGE;
}

export function lightGhost(ghost: ShaderMaterial, loading: Loading, dark: boolean) {
  const pass = (loading.clock / SWEEP_SECONDS) % 1;
  ghost.uniforms.color.value.set(dark ? "#ffffff" : "#000000");
  ghost.uniforms.front.value = frontOf(loading);
  ghost.uniforms.light.value = (pass * 2 - 1) * EDGE * 1.5;
}
