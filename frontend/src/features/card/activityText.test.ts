import { describe, expect, it } from 'vitest';

import { activityText } from '@/features/card/activityText';

describe('activityText', () => {
  it('describes card events', () => {
    expect(activityText({ action: 'card.moved', payload: { from: 'To do', to: 'Done' } })).toBe(
      'moved this card from To do to Done',
    );
    expect(activityText({ action: 'card.label_added', payload: { label: '' } })).toBe(
      'added label without a name',
    );
    expect(
      activityText({
        action: 'card.updated',
        payload: { changes: { title: {}, due_date: {}, priority: {} } },
      }),
    ).toBe('changed the title, the due date and the priority');
    expect(activityText({ action: 'card.updated', payload: {} })).toBe('changed the card');
  });

  it('falls back for unknown actions', () => {
    expect(activityText({ action: 'something.new', payload: {} })).toBeTruthy();
  });
});
