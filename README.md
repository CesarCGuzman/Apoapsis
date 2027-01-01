# Just Add Thrust

*Build it. Launch it. Bring them home.*

A 3D rocket-building and spaceflight game for phones, tablets, foldables and desktop browsers. Build a rocket in the hangar, fly it off
the planet Tessel, plan burns on the map, dock ships together, and take a crew of small round robots called Bolts to walk on the moons Cinder, Wisp, Crumb and Fen and on ringed Marl, far beyond them.

**Play it in your browser: https://cesarcguzman.github.io/Just-Add-Thrust/**

**To play offline, use [`dist/index.html`](dist/index.html).** Download that one file and double-click it. It needs no
server, no installation and no internet connection. Any recent Chrome, Edge, Firefox or Safari with WebGL 2 should do; only Chromium has been tested.

If you are new to this, choose **Tutorial** on the main menu. It walks you through building, launching and reaching orbit.
**Practice** then drops you straight into one skill at a time, such as docking or landing.

## Controls

### Flying

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| W / S | Pitch | Shift / Ctrl | Throttle up / down |
| A / D | Yaw (D tips the nose east) | R / F | Throttle up / down, safe keys |
| Q / E | Roll | Z / X | Full throttle / cut engine |
| Space | Fire the next stage | T | Stability assist |
| G | Landing legs | M | Map |
| , / . | Time warp slower / faster | Esc | Pause |
| F6 / F8 | Quicksave / quickload | H | Show the controls |
| I K J L O U | Slide forward, back, left, right, up, down | V | Ship card: undock, change seats, crew |
| B | Step outside, or climb in | P | Plant a flag |
| N | Take a reading | Space / C | Outside: jump or rise / come down |
| F2 | Take a picture | Right-drag | Shift the picture in photo mode |
| Mouse drag | Look around | Scroll | Zoom |

**Use R and F for throttle, not Ctrl.** Holding Ctrl while you press W closes the browser tab, and no web page can
block that. The game asks before the tab closes while a rocket is flying, and that is the most it can do.

The row of round buttons beside the attitude ball are autopilot holds: stability, prograde, retrograde, normal,
antinormal, radial out, radial in and maneuver. With a ship as your target, two more point toward and away from it. Click the speed read-out to switch between surface and orbital speed.

### Hangar

| Input | Action |
| --- | --- |
| Click a part in the list, or drag it out | Pick it up |
| Click a joint or the side of a part | Put it down (Shift-click keeps another in hand) |
| Click a part on the rocket | Move it, with everything attached to it |
| Right-click, or Del while holding | Delete |
| Alt-click | Copy |
| Q / E | Turn the held part |
| C | Change symmetry (1×, 2×, 3×, 4×, 6×) |
| K | Keep the held piece, or the one under the cursor, under **Pieces** for other rockets |
| P | Paint: pick a scheme, then click parts, or paint the whole rocket |
| Ctrl+Z / Ctrl+Y / Ctrl+S | Undo / redo / save |
| Drag, scroll, arrow keys | Look around |

Stages fire from the bottom of the list up. Drag a chip, or use the arrows, to change the order. **Auto order** puts it
back. Boosters go on **Side Latches**, which are what lets them drop away.

**Open** also lists your saved rockets. **Share** turns one into a short code to send to a friend, and **Paste a code** turns a code back into a rocket.

### Map

Click your path to plan a burn, or use **At apoapsis** / **At periapsis**. Pull the yellow handles to change it, or drag
the centre to slide the burn along the path. **Fine tune** brings out the other handles, exact numbers and the time. The ×, Esc, or a
click on empty space closes the card: a burn you never shaped goes away, a real one stays on the path. **Look at** turns the camera to
the ship, the world it is at, the apoapsis, the periapsis, or the arrival if your path reaches another world. The camera cannot enter
a world. Other worlds cannot be clicked. Pick a moon or a ship under **Choose a destination** to see the closest approach. **Go to…**, **Meet…** and **Head home** plan the whole trip for you. On a planned burn, **Warp** takes you to
just before it and **Fly it** hands the burn to the autopilot.

### Game controllers

Plug one in, or pair it, and press a button. The left stick steers, walks and drives, the triggers work the throttle, **A** fires the next stage, **B** steps outside,
**X** holds steady, **Y** opens the map. The Controls card lists the rest. Menus work too. Building rockets and planning burns still need a finger or a mouse.

### Phones, tablets and foldables

The game switches to touch controls by itself when you use a finger, and back when you use a mouse. **Settings → Touch controls** overrides that. Settings also puts the stick on the right, and can hold the game to 30 pictures a second to save battery.

