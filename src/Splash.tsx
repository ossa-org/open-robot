import { useEffect, useState } from "react";

const LAP_MS = 900;

/** The logo turns once, fades, and only then gives the window away. */
export function Splash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [turned, setTurned] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setTurned(true), LAP_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="splash" data-tauri-drag-region>
      <svg
        data-leaving={ready && turned}
        width="88"
        height="88"
        viewBox="0 0 64 64"
        role="img"
        aria-label="Open Roomba"
        onTransitionEnd={onDone}
      >
        <path className="logo-ring" d="M19.28 52.35A24 24 0 1 1 44.72 52.35" />
        <circle cx="32" cy="32" r="9" />
      </svg>
    </div>
  );
}
