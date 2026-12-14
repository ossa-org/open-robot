import { DoorOpen, House, Timer } from "lucide-react";
import { Dialog } from "./Dialog";
import { t } from "./words";

type RecognizeRoomsProps = {
  thorough: boolean;
  ready: boolean;
  onStart: () => void;
  onClose: () => void;
};

/**
 * A robot does not tell where its rooms are, so it has to be sent to each of them once. When it is
 * `thorough` it also cleans them, which shows their walls.
 */
export function RecognizeRooms({ thorough, ready, onStart, onClose }: RecognizeRoomsProps) {
  const title = thorough ? t("Map every room") : t("Recognize rooms");
  return (
    <Dialog label={title} onClose={onClose}>
      <h2>{title}</h2>
      <p>
        {thorough
          ? t("The robot cleans one room after another. The map learns where each of them ends.")
          : t("The robot goes to one room after another and returns to its base in between.")}
      </p>
      <ul className="checks">
        <li>
          <DoorOpen size={22} strokeWidth={1.5} />
          {t("Doors open")}
        </li>
        <li data-missing={!ready}>
          <House size={22} strokeWidth={1.5} />
          {t("On its base")}
        </li>
        <li>
          <Timer size={22} strokeWidth={1.5} />
          {thorough ? t("Takes hours") : t("Takes a while")}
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
