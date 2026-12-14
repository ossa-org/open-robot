type Home = { language?: string };

const files = import.meta.glob<Record<string, string>>("./languages/*.json", { import: "default" });

let known: Record<string, string> = {};
let spoken = "en";

/** The words of the interface. The English text is the key, so a missing one is still readable. */
export function t(words: string, values: Record<string, string | number> = {}): string {
  return (known[words] ?? words).replace(/{{(\w+)}}/g, (gap, name: string) => String(values[name] ?? gap));
}

/** The language for numbers and dates. Undefined is the one of the system. */
export const locale = () => (spoken === "en" ? undefined : spoken);

/** Loads the words of a language. One that nobody translated is English. */
export async function speak(language: string): Promise<void> {
  const path = `./languages/${language}.json`;
  const isKnown = Object.hasOwn(files, path);
  known = isKnown ? await files[path]() : {};
  spoken = isKnown ? language : "en";
}

/** Speaks like the portal around it. Another language starts the page again, so every word changes. */
export async function speakLikeHome(home: Home | undefined): Promise<void> {
  const language = home?.language ?? "en";
  await speak(language);
  window.addEventListener("open-home", (event) => {
    const next = (event as CustomEvent<Home>).detail.language ?? "en";
    if (next !== language) {
      window.location.reload();
    }
  });
}
