# Just Add Thrust

*Build it. Launch it. Bring them home.*

A 3D rocket-building and spaceflight game for phones, tablets, foldables and desktop browsers. Build a rocket in the hangar, fly it off
the planet Tessel, plan burns on the map, and take a crew of small round robots called Bolts to the moons Cinder and Wisp.

**Play it in your browser: https://cesarcguzman.github.io/Just-Add-Thrust/**

**To play offline, use [`dist/index.html`](dist/index.html).** Download that one file and double-click it. It needs no
server, no installation and no internet connection. Any recent Chrome, Edge, Firefox or Safari with WebGL 2 should do; only Chromium has been tested.

If you are new to this, choose **Tutorial** on the main menu. It walks you through building, launching and reaching orbit.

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
| Mouse drag | Look around | Scroll | Zoom |

**Use R and F for throttle, not Ctrl.** Holding Ctrl while you press W closes the browser tab, and no web page can
block that. The game asks before the tab closes while a rocket is flying, and that is the most it can do.

The row of round buttons beside the attitude ball are autopilot holds: stability, prograde, retrograde, normal,
antinormal, radial out, radial in and maneuver. Click the speed read-out to switch between surface and orbital speed.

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
| Ctrl+Z / Ctrl+Y / Ctrl+S | Undo / redo / save |
| Drag, scroll, arrow keys | Look around |

Stages fire from the bottom of the list up. Drag a chip, or use the arrows, to change the order. **Auto order** puts it
back. Boosters go on **Side Latches**, which are what lets them drop away.

### Map

Click your path to plan a burn, or use **At apoapsis** / **At periapsis**. Pull the coloured handles to change it, scroll
over one for small steps, or type numbers in the panel. Drag the centre to slide the burn along the path. Choose a moon
under **Target** to see the closest approach. **Warp to burn** takes you to just before the burn.

### Phones, tablets and foldables

The game switches to touch controls by itself when you use a finger, and back when you use a mouse. **Settings → Touch controls** overrides that.

| Where | Touch |
| --- | --- |
| Flying | Stick on the left steers (up lowers the nose, right leans east). Lever on the right is the throttle. **Stage** lights engines and drops stages. **−** and **+** at the top change time warp |
| Camera | Drag to look around, pinch to zoom |
| Map | Tap your path to plan a burn, pull the handles to shape it |
| Hangar | Drag a part out of the list, or tap it and then drag anywhere to move it. Let go when it snaps on. Tap a part on the rocket to pick it up. Two fingers zoom and move the view |

- Turning, folding, unfolding or splitting the screen rearranges the controls without interrupting the flight. Half folded, the controls sit below the crease.
- If the phone hides or closes the tab in flight, the flight is kept and offered as **Continue flight** on the main menu. It does not replace your own quicksave.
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
6. **Press M** and click **At apoapsis**. Raise the prograde value until the periapsis is above 65 km. This is usually several hundred m/s.
7. **Turn on the maneuver hold**, the last of the round buttons, and press **Warp to burn**.
8. **When the countdown says so, press Z.** Press **X** when the remaining Δv reaches zero. You are in orbit.

**Coming home:** hold retrograde and burn until the periapsis is about 20–30 km. Press Space until only the pod and its
heat shield are left, and keep holding retrograde so the shield faces the wind. Once the air is thick, press Space to arm the
parachute. It opens by itself below 3.5 km when it is slow enough to be safe.

**Going to Cinder** with *Long Walk*: from an 80 km orbit, set Cinder as the target, add a burn of about 760 m/s prograde and slide it
along the path until an encounter appears. Aim to pass 15–50 km above the surface. The coast takes about 6 hours of game time, a few
seconds at high warp. At the closest point burn about 220 m/s retrograde to be captured. Then slow down, press **G** for the legs, and touch down under 5 m/s.
Wisp works the same way with about 810 m/s and a 17-hour coast.

## What is in it

- **Worlds:** Tessel (500 km radius, air to 60 km), Cinder (150 km) and Wisp (60 km), with the sizes, gravities and orbits from the brief.
- **31 parts** in five groups, three ready-made rockets, and your own designs saved in the browser.
- **Sandbox**, with everything unlocked, and **Missions**: eight goals that pay "cogs" and unlock parts.
- Quicksave and quickload, revert to launch, revert to hangar, recovery of landed ships, settings, and generated sound and music.

