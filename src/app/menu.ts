/** Main menu, over a live view from low orbit. */
import * as THREE from 'three';
import { BODIES, SUN_DIR } from '../core/bodies';
import { MISSIONS, floorFunds } from '../core/career';
import { cinderLander } from '../core/stock';
import { Orbit } from '../core/orbit';
import { V3, add, cross, norm, scale } from '../core/vec';
import { partObject } from '../render/vesselview';
import { h, money } from '../ui/dom';
import { fovFor, layout } from '../ui/layout';
import { showMissions } from '../ui/missions';
import type { Screen } from './app';
import type { Game } from './game';

const LOGO = `<svg viewBox="0 0 420 132" role="img" aria-label="Just Add Thrust">
<g transform="translate(58 66) rotate(38)"><path d="M-13 30Q-15 50 0 68Q15 50 13 30Z" fill="#e8642c"/><path d="M-6.5 30Q-7 42 0 51Q7 42 6.5 30Z" fill="#f0b344"/>
<path d="M-15 6L-28 24V35L-13 28ZM15 6L28 24V35L13 28Z" fill="#63cfc0"/><path d="M0 -56C14 -42 18 -22 16 2L13 30H-13L-16 2C-18 -22 -14 -42 0 -56Z" fill="#f8ead0"/>
<path d="M0 -56C7 -49 11.5 -41 14 -32H-14C-11.5 -41 -7 -49 0 -56Z" fill="#e8642c"/><circle cy="-9" r="7.5" fill="#241712"/><circle cy="-9" r="4.2" fill="#63cfc0"/></g>
<g font-family="Jost Variable, Futura, sans-serif" font-weight="800" fill="#f8ead0"><text x="112" y="112" font-size="108" letter-spacing="-2">Thrust</text><text x="227" y="48" font-size="38" letter-spacing="-.4" fill="#f0b344">Just Add</text></g></svg>`;

export class MenuScreen implements Screen {
  private root: HTMLElement;
  private ship = new THREE.Group();
  private clock = 0;
  private orbit: Orbit;
  private swing = 0;

  constructor(private game: Game) {
    const { app } = game;
    const T = BODIES.tessel;
    // A low orbit on the morning side, travelling toward noon.
    const r = T.radius + 78_000;
    const side = norm(cross(v(0, 1, 0), SUN_DIR));
    const start = norm(add(scale(SUN_DIR, 0.72), scale(side, -0.7)));
    const along = norm(cross(cross(start, SUN_DIR), start));
    this.orbit = new Orbit(T.mu, scale(start, r), scale(along, Math.sqrt(T.mu / r)), 0);
    const d = cinderLander();
    const keep = d.parts.filter((p) => p.pos.y > d.parts.find((q) => q.type === 'wick')!.pos.y - 0.1 || p.type === 'leg');
    const mid = (Math.max(...keep.map((p) => p.pos.y)) + Math.min(...keep.map((p) => p.pos.y))) / 2;
    const inner = new THREE.Group();
    for (const p of keep) inner.add(partObject(p, keep));
    inner.position.y = -mid;
    this.ship.add(inner);
    app.world.scene.add(this.ship);

    const last = game.latest();
    const quick = last?.q;
    const c = game.career;
    const fresh = c.flight === 0 && !c.done.length;
    const item = (label: string, hint: string, run: () => void, cls = ''): HTMLElement => h('button', { class: `menu-item ${cls}`, onclick: run }, h('b', null, label), h('span', null, hint));
    this.root = h('div', { class: 'menu' },
      h('h1', { html: LOGO }),
      h('nav', null,
        quick ? item('Continue flight', `${quick.name}, ${last!.auto ? 'left' : 'saved'} ${ago(quick.at)}`, () => game.resume(quick)) : null,
        item('Tutorial', 'Build a rocket and fly it to orbit, about ten minutes', () => game.tutorial(), fresh && !quick ? 'first' : ''),
        item('Missions', fresh ? 'Start small, earn cogs and unlock parts' : `${c.done.length} of ${MISSIONS.length} done, ${money(Math.max(c.funds, floorFunds(c)))} cogs`, () => game.hangar('missions')),
        item('Sandbox', 'Every part, no budget', () => game.hangar('sandbox'))),
      h('div', { class: 'menu-row' },
        h('button', { onclick: () => showMissions(app, c) }, 'Mission board'),
        h('button', { onclick: () => game.settings() }, 'Settings'),
        h('button', { onclick: () => game.help() }, 'Controls'),
        !fresh ? h('button', { onclick: () => this.reset() }, 'Start over') : null));
    app.ui.append(this.root);
    app.audio.setMood('menu');
    app.renderer.shadowMap.autoUpdate = true;
  }