| Where | Touch |
| --- | --- |
| Flying | Stick on the left steers (up lowers the nose, right leans east). Lever on the right is the throttle. **Stage** lights engines and drops stages. **−** and **+** at the top change time warp |
| Camera | Drag to look around, pinch to zoom |
| Map | Tap your path to plan a burn, pull the yellow handles to shape it. × or a tap on empty space closes it. On phones the flight controls step aside while the map is open; the throttle comes back when the engines are running |
| More | The small arrows by the direction buttons and the readouts show the rest of them |
| Docking | **Slide** makes the stick push sideways and the roll buttons push ahead and back |
| Outside | Stick walks, drives or jetpacks. Buttons appear for climbing in, planting a flag and taking readings |
| Hangar | Drag a part out of the list, or tap it and then drag anywhere to move it. Let go when it snaps on. Tap a part on the rocket to pick it up; **Keep** then puts a copy under **Pieces** for other rockets. Two fingers zoom and move the view |

- Turning, folding, unfolding or splitting the screen rearranges the controls without interrupting the flight. Half folded, the controls sit below the crease.
- The flight is saved every 20 seconds and whenever the phone hides the game. If the phone closes it, the flight is offered as **Continue flight** on the main menu. It does not replace your own quicksave.
- If the frame rate stays low on a phone, the game lowers its resolution by itself.
- On an iPhone, use Share → Add to Home Screen to play without the browser bars.

## How to reach orbit

Orbit means going sideways fast enough to keep missing the ground: about 2,050 m/s at 80 km. Height alone is not enough.

1. **Get a rocket.** In the hangar choose **Open** and pick *Porch Light*. It has about 4,000 m/s of Δv. A well-flown climb to orbit uses about 3,200, so there is some room for mistakes.
2. **Launch.** Press **Z** for full throttle, then **Space**.
3. **Go straight up to about 600 m**, then hold **D** in short taps to lean east. Aim for these nose angles above the horizon:

   | Altitude | 2 km | 5 km | 10 km | 20 km | 30 km | 45 km |
   | --- | --- | --- | --- | --- | --- | --- |
   | Nose angle | 75° | 62° | 48° | 31° | 18° | 0–4° |

   Stay within a few degrees of the yellow prograde marker while the air is thick. A long rocket flying sideways breaks.
4. **When the first stage runs dry, press Space** to drop it and light the next one.
5. **Watch the apoapsis read-out.** When it reaches 80 km, press **X**. Coast up out of the air, which ends at 60 km.
6. **Press M** and click **At apoapsis**. Pull the yellow hexagon outward until the periapsis is above 65 km. This is usually several hundred m/s.
7. **Turn on the maneuver hold**, the last of the round buttons, and press **Warp** on the maneuver card.
8. **When the countdown says so, press Z.** Press **X** when the remaining Δv reaches zero. You are in orbit.

**Coming home:** hold retrograde and burn until the periapsis is about 20–30 km. Press Space until only the pod and its
heat shield are left, and keep holding retrograde so the shield faces the wind. Once the air is thick, press Space to arm the
parachute. It opens by itself below 3.5 km when it is slow enough to be safe.

**Going to Cinder** with *Long Walk*: from an 80 km orbit, choose Cinder as the destination, add a burn of about 760 m/s prograde and slide it
along the path until an encounter appears. Aim to pass 15–50 km above the surface. The coast takes about 6 hours of game time, a few
seconds at high warp. At the closest point burn about 220 m/s retrograde to be captured. Then slow down, press **G** for the legs, and touch down under 5 m/s.

**Wisp** and **Fen** work the same way, with about 810 m/s and a 17-hour coast, and about 840 m/s and a coast of two to three days. **Marl** is more than twice as far as Fen, yet needs only about 830 m/s and nine days: use the fastest warp, and correct the pass on the way. **Crumb** needs about 830 m/s and a day and a half, and it is so small that you should ask the map for a correction on the way. Fen has thick air: let it brake you, then use a parachute.
The **Go to…** button on the map works all of this out for you.

## What is in it

