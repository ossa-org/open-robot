import { DoorOpen, House, Lightbulb } from "lucide-react";
import { Dialog } from "./Dialog";
import { t } from "./words";

type BuildMapProps = {
  ready: boolean;
  onStart: () => void;
  onClose: () => void;
};

export function BuildMap({ ready, onStart, onClose }: BuildMapProps) {
  return (
    <Dialog label={t("Build a new map")} onClose={onClose}>
      <h2>{t("Build a new map")}</h2>
      <p>{t("The robot drives through your home without vacuuming.")}</p>
      <ul className="checks">
        <li>
          <Lightbulb size={22} strokeWidth={1.5} />
          {t("Lights on")}
        </li>
        <li>
          <DoorOpen size={22} strokeWidth={1.5} />
          {t("Doors open")}
        </li>
        <li data-missing={!ready}>
          <House size={22} strokeWidth={1.5} />
          {t("On its base")}
        </li>
      </ul>
      <div className="dialog-actions">
        <button type="button" className="push" onClick={onClose}>
          {t("Cancel")}
        </button>
        <button type="button" className="push push-main" disabled={!ready} onClick={onStart}>
          {t("Start")}
        </button>
      </div>
    </Dialog>
  );
}
