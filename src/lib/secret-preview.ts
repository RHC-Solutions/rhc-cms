/**
 * How a saved secret is shown in the admin: the first and last 4 characters
 * (`sk-a…3f9b`), enough to tell which key is saved without exposing it.
 * The full value never goes to the browser; settings screens get only this.
 *
 * Short values would be almost fully revealed by 4 + 4, so they show less:
 * 9 to 15 characters only the last 4, 8 or fewer only that one is saved.
 * PEM keys show only that a key is saved (their first and last characters are
 * the BEGIN/END lines).
 */
export function secretPreview(value: string | undefined | null): string {
  const v = String(value ?? '').trim();
  if (!v) return '';
  if (v.startsWith('-----BEGIN') || v.includes('\n')) return 'PEM key saved';
  if (v.length >= 16) return `${v.slice(0, 4)}…${v.slice(-4)}`;
  if (v.length >= 9) return `…${v.slice(-4)}`;
  return '•'.repeat(4);
}

/** Integration fields whose stored value is shown only as a preview. */
export function isSecretField(field: { type?: string; envVar: string }): boolean {
  return field.type === 'secret' || /PRIVATE_KEY|SECRET|PASSWORD|_PASS$|TOKEN$|API_KEY$/.test(field.envVar);
}
