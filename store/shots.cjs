// Takes the store screenshots from the real game: node store/shots.cjs [scene...]   (needs Playwright and `npm run build`)
const path = require('path');
const { chromium } = require('playwright');
const GAME = 'file://' + path.resolve(__dirname, '../dist/index.html');
const SIZES = { phone: [800, 450, 2.4, true], tablet: [1280, 720, 1.5, true] };
const S = 'apoapsis.screen';

// Play shows the first few before anyone scrolls, and takes eight at most.
const ORDER = ['climb', 'marl', 'dock', 'hangar', 'map', 'walk', 'fen', 'home'];
const SCENES = {
  async hangar(p) {
    await p.evaluate(() => game.hangar('sandbox'));
    await p.locator('.tool.word', { hasText: 'Open' }).click();
    await p.waitForTimeout(800);
    await p.locator('.design .btn', { hasText: 'Open' }).nth(2).click();
    await p.mouse.move(520, 225);
    await p.evaluate(() => { apoapsis.screen.az = -0.6; });
    await p.waitForTimeout(2500);
  },
  async climb(p) {
    await SCENES.hangar(p);
    await p.locator('.launch').click();
    await ready(p);
    await p.evaluate(() => {
      const f = apoapsis.screen, s = f.sim;
      s.ctl.throttle = 1;
      f.key('Space');
      s.setHold('stability');
      let n = 0;
      f.view.act(() => { while (s.altitude < 5200 && n++ < 60 * 120) { if (s.altitude > 500) { s.setHold('custom'); const u = s.ship.pos, L = Math.hypot(u.x, u.y, u.z), up = { x: u.x / L, y: u.y / L, z: u.z / L }, e = { x: up.z, y: 0, z: -up.x }, t = Math.min(0.5, (s.altitude - 500) / 9000); s.holdDir = { x: up.x * Math.cos(t) + e.x * Math.sin(t), y: up.y * Math.cos(t), z: up.z * Math.cos(t) + e.z * Math.sin(t) }; } s.tick(1 / 60); } });
      s.events.length = 0;
      f.view.jump();
      f.view.dist = 34; f.view.el = -0.12; f.view.az += 0.5;
    });
    await p.waitForTimeout(3500);
  },
  async dock(p) {
    await drill(p, 'dock');
    await p.evaluate(() => { const f = apoapsis.screen, s = f.sim, t = s.fleet[0], a = s.ship; const d = { x: t.pos.x - a.pos.x, y: t.pos.y - a.pos.y, z: t.pos.z - a.pos.z }, L = Math.hypot(d.x, d.y, d.z), k = 1 - 11 / L; a.pos = { x: a.pos.x + d.x * k, y: a.pos.y + d.y * k, z: a.pos.z + d.z * k }; s.rails = null; f.view.jump(); f.view.dist = 15; f.view.el = 0.14; f.view.az -= 1; });
    await p.waitForTimeout(2500);
  },
  async map(p) {
    await drill(p, 'moon');
    await p.evaluate(() => { const f = apoapsis.screen; f.toggleMap(); });
    await p.waitForTimeout(1500);
    const plan = p.locator('button:visible', { hasText: 'Go to Cinder' }).first();
    await plan.click();
    await p.waitForTimeout(1500);
    await p.evaluate(() => { apoapsis.screen.map.zoom(4.6); });
    await p.waitForTimeout(2500);
  },
  async walk(p) {
    await drill(p, 'drive');
    await p.evaluate(() => { apoapsis.screen.deed('out'); });
    await p.waitForTimeout(800);
    await p.keyboard.down('KeyD'); await p.waitForTimeout(2600); await p.keyboard.up('KeyD'); await p.waitForTimeout(700);
    await p.evaluate(() => { apoapsis.screen.deed('flag'); });
    await p.waitForTimeout(500);
    await p.keyboard.down('KeyS'); await p.waitForTimeout(900); await p.keyboard.up('KeyS');
    await p.evaluate(() => { const f = apoapsis.screen; f.view.dist = 9; f.view.el = 0.16; });
    await p.waitForTimeout(5200);
  },
  async marl(p) {
    await drill(p, 'marl');
    await p.evaluate(() => {
      const f = apoapsis.screen, s = f.sim, v = s.ship, w = s.body.spin;
      const t = apoapsis.world.planets.marl.group.rotation.y, d = { x: 0.62, y: -0.12, z: 0.5 }, n = Math.hypot(d.x, d.y, d.z);
      const u = { x: (d.x * Math.cos(t) + d.z * Math.sin(t)) / n, y: d.y / n, z: (d.z * Math.cos(t) - d.x * Math.sin(t)) / n };
      const put = (r) => { v.pos = { x: u.x * r, y: u.y * r, z: u.z * r }; };
      put(312000); const g = 312000 - s.groundHeight(); put(g + 900);
      v.vel = { x: w * v.pos.z - u.x * 45, y: -u.y * 45, z: -w * v.pos.x - u.z * 45 };
      const c = 1 + u.y, q = Math.sqrt(2 * c); v.q = { x: u.z / q, y: 0, z: -u.x / q, w: c / q }; v.w = { x: 0, y: 0, z: 0 };
      s.rails = null; s.setHold('stability'); s.toggleLegs(); f.view.jump();
      while (s.ship.stages.length) f.key('Space');
      f.view.dist = 17; f.view.el = -0.24; f.view.az = 3;
    });
    await p.waitForTimeout(5500);
  },
  async fen(p) {
    await drill(p, 'fen');
    await p.evaluate(() => {
      const f = apoapsis.screen, s = f.sim, v = s.ship, L = Math.hypot(v.pos.x, v.pos.y, v.pos.z), k = (200000 + 3200) / L;
      v.pos = { x: v.pos.x * k, y: v.pos.y * k, z: v.pos.z * k };
      const u = { x: v.pos.x / (L * k), y: v.pos.y / (L * k), z: v.pos.z / (L * k) }, w = s.body.spin;
      v.vel = { x: w * v.pos.z - u.x * 60, y: -u.y * 60, z: -w * v.pos.x - u.z * 60 };
      s.rails = null; s.setHold('stability'); f.view.jump();
      while (s.ship.stages.length) f.key('Space');
      f.view.dist = 26; f.view.el = 0.12;
    });
    await p.waitForTimeout(6500);
  },
  async home(p) {
    await drill(p, 'home');
    await p.evaluate(() => {
      const f = apoapsis.screen, s = f.sim, v = s.ship, L = Math.hypot(v.pos.x, v.pos.y, v.pos.z), k = (500000 + 41000) / L, q = Math.hypot(v.vel.x, v.vel.y, v.vel.z);
      f.key('Space');
      s.ship.pos = { x: v.pos.x * k, y: v.pos.y * k, z: v.pos.z * k };
      s.ship.vel = { x: v.vel.x / q * 2150, y: v.vel.y / q * 2150, z: v.vel.z / q * 2150 };
      s.rails = null; s.speedFrame = 'surface'; s.setHold('retrograde'); f.view.jump(); f.view.dist = 12; f.view.el = 0.25; f.view.az += 1.5;
    });
    await p.waitForTimeout(4500);
  },
};
const ready = async (p) => { await p.waitForFunction(`${S}.sim && !${S}.curtain`, null, { timeout: 90000 }); await p.waitForTimeout(400); };
async function drill(p, id) {
  await p.evaluate(() => game.practice());
  await p.locator(`[data-drill=${id}]`).click();
  await ready(p);
  await p.locator('.card .btn.primary').click();
  await p.waitForTimeout(600);
}

