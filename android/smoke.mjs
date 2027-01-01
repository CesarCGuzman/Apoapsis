// Installs the app on the attached device and plays with it a little: node android/smoke.mjs path/to/app-debug.apk
// It drives the page through the WebView's debugging port, which only debug builds open.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

/** a very small orange JPEG */
const TINY = '/9j/4AAQSkZJRgABAQAAAAAAAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAIAAgDAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAVAQEBAAAAAAAAAAAAAAAAAAAICf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AHhPom3/2Q==';
const APP = 'com.justaddthrust.game';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 27 });
const sh = (s) => adb('shell', s).toString().trim();
mkdirSync('screens', { recursive: true });
let failed = 0;
const check = (what, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`); if (!ok) { failed++; console.log(`::error::${what} ${extra}`); } };
const shot = (name) => writeFileSync(`screens/${name}.png`, adb('exec-out', 'screencap', '-p'));
const until = async (what, f, secs = 60) => {
  for (let i = 0; i < secs * 2; i++) { try { const v = await f(); if (v) return v; } catch { /* not yet */ } await wait(500); }
  throw new Error(`Gave up waiting for ${what}`);
};

let id = 0;
/** Run code in the page. */
async function page() {
  const pid = await until('the app', () => sh(`pidof ${APP}`), 60);
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
  const url = await until('the page', async () => (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl);
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const waiting = new Map();
  ws.onmessage = (m) => { const r = JSON.parse(m.data); waiting.get(r.id)?.(r); waiting.delete(r.id); };
  return (expression) => new Promise((ok, no) => {
    const n = ++id;
    const t = setTimeout(() => no(new Error(`No answer to ${expression}`)), 240_000);
    waiting.set(n, (r) => { clearTimeout(t); if (r.result?.exceptionDetails) no(new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500))); else ok(r.result?.result?.value); });
    ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
  });
}
const start = () => sh(`am start -W -n ${APP}/.MainActivity`);
const front = () => sh('dumpsys activity activities').split('\n').some((l) => /ResumedActivity/.test(l) && l.includes(APP));

try {
  adb('install', '-r', process.argv[2]);
  sh('logcat -c');
  // Android's own tip about full screen covers the game the first time and takes the keys.
  sh('settings put secure immersive_mode_confirmations confirmed');
  console.log(start());
  await wait(6000);
  // A WebView that is too old gets a card first.
  // There is nothing to read when the game itself is showing: it never stops moving, so this tool gives up.
  let seen = '';
  try { sh('uiautomator dump /sdcard/ui.xml'); seen = sh('cat /sdcard/ui.xml'); } catch { /* the game is showing */ }
  shot('0-first');
  if (process.env.OLD) {
    check('a WebView that is too old gets a card', /One update needed/.test(seen));
    const m = /text="close"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/i.exec(seen);
    check('the card can be closed', !!m);
    if (m) { sh(`input tap ${(+m[1] + +m[3]) / 2} ${(+m[2] + +m[4]) / 2}`); await wait(2000); check('and that leaves the app', !front()); }
    throw 'done';
  }
  let js = await page();
  await until('the game', () => js('!!(window.game && apoapsis.screen)'), 90);
  console.log(await js('navigator.userAgent'));
  console.log(await js('JSON.stringify({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, screen: [screen.width, screen.height], safe: getComputedStyle(document.documentElement).getPropertyValue("--safe"), cls: document.getElementById("ui").className, origin: location.origin, secure: isSecureContext, gl: apoapsis.renderer.getContext().getParameter(7938) })'));
  await js('apoapsis.settings.quality = "low"; apoapsis.saveSettings()');
  await wait(3000);
  shot('1-menu');
  check('the page fills the screen', await js('Math.abs(innerHeight - screen.height) < 2 && Math.abs(innerWidth - screen.width) < 2'), await js('`${innerWidth}x${innerHeight} of ${screen.width}x${screen.height}`'));
  check('the app is known to the page', await js('typeof JustAddThrust === "object"'));
  check('it can shake', await js('typeof navigator.vibrate === "function"'));

  await js('game.settings()');
  console.log(`The menu runs at ${await js('Math.round(apoapsis.fps)')} frames a second`);
  sh('input keyevent 4');
  await until('the card to close', () => js('document.querySelectorAll(".veil").length === 0'), 20).catch(() => 0);
  check('Back closes a card', (await js('document.querySelectorAll(".veil").length')) === 0 && front());

  const opening = Date.now();
  await js('game.hangar("sandbox")');
  console.log(`The hangar opened after ${Date.now() - opening} ms`);
  await wait(4000);
  shot('2-hangar');
  await js(`(async () => { [...document.querySelectorAll('.tool.word')].find((b) => b.textContent === 'Open').click(); await new Promise((r) => setTimeout(r, 1500)); document.querySelectorAll('.design .btn')[1].click(); await new Promise((r) => setTimeout(r, 500)); document.querySelector('.launch').click(); })()`);
  await until('the pad', () => js('!!(apoapsis.screen.sim && !apoapsis.screen.curtain)'), 120);
  await js('apoapsis.screen.sim.ctl.throttle = 1; apoapsis.screen.key("Space"); 1');
  await wait(9000);
  shot('3-flight');
  const alt = await js('apoapsis.screen.sim.altitude');
  check('the rocket climbs', alt > 30, `${Math.round(alt)} m, ${await js('Math.round(apoapsis.fps)')} frames a second`);
  sh('input keyevent 4');
  await wait(1200);
  check('Back pauses the flight', (await js('document.querySelector(".veil h2")?.textContent')) === 'Paused' && front());
  shot('4-paused');
  sh('input keyevent 4');
  await wait(800);

  // What the game itself has drawn, apart from what the emulator makes of it: the share of a 16 by 10 grid that is not blank.
  const drawn = await js(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 16, height: 10 }), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(apoapsis.canvas, 0, 0, 16, 10);
    const d = x.getImageData(0, 0, 16, 10).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90) n++;
    ok(n / 160);
  })))`);
  check('the game draws the whole view', drawn > 0.7, `${Math.round(drawn * 100)}%`);

  // Turn it, then go away and come back. A phone starts upright, a tablet on its side.
  const upright = await js('innerWidth < innerHeight');
  sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
  const turning = Date.now();
  await until('the page to turn', async () => (await js('innerWidth < innerHeight')) !== upright, 30);
  console.log(`The page turned after ${Date.now() - turning} ms`);
  await wait(3000);
  shot('5-turned');
  check('turning keeps the flight', (await js('innerWidth < innerHeight')) !== upright && await js('!!apoapsis.screen.sim'), await js('document.getElementById("ui").className'));
  sh('settings put system user_rotation 0');
  await wait(2500);
  // Swiped away at once: the web view has not written anything to disk by then.
  sh('input keyevent 3');
  await wait(1500);
  sh(`am force-stop ${APP}`);
  await wait(1500);
  start();
  await wait(5000);
  js = await page();
  await until('the game again', () => js('!!(window.game && apoapsis.screen)'), 90);
  await wait(2500);
  shot('6-again');
  check('the flight is waiting after the app was closed', await js('document.body.textContent.includes("Continue flight")'));
  check('badges were kept', (await js('game.tally.launches')) === 1);

  // The game loads itself afresh after a backup is restored, and when a phone's graphics were not ready yet.
  await js('window.before = true; setTimeout(() => location.reload(), 100); 1');
  await wait(1500);
  const fresh = await until('the game to load afresh', () => js('!window.before && !!(window.game && apoapsis.screen)'), 60).catch(() => false);
  check('the game can load itself afresh', fresh);
  await wait(1500);

  await js('JustAddThrust.share("hello")');
  await wait(3000);
  shot('7-share');
  check('the share sheet opens', /chooser|intentresolver|ResolverActivity/i.test(sh('dumpsys activity activities | grep -i resumedactivity')), sh('dumpsys activity activities | grep -i resumedactivity').split('\n')[0]);
  sh('input keyevent 4');
  await wait(1500);
  await js(`JustAddThrust.shareImage("test.jpg", ${JSON.stringify(TINY)})`);
  await wait(3000);
  shot('7-share-picture');
  check('the share sheet opens for a picture', /chooser|intentresolver|ResolverActivity/i.test(sh('dumpsys activity activities | grep -i resumedactivity')));
  sh('input keyevent 4');
  await wait(1500);
  await js('JustAddThrust.saveFile("test.json", "{}")');
  await wait(4000);
  shot('8-save');
  check('the file card opens', /documentsui/i.test(sh('dumpsys activity activities | grep -i resumedactivity')));
  sh('input keyevent 4');
  await wait(1500);
  if (!front()) sh('input keyevent 4');
  await until('the game to be in front', front, 20);
  await wait(1500);
  sh('input keyevent 4');
  // A slow device needs a moment to ask the page and then leave.
  await until('the game to leave', () => !front(), 20).catch(() => 0);
  check('Back leaves from the main menu', !front());
} catch (e) {
  if (e !== 'done') {
    check('nothing went wrong on the way', false, String(e?.stack ?? e));
    try { shot('9-trouble'); } catch { /* the device is gone */ }
  }
}
const log = sh(`logcat -d | grep -iE "chromium|AndroidRuntime|${APP}" | tail -60`);
console.log(log);
check('no crash', !/FATAL EXCEPTION/.test(log));
// Small pictures in the log, for reading a run without downloading anything.
if (process.env.CI) {
  for (const n of ['1-menu', '2-hangar', '3-flight', '4-paused', '5-turned', '6-again', '0-first', '7-share-picture', '8-save', '9-trouble']) {
    try {
      const jpg = execFileSync('convert', [`screens/${n}.png`, '-resize', '640x640>', '-quality', '62', 'jpg:-'], { maxBuffer: 1 << 26 });
      console.log(`PICTURE ${n} ${jpg.toString('base64')}`);
    } catch { /* no such picture */ }
  }
}
process.exit(failed ? 1 : 0);
