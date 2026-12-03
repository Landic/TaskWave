import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Rename board</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Rename board"
        description="Names are visible to all members."
        footer={<Button onClick={() => setOpen(false)}>Save</Button>}
      >
        <label htmlFor="board-name">Name</label>
        <input id="board-name" />
      </Modal>
    </>
  );
}

describe('Modal', () => {
  it('moves focus inside, traps Tab and restores focus on Esc', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Rename board' });

    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Rename board' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Names are visible to all members.');
    // The first field gets focus, not the close button
    expect(screen.getByLabelText('Name')).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');

    await user.tab();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });

  it('wraps Shift+Tab from the first element to the last', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Rename board' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Rename board' }));

    screen.getByRole('button', { name: 'Close' }).focus();
    await user.tab({ shift: true });

    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
  });

  it('closes on overlay click but not on clicks inside the panel', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Rename board' }));
    const dialog = screen.getByRole('dialog');

    await user.click(screen.getByLabelText('Name'));
    expect(dialog).toBeInTheDocument();

    const overlay = dialog.parentElement;
    if (!overlay) throw new Error('overlay not found');
    await user.click(overlay);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
