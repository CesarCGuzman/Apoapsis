# Morning notes

What was done overnight on the branch `claude/peaceful-babbage-o0fx56`, what needs you, and what is not finished. **The live site and `main` have not been touched.**

## What I need from you

1. **Rename the repository.** GitHub does not let me do it. Settings → General → Repository name → `Just-Add-Thrust`. The live address changes with it, and links to the old site address stop working. Tell me when it is done.
2. **May I push all of this to `main`?** You approved the new name and logo. You have not approved last night's features, and pushing publishes them. I suggest you try the Android build or the branch first.
3. **Should the full game stay free on the web?** Right now anyone can play it, and the code is public. **I think selling at $4.99 while the same game is free one search away is a mistake.** My suggestion: make the site a free demo (tutorial, sandbox with starter parts, first chapter) and make the repository private before the store launch. A private repository needs a paid GitHub plan to keep the Pages site, or the demo can move to another free host. The code has no licence file, so nobody has permission to reuse it, but nothing technical stops them.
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

- **Docking, space stations and ships that stay where you leave them**, with fuel transfer, crew swaps, a trip planner and an optional autopilot.
- **Fen**, a moon with thick orange air, and **Crumb**, a tiny lump of a moon where a jetpack is enough to reach orbit.
- **Going outside:** walking, a jetpack, flags, wheels and rovers, instruments and field notes.
- **Marl**, a big red world far beyond Fen, with thin air, a canyon that goes down in steps, a volcano and rings that arch across its sky. It has its own six missions, a practice drill and field notes, and a ready-made rocket that my test pilot flies there and back.
- **48 missions in eight chapters** (there were eight missions) and endless odd jobs. **48 parts** (there were 31) and seven ready-made ships.
- **Practice**, with thirteen short drills. **27 badges** and records.
- **Challenges:** ten building contests with medals (cheapest, lightest, fastest and so on), so there is a reason to keep building after the missions. My test pilot wins gold in all ten, so none is impossible.
- **Paint** in eight schemes, and a **photo mode** with postcards to save or send.
- **Choose the crew** on the launch pad, and send a drifting Bolt across to a ship with one button.
- **Rocket codes** to share, and **backup** of all progress to a file.
- **Game controllers** and **vibration**.
- **An Android app** that GitHub builds by itself.

