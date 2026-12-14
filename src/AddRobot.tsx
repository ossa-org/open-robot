import { host } from "#host";
import { useEffect, useState } from "react";
import { discoverRobots, errorCode, errorMessage, pairRobot } from "./api";
import { Dialog } from "./Dialog";
import { robotName } from "./model";
import { RobotPicture } from "./robot/RobotPicture";
import type { DiscoveredRobot, PairedRobot } from "./types";

type AddRobotProps = {
  paired: PairedRobot[];
  target: PairedRobot | null;
  onPaired: (robot: PairedRobot) => void;
  onClose: () => void;
};

/** Finds a robot and pairs it. With a target it goes straight to pairing that one. */
export function AddRobot({ paired, target, onPaired, onClose }: AddRobotProps) {
  const [found, setFound] = useState<DiscoveredRobot[] | null>(null);
  const [chosen, setChosen] = useState(target);
  const [error, setError] = useState<string | null>(null);
  const [cloudOnly, setCloudOnly] = useState(false);
  const [round, setRound] = useState(0);
  const [address, setAddress] = useState("");
  const [isAsking, setIsAsking] = useState(false);

  useEffect(() => {
    if (target) {
      return;
    }
    let active = true;
    setFound(null);
    setError(null);
    const timer = window.setTimeout(() => {
      discoverRobots()
        .then((robots) => active && setFound(robots))
        .catch((reason) => {
          if (active) {
            setFound([]);
            setError(errorMessage(reason));
          }
        });
    });
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [target, round]);

  useEffect(() => {
    if (!chosen) {
      return;
    }
    let active = true;
    setError(null);
    const timer = window.setTimeout(() => {
      pairRobot(chosen)
        .then((robot) => active && onPaired(robot))
        .catch((reason) => {
          if (active) {
            setCloudOnly(errorCode(reason) === "cloud-only");
            setError(errorMessage(reason));
          }
        });
    });
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [chosen, round]);

  async function askAddress() {
    setIsAsking(true);
    setError(null);
    try {
      const answered = await discoverRobots(address);
      setFound(answered);
      if (answered.length === 0) {
        setError("No robot answered at this address.");
      }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setIsAsking(false);
    }
  }

  const fresh = found?.filter((robot) => !paired.some((known) => known.id === robot.id)) ?? [];

  if (chosen) {
    return (
      <Dialog label={`Pair ${robotName(chosen)}`} onClose={onClose}>
        <RobotPicture sku={chosen.model} mood={error ? "warning" : "busy"} size={180} turnable />
        <h2>{error ? "Pairing didn’t work" : `Hold Home on ${robotName(chosen)}`}</h2>
        <p>{pairingHint(cloudOnly, error !== null)}</p>
        <div className="dialog-actions">
          <button type="button" className="push" onClick={onClose}>
            Cancel
          </button>
          {error && !cloudOnly ? (
            <button
              type="button"
              className="push push-main"
              onClick={() => setRound((value) => value + 1)}
            >
              Try again
            </button>
          ) : null}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog label="Add robot" onClose={onClose}>
      {fresh.length > 0 ? (
        <ul className="found">
          {fresh.map((robot) => (
            <li key={robot.id}>
              <button type="button" onClick={() => setChosen(robot)}>
                <RobotPicture sku={robot.model} mood="calm" size={120} />
                {robotName(robot)}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <RobotPicture sku={null} mood={found ? "off" : "busy"} size={180} />
          <h2>{found ? "No new robots found" : "Looking for robots"}</h2>
          <p>{error ?? `The robot and ${host.keeper} have to be on the same network.`}</p>
          {found ? (
            <form
              className="address"
              onSubmit={(event) => {
                event.preventDefault();
                void askAddress();
              }}
            >
              <input
                type="text"
                className="search"
                inputMode="decimal"
                placeholder="192.168.1.20"
                aria-label="Address of the robot"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
              <button type="submit" className="push" disabled={isAsking || address.trim() === ""}>
                {isAsking ? "Connecting…" : "Connect"}
              </button>
            </form>
          ) : null}
        </>
      )}
      <div className="dialog-actions">
        <button type="button" className="push" onClick={onClose}>
          Cancel
        </button>
        {found ? (
          <button type="button" className="push" onClick={() => setRound((value) => value + 1)}>
            Search again
          </button>
        ) : null}
      </div>
    </Dialog>
  );
}

function pairingHint(cloudOnly: boolean, failed: boolean): string {
  if (cloudOnly) {
    return "This robot only works through the iRobot cloud, so it can’t be used here.";
  }
  return failed
    ? "Keep the robot on its base. Hold Home until it plays a tune, then let go."
    : "Put it on its base. Let go when it plays a tune and the Wi‑Fi light flashes.";
}
