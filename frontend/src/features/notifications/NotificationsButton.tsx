import { clsx } from 'clsx';
import { Bell, CheckCheck, Clock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import {
  useMarkAllRead,
  useMarkRead,
  useNotifications,
  useUnreadCount,
} from '@/features/notifications/api';
import { describeNotification } from '@/features/notifications/notificationText';
import type { Notification } from '@/shared/api/types';
import { timeAgo } from '@/shared/lib/format';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { IconButton } from '@/shared/ui/IconButton';
import { Popover } from '@/shared/ui/Popover';
import { Spinner } from '@/shared/ui/Spinner';

function badgeText(count: number): string {
  return count > 9 ? '9+' : String(count);
}

function NotificationRow({ item, onOpen }: { item: Notification; onOpen: () => void }) {
  const view = describeNotification(item);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={clsx(
          'flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-100 focus-visible:bg-slate-100 dark:hover:bg-ink-800 dark:focus-visible:bg-ink-800',
          !item.is_read && 'bg-primary-50/70 dark:bg-primary-900/30',
        )}
      >
        {item.actor ? (
          <Avatar user={item.actor} size="sm" decorative />
        ) : (
          <span
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
            aria-hidden="true"
          >
            <Clock className="size-4" />
          </span>
        )}
        <span className="min-w-0 flex-1 text-sm">
          <span className="block">
            {view.actor && <span className="font-semibold">{view.actor} </span>}
            {view.text}
          </span>
          {view.context && (
            <span className="block truncate font-medium text-slate-700 dark:text-slate-200">
              {view.context}
            </span>
          )}
          {view.quote && (
            <span className="mt-1 line-clamp-2 block border-l-2 border-slate-300 pl-2 text-slate-600 dark:border-ink-600 dark:text-slate-400">
              {view.quote}
            </span>
          )}
          <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
            {timeAgo(item.created_at)}
          </span>
        </span>
        {!item.is_read && (
          <span
            className="mt-1.5 size-2 shrink-0 rounded-full bg-primary-600"
            aria-label="Unread"
          />
        )}
      </button>
    </li>
  );
}

function NotificationsPanel({ close, unread }: { close: () => void; unread: number }) {
  const notifications = useNotifications(true);
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const navigate = useNavigate();
  const items = notifications.data?.pages.flatMap((page) => page.items) ?? [];

  const open = (item: Notification) => {
    if (!item.is_read) markRead.mutate(item.id);
    const { link } = describeNotification(item);
    close();
    if (link) navigate(link);
  };

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-ink-700">
        <h2 className="font-semibold">Notifications</h2>
        <Button
          variant="ghost"
          size="sm"
          disabled={unread === 0}
          onClick={() => markAll.mutate()}
          leftIcon={<CheckCheck className="size-4" aria-hidden="true" />}
        >
          Mark all as read
        </Button>
      </div>
      {notifications.isPending ? (
        <div className="flex justify-center py-8">
          <Spinner label="Loading notifications" />
        </div>
      ) : notifications.isError ? (
        <p role="alert" className="px-4 py-8 text-center text-sm text-red-600 dark:text-red-400">
          Could not load notifications.
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          className="py-8"
          icon={<Bell className="size-5" aria-hidden="true" />}
          title="You're all caught up"
          description="Mentions, assignments and due dates will show up here."
        />
      ) : (
        <div className="max-h-[min(28rem,70vh)] overflow-y-auto">
          <ul className="divide-y divide-slate-100 dark:divide-ink-800">
            {items.map((item) => (
              <NotificationRow key={item.id} item={item} onOpen={() => open(item)} />
            ))}
          </ul>
          {notifications.hasNextPage && (
            <div className="p-2">
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                loading={notifications.isFetchingNextPage}
                onClick={() => void notifications.fetchNextPage()}
              >
                Show older
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function NotificationsButton() {
  const unread = useUnreadCount().data ?? 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
  return (
    <Popover
      label="Notifications"
      // Phones: the panel spans the screen under the header instead of hanging off the bell
      className="w-96 max-sm:fixed max-sm:inset-x-3 max-sm:top-[4.5rem] max-sm:mt-0 max-sm:w-auto"
      trigger={({ ref, ...props }) => (
        <IconButton
          ref={ref}
          label={label}
          icon={
            <>
              <Bell className="size-5" aria-hidden="true" />
              {unread > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] leading-none font-bold text-white ring-2 ring-white dark:ring-ink-900"
                >
                  {badgeText(unread)}
                </span>
              )}
            </>
          }
          {...props}
        />
      )}
    >
      {(close) => <NotificationsPanel close={close} unread={unread} />}
    </Popover>
  );
}
