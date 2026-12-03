import { clsx } from 'clsx';

import { getAvatarColor, getInitials } from '@/shared/lib/avatar';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

export interface AvatarUser {
  id: string;
  name: string;
  avatar_url?: string | null;
}

interface AvatarProps {
  user: AvatarUser;
  size?: AvatarSize;
  className?: string;
  /** Decorative avatars (next to a visible name) are hidden from screen readers */
  decorative?: boolean;
}

const SIZES: Record<AvatarSize, string> = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-16 text-xl',
};

export function Avatar({ user, size = 'sm', className, decorative = false }: AvatarProps) {
  const a11y = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': user.name };
  const base = clsx(
    'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold select-none',
    SIZES[size],
    className,
  );

  if (user.avatar_url) {
    return (
      <span className={base} {...a11y}>
        <img src={user.avatar_url} alt="" className="size-full object-cover" />
      </span>
    );
  }
  return (
    <span className={clsx(base, getAvatarColor(user.id))} {...a11y}>
      {getInitials(user.name)}
    </span>
  );
}

interface AvatarGroupProps {
  users: AvatarUser[];
  /** How many avatars to show before "+N" */
  max?: number;
  size?: AvatarSize;
  className?: string;
}

export function AvatarGroup({ users, max = 4, size = 'sm', className }: AvatarGroupProps) {
  const visible = users.slice(0, max);
  const hidden = users.length - visible.length;
  return (
    <div className={clsx('flex items-center -space-x-2', className)}>
      {visible.map((user) => (
        <Avatar
          key={user.id}
          user={user}
          size={size}
          className="ring-2 ring-white dark:ring-ink-900"
        />
      ))}
      {hidden > 0 && (
        <span
          className={clsx(
            'inline-flex items-center justify-center rounded-full bg-slate-200 font-semibold text-slate-700 ring-2 ring-white dark:bg-ink-700 dark:text-slate-200 dark:ring-ink-900',
            SIZES[size],
          )}
          role="img"
          aria-label={`${hidden} more`}
        >
          +{hidden}
        </span>
      )}
    </div>
  );
}
