import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { DropdownMenu } from '@/shared/ui/DropdownMenu';

function renderMenu(onRename = vi.fn(), onDelete = vi.fn()) {
  render(
    <DropdownMenu
      label="Board actions"
      trigger={({ ref, ...props }) => (
        <button ref={ref} type="button" {...props}>
          Actions
        </button>
      )}
      items={[
        { label: 'Rename', onSelect: onRename },
        { label: 'Archive', onSelect: vi.fn(), disabled: true },
        { kind: 'separator' },
        { label: 'Delete', onSelect: onDelete, danger: true },
      ]}
    />,
  );
  return { onRename, onDelete };
}

describe('DropdownMenu', () => {
  it('opens with the keyboard and skips disabled items', async () => {
    const user = userEvent.setup();
    const { onDelete } = renderMenu();
    const trigger = screen.getByRole('button', { name: 'Actions' });

    trigger.focus();
    await user.keyboard('{ArrowDown}');

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'Board actions' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus();
    await user.keyboard('{End}{Enter}');

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes on Esc and on outside click', async () => {
    const user = userEvent.setup();
    const { onRename } = renderMenu();
    const trigger = screen.getByRole('button', { name: 'Actions' });

    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(onRename).not.toHaveBeenCalled();
  });
});
