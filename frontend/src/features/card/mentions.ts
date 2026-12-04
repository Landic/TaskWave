/**
 * Comments store mentions as `@[Name](user:<id>)`. The editor shows a plain `@Name` and keeps
 * the picked people aside; the markup is rebuilt on save.
 */
export interface Mention {
  id: string;
  name: string;
}

const MARKUP = /@\[([^\]\n]{1,100})\]\(user:([0-9a-fA-F-]{36})\)/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Stored text → editor text and the mentions it contains. */
export function fromMarkup(text: string): { text: string; mentions: Mention[] } {
  const mentions = new Map<string, Mention>();
  const plain = text.replace(MARKUP, (_match, name: string, id: string) => {
    mentions.set(id, { id, name });
    return `@${name}`;
  });
  return { text: plain, mentions: [...mentions.values()] };
}

/** Editor text → stored text: every `@Name` of a picked person becomes a mention. */
export function toMarkup(text: string, mentions: Mention[]): string {
  // Longer names first, so "@Ann Lee" wins over "@Ann"
  const sorted = [...mentions].sort((a, b) => b.name.length - a.name.length);
  if (sorted.length === 0) return text;
  const pattern = new RegExp(
    `@(${sorted.map((mention) => escapeRegExp(mention.name)).join('|')})(?![\\p{L}\\p{N}_])`,
    'gu',
  );
  const byName = new Map(sorted.map((mention) => [mention.name, mention]));
  return text.replace(pattern, (match, name: string) => {
    const mention = byName.get(name);
    return mention ? `@[${mention.name}](user:${mention.id})` : match;
  });
}

/** The `@query` being typed right before the caret, if any. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([\p{L}\p{N}_.-]{0,30})$/u.exec(before);
  if (!match) return null;
  const query = match[2] ?? '';
  return { start: caret - query.length - 1, query };
}