## Building and testing

```sh
npm install
npm run dev        # development server
npm test           # all tests, a few seconds
npm run build      # type check, then write dist/index.html
```

The code is split so that physics never touches the browser:

| Folder | Contents |
| --- | --- |
| `src/core` | Orbits, terrain, rocket physics, parts, staging, missions, tutorial logic. No Three.js, no DOM |
| `src/render` | Worlds, sky, part models, effects, hangar |
| `src/app` | Menu, hangar, flight and map screens, saves |
| `src/ui`, `src/audio` | Panels and dialogs; synthesised sound and music |
| `tests` | Tests and scripted pilots that fly the real physics |

The tests cover, among others: a circular orbit held for 100 laps; continuous position and velocity through
sphere-of-influence changes; measured Δv within 1% of the rocket equation; scripted flights from the pad to a stable orbit and home, to a soft
landing on Cinder and home, and to a soft landing on Wisp; saves that restore the same flight; ships resting without sliding; collision
height matching the visible terrain; the mission economy never getting stuck; and a scripted student who follows the tutorial word for word and reaches orbit.

## Choices made along the way

- **Units and axes.** Double precision in metres and seconds, a fixed 0.02 s step, up to ten steps a frame. A very slow computer runs the game in slow motion rather than losing accuracy.
- **Coasting is exact.** Outside the air with engines off, ships follow the Kepler solution at every warp, including on escape paths.
- **Spheres of influence** are the usual (m/M)^0.4 radii. The moons do not pull on you outside them.
- **Tessel turns** once every six hours, so launching east helps a little.
- **Reverting refunds** the rocket and undoes the missions finished on that flight. Recovery pays back 80% of what survives.
- **You cannot get stuck without money.** The hangar tops your funds up to a floor that rises with each mission.
- **Stability assist** also stops the ship tumbling. Holds use reaction wheels, engine gimbal and steerable fins together.
- **Autopilot does not touch the throttle.** Starting and stopping burns is up to you.
- **Landing lamps** switch on by themselves near dark ground.
- **Moon orbits are measured from Tessel's centre:** 9,000 km and 20,000 km.
- **Moon altitudes are measured from a reference radius,** so ground in a basin can read below zero. "Above ground" is the real distance.

## Known limitations

- **60 fps has not been measured on a real graphics card.** The game was developed and tested with software rendering, which runs at a few frames per second. If it stutters, choose Settings → Graphics → Low.
- **Only Chromium has been tested**, on Linux.
- **Touch play has been tested with simulated fingers and screen sizes, not on real phones.** iPhone Safari in particular has not been tried.
- Very small windows, such as a phone in split screen, work but have small buttons.
- The rocket is one rigid body. It does not bend, and struts simply raise the sideways load it can survive.
- Ships do not collide with trees, buildings, the launch tower or dropped stages.
- You fly one ship at a time. Dropped stages are scenery and disappear when they are far away. There is no docking, no walking around and no electricity.
- Time warp works only when coasting in vacuum, as designed. Long descents under a parachute run in real time, usually a couple of minutes.
- The map predicts gravity only. It does not show how the air will bend your path.
- Every flight starts at the same moment, so the moons are always in the same place at launch.
- Saves live in the browser. Clearing site data removes them, and each copy of the file at a different location may keep its own.
- Ctrl+W closes the tab. See above.
- There is no gamepad support.

**Cut from the brief:** nothing was left out on purpose.

## Credits

Everything in the game is generated by its own code: models, textures, sounds and music. It uses
[Three.js](https://threejs.org) (MIT licence) for drawing and the [Jost*](https://indestructibletype.com/Jost.html) typeface (SIL Open Font Licence 1.1).
The title is drawn from the typefaces [Shrikhand](https://github.com/jonpinhorn/shrikhand) (SIL Open Font Licence 1.1) and Yellowtail (Apache Licence 2.0). The licences are in [`LICENSES`](LICENSES).
