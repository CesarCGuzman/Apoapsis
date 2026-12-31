/** Things the phone or browser does for the game: files, sharing, copying and a little shake in the hand. */

/** Offered by the Android app, where a web page cannot do these itself. */
interface Host {
  saveFile(name: string, text: string): void;
  share(text: string): void;
  /** pictures travel as base64 */
  saveImage(name: string, data: string): void;
  shareImage(name: string, data: string): void;
}
const host = (): Host | undefined => (window as unknown as { JustAddThrust?: Host }).JustAddThrust;
export const inApp = (): boolean => !!host();

export function saveFile(name: string, text: string): void {
  const app = host();
  if (app) { app.saveFile(name, text); return; }
  download(name, new Blob([text], { type: 'application/json' }));
}
function download(name: string, what: Blob): void {
  const url = URL.createObjectURL(what);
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

const base64 = async (b: Blob): Promise<string> => {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export async function savePicture(name: string, pic: Blob): Promise<void> {
  const app = host();
  if (app) app.saveImage(name, await base64(pic));
  else download(name, pic);
}
const asFile = (name: string, pic: Blob): File => new File([pic], name, { type: pic.type });
export const canSharePicture = (pic: Blob): boolean => inApp() || !!navigator.canShare?.({ files: [asFile('a.jpg', pic)] });
export async function sharePicture(name: string, pic: Blob): Promise<void> {
  const app = host();
  if (app) app.shareImage(name, await base64(pic));
  else await navigator.share({ files: [asFile(name, pic)] }).catch(() => undefined);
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
