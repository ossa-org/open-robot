import { useState } from "react";

type RenameFieldProps = {
  label: string;
  name: string;
  onDone: (name: string | null) => void;
};

/** A name that is being typed. Enter or leaving it accepts, Escape gives up and answers `null`. */
export function RenameField({ label, name, onDone }: RenameFieldProps) {
  const [draft, setDraft] = useState(name);
  const accept = () => onDone(draft.trim() && draft.trim() !== name ? draft.trim() : null);

  return (
    <input
      className="rename"
      value={draft}
      autoFocus
      maxLength={64}
      aria-label={label}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={accept}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          accept();
        } else if (event.key === "Escape") {
          onDone(null);
        }
      }}
    />
  );
}
