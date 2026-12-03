/** Background/text color pairs for initials avatars (readable in both themes). */
const AVATAR_COLORS = [
  'bg-sky-200 text-sky-900',
  'bg-orange-200 text-orange-900',
  'bg-emerald-200 text-emerald-900',
  'bg-violet-200 text-violet-900',
  'bg-pink-200 text-pink-900',
  'bg-amber-200 text-amber-900',
  'bg-teal-200 text-teal-900',
  'bg-indigo-200 text-indigo-900',
] as const;

/** Up to two uppercase initials: "Anna Kovaleva" → "AK", "max" → "M". */
export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (!first) return '?';
  const last = words.length > 1 ? (words.at(-1) ?? '') : '';
  return (first.charAt(0) + last.charAt(0)).toUpperCase();
}

/** Stable color for a given id (the same user always gets the same color). */
export function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length] ?? AVATAR_COLORS[0];
}
