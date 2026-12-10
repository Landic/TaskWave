import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { InlineEdit } from '@/shared/ui/InlineEdit';

describe('InlineEdit', () => {
  it('cuts a long value to one line by default', () => {
    render(<InlineEdit value="Drag and drop between lists" label="List title" onSave={vi.fn()} />);

    const button = screen.getByRole('button', { name: 'Drag and drop between lists' });
    expect(button).toHaveClass('truncate', 'max-w-full');
    expect(button).not.toHaveClass('whitespace-normal');
  });

  it('wraps a long value when asked, so it stays inside its box', () => {
    render(
      <InlineEdit value="Drag and drop between lists" label="Card title" onSave={vi.fn()} wrap />,
    );

    const button = screen.getByRole('button', { name: 'Drag and drop between lists' });
    expect(button).toHaveClass('whitespace-normal', 'break-words', 'max-w-full');
    expect(button).not.toHaveClass('truncate');
  });

  it('saves the trimmed text on Enter', async () => {
    const onSave = vi.fn();
    render(<InlineEdit value="Old" label="Card title" onSave={onSave} wrap />);

    await userEvent.click(screen.getByRole('button', { name: 'Old' }));
    const field = screen.getByRole('textbox', { name: 'Card title' });
    await userEvent.clear(field);
    await userEvent.type(field, '  New title  {Enter}');

    expect(onSave).toHaveBeenCalledWith('New title');
  });
});
