/** Copies text; false when the browser refuses (no permission, not https), so the caller can show it to select by hand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A log stamp ("2026-12-23 17:00:18.722", IST) as a Date. */
export function fromStamp(at: string): Date {
  return new Date(`${at.replace(' ', 'T')}+05:30`);
}
