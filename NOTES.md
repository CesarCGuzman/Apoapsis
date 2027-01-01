# Notes

What was added, what needs you, and what has not been checked. **All of it is on `main` and on the live site**, as you approved on 31 December.

## What I need from you

1. **Rename the repository: done** on 31 December. The game is at https://cesarcguzman.github.io/Just-Add-Thrust/ and the old site address no longer works.
2. **Try the live version** and tell me what is wrong with it.
3. **Closing the repository: decided, not done yet.** It stays public with the full game on the site for now. Closer to launch it goes private and the links come out. When that time comes:
   - Take the play link out of `README.md` and the website address out of the repository's About box.
   - Making it private takes the Pages site down on a free GitHub plan. A paid plan keeps the site, but the site itself is still open to everyone.
   - **Publish the privacy policy somewhere else first.** Google Play needs a public address for it that keeps working after launch.
   - Decide whether to put the free demo on another host. `npm run demo` writes `demo/index.html` with the tutorial, the first two chapters (12 of 49 missions) and three practice flights. Progress in it can be moved to the full game with a backup.
   - Going private does not call back copies people have already made. The code has no licence file, so nobody has permission to reuse it, but nothing technical stops them.
4. **Paid up front, or free with an unlock?** I built it as paid up front: simplest, no billing code, and works offline. It cannot be changed from free to paid later, only the other way.
5. **The app's permanent id** is `com.justaddthrust.game`. It can never change after the first upload. Fine?
6. **Things only you can do for Google Play:**
   - Open the developer account (about $25) and verify your identity. **For a paid app your legal name and address may be shown publicly.** Decide whether you want a business address first.
   - Find 12 testers who stay opted in for 14 days in a row, if Google asks that of your account. This is the slowest step, so start early.
   - Make the signing key on your own computer: [`android/README.md`](android/README.md).
   - Give me a support email address for the privacy policy, and say where it should be published.
   - Search for the name "Just Add Thrust" as a trademark. I have not done a legal check.
7. **Play it on a real phone**, and tell me about speed, heat, button sizes and anything confusing. This matters more than any other item, because I cannot do it.

Listing text, privacy policy, form answers and pictures are ready in [`store`](store).

## What is new

- **An autopilot that can fly a whole climb to orbit and a whole landing.** Players earn each in missions by doing it once by hand; in Sandbox and Practice it is always there. It has been tried on over a thousand random landings (see below).
- **Come home and a landing forecast:** the map now shows where a ship will come down, air included, and the autopilot can bring it home from orbit, beside the hangar when the orbit allows. Landing close to the hangar pays more. Players earn it by coming home once by hand.
- **Oddities:** thirteen strange things to find, at least two on each world, with a rumour about each in the logbook. Photograph a world from low orbit and they show on the map; pick one and the autopilot lands beside it. Two new badges.
- **Flight of the day:** a new short flight every day with three stars to earn and a count of days in a row. It works without internet. My test pilots flew 370 days of them, and every one can be done.
- **Pieces:** keep part of a rocket, such as a favourite lander, and snap it onto any other rocket.
- **Docking, space stations and ships that stay where you leave them**, with fuel transfer, crew swaps, a trip planner and an optional autopilot.
- **Fen**, a moon with thick orange air, and **Crumb**, a tiny lump of a moon where a jetpack is enough to reach orbit.
- **Going outside:** walking, a jetpack, flags, wheels and rovers, instruments and field notes.
- **Marl**, a big red world far beyond Fen, with thin air, a canyon that goes down in steps, a volcano and rings that arch across its sky. It has its own six missions, a practice drill and field notes, and a ready-made rocket that my test pilot flies there and back.
- **49 missions in eight chapters** (there were eight missions) and endless odd jobs. **55 parts** (there were 31) and nine ready-made ships.
- **Propellant from the ground:** the Stone Soup Pot fills the tanks while a ship stands on any world, so a lander can hop on for ever. The new ready-made **Second Helping** does just that; my test pilot landed it on Wisp and filled it up three times running. Time can now be sped up on the ground too, and at night a button waits for sunrise.
- **Solid buildings:** ships and Bolts bump into the hangar, mission control, the tanks and the launch tower. They used to pass straight through. Lamp posts are solid too, and a Bolt on foot now has to walk round trees and fallen stages.
- **Practice**, with thirteen short drills. **33 badges** and records.
- **Challenges:** ten building contests with medals (cheapest, lightest, fastest and so on), so there is a reason to keep building after the missions. My test pilot wins gold in all ten, so none is impossible.
- **Where can it go?** The hangar now says what a rocket is good for ("Enough for orbit", "Just enough for Marl and back") and how much is missing for each world. The figures stay within 7% of what my test flights to Fen and Marl used.
- **Rewards all the way through.** New parts used to stop after mission 17. Seven new ones now come later: Deck Chair (an open seat), Griddle, Trumpet and Cauldron engines, Boulder Wheel, Marquee Chute and Stone Soup Pot. The new ready-made **Sunday Roast** takes three Bolts to any world and back; my test pilot flew it to Marl and home.
- **Paint** in eight schemes, and a **photo mode** with postcards to save or send.
- **The Bolts:** all thirty crew members now have a portrait, a character, a service record and a rank, from "Still in the box" to "Holds it all together". Choose exactly who flies on the launch pad. Send a drifting Bolt across to a ship with one button.
- **Real music:** eight tunes, one each for the menu, the hangar and every world, each with its own instrument and rests between. Until now there were three short loops. **I cannot hear, so please listen to them.** I only measured loudness and checked the notes against the chords by calculation. Settings has a row of buttons that play each tune, and a separate slider for music.
- **Rocket codes** to share, and **backup** of all progress to a file.
- **Game controllers** and **vibration**.
- **Two phone settings:** the stick and the throttle can change sides, and the game can be held to 30 pictures a second to save battery.
- **An Android app** that GitHub builds by itself.


