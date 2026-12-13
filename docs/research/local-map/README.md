# What a Roomba shares about its map

This survey covers public sources up to 13 December 2026. Its subject is the Roomba i7 and its relatives, and a program that stays on the local network without an iRobot account.

In short: such a program can draw a point and the trail it recorded itself. Room outlines, the planned route and the history of earlier runs are elsewhere.

| What | Where it is | On the local network |
| --- | --- | --- |
| Current position | The robot, when asked | Yes, as `x`, `y` and `theta` |
| Trail of a run | Whoever recorded it during the run | Only if the program was connected |
| Map and region ids | The robot's reported state | Yes, without outlines |
| Room outlines, coverage, names | A 2D document in the iRobot cloud | No |
| Mission history | The iRobot cloud | No |
| Planned route | Inside the robot | No |
| Map files | The robot's storage | No published way to read them |

The notes behind this page:

- [Local MQTT](local-mqtt.md)
- [Live position in 2026](pose-2026.md)
- [Cloud map formats](cloud-maps.md)
- [Map files on the robot](on-robot-files.md)
- [Other integrations](other-integrations.md)

## The robot answers with a point

Older libraries drew a map from `pose`, a field the robot published by itself. In 2019 and 2020 an i7 on firmware 3.2.x still did so during a mission ([dorita980, pull 103](https://github.com/koalazak/dorita980/pull/103)). Around firmware 3.20.7, in November 2021, the field went away: first on an s9+, then on the i7, Braava m6, i3 and i7+ ([dorita980, issue 148](https://github.com/koalazak/dorita980/issues/148)). The flag `cap.pose` does not replace it. A dump from a j7+ has `cap.pose: 2` and no coordinates at all ([ha-rest980-roomba, issue 63](https://github.com/jeremywillans/ha-rest980-roomba/issues/63)).

On 3 September 2026 the point came back by another way. roombapy 2.0.1 asks for it over the local connection, on a channel called Robot Realtime Positioning. Newer robots had moved "from push to pull" ([roombapy, pull 589](https://github.com/pschmitt/roombapy/pull/589)). The answer is in metres and radians, with the origin at the dock ([roombapy README](https://github.com/pschmitt/roombapy/blob/da269e7/README.md)).

What was measured there:

- An i7+ on the lewis platform returned coordinates repeatedly, and so did two s9+ robots during a mission.
- A Braava jet m6 answered without a fix.
- An i3 was silent, according to a [later correction](https://github.com/johnnyh1975/ha_roomba_plus/discussions/194).
- A moving robot answered 100 of 100 requests at 2 Hz.
- The hardware rejected requests for history, update and correction.

Release 2.0.2 describes two shapes of the answer from an i7+ on lewis 22.52.10. A third state means there is no fix ([roombapy, pull 590](https://github.com/pschmitt/roombapy/pull/590)). The answer also carries `pmap_id` and `pmapv_id` ([ha_roomba_plus, issue 116](https://github.com/johnnyh1975/ha_roomba_plus/issues/116)). It has no room geometry. The sources do not settle whether every build after 3.20.7 behaves the same.

## The trail belongs to whoever recorded it

The robot does not hand over the path it drove. Every local picture of one is made by a client that kept the points:

- rest980 has put points on a canvas since 2016, with no rooms and no map image ([rest980, map.js](https://github.com/koalazak/rest980/blob/master/public/js/map.js)).
- ha-rest980-roomba logs a position about every two seconds and lays the trail over a picture the person supplies ([FAQ](https://github.com/jeremywillans/ha-rest980-roomba/blob/master/FAQ.md)).
- Roomba980-Python draws the same trail. It warns of gaps, and of wrong samples when leaving the dock and returning to it ([README](https://github.com/NickWaterton/Roomba980-Python/blob/master/README.md)).

All three wait for `pose`, so they went quiet after 3.20.7.

Roomba+ 4.3.0b8, announced on 4 October 2026, asks about once a second while the robot drives and draws the path live. It leaves rooms out on purpose, because an overlay in the wrong place would look credible ([discussion 194](https://github.com/johnnyh1975/ha_roomba_plus/discussions/194)). A recording of an i7 from December 2026 has positions in millimetres from the dock, and over a whole mission they trace the floor plan ([discussion 286](https://github.com/johnnyh1975/ha_roomba_plus/discussions/286)).

No planned route is in this stream. An [iRobot patent](https://patents.justia.com/patent/12025987) from 2 July 2024 describes a planner on the robot that divides a 2D map into parallel lanes. It does not say the route is sent anywhere.

The 900 series shows the limits of drawing rooms from a trail. Roomba+ derives its "rooms" from many missions. The edge lies about one robot radius from the wall, and borders fall where coverage narrows, not at doors. These robots do not report where they bumped, so a wall cannot be assembled from local sensors ([Home Assistant thread](https://community.home-assistant.io/t/custom-integration-roomba-plus/1011112)).

A robot on firmware 2 or 3 accepts one local session. While it is taken, the official app drives the robot only through the cloud ([dorita980 README](https://github.com/koalazak/dorita980/blob/master/README.md)).

## Room outlines come from the cloud

The phone draws an i7 map from a document called UMF, fetched with an account. It holds points, borders and regions that refer to those points, doors, typed poses such as the dock, and layers for coverage and hazards ([PyRoomba](https://github.com/BiTLab-BaggiliTruthLab/PyRoomba/blob/master/roomba.py)). It is two-dimensional. Coverage is a set of points, not a path with times ([So fresh, so clean, PDF](https://www.dfrws.org/wp-content/uploads/2024/03/So-fresh-so-clean-Cloud-forensic-analysi_2024_Forensic-Science-Internation.pdf)). The published parser reads no separate list of keep-out zones, so their place in the document is unknown.

Newer Matter-first robots use a different format and refuse the local network ([roomba-dashboard](https://github.com/Skamiplan/roomba-dashboard)). They are outside this survey.

Locally there are only identifiers. The state of a j7+ lists map ids with version stamps, and region ids in `lastCommand`, with no points ([ha-rest980-roomba, issue 63](https://github.com/jeremywillans/ha-rest980-roomba/issues/63)). Room names are not sent locally, and region ids appear only after a room clean has been started ([asnowfix, cloud package](https://pkg.go.dev/github.com/asnowfix/home-automation/pkg/roomba/cloud)). Local tools can therefore send a robot to a room only once it has cleaned that room, usually from the official app ([goomba](https://github.com/gubsy420/goomba)). Whether an i7 that never reached the cloud creates these ids was [asked in 2021](https://github.com/koalazak/dorita980/issues/136) and not answered.

Fetching the map needs the cloud and not the robot. On 20 October 2025 an AWS outage took down the apps, the login and Smart Maps together ([iRobot status history](https://status.irobot.com/pages/history/6009d1de31d97c052fce18d7)).

## The map files on the robot are unpublished

The i7 builds its map itself. iRobot's research describes an occupancy grid seen from above, tied to visual SLAM ([Banerjee et al.](https://arxiv.org/html/2010.08846)). On the i7 and i8 a process called `cleantrack` navigates. It uses protobuf inside, and JSON leaves over MQTT ([discussion 217](https://github.com/johnnyh1975/ha_roomba_plus/discussions/217)).

On 25 December 2025 the author of roomba_rest980 reported finding the same map files on an i7 that the cloud serves, through access they did not publish ([issue 12](https://github.com/ia74/roomba_rest980/issues/12)). Two days later they declined to publish it, because most robots were probably still open to it ([thread](https://community.home-assistant.io/t/roomba-i7-rest980-with-selective-room-cleaning-integrate-your-irobot-roomba-with-home-assistant/921713?page=2)). By 13 December 2026 no path, format or working reader was public. The code in the repository does not send or copy a map ([issue 53](https://github.com/ia74/roomba_rest980/issues/53)).

It is open whether the files are UMF, protobuf or both, and whether they hold room names. Even as UMF they would give rooms, coverage and a few poses, not a path with times or a plan.

## What follows for a local program

- Draw the point and the trail recorded while connected, and expect bad samples near the dock.
- Show map and region ids as labels, not as walls.
- Call any wall worked out from a trail an estimate.
- Room outlines need either an account or a published way to read the robot's files. On 13 December 2026 the second did not exist.

What Open Robot does with this is in [local maps](../../decisions/local-maps.md).
