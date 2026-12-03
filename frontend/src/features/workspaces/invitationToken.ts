/** Extracts the token from a pasted invitation link (or a bare token). */
export function parseInvitationToken(value: string): string | null {
  const text = value.trim();
  const fromUrl = /\/invite\/([A-Za-z0-9_-]+)/.exec(text);
  if (fromUrl?.[1]) return fromUrl[1];
  return /^[A-Za-z0-9_-]{16,}$/.test(text) ? text : null;
}