## What was checked

- **301 automatic tests pass.** Pilots written for the tests fly the real game: to orbit, to every world and back, all thirteen practice flights and all ten challenges.
- **The Android app builds and runs** on GitHub's emulators, and the touch layout, turning the phone and keeping a flight through a restart all work there. **One open question:** the emulated Android 14 tablet sometimes stops answering just after the game starts (three runs so far), while the same code passes in other runs. These emulators draw without a graphics chip, which may be the whole reason, but I have not proved that. Worth watching for on a real tablet.
- **Three browser engines:** Chromium thoroughly. Firefox and a relative of Safari only for a short round: menu, hangar, launch, map, saving and continuing.
- **Phone and foldable screen sizes** with simulated fingers, from 320 pixels wide to a large tablet.
- **The processor work per frame** is small (about 1.6 ms here in a docking flight), and memory does not grow from flight to flight.
- **Over a thousand random landings.** I let the autopilot land from random orbits on every moon and fixed what went wrong: parachutes that opened too late in front of a rising canyon rim, canyon walls so steep that the ship slid down them, ships that turned sideways in the wind and could not turn back, and weak engines in thick air (the Cinder lander crashed on Fen every time). Long Goodbye also landed on Marl without opening its small parachutes, and then had too little propellant to go home. Another round found two crashes on Marl's high plateaus, where the air is too thin for parachutes and the autopilot waited for them until it hit the ground. After that fix, 130 landings in a row, most of them on Marl, lost nothing. On a very steep canyon wall a landing can still take several minutes and a lot of propellant.
- **Routes to far moons** were tried the same way. About one in 14 wrongly said "No good path found" because another moon was in the way; that is fixed too.
- **Random tapping** on eight screen sizes, in the menu, the hangar, flights and practice: no errors and nothing got stuck.
- **Six code reviews** found 49 problems, and all are fixed. The last one looked at tonight's work and found nine, such as speeding up time on the ground deleting a crewed capsule that was still coming down, and walls standing 3 metres from where they were drawn for a Bolt walking east or west. The one before found small mistakes in the Bolts' service records, such as one safe return counted twice. Another found seven rare ways in which "Come home" could lose a ship, such as a moon crossing its path; each now has a test. Two more turned up in other ways. "Head home" from Marl, the farthest moon, could once in a while plan a route that never came back. And the practice flight "Nothing but stars" forgot that it had been done, so its badge could not be won. The worst could have lost ships on Android when the app was swiped away at a bad moment.

## What was not checked

- **Any real phone.** That includes speed on a phone's graphics chip, heat, battery, vibration and real fingers. The game lowers its sharpness by itself when it runs slowly, but only a real phone can tell whether that is enough.
- **Safari and iPhones.** The relative of Safari that I tried is not the same program.
- **A real game controller.** Only simulated ones.
- **The app signed with your key** and installed from Google Play.

## What could come next

Nothing here is half finished. These are the things I would do next, most useful first.

1. **Whatever a real phone shows.** Speed, heat, button sizes and the first ten minutes for somebody who has never seen the game.
2. **Listen to the music and sounds** and tell me what grates. I can only measure them.
3. **Publish the demo** instead of the full game, if you agree with point 3 at the top, and build the signed app with your key.
4. **Other languages.** Everything is in English. A Play listing in Spanish, German or Portuguese would reach many more people, but the words should be checked by somebody who speaks the language.
5. **Saves that follow the player between devices.** Today they move by backup file. Doing it by itself needs Google sign-in, which also changes the privacy answers.
