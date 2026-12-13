import { DoorOpen, House, Lightbulb } from "lucide-react";
import { Dialog } from "./Dialog";

type BuildMapProps = {
  ready: boolean;
  onStart: () => void;
  onClose: () => void;
};

export function BuildMap({ ready, onStart, onClose }: BuildMapProps) {
  return (
    <Dialog label="Build a new map" onClose={onClose}>
      <h2>Build a new map</h2>
      <p>The robot drives through your home without vacuuming.</p>
      <ul className="checks">
        <li>
          <Lightbulb size={22} strokeWidth={1.5} />
          Lights on
        </li>
        <li>
          <DoorOpen size={22} strokeWidth={1.5} />
          Doors open
        </li>
        <li data-missing={!ready}>
          <House size={22} strokeWidth={1.5} />
          On its base
        </li>
      </ul>
      <div className="dialog-actions">
        <button type="button" className="push" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="push push-main" disabled={!ready} onClick={onStart}>
          Start
        </button>
      </div>
    </Dialog>
  );
}
