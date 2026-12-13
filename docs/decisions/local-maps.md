# Local maps

## Context

The desktop app is a local controller for a Roomba on the LAN. A floor plan of the rooms, a live position, the path the robot intends to drive, and the path it already drove are what the iRobot app shows on top of a smart map. Those pictures come from a different API than the one this app speaks.

The local session is MQTT over TLS on port 8883, the same session [dorita980](https://github.com/koalazak/dorita980) uses. The robot publishes its AWS IoT shadow. Commands go to the `cmd` topic as JSON (`command`, `time`, `initiator`). Preferences go to `delta`. There is no local topic, HTTP route, or shadow field that returns the room polygons.

Firmware 3.20.7 stopped pushing `pose` in the shadow. Since roombapy 2.0.1 (3 September 2026) a client can ask a newer robot for the current point instead. The published reply is x, y, and theta in the dock frame, plus map ids. It was measured on an i7+ (lewis), two s9+ robots, and a Braava jet m6. It does not include room polygons. Roomba+ 4.3.0b8 (4 October 2026) draws a live trail from those answers and states that the trail carries no rooms.

`pmaps` and `lastCommand` in the same shadow can carry a map id, a map version, and region ids with names. Those appear after a room clean has already been issued, often by the official app. They are identifiers, not outlines. The outlines live in the cloud unified map format, fetched with an iRobot account from `/v1/{robotid}/pmaps/{pmap_id}/versions/{pmapv_id}`. That document is a set of 2D layers: borders, doors, room polygons, zones, keep-out zones, and a sampled trail. It is not a mesh, a height field, or a camera point cloud. Nothing in the local session returns it.

A planned route is not a shadow field. The official app draws it from the cloud map plus the mission. A stored history of where the robot drove is the same cloud document, or a trail a local client recorded itself from `pose` while it stayed connected. The robot does not hand that trail back later over MQTT.

## Decision

The app does not fetch persistent maps. It draws the floor the robot has driven over, from positions it recorded itself.

Each mission is stored on this computer as a run: points in the dock frame, split where the position was lost. Runs from another map are left out, because their origin differs. It works the same for a robot that pushes `pose` and for one that answers `req`.

The map screen looks like an architect's model: a plain floor, low walls cut level, and models of the robot and its base. One run lies on it as a strip as wide as the robot, as a heatmap that is hotter where the robot passed more often. The colours are steps of inferno in the dark theme and of YlOrRd in the light one, so more passes always stand out more from the floor. It is the run in progress or the last one, and an earlier one can be chosen. This counts drives, so a mapping run shows passes although it does not clean. Every run on the map helps to estimate the walls.

The walls are an estimate, are called so in the interface, and can be switched off:

- `src/outline.ts` finds the outer walls. It closes gaps up to about a metre, fills the loops, finds the main direction of the walls, squares the sides and moves them to the edge of the drives.
- `src/partitions.ts` finds inner walls. An inner wall is a straight gap the robot followed on both sides, or for long on one, and it holds on to another wall. A corridor the robot took three times or more has a wall too, although there are doors at both ends. A drive fits a wall on either side of it, and the side that closes a corner with another wall wins. Nothing stands right beside the base. What the robot could drive around is furniture, and where it went through is a door. A wall with a door in it is judged as one wall, because the parts beside the door can each be too short to tell. Long furniture against a wall can still pass for a wall.

`src/rooms.ts` divides the estimated floor into rooms at doors and narrow passages. These are the app's own rooms, not the robot's. Once the robot has cleaned a room by its number, the room follows that drive instead. The map shows them with the walls. A wall that would end in the open is carried on, or turned, where the robot crossed the least. An open space has no door to divide it by, so a kitchen that opens to a living room needs a line from the person. A person can name, divide and join rooms on the map, and draw, move and remove inner walls on the plan. That is kept per map as places and lines, never as a list of rooms, so it still fits when the walls are corrected. The robot is not told about any of it. A room number of the robot belongs to one map and may change when a map is made anew, so a place is remembered by where it lies and its number has to be confirmed by a drive.

The estimate has to work in any home, so it is tested on many. `workbench/homes.ts` makes homes of five kinds with known rooms, and the drives a robot would report in them: with and without furniture, after mapping only and after a clean, steady and with lost positions. `workbench/homes.test.ts` fails when fewer rooms are found than before. A change to the estimate is judged by these, never by one real home.

The map repairs itself. While the robot drives, `src/plan.ts` leaves the walls where they are until the robot leaves the known floor or goes through a wall, and a wall that would move by less than the robot is wide stays. Once the robot rests, everything is estimated afresh from all the stored runs, so a new run corrects what an earlier one got wrong.

The base stands where the runs began and ended, taken from the latest of those places without the ones that stray. It used to be drawn at the origin of the map, but the robot can set off a quarter of a metre away from it. The base is a tower when the robot reports a bag. It stands square to the walls with its back to one, where the robot never drove.

A position on a draft map, one without a version, has an origin of its own. On 13 December 2026 the i7 switched to a draft for 90 seconds in the middle of a run on its saved map. Such points are left out once the run is on a saved map.

## Rejected

- Downloading the cloud unified map. It is the only source of room polygons and of a stored trail, and it requires an iRobot account and an internet call. This app stays on the LAN.
- Drawing rooms in 3D from the local session. The shadow has no polygons and no mesh. The estimated walls above come from the drives, not from the robot's own rooms.
- Gaussian splatting from the robot. A splat needs photographs from many known places. The local session carries no camera frame, and nothing was found that gives one out: no image field in the recorded reports, no local topic in dorita980, roombapy or Roomba+. The i7 has a camera and no lidar. Reading the camera would mean replacing the firmware. A splat made with a phone and loaded as a file would stay on this computer and is open, if someone wants it.
- Treating the estimated walls as facts. These robots do not report where they bumped, so a wall is only ever an estimate, is named one, and is never used to steer the robot.

- Splitting or merging rooms from this app. No local command for it is known for the i7, and the official app edits rooms in the cloud map. The robot can be sent to a room by its id.

## Consequences

The map starts empty and needs the app to be open while the robot drives. A run made while the app was closed is missing.

A robot that does not know where it is leaves no map. On 13 December 2026 the i7 this was built on answered `"type": "unknown"` through a whole mapping run, which ended with error 1010. The app names that state instead of showing an empty floor. Whether a robot without internet access can finish saving a new map is not known.

Room names the shadow does not carry stay as `Room {id}`. The official app remains the place that shows the smart map. The full survey is [what a Roomba shares about its map](../research/local-map/README.md).
