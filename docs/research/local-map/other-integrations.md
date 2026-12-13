# Other public Roomba map integrations

Retrieved 13 Dec 2026. Each fact below is tied to a page read that day. Dates in the citations are the source’s own date when the page stated one.

Classification used here:

- **Local-only:** the picture is drawn from data the robot sends on the LAN. A floor-plan PNG the person supplies is noted as an overlay, not as robot geometry.
- **Cloud:** the picture is iRobot’s map, fetched with an account (even if the web server itself runs at home).
- **Hybrid:** local control or a local trail, plus room geometry or names that come from the iRobot account or from a map the official app already stored.

A card that only displays an image another program already drew is marked as a consumer, not as a source of coordinates.

## What picture does each project show, and where do the coordinates come from?

### Takeaway

The projects that look like “a Roomba map” are mostly a trail of pose points, a cloud floor plan, or a card showing an image someone else rendered. The only published local room shapes that are not iRobot’s map file are Roomba+ rooms learned from a 900-series cleaning trail. An i7’s room outlines, where a project draws them, are described as the robot’s saved iRobot map, and the dashboard that places those outlines on a card asks for the iRobot account.

### Cited Findings

#### dorita980 (koalazak/dorita980) — local-only library, no renderer of its own

- The library speaks the local MQTT/TLS protocol. Known families include 600, 800, 900, e/i (including i7/i7+), J, Braava m6, and Combo 10 Max. V4 / Matter-first robots are work in progress. — [dorita980 README](https://github.com/koalazak/dorita980/blob/master/README.md), retrieved 13 Dec 2026
- `getMission()` is documented as “With this you can draw a map” on models that report position. The sample payload is `pose: { theta: -160, point: { x: 166, y: -11 } }` plus `cleanMissionStatus`. The `mission` event repeats that object (default every 800 ms). — [dorita980 README](https://github.com/koalazak/dorita980/blob/master/README.md)
- The feature table marks “Get x,y,d Position” as yes for 1.6.x local and 2.x.x local, and as “-” for 3.x.x local. A note says some new firmwares do not report `pose` on the local connection. — [dorita980 README](https://github.com/koalazak/dorita980/blob/master/README.md)
- The README’s map picture is a 980 cleaning trail, with a link to a rest980 video, not a room-polygon viewer inside this repository. — [dorita980 README](https://github.com/koalazak/dorita980/blob/master/README.md)
- Room cleaning still uses `pmap_id`, `user_pmapv_id`, and `regions` copied from `lastCommand` or the `pmaps` property after a clean started in the iRobot app. Those are identifiers, not a drawn floor plan. — [dorita980 README](https://github.com/koalazak/dorita980/blob/master/README.md)

Picture: none inside the library. Callers that plot `pose.point` get a trail. Coordinates: local shadow `pose` (integer x, y, theta) on firmware that still pushes it.

#### rest980 `/map` (koalazak/rest980) — local-only canvas; the product also has a cloud API for firmware 1.6.x

- Author’s plan, 15 Nov 2016: `/map` would poll `getMission` for x,y about every 800 ms and the browser would draw points on an HTML canvas. “No image, just a html canvas.” Shipped the same day as experimental; the author said the map has to be nudged into place by hand. — [rest980 issue #2](https://github.com/koalazak/rest980/issues/2), created 2016-11-15, closed 2017-03-26
- 26 Mar 2017 the author closed further map work: “ok, new firmware and app now shows a nice map. I dont extend this feature anymore.” — [rest980 issue #2](https://github.com/koalazak/rest980/issues/2)
- Current README still serves local and cloud HTTP APIs. `GET /api/local/info/mission` returns `pos: { theta, point: {x, y} }`. Cloud info/history routes are labeled “only for firmware 1.6.x”. `enableCloud` defaults to yes. — [rest980 README](https://github.com/koalazak/rest980), retrieved 13 Dec 2026
- `views/map.ejs` is still in the tree. — [rest980 views](https://github.com/koalazak/rest980/tree/master/views), retrieved 13 Dec 2026
- A 2019 pull request added firmware-3 / Braava mission support and was closed by the maintainer on 1 Mar 2026 as partly obsolete, partly untestable, partly already implemented. — [rest980 PR #46](https://github.com/koalazak/rest980/pull/46), updated 2026-03-01

Picture: dots on a canvas while the robot reports x,y. No rooms, walls, or doors. Classification of the map page: **local-only**. The server as a whole can also call the 1.6.x cloud API, so the project is hybrid if cloud is left enabled, but `/map` does not use that API.

#### Roomba980-Python web map (NickWaterton/Roomba980-Python) — local-only trail, optional user image

- “Only local connections are supported.” Header note dated 19 Jun 2024 drops Python 3.6. Prominent note: firmware 3.20.7 stopped reporting tracking, “therefore realtime maps will not work.” — [Roomba980-Python README](https://github.com/NickWaterton/Roomba980-Python/blob/master/README.md), retrieved 13 Dec 2026
- The web UI is `http://<host>:<webport>/map/map.html` (example port 8200). It draws a live track. Screenshots compare that track with the official app map. Later robots update position about every 5 seconds, so the trail can show gaps. OpenCV renders a finished map; Pillow draws the live one. The page lets the user resize and rotate the view to match a floor plan. — [Roomba980-Python README](https://github.com/NickWaterton/Roomba980-Python/blob/master/README.md)
- “Supports Floor Plans for overlay on map” is a feature bullet. The coordinates the library publishes are `pose_theta`, `pose_point_x`, `pose_point_y` from the local shadow (sample values theta -179, x 181, y -13). — [Roomba980-Python README](https://github.com/NickWaterton/Roomba980-Python/blob/master/README.md)
- Finished maps can mark error, bin-full, and cancelled-run locations. — [Roomba980-Python README](https://github.com/NickWaterton/Roomba980-Python/blob/master/README.md)

Picture: a polyline of where the robot reported it was, optionally drawn on top of a floor-plan image the user supplies. That image is not robot geometry. **Local-only.** No room polygons.

#### roombapy (pschmitt/roombapy) — local-only pose API, no map UI

- README: firmware 2.x.x, local connections only. 900-series robots publish position in the shadow. Newer robots do not; `get_position()` / `watch_position()` ask instead. `RobotPosition` is metres and radians, origin at the dock, x along the heading when docked. A docked reading of about `[-0.01, 0.0, 0.0]` is cited as evidence the origin is measured, not hard-coded to zero. Default poll is 1 Hz. `get_position()` returns `None` when the robot has no fix. — [roombapy README](https://github.com/pschmitt/roombapy/blob/main/README.md), retrieved 13 Dec 2026
- Pull request “New, verified RRTP protocol”, merged 3 Sep 2026: since about 2021 newer robots stopped putting pose in the local shadow; they answer a position request. Field table: i7+ (lewis) returned coordinates repeatedly; two S9+ (lewis) returned coordinates mid-mission; Braava jet m6 answered with type `unknown` and no fix; i3 was not run. Historical, update, and adjustment request types were silent on hardware. 100 of 100 requests at 2 Hz were answered on a moving robot. — [roombapy PR #589](https://github.com/pschmitt/roombapy/pull/589), created 2026-09-02, merged 2026-09-03
- The same PR says the implementation had not yet been run on a robot at the time of the write-up (it was built from captures). The README section above describes the merged API as the way to read that position. — [roombapy PR #589](https://github.com/pschmitt/roombapy/pull/589); [roombapy README](https://github.com/pschmitt/roombapy/blob/main/README.md)

Picture: none. Callers get a point. **Local-only.** This is not a floor plan.

#### Roomba+ (johnnyh1975/ha_roomba_plus), 2026 — hybrid on i/s/j, local-only reconstruction on 900-series

- README claim, retrieved 13 Dec 2026: Classic robots (600, 900, i, s, j, Braava m6) connect on the LAN with no cloud account required; the account adds cloud room names, favorites, and history. V4/Prime robots (Combo and Plus 400 series, Combo 505, Roomba Max) are cloud-only. Live map and cleaning path: yes for 900, i/s/j, Braava m6, and Prime; no for 600. Clean-by-room: yes for i/s/j; for 900, “rooms are found and tracked, the robot cannot be sent to one.” Works without internet: yes for 600, 900, i/s/j, Braava m6; no for Prime. Tested examples include i7+, s9+, j7+, Combo j9+, and a 980. Requires Home Assistant 2025.5 or newer. — [ha_roomba_plus README](https://github.com/johnnyh1975/ha_roomba_plus), retrieved 13 Dec 2026
- Comparison row in that README: Roomba+ shows “Live path, rooms map, cleaning by room and area.” The built-in Home Assistant Roomba integration’s map column is “—”. `roomba_rest980` is described as “Floor plan from the cloud, no live path.” — [ha_roomba_plus README](https://github.com/johnnyh1975/ha_roomba_plus)
- Discussion 4 Oct 2026: for Classic robots that do not push position (named: i7, S9+, Braava jet m6), Roomba+ asks about once a second while the robot is moving, over the local connection it already holds, and draws the path live. Attribute `position_source: request`, coordinates `x_mm` / `y_mm`. The post says whether those coordinates match the cloud map “hasn’t been checked on any robot.” — [ha_roomba_plus discussion #194](https://github.com/johnnyh1975/ha_roomba_plus/discussions/194), published 2026-10-04
- Home Assistant thread, author post 4 Sep 2026: release 4.4 draws “the rooms of your iRobot map” under the live path, with names, and a see-through cleaned area. — [Home Assistant: Custom Integration / Roomba plus](https://community.home-assistant.io/t/custom-integration-roomba-plus/1011112), thread published 2026-05-20, post 2026-09-04
- Same thread, author, 25 Aug 2026: a 900-series “keeps no map at all.” The picture is reconstructed from the position stream accumulated across missions. Furniture leaves holes, edges stop about one robot radius short of the wall, and boundaries fall at narrow coverage rather than at doorways. “Wall-accurate rooms would need obstacle data (where the robot bumped into things), and these robots don’t report it.” An i/s/j “does keep a real map, and the shapes come from the robot rather than from us.” — [Home Assistant thread](https://community.home-assistant.io/t/custom-integration-roomba-plus/1011112), post 2026-08-25
- Same thread, 27 Aug 2026, answering an i7 and i7+ owner who posted the robot’s map: “on an i7 the shapes come from the robot’s own saved map, not from anything we reconstruct.” — [Home Assistant thread](https://community.home-assistant.io/t/custom-integration-roomba-plus/1011112), post 2026-08-27
- Release v2.10.0, 26 Jun 2026: for EPHEMERAL 900-series robots, room and door detection was rebuilt. Rooms are density basins in accumulated coverage; doors are saddle points between basins. The old door-gap heuristic failed because dense pose samples never exceeded the gap threshold. Outlines on the live map come from that pipeline. — [ha_roomba_plus v2.10.0](https://github.com/johnnyh1975/ha_roomba_plus/releases/tag/v2.10.0), published 2026-06-26
- Issue filed 10 Dec 2026 on Roomba+ 4.8.7, Roomba 980 firmware v2.4.17-138, connection “Classic (local)”: `image.*_rooms_map` stayed on “No room layout yet. A 900 series learns its rooms from its cleaning runs” even after four areas were named, because pose steps longer than 450 mm were dropped. That 980 reported pose about every 3–4 seconds (1095 poses in 3355 s). Maintainer the same day: steps up to 1500 mm now count; fix is in beta 4.9.0b5 and the next stable 4.8.8. — [ha_roomba_plus issue #290](https://github.com/johnnyh1975/ha_roomba_plus/issues/290), created 2026-12-10
- Companion issue the same day: docked 980 `position` was raw odometry metres away from the dock (`pose.point` x=-15, y=-307, described as centimetres). The cleaning-path image already dock-corrects. Fix in the same beta: while phase is `charge` or `evac`, position is the dock origin. — [ha_roomba_plus issue #291](https://github.com/johnnyh1975/ha_roomba_plus/issues/291), created 2026-12-10
- Xiaomi vacuum map card doc: the card shows room outlines only when Roomba+ supplies `image.*_rooms_map`. It requires the iRobot account for “Smart Map robots” and for Prime. `image.*_prime_cleaning_map` is “a picture card” and “tells the card nothing about where the rooms are.” On i robots with firmware 22 or newer, “the positions come from the iRobot account.” Alignment of robot positions with the floor plan usually takes two to four missions through doors, except that firmware-22 i case. — [docs/xiaomi-vacuum-map-card.md](https://github.com/johnnyh1975/ha_roomba_plus/blob/main/docs/xiaomi-vacuum-map-card.md), retrieved 13 Dec 2026

Picture, by robot:

- 900-series: a coverage heatmap and room outlines inferred from the local pose trail. **Local-only.**
- i/s/j: a live trail from requested local pose, drawn on room shapes the author calls the robot’s saved map. Room names and the Lovelace card that exposes outlines are documented with the iRobot account. **Hybrid** when that map is shown. The trail alone is local.
- Prime / V4: iRobot-rendered map, floor plan, and live trail from the cloud. **Cloud.**

The Xiaomi card does not read a Roborock map off a Roomba. It displays `image.*_rooms_map`, which Roomba+ rendered.

#### goomba (gubsy420/goomba) — local control, no picture

- Created 2026-07-30. Fork of ia74/roomba_rest980 with the cloud half removed. “including per-room cleaning, with no iRobot account.” Feature table: “Anything requiring the iRobot cloud (maps, favorites) — ❌ by design.” — [gubsy420/goomba](https://github.com/gubsy420/goomba), retrieved 13 Dec 2026
- Room IDs are learned from rest980 `GET /api/local/info/state` → `lastCommand` (`pmap_id`, `user_pmapv_id`, regions) after the person starts a room clean once in the iRobot app. The README requires “Rooms already mapped in the iRobot app.” — [gubsy420/goomba](https://github.com/gubsy420/goomba)

Picture: none. **Local-only** for commands and for the identifiers it copies. It does not display a floor plan. The rooms themselves were mapped by the official app.

#### ha-rest980-roomba and lovelace-roomba-vacuum-card (jeremywillans) — local pose log painted on a user image; broken on current i/s/j firmware

- README banner: “Mapping data is no longer available in iRobot Firmware 3.20+. See Pinned Issue.” Setup still tells the user to replace `floor.png` with their own floor plan, and `image.php` draws the latest clean onto that background (`latest.png`). Room region ids are copied from local `lastCommand` after a clean started in the iRobot app. — [ha-rest980-roomba](https://github.com/jeremywillans/ha-rest980-roomba), retrieved 13 Dec 2026
- The Lovelace card’s `image` option is a path to a background picture (default a vacuum PNG, or `false` to hide it). It is a status card, not a geometry client. — [lovelace-roomba-vacuum-card](https://github.com/jeremywillans/lovelace-roomba-vacuum-card/), retrieved 13 Dec 2026
- Home Assistant thread, Nov–Dec 2021, still the thread the README points at for this setup: after firmware 3.20.7 (`lewis+3.20.7`), `pose` disappeared from `/api/local/info/state`, so the PHP map had no coordinates. Maintainer on 14 Jan 2022: maps still broken for s/i/j series. — [iRobot Roomba i7+ Configuration using Rest980](https://community.home-assistant.io/t/irobot-roomba-i7-configuration-using-rest980/161175), posts 2021-11-28, 2021-12-04, 2022-01-14

Picture when it worked: a trail logged from local `pose`, composited onto a PNG the user provided. **Local-only** trail plus a user image. Not room polygons. On firmware 3.20+ the project itself says the trail data is gone. The card only shows whatever image URL it is given.

#### ia74/roomba_rest980 — hybrid; local map marked as not available

- Feature table: “Map Image” is “⚠️” local and “✅” cloud. “Real-time map view” and “Real-time robot position” are “⚠️” on both columns, with the legend “Planned, requires jailbreak.” “Grab rooms dynamically” is cloud-only. “Locally grab rooms” is “🛠️ Planned, WIP.” — [ia74/roomba_rest980](https://github.com/ia74/roomba_rest980), retrieved 13 Dec 2026
- Home Assistant introduction, 18 Aug 2025: “Maps are not given locally anymore (firmware 2+),” so the integration logs into iRobot Home for room switches. Fully local mode is described as attributes only. Real-time position: the author was still looking for a way “without major modification.” — [HA thread 921713](https://community.home-assistant.io/t/roomba-i7-rest980-with-selective-room-cleaning-integrate-your-irobot-roomba-with-home-assistant/921713), post 2025-08-18
- 18 Nov 2025: a local-only setup is missing features “due to iRobot not exposing them in the user-side MQTT server.” — [HA thread 921713](https://community.home-assistant.io/t/roomba-i7-rest980-with-selective-room-cleaning-integrate-your-irobot-roomba-with-home-assistant/921713), post 2025-11-18

Picture with cloud login: the integration’s own table says a map image. This research did not fetch a screenshot that shows whether that image is polygons or a rendered bitmap. Coordinates, per the 18 Aug 2025 post and the BiTLab client below, are the cloud persistent map, not the local shadow. **Hybrid** (local rest980 for commands, cloud for the map). The README’s local map cell is explicitly not shipped.

A 25 Dec 2025 post in that thread describes unauthorized access to the robot and says pmap files were found on the device, and that re-enabling the missing `pose` field was still unsolved. The method is not recorded here. — [HA thread 921713, post 15](https://community.home-assistant.io/t/roomba-i7-rest980-with-selective-room-cleaning-integrate-your-irobot-roomba-with-home-assistant/921713/15), 2025-12-25

#### PyRoomba — cloud

- BiTLab sample: `get_maps` calls `GET /v1/{robot}/pmaps?activeDetails=2`, then `view_maps` calls `GET /v1/{robot}/pmaps/{pmap_id}/versions/{pmapv_id}/umf`. Host is the iRobot IoT API. — [BiTLab-BaggiliTruthLab/PyRoomba roomba.py](https://github.com/BiTLab-BaggiliTruthLab/PyRoomba/blob/master/roomba.py), retrieved 13 Dec 2026
- mitchcapper/PyRoomba (fork used in the Jan 2025 dorita980 discussion): local web server on 127.0.0.1:5000; the user logs in with the iRobot cloud account and then sees maps, room names, floor types, cleaned-area shapes, brush stalls, and mission history. Changelog month 2025-01. “Route Tracking”: real-time position “is no more (disabled by newer firmwares).” The mission timeline has room ids and timestamps, “isn’t overly granular,” and is not a coordinate path. — [mitchcapper/PyRoomba README](https://github.com/mitchcapper/PyRoomba/blob/master/README.md), retrieved 13 Dec 2026
- On dorita980 issue #148 (updated 23 Jan 2025), mitchcapper wrote that the cloud mission payload he sees has shapes, not a timestamped path, and maa-x named the cloud URL pattern `https://auth3.prod.iot.irobotapi.com/v1/robotid/pmaps/...`. maa-x also wrote that polling during a clean did not produce a live map; history updated when the mission finished. — [dorita980 issue #148](https://github.com/koalazak/dorita980/issues/148), comments 2025-01-21

Picture: room polygons, floor types, and a cleaned-area fill from the cloud UMF, plus a coarse room-order timeline. **Cloud.** Not a live position.

#### roomba-dashboard (Skamiplan/roomba-dashboard) — cloud, and not an i7

- Self-hosted dashboard for 2024+ “V4” / Matter-first robots. Tested only on Roomba Combo Max 705, SKU `X185240`, firmware `p25-705+9.3.6+I5.3.149`. “Older (pre-2024, non-V4) Roombas are not supported.” The robots “refuse local LAN connections,” so the server uses AWS IoT. — [Skamiplan/roomba-dashboard](https://github.com/Skamiplan/roomba-dashboard), retrieved 13 Dec 2026
- Picture described: floor plan, rooms, walls, doors, dock, live robot position and path trail, per-room area, spot clean by tapping a point, split/merge and keep-out zones. Map geometry: `GET /v1/p2maps/{id}/versions/{pv}/geojson` returns a presigned S3 archive with `rooms`, `floorPlan`, and `policyZones` GeoJSON. Render `simplifiedGeometry`, not the raw scan. Live position: cloud MQTT `livemap` topic. — [Skamiplan/roomba-dashboard](https://github.com/Skamiplan/roomba-dashboard)

Picture: the official V4 floor plan plus a live cloud trail. **Cloud**, even though the UI is self-hosted. Out of scope for an i7.

#### roombapy-prime — cloud maps for both generations

- PyPI v0.9.2, retrieved 13 Dec 2026: Prime/V4 robots are reached only through iRobot’s cloud (login, cloud MQTT including live map, REST for maps). Classic robots stay controlled locally by roombapy; this package is their cloud side (`pmaps`, history, favorites). Maps include reading metadata, editing rooms/zones, watching the live map while cleaning, and downloading the map bundle. — [roombapy-prime 0.9.2](https://pypi.org/project/roombapy-prime/0.9.2/)

Picture: cloud map and live cloud map. **Cloud** for the picture. Classic driving remains local in the other library.

#### SmartThings local (Stoeckie/smartthings-irobot-roomba-local) — local status, no floor plan

- Edge driver on the hub, local MQTT TLS port 8883. “No cloud, no bridge computer.” Capabilities listed: movement, switch, battery, a favorites list, empty-bin. Favorites are “learned from `lastCommand` (`pmap_id`, `regions`, `ordered`)” and started with the current `user_pmapv_id` from `pmaps`. Tested on an s9+, firmware 22.29.10. Stated to cover 600 and 900 series with wifi, i3, i7, i8, s9, j7 “and similar.” 2025 models (105, 205, 405, 505 and others) “refuse local connections.” — [Stoeckie/smartthings-irobot-roomba-local](https://github.com/Stoeckie/smartthings-irobot-roomba-local), retrieved 13 Dec 2026

Picture: none. The `pmaps` field used here is an id for a favorite, not a drawn polygon. **Local-only**, and not a map integration.

#### Valetudo (Hypfer/Valetudo) — not a Roomba

- Valetudo is a cloud replacement that runs on rooted vendor firmware and shows its own web UI and map. README points at an exhaustive supported-robot list. — [Valetudo README](https://github.com/Hypfer/Valetudo/blob/master/README.md), retrieved 13 Dec 2026
- The supported list, which says robots not on it are not supported, names Xiaomi, Dreame, MOVA, Roborock, Viomi, Eureka, Cecotec, Proscenic, Commodore, and IKOHS models. A search of that page for Roomba or iRobot returns no hits. — [Valetudo supported robots](https://valetudo.cloud/pages/general/supported-robots/), retrieved 13 Dec 2026

A Valetudo or Xiaomi/Roborock map card is a map of that other robot. It is not evidence that a Roomba floor plan exists on the LAN.

#### Home Assistant built-in Roomba integration

- Roomba+ comparison table: the built-in integration is local push, lists examples 690, 890, 960, 980, s9+, Braava m6, and its map column is “—”. — [ha_roomba_plus README](https://github.com/johnnyh1975/ha_roomba_plus), retrieved 13 Dec 2026

No map picture in that comparison.

### Inferences

- “Map” in the 2016–2021 local projects means a polyline of `pose.point`. “Map” in PyRoomba, roomba-dashboard, roombapy-prime, and the i7 half of Roomba+ means iRobot’s persistent map (UMF or p2maps GeoJSON).
- Integer shadow coordinates (x around 100–180 in the old samples) and Roomba+ millimetre conversion of `pose.point` (x=-15, y=-307 described as centimetres) are a different frame from roombapy’s RRTP metres. A trail from one API will not line up with a cloud floor plan unless something aligns them. Roomba+ said that alignment was unchecked as of 4 Oct 2026.
- goomba, SmartThings, and dorita980 can name rooms only as ids learned after the official app has already mapped the home. That is not a local floor plan.

### Gaps

- No screenshot in this pass shows the exact pixels of ia74’s cloud “Map Image,” only the feature table and the Aug 2025 post.
- roomba-dashboard’s README was read; its commit date was not.
- Whether Roomba+ can draw i7 room polygons on a machine that has never logged into iRobot, using only bytes the robot sends locally, is not stated. The author says the shapes are the robot’s saved map; the card doc requires the account for Smart Map robots. Those two sentences do not say where the polygon file is downloaded from.
- Roomba980-Python’s README still says realtime maps died with firmware 3.20.7. This pass did not find a later commit where that project started sending the 2026 position request.

## Which of these work on an i7 when the iRobot cloud account cannot log in?

### Takeaway

On a current i7, a cloud login failure removes room shapes and the official floor plan. Local start/stop/dock still exist in several projects. A live dot or trail exists only in the 2026 clients that ask the robot for position (roombapy and Roomba+). The older canvas and PHP maps stay blank because they wait for a `pose` field the i7 no longer pushes.

### Cited Findings

- dorita980’s own table: 3.x.x local position is “-”, and some new firmwares omit local `pose`. Clean/start/dock remain “yes” for 3.x.x local. — [dorita980 README](https://github.com/koalazak/dorita980/blob/master/README.md)
- rest980 `/map` draws whatever `/api/local/info/mission` returns. The i7 reports that used to include `pose` stopped including it at firmware 3.20.7 (Nov 2021, still the maintainer’s answer in Jan 2022). — [HA thread 161175](https://community.home-assistant.io/t/irobot-roomba-i7-configuration-using-rest980/161175); [dorita980 issue #148](https://github.com/koalazak/dorita980/issues/148), open, updated 2025-01-23
- Roomba980-Python: local control remains; “realtime maps will not work” after 3.20.7. — [Roomba980-Python README](https://github.com/NickWaterton/Roomba980-Python/blob/master/README.md)
- ha-rest980-roomba: “Mapping data is no longer available in iRobot Firmware 3.20+.” Room ids for scripts still come from local `lastCommand` if a room clean has already happened. — [ha-rest980-roomba](https://github.com/jeremywillans/ha-rest980-roomba)
- roombapy PR #589 field table: an i7+ on lewis firmware returned coordinates to a local position request, repeatedly. Merged 3 Sep 2026. The library does not draw them. — [roombapy PR #589](https://github.com/pschmitt/roombapy/pull/589)
- Roomba+ discussion 4 Oct 2026: i7 is one of the robots that do not push position; the integration asks locally about once a second while it moves and draws that path. Cloud-map alignment was unchecked. — [discussion #194](https://github.com/johnnyh1975/ha_roomba_plus/discussions/194)
- Roomba+ README: i/s/j “works without internet,” and the account is what adds room names, favorites, and history. The 27 Aug 2026 post says i7 shapes are the saved iRobot map, not a reconstruction. The Xiaomi card that shows those outlines requires the account. — [ha_roomba_plus README](https://github.com/johnnyh1975/ha_roomba_plus); [HA thread](https://community.home-assistant.io/t/custom-integration-roomba-plus/1011112), 2026-08-27; [xiaomi-vacuum-map-card.md](https://github.com/johnnyh1975/ha_roomba_plus/blob/main/docs/xiaomi-vacuum-map-card.md)
- goomba: no map by design. Per-room buttons appear only after a room clean from the iRobot app has filled `lastCommand`. If the app itself cannot log in, that teaching step is not available from this README. Commands to rest980 do not need the cloud. — [gubsy420/goomba](https://github.com/gubsy420/goomba)
- ia74, 18 Aug 2025 and the README: map image and dynamic rooms are the cloud column. Local setup does not get the map. — [ia74/roomba_rest980](https://github.com/ia74/roomba_rest980); [HA thread 921713](https://community.home-assistant.io/t/roomba-i7-rest980-with-selective-room-cleaning-integrate-your-irobot-roomba-with-home-assistant/921713)
- PyRoomba and roombapy-prime map views require the iRobot login. They show nothing from that pipeline if login fails. — [mitchcapper/PyRoomba README](https://github.com/mitchcapper/PyRoomba/blob/master/README.md); [roombapy-prime](https://pypi.org/project/roombapy-prime/0.9.2/)
- roomba-dashboard does not support pre-2024 robots, so it does not support an i7, with or without an account. — [Skamiplan/roomba-dashboard](https://github.com/Skamiplan/roomba-dashboard)
- SmartThings local lists i7 among robots that use local MQTT and does not draw a map. Favorites still depend on `lastCommand` / `pmaps` ids already present. Test report is an s9+, firmware 22.29.10, not an i7. — [Stoeckie/smartthings-irobot-roomba-local](https://github.com/Stoeckie/smartthings-irobot-roomba-local)
- Valetudo does not run on a Roomba. — [Valetudo supported robots](https://valetudo.cloud/pages/general/supported-robots/)

### Inferences

- “The i7 still works locally” and “the i7 still shows its floor plan locally” are different claims. As of 13 Dec 2026 the first is true for commands and, since Sep–Oct 2026, for a requested position. The second is not supported for room outlines.
- An i7 whose firmware is still old enough to push `pose` (before 3.20.7) would still feed rest980 `/map`, Roomba980-Python, and ha-rest980’s PHP trail. That firmware is the exception the 2021–2022 threads describe as already gone, not the current case.

### Gaps

- No source in this pass states the i7 firmware build those roombapy and Roomba+ position requests were verified on, beyond “i7+” and “lewis.”
- SmartThings on an i7 specifically was not a test report, only a supported-family sentence.
- This pass did not re-check whether Roomba+ caches a previously downloaded i7 floor plan and can redraw it after the account later fails.

## Is there any project that reconstructs rooms from local sensor data (bumper, pose) without official map files?

### Takeaway

One project does, and only from pose, and only on robots that have no official map. Roomba+ builds 900-series room outlines from accumulated coverage of the position stream. It does not use bumper hits. The author wrote that these robots do not report where they bumped, and that this is why the outlines are not walls. No project in this set reconstructs an i7’s rooms that way; i7 shapes are the saved iRobot map.

### Cited Findings

- 25 Aug 2026, Roomba+ author: 900-series spatial picture is “reconstructed from the position stream: where the robot drove, accumulated across missions.” Edges stop about one robot radius short of the wall. Boundaries are narrow points in the coverage, not doorways. “these robots don’t report” bump locations. — [HA thread](https://community.home-assistant.io/t/custom-integration-roomba-plus/1011112), 2026-08-25
- v2.10.0, 26 Jun 2026: `RoomSegStore` segments the coverage-density grid. Rooms are basins; doors are saddles. Input described is pose sampling density, not bumper events. — [v2.10.0](https://github.com/johnnyh1975/ha_roomba_plus/releases/tag/v2.10.0)
- 10 Dec 2026 issue #290: the 980 layout is computed from steps between pose reports. The empty-state string is “A 900 series learns its rooms from its cleaning runs.” — [issue #290](https://github.com/johnnyh1975/ha_roomba_plus/issues/290)
- 27 Aug 2026: i7 shapes “come from the robot’s own saved map, not from anything we reconstruct.” — [HA thread](https://community.home-assistant.io/t/custom-integration-roomba-plus/1011112), 2026-08-27
- Older local maps (rest980 canvas, Roomba980-Python, ha-rest980 `image.php`) plot pose and, in Roomba980-Python, event markers. None of their READMEs describe room segmentation. — [rest980 issue #2](https://github.com/koalazak/rest980/issues/2); [Roomba980-Python README](https://github.com/NickWaterton/Roomba980-Python/blob/master/README.md); [ha-rest980-roomba](https://github.com/jeremywillans/ha-rest980-roomba)
- Shadow samples in Roomba980-Python include cumulative counters such as `bbrun.nCBump`. Those are counts in a status object, not positions. — [Roomba980-Python README](https://github.com/NickWaterton/Roomba980-Python/blob/master/README.md)
- PyRoomba’s shapes are the cloud UMF. roomba-dashboard’s shapes are cloud GeoJSON. — [mitchcapper/PyRoomba README](https://github.com/mitchcapper/PyRoomba/blob/master/README.md); [roomba-dashboard](https://github.com/Skamiplan/roomba-dashboard)

### Inferences

- “Local sensor reconstruction” in the published 2026 work means: rasterize the pose trail, fatten it by about the robot radius, segment the dense regions. It does not mean a bumper-hit occupancy map, and it does not mean the i7 smart map.
- A 900-series has no official map file to refuse. An i7 does, and the projects that show its rooms are showing that file (or refusing to draw rooms at all).

### Gaps

- No README or issue in this set describes a parser of bumper, cliff, or wall-follow events into line segments.
- v2.8.5 notes (seen only as a release snippet) say a single mission’s pose cells are too sparse for watershed separation and that multi-mission accumulation is required. The full release notes were not re-read line by line. The Aug 2026 author post is the clearer statement of the limit.

## What is the strongest published local-only visualization, and what does it fail to show?

### Takeaway

The strongest local-only picture that includes room-like shapes is Roomba+ on a 900-series: a dock-corrected cleaning trail plus outlines segmented from coverage, with names the user types. It fails to show walls, real doorways, furniture as obstacles, and any official floor plan, and the robot cannot be sent to one of those rooms. On an i7, the strongest local-only picture is a thinner thing: a live trail of positions the client requested. It fails to show rooms, walls, doors, and a persistent floor plan unless the cloud map is added, which is no longer local-only.

### Cited Findings

- 900-series limits, in the author’s words (25 Aug 2026): no stored map; furniture leaves holes; edges stop about one robot radius short of the wall; boundaries are coverage pinch points rather than doorways; more missions stabilize the count and do not fix the shape; bump locations are not reported. — [HA thread](https://community.home-assistant.io/t/custom-integration-roomba-plus/1011112), 2026-08-25
- README: 900-series rooms “are found and tracked, the robot cannot be sent to one.” Live path is yes. Room names from the cloud are not in the 900 column (that column lists history). — [ha_roomba_plus README](https://github.com/johnnyh1975/ha_roomba_plus)
- As of 10 Dec 2026 a real 980 still failed to draw the layout when pose arrived only every few seconds, until a beta raised the maximum step from 450 mm to 1500 mm. Docked pose was also drawn in the wrong room until the same beta snapped a charging robot to the dock. — [issue #290](https://github.com/johnnyh1975/ha_roomba_plus/issues/290); [issue #291](https://github.com/johnnyh1975/ha_roomba_plus/issues/291)
- Roomba980-Python is the strongest standalone web page (`map.html`) for a robot that still pushes pose: live trail, optional user floor-plan overlay, OpenCV finished image, event markers. It does not invent rooms. Its own note says the realtime map does not work after firmware 3.20.7, which is the i7-class firmware that dropped pushed pose. — [Roomba980-Python README](https://github.com/NickWaterton/Roomba980-Python/blob/master/README.md)
- rest980 `/map` is an earlier, rougher version of that trail (canvas points, manual alignment, feature frozen 26 Mar 2017). — [rest980 issue #2](https://github.com/koalazak/rest980/issues/2)
- i7 local trail, Oct 2026: Roomba+ draws requested positions, and had not checked them against the cloud map. The room layer underneath is “your iRobot map,” which the card doc ties to the account. — [discussion #194](https://github.com/johnnyh1975/ha_roomba_plus/discussions/194); [HA thread](https://community.home-assistant.io/t/custom-integration-roomba-plus/1011112), 2026-09-04; [xiaomi-vacuum-map-card.md](https://github.com/johnnyh1975/ha_roomba_plus/blob/main/docs/xiaomi-vacuum-map-card.md)
- The richest room picture in this survey (walls, doors, simplified room outlines, live trail, spot goals) is roomba-dashboard, and it is cloud V4 GeoJSON, not local and not an i7. — [roomba-dashboard](https://github.com/Skamiplan/roomba-dashboard)
- PyRoomba’s browser map is the richest classic-generation room drawing found (names, floor types, cleaned polygons, stalls) and it is cloud UMF, not live, and not local. — [mitchcapper/PyRoomba README](https://github.com/mitchcapper/PyRoomba/blob/master/README.md)

### Inferences

- If “strongest” means the most information drawn without an iRobot account and without a user-supplied PNG, Roomba+ on a 980-class robot is ahead of Roomba980-Python, because it adds segmented rooms. It is still a coverage cartoon.
- If the robot is an i7 on current firmware, there is no published local-only room drawing to rank. The local picture is the trail from the 2026 position request. Official-looking rooms in the same UI are the saved iRobot map and sit on the cloud side of the hybrid.

### Gaps

- No side-by-side image in this pass measures how far Roomba+ 900-series outlines sit from a surveyed floor plan. The author’s qualitative limits are the evidence.
- Stable version 4.8.8 (the 10 Dec 2026 pose-step and dock fixes) was announced as upcoming, not confirmed shipped, on the day those issues were answered. Beta 4.9.0b5 is what the maintainer said contained the fix that day.
