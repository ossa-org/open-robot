import { useEffect, useState } from "react";

const system = () => matchMedia("(prefers-color-scheme: dark)");

/** Whether an element is on a dark ground. Dark robots need more light around them there. */
export function isDark(element: Element): boolean {
  const scheme = getComputedStyle(element).colorScheme;
  return scheme === "dark" || (scheme !== "light" && system().matches);
}

/** Whether the page is dark, also after the person or the portal around it changes that. */
export function useDark(): boolean {
  const [dark, setDark] = useState(() => isDark(document.documentElement));
  useEffect(() => {
    const look = () => setDark(isDark(document.documentElement));
    const list = system();
    list.addEventListener("change", look);
    window.addEventListener("open-home", look);
    return () => {
      list.removeEventListener("change", look);
      window.removeEventListener("open-home", look);
    };
  }, []);
  return dark;
}