- **Worlds:** Tessel (500 km radius, air to 60 km) and five worlds that circle it: Cinder (150 km), Wisp (60 km), lumpy little Crumb (15 km, where a jetpack is enough to reach orbit), hazy Fen (200 km, with its own air and seas) and red Marl (300 km, with thin air, canyons, a volcano and rings).
- **55 parts** in five groups, nine ready-made ships, and your own designs, which can be saved and shared as codes.
- **Missions:** 49 goals in eight chapters that pay "cogs" and unlock parts, plus an endless supply of odd jobs: rescues, tours, beacons to place and orbits to reach.
- **Where can it go?** The hangar says which worlds a rocket has the Δv to pass, land on and come back from.
- **Pieces.** Keep a favourite upper stage, lander or booster and snap it onto any other rocket.
- **Sandbox**, with everything unlocked, and **Practice**, thirteen short drills with best times.
- **Flight of the day.** A new short flight every day, the same for everybody, with three stars to earn: a landing, a docking, a beacon run, a walk through space or a trip home. It is made up from the date, so it needs no internet. The last seven days stay open. Test pilots flew all of a year's worth in advance, so none is impossible.
- **Docking and stations.** Ships you leave behind stay where they are. Fly back to them, dock, pass fuel across, swap crew and build bigger.
- **Autopilot, if you want it:** planning a trip, flying a burn, matching speed, closing in and docking. **Fly to orbit** flies the whole climb from any world,
  dropping empty stages on the way, and **Land here** sets the ship down from a low orbit, beside a target that stands on the ground if the orbit passes close by, and on flat ground otherwise. In missions it learns each of these when you have done it yourself once.
  **Come home** picks the moment to brake, drops everything below the heat shield and comes down under parachutes, beside the hangar when the orbit passes over it. On Fen and Marl the air decides roughly where you land, sea included. Medals and missions count either way, but times in Practice flown by hand always beat times flown by the autopilot.
- **A landing forecast.** When a path or a plan ends in air, the map shows where the ship will come down and how far that is from the hangar. In tests it was right to within 4 km from low orbit and from 2,500 km up. If the ground comes before a burn can finish, the map says so and draws nothing beyond it. Ships recovered within 30 km of the hangar pay more.
- **Going outside:** walk, jump, use the jetpack, plant flags, and drive rovers you built yourself.
- **Challenges:** ten building contests with bronze, silver and gold medals, such as the cheapest, lightest or fastest rocket to orbit. Medal limits are fixed and compare you with nobody but yourself. A test flies a gold-winning rocket for each of them.
- **Paint:** eight schemes, for the whole rocket or part by part. Shared codes carry them.
- **Photo mode:** pause and choose **Take a picture**. Three lenses, an optional postcard frame, then save it or send it.
- **Field notes** to collect with instruments all over the six worlds, and **33 badges**.
- **The Bolts**: thirty crew members, each with a portrait, a line of character, a service record and a rank. Choose who flies on the launch pad.
- **Thirteen oddities**: strange things that stand about on the six worlds, from a giant teapot to a front door with no house. The logbook has a rumour about each. A close-up picture of a world marks its oddities on the map; pick one and **Land here** sets the ship down beside it.
- Quicksave and quickload, revert to launch, revert to hangar, recovery of landed ships, backup and restore of all progress, settings, and generated sound.
- **Eight tunes**, one each for the menu, the hangar and every world. They share a four-note theme and are written as notes in `src/core/score.ts`; the game plays them on its own synthesised instruments.

## Building and testing

```sh
npm install
npm run dev        # development server
npm test           # all tests, a minute or two
npm run build      # type check, then write dist/index.html
npm run demo       # the free demo, written to demo/index.html and kept out of the repository
```

The code is split so that physics never touches the browser:

| Folder | Contents |
| --- | --- |
| `src/core` | Orbits, terrain, rocket physics, parts, staging, missions, tutorial logic. No Three.js, no DOM |
| `src/render` | Worlds, sky, part models, effects, hangar |
| `src/app` | Menu, hangar, flight and map screens, saves |
| `src/ui`, `src/audio` | Panels and dialogs; synthesised sound and music |
| `tests` | Tests and scripted pilots that fly the real physics |
| `android` | The Android app: the same page in one offline activity. See [its notes](android/README.md) |
| `store` | Pictures, text and draft answers for a Google Play listing |

The tests cover, among others: a circular orbit held for 100 laps; continuous position and velocity through
sphere-of-influence changes; measured Δv within 1% of the rocket equation; scripted flights from the pad to a stable orbit and home, to a soft
landing on Cinder and home, and to soft landings on Wisp and Fen; round trips to every world with nothing but the map buttons; the ready-made Long Goodbye all the way from the launch pad to the ground on Marl and home, and on Fen and home; Sunday Roast to Marl and home with three on board; the autopilot flying every ready-made orbital rocket to orbit, and landing on all five moons and taking off again; a Bolt that jumps into orbit around Crumb and lands again; docking by hand and by autopilot; a month of flights of the day; saves that restore the same flight; ships resting without sliding; collision
height matching the visible terrain; the mission economy never getting stuck; and a scripted student who follows the tutorial word for word and reaches orbit.

## Choices made along the way

