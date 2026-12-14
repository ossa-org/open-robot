export type Stroke = { name: string; given: unknown[] };

/** A canvas context that draws nothing and remembers what it was asked for. */
export function fakePen() {
  const strokes: Stroke[] = [];
  const settings: Record<string, unknown> = { globalAlpha: 1 };
  const pixels = (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height });
  const answers: Record<string, (...given: never[]) => unknown> = {
    measureText: (text: string) => ({ width: text.length * 6 }),
    getImageData: (_x: number, _y: number, width: number, height: number) => pixels(width, height),
    createImageData: pixels,
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    createConicGradient: () => ({ addColorStop: () => undefined }),
  };
  const context = new Proxy(settings, {
    get: (_, name: string) =>
      name in settings
        ? settings[name]
        : (...given: unknown[]) => {
            strokes.push({ name, given });
            return answers[name]?.(...(given as never[]));
          },
    set: (_, name: string, value) => {
      settings[name] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { context, strokes, of: (name: string) => strokes.filter((one) => one.name === name).map(({ given }) => given) };
}
