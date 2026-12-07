/** What happened when the PDF was offered to the device's share menu. */
export type ShareOutcome =
  /** The person picked an app (WhatsApp, email…) and the file went to it. */
  | 'shared'
  /** The person closed the share menu without picking an app. */
  | 'cancelled'
  /** The browser wants a fresh tap: making the PDF took too long after the first one. */
  | 'needsTap'
  /** This browser can't share files (most computers): fall back to links and a download. */
  | 'unsupported'
  /** The share menu opened but the app failed. */
  | 'failed';

/** True when this browser can hand the file to the device's share menu (phones, tablets, some computers). */
export function canShareFile(nav: Navigator | undefined, file: File): boolean {
  if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
  try {
    return nav.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** Opens the device's share menu with the file, so the person picks WhatsApp, email or any other app. */
export async function shareFile(
  nav: Navigator | undefined,
  file: File,
  text: string,
): Promise<ShareOutcome> {
  if (!nav || !canShareFile(nav, file)) return 'unsupported';
  try {
    // Only files and text: some apps drop the file when a title or URL comes with it.
    await nav.share({ files: [file], text });
    return 'shared';
  } catch (e) {
    const name = (e as { name?: unknown } | null)?.name;
    if (name === 'AbortError') return 'cancelled';
    if (name === 'NotAllowedError') return 'needsTap';
    return 'failed';
  }
}

/** A WhatsApp link with the message typed in; the person picks the chat and attaches the PDF. */
export function whatsappLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** An email draft in the person's mail app; the PDF has to be attached by hand. */
export function emailLink(subject: string, body: string): string {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
