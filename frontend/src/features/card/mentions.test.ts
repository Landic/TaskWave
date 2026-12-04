import { describe, expect, it } from 'vitest';

import { fromMarkup, mentionQuery, toMarkup } from '@/features/card/mentions';

const ann = { id: '6f1c1a52-1f0e-4f8a-9d55-0d6f0b8c1a01', name: 'Ann' };
const annLee = { id: '6f1c1a52-1f0e-4f8a-9d55-0d6f0b8c1a02', name: 'Ann Lee' };

describe('mentions', () => {
  it('turns markup into editor text and back', () => {
    const stored = `Hi @[Ann Lee](user:${annLee.id}), see this`;
    const { text, mentions } = fromMarkup(stored);
    expect(text).toBe('Hi @Ann Lee, see this');
    expect(mentions).toEqual([annLee]);
    expect(toMarkup(text, mentions)).toBe(stored);
  });

  it('prefers the longer name and keeps unknown @words', () => {
    expect(toMarkup('@Ann Lee and @Ann and @Bob', [ann, annLee])).toBe(
      `@[Ann Lee](user:${annLee.id}) and @[Ann](user:${ann.id}) and @Bob`,
    );
  });

  it('does not match a name inside a longer word', () => {
    expect(toMarkup('@Annabel', [ann])).toBe('@Annabel');
  });

  it('escapes names with regex characters', () => {
    const odd = { id: ann.id, name: 'A.(b)' };
    expect(toMarkup('@A.(b) @Ax(b)', [odd])).toBe(`@[A.(b)](user:${ann.id}) @Ax(b)`);
  });

  it('finds the query before the caret', () => {
    expect(mentionQuery('Hello @an', 9)).toEqual({ start: 6, query: 'an' });
    expect(mentionQuery('@', 1)).toEqual({ start: 0, query: '' });
    expect(mentionQuery('mail@example', 12)).toBeNull();
    expect(mentionQuery('Hello @an there', 15)).toBeNull();
  });
});
