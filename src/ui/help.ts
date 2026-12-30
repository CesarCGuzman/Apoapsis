import { h } from './dom';
import { layout } from './layout';

const row = (what: string, ...keys: string[]): HTMLElement => h('div', null, h('span', null, what), h('span', null, ...keys.map((k) => h('kbd', null, k))));

/** The controls reference, shown from the pause menu, the main menu and the H key. */
export function helpBody(): HTMLElement[] {
  if (layout.now.touch) return [
    h('h3', null, 'Flying'),
    h('div', { class: 'keys' },
      row('Steer', 'Stick'), row('Roll', '↶ ↷ buttons'), row('Engine power', 'Throttle lever'), row('Light engines, drop stages', 'Stage'),
      row('Look around', 'Drag'), row('Zoom', 'Pinch'), row('Point and hold a direction', 'Round buttons'), row('Speed up time', '− and + at the top'),
      row('Quicksave, quickload, settings', 'Pause')),
    h('p', { class: 'note', style: 'margin-top:.7rem' }, 'Push the stick up to lower the nose and right to lean east. You can swap up and down in Settings. A keyboard works too if you connect one.'),
    h('h3', null, 'Map'),
    h('div', { class: 'keys' }, row('Plan a burn', 'Tap your path'), row('Shape it', 'Pull a handle'), row('Move it along the path', 'Drag the star')),
    h('h3', null, 'Hangar'),
    h('div', { class: 'keys' },
      row('Add a part', 'Drag it out, or tap it'), row('Move a held part', 'Drag anywhere'), row('Pick up a part', 'Tap it on the rocket'),
      row('Look around', 'Drag'), row('Zoom, move up and down', 'Two fingers')),
  ];
  return [
    h('h3', null, 'Flying'),
    h('div', { class: 'keys' },
      row('Pitch down / up', 'W', 'S'), row('Throttle up / down', 'Shift', 'Ctrl'),
      row('Yaw left / right', 'A', 'D'), row('Throttle, safe keys', 'R', 'F'),
      row('Roll left / right', 'Q', 'E'), row('Full / cut throttle', 'Z', 'X'),
      row('Fire next stage', 'Space'), row('Stability assist', 'T'),
      row('Landing legs', 'G'), row('Map', 'M'),
      row('Time warp', ',', '.'), row('Pause', 'Esc'),
      row('Quicksave / quickload', 'F6', 'F8'), row('Look around / zoom', 'Drag', 'Scroll')),
    h('p', { class: 'note', style: 'margin-top:.7rem' }, 'Browsers close the tab on Ctrl+W and no page can stop that. Use R and F for throttle while you steer.'),
    h('h3', null, 'Hangar'),
    h('div', { class: 'keys' },
      row('Place / pick up a part', 'Click'), row('Look around / zoom', 'Drag', 'Scroll'),
      row('Turn the held part', 'Q', 'E'), row('Delete the held part', 'Del'),
      row('Undo / redo', 'Ctrl Z', 'Ctrl Y'), row('Symmetry', 'C')),
  ];
}
