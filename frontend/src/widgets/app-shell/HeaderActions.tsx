import { useQueryClient } from '@tanstack/react-query';
import {
  FolderPlus,
  Keyboard,
  LayoutGrid,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Sun,
  UserRound,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

import { logout } from '@/features/auth/session';
import { useCurrentUser } from '@/features/auth/sessionStore';
import { useCreateDialogs } from '@/features/workspaces/createDialogStore';
import { useShortcutsDialog } from '@/widgets/app-shell/shortcutsStore';
import { useResolvedTheme, useThemeStore, type ThemePreference } from '@/shared/lib/theme';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { DropdownMenu, type MenuEntry } from '@/shared/ui/DropdownMenu';
import { IconButton } from '@/shared/ui/IconButton';

export function CreateMenu({ workspaceId }: { workspaceId?: string }) {
  const openBoard = useCreateDialogs((state) => state.openBoard);
  const openWorkspace = useCreateDialogs((state) => state.openWorkspace);
  const items: MenuEntry[] = [
    {
      label: 'Board',
      icon: <LayoutGrid className="size-4" />,
      onSelect: () => openBoard(workspaceId),
    },
    {
      label: 'Workspace',
      icon: <FolderPlus className="size-4" />,
      onSelect: openWorkspace,
    },
  ];
  return (
    <DropdownMenu
      label="Create"
      align="start"
      items={items}
      trigger={({ ref, ...props }) => (
        <Button
          ref={ref}
          size="sm"
          className="h-9 sm:px-3.5"
          leftIcon={<Plus className="size-4" aria-hidden="true" />}
          {...props}
        >
          <span className="sr-only sm:not-sr-only">Create</span>
        </Button>
      )}
    />
  );
}

export function ThemeToggle({ className }: { className?: string }) {
  const resolved = useResolvedTheme();
  const setPreference = useThemeStore((state) => state.setPreference);
  const next = resolved === 'dark' ? 'light' : 'dark';
  return (
    <IconButton
      className={className}
      label={`Switch to ${next} theme`}
      icon={
        resolved === 'dark' ? (
          <Sun className="size-5" aria-hidden="true" />
        ) : (
          <Moon className="size-5" aria-hidden="true" />
        )
      }
      onClick={() => setPreference(next)}
    />
  );
}

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: ReactNode }[] = [
  { value: 'light', label: 'Light', icon: <Sun className="size-4" /> },
  { value: 'dark', label: 'Dark', icon: <Moon className="size-4" /> },
  { value: 'system', label: 'System', icon: <Monitor className="size-4" /> },
];

export function UserMenu() {
  const user = useCurrentUser();
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const openShortcuts = useShortcutsDialog((state) => state.setOpen);

  const signOut = async () => {
    try {
      await logout();
    } finally {
      queryClient.clear();
      navigate('/login', { replace: true });
    }
  };

  const items: MenuEntry[] = [
    {
      label: 'Profile',
      icon: <UserRound className="size-4" />,
      onSelect: () => navigate('/settings/profile'),
    },
    { kind: 'separator' },
    { kind: 'heading', label: 'Theme' },
    ...THEME_OPTIONS.map((option): MenuEntry => ({
      kind: 'radio',
      label: option.label,
      icon: option.icon,
      checked: preference === option.value,
      onSelect: () => setPreference(option.value),
    })),
    { kind: 'separator' },
    {
      label: 'Keyboard shortcuts',
      icon: <Keyboard className="size-4" />,
      onSelect: () => openShortcuts(true),
    },
    { label: 'Sign out', icon: <LogOut className="size-4" />, onSelect: () => void signOut() },
  ];

  return (
    <DropdownMenu
      label="Account"
      items={items}
      header={
        <div className="flex items-center gap-3 border-b border-slate-200 px-3.5 pt-2 pb-3 dark:border-ink-700">
          <Avatar user={user} size="md" decorative />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">{user.email}</p>
          </div>
        </div>
      }
      trigger={({ ref, ...props }) => (
        <button
          ref={ref}
          type="button"
          aria-label="Account menu"
          className="rounded-full"
          {...props}
        >
          <Avatar user={user} size="sm" className="size-9" decorative />
        </button>
      )}
    />
  );
}
