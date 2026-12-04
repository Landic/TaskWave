import { clsx } from 'clsx';
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';

import { activityText } from '@/features/card/activityText';
import { useCardActivity, useCommentMutations, useComments } from '@/features/card/api';
import { fromMarkup, mentionQuery, toMarkup, type Mention } from '@/features/card/mentions';
import type { BoardPerson, Card, Comment, UserPublic } from '@/shared/api/types';
import { timeAgo } from '@/shared/lib/format';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Markdown } from '@/shared/ui/Markdown';
import { Spinner } from '@/shared/ui/Spinner';

const MAX_LENGTH = 5000;

// --- Editor with @mentions --------------------------------------------------------------------

interface MentionEditorProps {
  people: BoardPerson[];
  initial?: string;
  label: string;
  placeholder?: string;
  submitLabel: string;
  busy: boolean;
  /** May return a promise; the editor clears once it resolves */
  onSubmit: (text: string) => unknown;
  onCancel?: () => void;
  focusOnMount?: boolean;
}

/** A textarea where "@" suggests board people; picked names are saved as mentions. */
export function MentionEditor({
  people,
  initial = '',
  label,
  placeholder,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
  focusOnMount = false,
}: MentionEditorProps) {
  const parsed = useMemo(() => fromMarkup(initial), [initial]);
  const [text, setText] = useState(parsed.text);
  const [mentions, setMentions] = useState<Mention[]>(parsed.mentions);
  const [query, setQuery] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const listId = useId();

  const suggestions = useMemo(() => {
    if (!query) return [];
    const needle = query.query.toLowerCase();
    return people
      .map((person) => person.user)
      .filter((user) => user.name.toLowerCase().includes(needle))
      .slice(0, 6);
  }, [people, query]);
  const open = suggestions.length > 0;
  const activeIndex = Math.min(active, Math.max(0, suggestions.length - 1));

  const updateQuery = (value: string, caret: number) => {
    setQuery(mentionQuery(value, caret));
    setActive(0);
  };

  const pick = (user: UserPublic) => {
    if (!query) return;
    const caret = textareaRef.current?.selectionStart ?? text.length;
    const insert = `@${user.name} `;
    const next = text.slice(0, query.start) + insert + text.slice(caret);
    setText(next);
    setMentions((current) => [
      ...current.filter((m) => m.id !== user.id),
      { id: user.id, name: user.name },
    ]);
    setQuery(null);
    const position = query.start + insert.length;
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(position, position);
    });
  };

  const submit = async () => {
    const value = text.trim();
    if (!value || busy) return;
    await onSubmit(toMarkup(value, mentions));
    if (!initial) {
      setText('');
      setMentions([]);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((activeIndex + step + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const user = suggestions[activeIndex];
        if (user) {
          event.preventDefault();
          pick(user);
          return;
        }
      }
      if (event.key === 'Escape') {
        event.stopPropagation();
        setQuery(null);
        return;
      }
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    }
    if (event.key === 'Escape' && onCancel) {
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <textarea
          ref={textareaRef}
          // Opened on purpose (Edit), so focus moves into the field
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus={focusOnMount}
          aria-label={label}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open ? `${listId}-${activeIndex}` : undefined}
          value={text}
          maxLength={MAX_LENGTH}
          rows={2}
          placeholder={placeholder}
          onChange={(event) => {
            setText(event.target.value);
            updateQuery(event.target.value, event.target.selectionStart);
          }}
          onClick={(event) => updateQuery(text, event.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          onBlur={() => window.setTimeout(() => setQuery(null), 150)}
          className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-ink-600 dark:bg-ink-800"
        />
        {open && (
          <ul
            id={listId}
            role="listbox"
            aria-label="People to mention"
            className="absolute top-full left-0 z-30 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-ink-700 dark:bg-ink-900"
          >
            {suggestions.map((user, index) => (
              // Mouse users pick with a click; keyboard users use arrows and Enter
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={user.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                onClick={() => pick(user)}
                onMouseDown={(event) => event.preventDefault()}
                className={clsx(
                  'flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm',
                  index === activeIndex && 'bg-primary-50 dark:bg-ink-700',
                )}
              >
                <Avatar user={user} size="xs" decorative />
                {user.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      {(text.trim() || onCancel) && (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => void submit()} loading={busy} disabled={!text.trim()}>
            {submitLabel}
          </Button>
          {onCancel && (
            <Button size="sm" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// --- Comment list -----------------------------------------------------------------------------

interface CommentItemProps {
  card: Card;
  comment: Comment;
  people: BoardPerson[];
  userId?: string;
  canModerate: boolean;
  canComment: boolean;
}

function CommentItem({ card, comment, people, userId, canModerate, canComment }: CommentItemProps) {
  const { update, remove } = useCommentMutations(card);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const own = Boolean(userId) && comment.author?.id === userId;
  const author = comment.author ?? { id: 'deleted', name: 'Deleted user', avatar_url: null };

  return (
    <li className="flex gap-3">
      <Avatar user={author} size="sm" decorative />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <span className="font-semibold">{author.name}</span>
          <span className="text-slate-500 dark:text-slate-400">
            {' · '}
            <time
              dateTime={comment.created_at}
              title={new Date(comment.created_at).toLocaleString()}
            >
              {timeAgo(comment.created_at)}
            </time>
            {comment.edited_at && (
              <span title={new Date(comment.edited_at).toLocaleString()}> · edited</span>
            )}
          </span>
        </p>
        {editing ? (
          <div className="mt-1">
            <MentionEditor
              people={people}
              initial={comment.text}
              label="Edit comment"
              submitLabel="Save"
              busy={update.isPending}
              focusOnMount
              onCancel={() => setEditing(false)}
              onSubmit={(text) =>
                update.mutateAsync({ id: comment.id, text }).then(() => setEditing(false))
              }
            />
          </div>
        ) : (
          <div className="mt-1 inline-block max-w-full rounded-xl bg-slate-100 px-3 py-2 dark:bg-ink-800">
            <Markdown>{comment.text}</Markdown>
          </div>
        )}
        {!editing && canComment && (own || canModerate) && (
          <div className="mt-1 flex gap-3 text-xs">
            {own && (
              <button
                type="button"
                className="text-slate-600 hover:underline dark:text-slate-400"
                onClick={() => setEditing(true)}
              >
                Edit
              </button>
            )}
            <button
              type="button"
              className="text-slate-600 hover:underline dark:text-slate-400"
              onClick={() => setConfirm(true)}
            >
              Delete
            </button>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        title="Delete the comment?"
        description="The comment will be deleted for everyone."
        confirmLabel="Delete"
        loading={remove.isPending}
        onClose={() => setConfirm(false)}
        onConfirm={() => remove.mutate(comment.id, { onSettled: () => setConfirm(false) })}
      />
    </li>
  );
}

interface CommentsProps {
  card: Card;
  people: BoardPerson[];
  user?: UserPublic;
  canComment: boolean;
  canModerate: boolean;
}

export function Comments({ card, people, user, canComment, canModerate }: CommentsProps) {
  const comments = useComments(card.id);
  const { create } = useCommentMutations(card);
  const items = comments.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="flex flex-col gap-5">
      {canComment && user && (
        <div className="flex gap-3">
          <Avatar user={user} size="sm" decorative />
          <div className="min-w-0 flex-1">
            <MentionEditor
              people={people}
              label="Write a comment"
              placeholder="Write a comment… @ to mention someone"
              submitLabel="Comment"
              busy={create.isPending}
              onSubmit={(text) => create.mutateAsync(text)}
            />
          </div>
        </div>
      )}
      {comments.isPending ? (
        <Spinner />
      ) : comments.isError ? (
        <p className="text-sm text-red-600">Could not load the comments.</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">No comments yet</p>
      ) : (
        <ul className="flex flex-col gap-4" aria-label="Comments">
          {items.map((comment) => (
            <CommentItem
              key={comment.id}
              card={card}
              comment={comment}
              people={people}
              userId={user?.id}
              canModerate={canModerate}
              canComment={canComment}
            />
          ))}
        </ul>
      )}
      {comments.hasNextPage && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          loading={comments.isFetchingNextPage}
          onClick={() => void comments.fetchNextPage()}
        >
          Show older comments
        </Button>
      )}
    </div>
  );
}

// --- History ----------------------------------------------------------------------------------

export function Activity({ cardId }: { cardId: string }) {
  const activity = useCardActivity(cardId, true);
  const items = activity.data?.pages.flatMap((page) => page.items) ?? [];
  if (activity.isPending) return <Spinner />;
  if (activity.isError) return <p className="text-sm text-red-600">Could not load the history.</p>;
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3" aria-label="History">
        {items.map((item) => {
          const actor = item.user ?? { id: 'system', name: 'Someone', avatar_url: null };
          return (
            <li key={item.id} className="flex gap-3 text-sm">
              <Avatar user={actor} size="xs" decorative className="mt-0.5" />
              <p className="min-w-0 flex-1">
                <span className="font-semibold">{actor.name}</span> {activityText(item)}
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  <time
                    dateTime={item.created_at}
                    title={new Date(item.created_at).toLocaleString()}
                  >
                    {timeAgo(item.created_at)}
                  </time>
                </span>
              </p>
            </li>
          );
        })}
      </ul>
      {items.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">No history yet</p>
      )}
      {activity.hasNextPage && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          loading={activity.isFetchingNextPage}
          onClick={() => void activity.fetchNextPage()}
        >
          Show more
        </Button>
      )}
    </div>
  );
}