(async () => {
  const want = process.argv.slice(2).filter((a) => SCENES[a]);
  const sizes = Object.keys(SIZES).filter((s) => process.argv.includes(s));
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const size of sizes.length ? sizes : Object.keys(SIZES)) for (const name of want.length ? want : ORDER) {
    const [width, height, deviceScaleFactor, touch] = SIZES[size];
    const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor, hasTouch: touch, isMobile: touch });
    await c.addInitScript(() => localStorage.setItem('apoapsis.settings', JSON.stringify({ quality: 'high', touch: 'on' })));
    const p = await c.newPage();
    p.on('pageerror', (e) => console.log(name, e.message));
    await p.goto(GAME);
    await p.waitForFunction('window.apoapsis?.screen');
    try {
      await SCENES[name](p);
      // The game lowers its sharpness on slow machines. These should show it at its best.
      await p.evaluate(() => { apoapsis.sharp = 1; apoapsis.slow.done = true; apoapsis.setSize(); document.querySelectorAll('.toast').forEach((t) => t.remove()); });
      await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(__dirname, 'screenshots', `${size}-${ORDER.indexOf(name) + 1}-${name}.jpg`), type: 'jpeg', quality: 91 });
      console.log(size, name);
    } catch (e) { console.log('FAILED', size, name, String(e).slice(0, 300)); }
    await c.close();
  }
  await b.close();
})();
