import type { CSSProperties } from 'react';

/** Board palette (mockup pages 2–3); white text is readable on every color. */
export const BOARD_COLORS = [
  { name: 'Blue', value: '#2B4FCF' },
  { name: 'Orange', value: '#C2410C' },
  { name: 'Green', value: '#1F8A5B' },
  { name: 'Violet', value: '#7C3AED' },
  { name: 'Teal', value: '#0E7490' },
  { name: 'Pink', value: '#BE185D' },
  { name: 'Slate', value: '#334155' },
] as const;

export const DEFAULT_BACKGROUND = `color:${BOARD_COLORS[0].value}`;

/** Inline style for a "color:#hex" or "image:https://…" background. */
export function backgroundStyle(background: string): CSSProperties {
  if (background.startsWith('image:')) {
    const url = background.slice('image:'.length);
    return {
      backgroundColor: '#334155',
      backgroundImage: `linear-gradient(rgb(0 0 0 / 0.35), rgb(0 0 0 / 0.35)), url("${encodeURI(url)}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  const color = background.startsWith('color:') ? background.slice('color:'.length) : '#2B4FCF';
  return { backgroundColor: /^#[0-9a-f]{6}$/i.test(color) ? color : '#2B4FCF' };
}
