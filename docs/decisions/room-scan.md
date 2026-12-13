# Room scan

Status: proposed. Nothing of this is built. A trial on one real room comes first.

## Context

The map shows the driven floor and no room around it, because the robot sends nothing else ([local maps](local-maps.md)). A phone camera can supply the room. The scan and the robot then use two different frames, and something has to tie them together.

A scan made from photographs has no known scale, no known up, and no known place. The robot reports x, y and heading in millimetres and radians from its base, on a flat floor. Seven numbers are missing: scale, three rotations and three shifts.

## Decision

**The robot is the marker.** The person films the room with the robot in view. The app remembers the pose the robot had at that time. A robot on its base is at the origin, so this also works for one that reports no position.

1. The floor is found as the largest flat surface under the cameras. That fixes up and height, which leaves scale, heading and two shifts.
2. The person lays the app's model of the robot over the robot in the scan: move, turn, resize. That one gesture gives the four numbers left. The size of the robot is known, so it also gives the scale.
3. Recorded runs correct the rest. The driven strips have to lie on free floor and must not pass through anything lower than the robot. The app searches close to the gesture for the best fit and shows how much of the driven floor agrees.

Every scan keeps its own alignment, tied to the map the robot used. Another room is filmed with the robot standing in it, so it needs no base in view. An alignment is marked as out of date when the robot changes to another map, and the driven strips show when the base has been moved.

**The picture.** The scan replaces the grey background of the map. Everything above a chosen height is cut away, so the view from above looks into the room. The robot is a solid in the same scene, so it goes behind a sofa and under a table. The floor already driven is tinted. Between two reports the robot glides, one report behind, and it never runs ahead of what it said.

**Rooms.** When a run was started for one room, the floor it covered is that room's area. A click there starts that room. The area comes from driving, not from the scan.

**The engines.** All of them are compiled into the app.

| Part | Library | Licence | Condition |
| --- | --- | --- | --- |
| Camera positions | COLMAP as a library | BSD-3-Clause | Built without `GPU`, `GUI`, `LSD` and `CGAL`, and with CHOLMOD's `CHOLMOD_GPL` off |
| Splat training | Brush | Apache-2.0 | Pinned to one commit, because its crates are not on crates.io |
| Display | Spark on three.js | MIT | |

The condition on COLMAP matters. A default build takes in SiftGPU, which is licensed for educational, research and non-profit use only, LSD under the AGPL, and GPL modules of CHOLMOD. What stays of CHOLMOD is LGPL, so its notice ships with the app and the source has to stay available. CI checks the linked libraries, so that a build option cannot bring one back.

Each engine sits behind a port of `crates/app`, so it can be replaced.

## Rejected

- visloc-rs. One library in Rust would do both steps, and it is seven months old with one main author. It is the first to look at again.
- OpenMVG. Its licence is clean (MPL-2.0) and it builds more easily, but its last release is from December 2023. It is the fallback if COLMAP cannot be built on all three systems.
- The original Gaussian splatting code (a research licence), LichtFeld Studio (GPL-3.0), and gsplat (needs Python and, outside data centres, CUDA).
- Clicking the base, its direction and two points a known distance apart. It takes four careful clicks, needs a tape measure, and the robot gives all of it at once.
- A printed marker. One more thing to have, and the robot already is one.
- Sending the scan to the robot. There is no local command for it, and the robot goes on navigating by its own map.

## Open

- Whether COLMAP on the processor alone is quick enough. The licensed-out part is the one that uses the graphics card.
- Whether the three-system build of COLMAP without those parts works. It has not been tried.
- Which way a docked robot's heading points. No report with a known position has been recorded yet, and the fit in step 2 depends on it.
- Whether a black, glossy robot comes out well enough in a scan to lay a model over it.
- How far the robot's own map bends over a whole home. One rigid alignment per room limits the error, and the agreement figure shows it.
- An error of 2° in the heading moves a point 5 m away by 17 cm. Step 3 has to remove that.
