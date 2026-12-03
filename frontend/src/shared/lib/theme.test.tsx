import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { applyTheme, THEME_STORAGE_KEY, useApplyTheme, useThemeStore } from '@/shared/lib/theme';
import { getAvatarColor, getInitials } from '@/shared/lib/avatar';

function ThemeHarness() {
  useApplyTheme();
  const setPreference = useThemeStore((state) => state.setPreference);
  return (
    <button type="button" onClick={() => setPreference('dark')}>
      Dark
    </button>
  );
}

describe('theme', () => {
  it('toggles the dark class on <html>', () => {
    applyTheme('dark');
    expect(document.documentElement).toHaveClass('dark');
    applyTheme('light');
    expect(document.documentElement).not.toHaveClass('dark');
    // jsdom has no matchMedia: "system" falls back to light
    applyTheme('system');
    expect(document.documentElement).not.toHaveClass('dark');
  });

  it('applies and persists the chosen preference', async () => {
    const user = userEvent.setup();
    render(<ThemeHarness />);

    await user.click(screen.getByRole('button', { name: 'Dark' }));

    expect(document.documentElement).toHaveClass('dark');
    const saved = JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? '{}') as {
      state?: { preference?: string };
    };
    expect(saved.state?.preference).toBe('dark');
  });
});

describe('avatar helpers', () => {
  it.each([
    ['Anna Kovaleva', 'AK'],
    ['max', 'M'],
    ['  Ira  Sergeevna Petrova ', 'IP'],
    ['', '?'],
  ])('initials of %j are %s', (name, initials) => {
    expect(getInitials(name)).toBe(initials);
  });

  it('gives the same id the same color', () => {
    expect(getAvatarColor('user-1')).toBe(getAvatarColor('user-1'));
    expect(getAvatarColor('user-1')).toMatch(/^bg-/);
  });
});
