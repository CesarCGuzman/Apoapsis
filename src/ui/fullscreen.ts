/** Full screen, where the browser has it. iPhones only offer it through Add to Home Screen. */
export const canFill = (): boolean => !!document.fullscreenEnabled;
export async function toggleFull(): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch { /* the browser said no; nothing is lost */ }
}
