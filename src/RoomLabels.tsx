import { useMemo, useState, type Ref } from "react";
import { namesOf, numbersOf, type Layout } from "./layout";
import { popupMenu } from "./native";
import { RenameField } from "./RenameField";
import type { Room } from "./rooms";

type RoomLabelsProps = {
  ref: Ref<HTMLDivElement>;
  rooms: Room[];
  layout: Layout;
  fixed: boolean;
  drawn: boolean;
  cleanable: number[];
  onClean: (number: number) => void;
  onName: (room: Room, name: string) => void;
  onDivide: () => void;
  onJoin: (room: Room, other: Room) => void;
};

/** The name of every room, or its size until it has one. The map puts each label in its place. */
export function RoomLabels({ ref, rooms, layout, fixed, drawn, cleanable, onClean, onName, onDivide, onJoin }: RoomLabelsProps) {
  const [naming, setNaming] = useState<number | null>(null);
  const names = useMemo(() => namesOf(rooms, layout), [rooms, layout]);
  const numbers = useMemo(() => numbersOf(rooms, layout), [rooms, layout]);
  const textOf = (at: number) => names[at] ?? sizeText(rooms[at]);

  return (
    <div ref={ref} className="room-labels" data-fixed={fixed} data-drawn={drawn}>
      {rooms.map((room, at) => (
        <div key={at} className="room-label">
          {naming === at ? (
            <RenameField
              label="Room name"
              name={names[at] ?? ""}
              onDone={(name) => {
                setNaming(null);
                if (name !== null) {
                  onName(room, name);
                }
              }}
            />
          ) : (
            <button
              type="button"
              data-named={names[at] !== null}
              title={sizeText(room)}
              onClick={() =>
                void popupMenu([
                  ...numbers[at]
                    .filter((number) => cleanable.includes(number))
                    .slice(0, 1)
                    .map((number) => ({ text: "Clean This Room", action: () => onClean(number) })),
                  { text: names[at] ? "Rename…" : "Name…", action: () => setNaming(at) },
                  { text: "Divide…", action: onDivide },
                  ...room.next.map((other) => ({
                    text: `Join with ${textOf(other)}`,
                    action: () => onJoin(room, rooms[other]),
                  })),
                ])
              }
            >
              {textOf(at)}
              {numbers[at].length > 0 ? <small>{numbers[at].map((number) => `#${number}`).join(" ")}</small> : null}
              {drawn && names[at] ? <em>{sizeText(room)}</em> : null}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

const sizeText = ({ area }: Room) =>
  `${(area / 1e6).toLocaleString(undefined, { maximumFractionDigits: 1 })} m²`;
