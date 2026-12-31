/** Things the phone or browser does for the game: files, sharing, copying and a little shake in the hand. */

/** Offered by the Android app, where a web page cannot do these itself. */
interface Host {
  saveFile(name: string, text: string): void;
  share(text: string): void;
}
const host = (): Host | undefined => (window as unknown as { JustAddThrust?: Host }).JustAddThrust;
export const inApp = (): boolean => !!host();

export function saveFile(name: string, text: string): void {
  const app = host();
  if (app) { app.saveFile(name, text); return; }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const canShare = (): boolean => inApp() || typeof navigator.share === 'function';
export function share(text: string): void {
  const app = host();
  if (app) app.share(text);
  // Closing the share sheet is not an error.
  else void navigator.share({ text }).catch(() => undefined);
}

/** Copy text, or say that it has to be done by hand. */
export async function copy(text: string, box: HTMLTextAreaElement): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers and local files */ }
  box.focus();
  box.select();
  try { return document.execCommand('copy'); } catch { return false; }
}

let shakes = true;
export const setBuzz = (on: boolean): void => { shakes = on; };
export const canBuzz = (): boolean => typeof navigator.vibrate === 'function';
export function buzz(ms: number | number[]): void {
  if (!shakes || !canBuzz()) return;
  // Browsers refuse, with a warning, until the page has been touched.
  if ((navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive === false) return;
  navigator.vibrate(ms);
}
