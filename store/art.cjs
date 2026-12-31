// Draws the store icon (512 x 512) and the feature graphic (1024 x 500): node store/art.cjs   (needs Playwright and `npm run build`)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const logo = fs.readFileSync(path.join(root, 'src/ui/logo.ts'), 'utf8').match(/`(<svg[\s\S]*?<\/svg>)`/)[1];
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  // Play rounds the corners itself, so the square is filled edge to edge.
  const i = await b.newPage({ viewport: { width: 512, height: 512 } });
  await i.setContent('<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="512" height="512" style="display:block"><rect width="32" height="32" fill="#241712"/><circle cx="16" cy="16" r="5.4" fill="#e8642c"/><ellipse cx="16" cy="16" rx="11.7" ry="4.5" fill="none" stroke="#f0b344" stroke-width="1.8" transform="rotate(-24 16 16)"/></svg>');
  await i.screenshot({ path: path.join(__dirname, 'icon-512.png') });
  const c = await b.newContext({ viewport: { width: 1024, height: 500 } });
  await c.addInitScript(() => localStorage.setItem('apoapsis.settings', JSON.stringify({ quality: 'high' })));
  const p = await c.newPage();
  await p.goto('file://' + path.join(root, 'dist/index.html'));
  await p.waitForFunction('window.apoapsis?.screen');
  await p.evaluate((logo) => {
    apoapsis.sharp = 1; apoapsis.slow.done = true; apoapsis.setSize();
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:62px;top:128px;width:470px;z-index:99;color:#f7e9cf;font:600 25px/1.3 var(--font)';
    d.innerHTML = logo + '<div style="margin:20px 0 0 12px">Build it. Launch it.<br>Bring them home.</div>';
    d.querySelector('svg').style.width = '100%';
    document.body.append(d);
    document.querySelector('#ui').style.visibility = 'hidden';
  }, logo);
  await p.waitForTimeout(3500);
  await p.screenshot({ path: path.join(__dirname, 'feature-1024x500.png') });
  await b.close();
})();
