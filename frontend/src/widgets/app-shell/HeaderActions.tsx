import { useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  FolderPlus,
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
import { useResolvedTheme, useThemeStore, type ThemePreference } from '@/shared/lib/theme';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { DropdownMenu, type MenuEntry } from '@/shared/ui/DropdownMenu';
import { EmptyState } from '@/shared/ui/EmptyState';
import { IconButton } from '@/shared/ui/IconButton';
import { Popover } from '@/shared/ui/Popover';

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

export function NotificationsButton() {
  return (
    <Popover
      label="Notifications"
      // Phones: the panel spans the screen under the header instead of hanging off the bell
      className="w-88 max-sm:fixed max-sm:inset-x-3 max-sm:top-[4.5rem] max-sm:mt-0 max-sm:w-auto"
      trigger={({ ref, ...props }) => (
        <IconButton
          ref={ref}
          label="Notifications"
          icon={<Bell className="size-5" aria-hidden="true" />}
          {...props}
        />
      )}
    >
      <div className="border-b border-slate-200 px-4 py-3 dark:border-ink-700">
        <h2 className="font-semibold">Notifications</h2>
      </div>
      <EmptyState
        className="py-8"
        icon={<Bell className="size-5" aria-hidden="true" />}
        title="You're all caught up"
        description="Mentions, assignments and due dates will show up here."
      />
    </Popover>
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