  private reset(): void {
    this.game.app.dialog({
      title: 'Start missions over?', body: ['This clears your cogs, finished missions, unlocked parts and the mission quicksave. Saved rockets stay.'],
      choices: [{ label: 'Keep my progress', primary: true }, { label: 'Start over', danger: true, run: () => { this.game.resetCareer(); this.game.menu(); } }],
    });
  }

  frame(dt: number): void {
    this.clock += dt;
    const { app } = this.game;
    const w = app.world;
    const t = this.clock * 2;
    const s = this.orbit.stateAt(t);
    const up = norm(s.r);
    const fwd = norm(s.v);
    // Stand on the sunny side of the ship.
    const sunny = norm(add(SUN_DIR, scale(up, -(SUN_DIR.x * up.x + SUN_DIR.y * up.y + SUN_DIR.z * up.z))));
    const right = cross(up, sunny);
    const cam = w.camera;
    cam.aspect = app.width / app.height;
    cam.fov = fovFor(app.width, app.height);
    // The menu sits on the left, or below on a tall screen, so keep the ship out from under it.
    if (layout.now.tall) cam.setViewOffset(app.width, app.height, 0, app.height * 0.2, app.width, app.height);
    else cam.setViewOffset(app.width, app.height, -app.width * 0.19, 0, app.width, app.height);
    const a = 0.75 + this.swing + Math.sin(this.clock * 0.05) * 0.12;
    const at = add(add(scale(sunny, Math.cos(a) * 10.6), scale(right, Math.sin(a) * 10.6)), scale(up, 3.9));
    cam.position.set(at.x, at.y, at.z);
    cam.up.set(up.x, up.y, up.z);
    cam.lookAt(up.x * -0.2, up.y * -0.2, up.z * -0.2);
    cam.updateMatrixWorld();
    const base = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(fwd.x * 0.8 + up.x * 0.6, fwd.y * 0.8 + up.y * 0.6, fwd.z * 0.8 + up.z * 0.6).normalize());
    this.ship.quaternion.copy(base).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.clock * 0.08));
    w.fitShadow(5);
    w.update(BODIES.tessel, s.r, t, 6, this.clock);
    app.renderer.render(w.scene, cam);
  }

  drag(dx: number): void { this.swing += dx * 0.004; }
  key(code: string): boolean {
    if (code === 'KeyH') { this.game.help(); return true; }
    if (code !== 'ArrowDown' && code !== 'ArrowUp') return false;
    const all = [...this.root.querySelectorAll('button')];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(i + (code === 'ArrowDown' ? 1 : all.length - 1) + (i < 0 && code === 'ArrowUp' ? 1 : 0)) % all.length].focus();
    return true;
  }
  busy(): boolean { return false; }
  leave(): void {
    this.ship.removeFromParent();
    this.root.remove();
  }
}

const v = (x: number, y: number, z: number): V3 => ({ x, y, z });

function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60_000);
  if (!Number.isFinite(m) || m < 2) return 'just now';
  if (m < 90) return `${m} minutes ago`;
  if (m < 60 * 36) return `${Math.round(m / 60)} hours ago`;
  return `${Math.round(m / 1440)} days ago`;
}