- **Units and axes.** Double precision in metres and seconds, a fixed 0.02 s step, up to ten steps a frame. A very slow computer runs the game in slow motion rather than losing accuracy.
- **Coasting is exact.** Outside the air with engines off, ships follow the Kepler solution at every warp, including on escape paths.
- **Spheres of influence** are the usual (m/M)^0.4 radii. The moons do not pull on you outside them.
- **Tessel turns** once every six hours, so launching east helps a little.
- **Reverting refunds** the rocket and undoes the missions finished on that flight. Recovery pays back 80% of what survives, or 95% within 30 km of the hangar.
- **Propellant from the ground.** The Stone Soup Pot fills the tanks while a ship stands still on dry land, on any world. Ice is best, then Fen's sand. It works during time warp and stops when the tanks are full.
- **You cannot get stuck without money.** The hangar tops your funds up to a floor that rises with each mission.
- **Stability assist** also stops the ship tumbling. Holds use reaction wheels, engine gimbal and steerable fins together.
- **The hold buttons never touch the throttle.** Only **Fly it**, **Close in**, **Match** and **Dock** do, and touching a control takes over from them.
- **No electricity.** Probes, wheels and instruments always work.
- **Shared codes and backups are checked before use.** A broken one is refused and changes nothing.
- **Landing lamps** switch on by themselves near dark ground.
- **Moon orbits are measured from Tessel's centre:** 9,000 km, 20,000 km, 30,000 km, 45,000 km and 115,000 km.
- **Moon altitudes are measured from a reference radius,** so ground in a basin can read below zero. "Above ground" is the real distance.

## Known limitations

- **60 fps has not been measured on a real graphics card.** The game was developed and tested with software rendering, which runs at a few frames per second. If it stutters, choose Settings → Graphics → Low.
- **Browsers:** Chromium has had thorough testing. Firefox 162 and WebKitGTK 2.52 (a relative of Safari) have been tried for the menu, hangar, launch, map, three worlds, saving and continuing. All of it on Linux. Safari itself has not been tried.
- **Touch play has been tested with simulated fingers and screen sizes, not on real phones.** iPhone Safari in particular has not been tried.
- Very small windows, such as a phone in split screen, work but have small buttons.
- The rocket is one rigid body. It does not bend, and struts simply raise the sideways load it can survive.
- Marl's rings are only for looking at. You fly straight through them.
- The buildings, the launch tower and the lamp posts around the pad are solid, as plain shapes. The tower's arms are not. Trees and dropped stages that lie still stop a Bolt on foot, but ships pass through them: a capsule under a parachute cannot steer, and woods would break good landings at random. With graphics on Low no trees are drawn, so there is nothing to walk into.
- You fly one ship at a time. Anything with a crewed cabin or a probe core stays where you leave it; other dropped stages are scenery and disappear when they are far away.
- Docked ships are perfectly rigid too.
- In flight, time warp works only when coasting in vacuum, as designed. On the ground it works while the ship stands still. Long descents under a parachute run in real time, usually a couple of minutes.
- The lines on the map show gravity only. The landing forecast does count the air and the time a burn takes, but it assumes that the ship falls tail first. While the ship is in space it also assumes that everything below the last parachutes will be dropped; in the air it goes by what is still attached. A ship that keeps its lower stages can come down up to about 50 km from the first forecast, and the marker moves to the right place as it enters the air. When a second planned burn starts inside the air, the marker can be tens of kilometres out, and it says **Lands near here**. If parts burn away or break off on the way down, it will be off too.
- **Oddities** are scenery: ships and Bolts pass straight through them. **Land here** can only aim for one, or for a ship or beacon on the ground, if the orbit passes within 9 km of it (2.5 km at Crumb), and it says so when it does not. At Fen and Marl it cannot move sideways in the air, so it lands as far to the side as the orbit passes, and says how far that is. If the ship is already on its way down when you press it, it cannot aim at all.
- **Come home** needs a parachute, and above 100 km a heat shield as well. A bare cabin must also orbit the way Tessel turns, and a probe always needs a shield. It cannot steer in the air, so from a tilted orbit it may land tens of kilometres from the hangar, sometimes in the sea.
- Saves live in the browser. Clearing site data removes them, and each copy of the file at a different location may keep its own. **Settings → Backup** on the main menu writes everything to a file.
- Ctrl+W closes the tab. See above.
- **Controllers have been tested with a simulated one only**, never a real one.
- **The Android app has not been on a real phone yet.** See [`NOTES.md`](NOTES.md) for what has been checked.

**Cut from the brief:** nothing was left out on purpose.

## Credits

Everything in the game is generated by its own code: models, textures, sounds and music. It uses
[Three.js](https://threejs.org) (MIT licence) for drawing and the [Jost*](https://indestructibletype.com/Jost.html) typeface (SIL Open Font Licence 1.1).
The title is drawn from the typefaces [Shrikhand](https://github.com/jonpinhorn/shrikhand) (SIL Open Font Licence 1.1) and Yellowtail (Apache Licence 2.0). The licences are in [`LICENSES`](LICENSES).
