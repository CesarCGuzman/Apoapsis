import { h } from './dom';
import { layout } from './layout';

const row = (what: string, ...keys: string[]): HTMLElement => h('div', null, h('span', null, what), h('span', null, ...keys.map((k) => h('kbd', null, k))));
const part = (title: string, ...rows: HTMLElement[]): HTMLElement[] => [h('h3', null, title), h('div', { class: 'keys' }, ...rows)];
const note = (s: string): HTMLElement => h('p', { class: 'note', style: 'margin-top:.7rem' }, s);

/** Shown once a controller has been plugged in. */
const controller = (): HTMLElement[] => ('getGamepads' in navigator && [...navigator.getGamepads()].some((g) => g) ? [
  ...part('Controller',
    row('Steer, walk or drive', 'Left stick'), row('Look around', 'Right stick'), row('Engine power', 'Triggers'), row('Roll', 'Shoulders'),
    row('Fire next stage, or jump', 'A'), row('Step outside, climb in', 'B'), row('Hold steady', 'X'), row('Map', 'Y'),
    row('Time warp', 'Pad up', 'Pad down'), row('Legs', 'Pad left'), row('Take a reading', 'Pad right'),
    row('Slide with small thrusters', 'Press left stick'), row('Engine off', 'Press right stick'), row('Ship card', 'View'), row('Pause', 'Menu')),
  note('In menus, the left stick moves, A picks and B goes back. Building rockets and planning burns still need a finger or a mouse.'),
] : []);

/** The controls reference, shown from the pause menu, the main menu and the H key. */
export function helpBody(): HTMLElement[] {
  if (layout.now.touch) return [
    ...part('Flying',
      row('Steer', 'Stick'), row('Roll', '↶ ↷ buttons'), row('Engine power', 'Throttle lever'), row('Light engines, drop stages', 'Stage'),
      row('Look around', 'Drag'), row('Zoom', 'Pinch'), row('Point and hold a direction', 'Round buttons'), row('More directions, more readouts', 'Small arrows'), row('Speed up time', '− and + at the top'),
      row('Quicksave, pictures, settings', 'Pause')),
    note('Push the stick up to lower the nose and right to lean east. You can swap up and down in Settings. Keyboards and game controllers work too.'),
    ...part('Docking',
      row('Move without turning', 'Slide, then the stick'), row('Forward and back', '↶ ↷ while sliding'), row('Pick a ship to meet', 'Tap it on the map'),
      row('Undock, change seats', 'Tap the ship’s name')),
    ...part('Outside',
      row('Step outside, climb in, plant a flag', 'Buttons that appear'), row('Walk, drive or jetpack', 'Stick'), row('Jump or rise, come down', 'Up and Down'), row('Write down a field note', 'Take a reading')),
    ...part('Map', row('Plan a burn', 'Tap your path'), row('Shape it', 'Pull a handle'), row('Move it along the path', 'Drag the star'), row('Close it again', '×, or tap empty space')),
    ...part('Hangar',
      row('Add a part', 'Drag it out, or tap it'), row('Move a held part', 'Drag anywhere'), row('Pick up a part', 'Tap it on the rocket'),
      row('Look around', 'Drag'), row('Zoom, move up and down', 'Two fingers'), row('Paint', 'Paint, then tap parts'), row('Reuse part of a rocket', 'Pick it up, then Keep'), row('Share a rocket', 'Save, then Open')),
    ...controller(),
  ];
  return [
    ...part('Flying',
      row('Pitch', 'W', 'S'), row('Yaw', 'A', 'D'), row('Roll', 'Q', 'E'), row('Throttle up / down', 'R', 'F'),
      row('Full power / off', 'Z', 'X'), row('Fire next stage', 'Space'), row('Stability assist', 'T'), row('Landing legs', 'G'),
      row('Map', 'M'), row('Time warp', ',', '.'), row('Pause', 'Esc'), row('Quicksave / quickload', 'F6', 'F8'), row('Take a picture', 'F2'),
      row('Look around / zoom', 'Drag', 'Scroll'), row('Ship card: undock, seats, crew', 'V')),
    note('Shift and Ctrl also work the throttle. Browsers close the tab on Ctrl+W and no page can stop that, so use R and F while you steer.'),
    ...part('Docking', row('Slide forward / back', 'I', 'K'), row('Slide left / right', 'J', 'L'), row('Slide up / down', 'O', 'U'), row('Pick a ship to meet', 'Click it on the map')),
    ...part('Outside',
      row('Step outside / climb in', 'B'), row('Walk, drive or jetpack', 'W', 'A', 'S', 'D'), row('Jump or rise / come down', 'Space', 'C'), row('Take a reading', 'N'), row('Plant a flag', 'P')),
    ...part('Hangar',
      row('Place / pick up a part', 'Click'), row('Look around / zoom', 'Drag', 'Scroll'), row('Turn the held part', 'Q', 'E'), row('Delete the held part', 'Del'),
      row('Undo / redo', 'Ctrl Z', 'Ctrl Y'), row('Paint', 'P'), row('Symmetry', 'C'), row('Keep a piece for other rockets', 'K'), row('Share a rocket', 'Save, then Open')),
    ...controller(),
  ];
}
