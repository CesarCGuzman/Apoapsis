/** Cards for passing rockets around as text, and for keeping the saves safe. */
import type { App } from '../app/app';
import { canShare, copy, saveFile, share } from '../app/device';
import { store } from '../app/store';
import type { Design } from '../core/design';
import { MOST_PARTS, readCode, rocketCode } from '../core/share';
import { h } from './dom';
import type { Choice } from './dialog';

export function showCode(app: App, d: Design): void {
  if (d.parts.length > MOST_PARTS) { app.toasts.say(`${d.name} is too big to share: ${MOST_PARTS} parts at most.`, 'bad'); app.sound('deny'); return; }
  const code = rocketCode(d);
  const box = h('textarea', { class: 'code', readonly: true, rows: '5', 'aria-label': 'Rocket code', onfocus: (e: Event) => (e.currentTarget as HTMLTextAreaElement).select() }, code);
  const choices: Choice[] = [{ label: 'Copy the code', primary: true, stay: true, run: () => { void copy(code, box).then((ok) => app.toasts.say(ok ? 'Copied' : 'Press and hold the code to copy it', ok ? 'good' : 'bad')); } }];
  if (canShare()) choices.push({ label: 'Send it', stay: true, run: () => share(`${d.name}, a rocket for Just Add Thrust. In the hangar, press Open, then Paste a code:\n${code}`) });
  app.dialog({ title: `Share ${d.name}`, body: ['Send this code to a friend. In their hangar they press Open, then Paste a code.', box], choices: [...choices, { label: 'Done' }] });
}

export function pasteCode(app: App, got: (d: Design) => void): void {
  const box = h('textarea', { class: 'code', rows: '5', 'aria-label': 'Paste a rocket code here', placeholder: 'JAT1.…', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' });
  const bad = h('p', { class: 'lock' });
  const dlg = app.dialog({
    title: 'Paste a code', cls: 'high', body: ['Paste the whole message. The rocket goes on the bench, and you can save it from there.', box, bad],
    choices: [{ label: 'Build it', primary: true, stay: true, run: () => {
      const d = readCode(box.value);
      if (!d) { bad.textContent = box.value.trim() ? 'There is no whole rocket code in that. Check that all of it was copied.' : 'Nothing has been pasted yet.'; app.sound('deny'); return; }
      dlg.close();
      got(d);
    } }, { label: 'Never mind' }],
  });
  box.focus({ preventScroll: true });
}

/** Keep every save in a file, or bring one back. */
export function showBackup(app: App): void {
  const pick = h('input', { type: 'file', accept: '.json,application/json,text/plain', class: 'hidden', 'aria-label': 'Backup file' });
  pick.addEventListener('change', () => {
    const f = pick.files?.[0];
    pick.value = '';
    if (!f) return;
    if (f.size > 20e6) { app.toasts.say('That is not a Just Add Thrust backup.', 'bad'); return; }
    void f.text().then((raw) => app.dialog({
      title: 'Bring this backup back?', body: ['It replaces the missions, ships, rockets and logbooks on this device.'],
      choices: [{ label: 'Keep what I have', primary: true }, { label: 'Replace it all', danger: true, run: () => {
        const r = store.import(raw);
        if (r.ok) location.reload();
        else { app.toasts.say(r.why!, 'bad'); app.sound('deny'); }
      } }],
    }), () => app.toasts.say('That file could not be read.', 'bad'));
  });
  app.dialog({
    title: 'Backup', body: ['Everything is kept on this device only. Save a file now and then, or to move to another phone or computer.', pick],
    choices: [
      { label: 'Save a backup file', primary: true, stay: true, run: () => saveFile(`just-add-thrust-${new Date().toISOString().slice(0, 10)}.json`, store.export()) },
      { label: 'Bring one back', stay: true, run: () => pick.click() }, { label: 'Done' }],
  });
}
