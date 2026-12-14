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
        viewBox="0 0 240 240"
        role="img"
        aria-label="Open Robot"
        onTransitionEnd={onDone}
      >
        <g className="logo-mark">
          <g transform="translate(0 5)">
            <path d="M16 102A104 104 0 0 1 224 102C224 110 219 114 212 114H208C201 114 197 110 196 103A76 76 0 0 0 44 103C43 110 39 114 32 114H28C21 114 16 110 16 102Z" />
            <path
              fillRule="evenodd"
              d="M28 130H50C56 130 60 126 60 120V112A60 60 0 0 1 180 112V120C180 126 184 130 190 130H212C220 130 224 134 223 142A104 104 0 0 1 17 142C16 134 20 130 28 130ZM120 112A30 30 0 1 0 120 172A30 30 0 1 0 120 112Z"
            />
          </g>
        </g>
      </svg>
    </div>
  );
}
