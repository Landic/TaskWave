import { clsx } from 'clsx';
import {
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  CalendarClock,
  CheckSquare,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useCard, useCreateChecklist, useDeleteCard, useUpdateCard } from '@/features/card/api';
import { Attachments, type AttachmentsHandle } from '@/features/card/Attachments';
import { CoverPicker, LabelPicker, MemberPicker } from '@/features/card/CardPickers';
import { Checklists } from '@/features/card/Checklists';
import { Activity, Comments } from '@/features/card/Comments';
import { Description } from '@/features/card/Description';
import { MoveCardDialog } from '@/features/card/MoveCardDialog';
import { PRIORITIES } from '@/features/board/filters';
import { isApiError } from '@/shared/api/errors';
import type { BoardDetail, Card, Priority, UserPublic } from '@/shared/api/types';
import { dateTime, toLocalInput } from '@/shared/lib/format';
import { useDialogBehavior } from '@/shared/lib/focus';
import { Avatar } from '@/shared/ui/Avatar';
import { LabelChip } from '@/shared/ui/Badge';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { InlineEdit } from '@/shared/ui/InlineEdit';
import { Popover, type PopoverTriggerProps } from '@/shared/ui/Popover';
import { Skeleton } from '@/shared/ui/Skeleton';

const PRIORITY_CLASS: Record<Priority, string> = {
  critical: 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300',
  high: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300',
  medium: 'bg-primary-100 text-primary-800 dark:bg-primary-900/60 dark:text-primary-200',
  low: 'bg-slate-200 text-slate-700 dark:bg-ink-700 dark:text-slate-300',
};

const fieldLabel =
  'mb-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400';
const sideButton =
  'flex h-10 w-full items-center gap-2.5 rounded-lg bg-slate-100 px-3 text-left text-sm font-medium text-slate-800 transition-colors hover:bg-slate-200 aria-expanded:bg-slate-200 disabled:opacity-50 dark:bg-ink-800 dark:text-slate-100 dark:hover:bg-ink-700';
const chipButton =
  'inline-flex h-9 items-center rounded-lg bg-slate-100 px-3 text-sm font-medium hover:bg-slate-200 dark:bg-ink-800 dark:hover:bg-ink-700';

export interface CardModalProps {
  cardId: string;
  board: BoardDetail;
  canEdit: boolean;
  /** Comment, edit own comments */
  canComment: boolean;
  /** Admins and owners: delete other people's comments and files */
  canModerate: boolean;
  user?: UserPublic;
  onClose: () => void;
}

/** The card window over the board (mockup page 4). */
export function CardModal(props: CardModalProps) {
  return createPortal(<CardDialog {...props} />, document.body);
}

function CardDialog({ cardId, board, onClose, ...rest }: CardModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const card = useCard(cardId);
  const dialogKeyDown = useDialogBehavior(panelRef, { open: true, onClose });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      const target = event.target as HTMLElement;
      // Esc first closes an open picker or leaves a text field
      const openPopup = panelRef.current?.querySelector('[aria-haspopup][aria-expanded="true"]');
      if (openPopup) return;
      if (target.matches('input:not([type="checkbox"]), textarea, select')) {
        target.blur();
        event.stopPropagation();
        return;
      }
    }
    dialogKeyDown(event);
  };

  const cover = card.data && (card.data.cover_url || card.data.cover_color);

  return (
    <div
      className="fixed inset-0 z-50 flex animate-fade-in items-start justify-center overflow-y-auto bg-slate-950/60 p-0 sm:p-6 md:py-10"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {/* Keyboard handling on the dialog itself is the WAI-ARIA dialog pattern (Esc, Tab trap) */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="relative min-h-dvh w-full max-w-5xl overflow-hidden bg-white shadow-2xl outline-none sm:min-h-0 sm:rounded-2xl dark:bg-ink-900"
      >
        {cover ? (
          <div
            aria-hidden="true"
            className="h-28 bg-cover bg-center sm:h-32"
            style={
              card.data?.cover_url
                ? { backgroundImage: `url("${card.data.cover_url}")` }
                : { backgroundColor: card.data?.cover_color ?? undefined }
            }
          />
        ) : null}
        <button
          type="button"
          data-dialog-close="true"
          aria-label="Close"
          onClick={onClose}
          className="absolute top-3 right-3 z-10 inline-flex size-10 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-sm hover:bg-white dark:bg-ink-800/90 dark:text-slate-200"
        >
          <X className="size-5" aria-hidden="true" />
        </button>

        {card.isPending ? (
          <div className="flex flex-col gap-4 p-6 sm:p-8" aria-busy="true">
            <h2 id={titleId} className="sr-only">
              Loading card
            </h2>
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : card.isError ? (
          <div className="p-8">
            <h2 id={titleId} className="text-lg font-semibold">
              {isApiError(card.error) && card.error.status === 404
                ? 'This card does not exist or you have no access to it'
                : 'Could not load the card'}
            </h2>
          </div>
        ) : (
          <CardContent
            card={card.data}
            board={board}
            titleId={titleId}
            onClose={onClose}
            {...rest}
          />
        )}
      </div>
    </div>
  );
}

interface CardContentProps extends Omit<CardModalProps, 'cardId'> {
  card: Card;
  titleId: string;
}

function CardContent({
  card,
  board,
  titleId,
  canEdit,
  canComment,
  canModerate,
  user,
  onClose,
}: CardContentProps) {
  const update = useUpdateCard(card);
  const createChecklist = useCreateChecklist(card);
  const deleteCard = useDeleteCard(card);
  const attachmentsRef = useRef<AttachmentsHandle>(null);
  const dueRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'comments' | 'activity'>('comments');
  const [moving, setMoving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const list = board.lists.find((item) => item.id === card.list_id);
  const editable = canEdit && !card.is_archived;

  useEffect(() => {
    const previous = document.title;
    document.title = `${card.title} · ${board.title} · TaskWave`;
    return () => {
      document.title = previous;
    };
  }, [card.title, board.title]);

  const picker = (
    label: string,
    content: (close: () => void) => ReactNode,
    trigger: (props: PopoverTriggerProps) => ReactNode,
    align: 'start' | 'end' = 'start',
  ) => (
    <Popover label={label} align={align} trigger={trigger}>
      {content}
    </Popover>
  );

  return (
    <div className="grid gap-8 p-5 pt-6 sm:p-8 md:grid-cols-[minmax(0,1fr)_13rem]">
      <div className="flex min-w-0 flex-col gap-7">
        <header className="flex flex-col gap-1 pr-10">
          <h2 id={titleId} className="text-2xl font-bold break-words">
            {editable ? (
              <InlineEdit
                value={card.title}
                label="Card title"
                maxLength={300}
                onSave={(title) => update.mutate({ title })}
                wrap
                inputClassName="w-full"
              />
            ) : (
              card.title
            )}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            in list{' '}
            {editable ? (
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => setMoving(true)}
              >
                {list?.title ?? 'Unknown'}
              </button>
            ) : (
              <span className="font-medium">{list?.title ?? 'Unknown'}</span>
            )}{' '}
            · board «{board.title}»
          </p>
          {card.is_archived && (
            <p
              role="status"
              className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900"
            >
              This card is archived.
            </p>
          )}
        </header>

        <div className="flex flex-wrap gap-x-8 gap-y-4">
          <div>
            <p className={fieldLabel}>Assignees</p>
            <div className="flex items-center gap-1">
              {card.members.map((member) => (
                <Avatar key={member.id} user={member} size="sm" />
              ))}
              {editable &&
                picker(
                  'Assignees',
                  () => <MemberPicker card={card} board={board} />,
                  (props) => (
                    <button
                      type="button"
                      aria-label="Change assignees"
                      className="inline-flex size-8 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-ink-800 dark:text-slate-200"
                      {...props}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                    </button>
                  ),
                )}
              {!editable && card.members.length === 0 && (
                <span className="text-sm text-slate-500">—</span>
              )}
            </div>
          </div>

          <div>
            <p className={fieldLabel}>Labels</p>
            <div className="flex flex-wrap items-center gap-1">
              {card.labels.map((label) => (
                <LabelChip
                  key={label.id}
                  color={label.color}
                  name={label.name || '   '}
                  className="h-8 px-3 text-sm"
                />
              ))}
              {editable &&
                picker(
                  'Labels',
                  () => <LabelPicker card={card} board={board} canManage={editable} />,
                  (props) => (
                    <button
                      type="button"
                      aria-label="Change labels"
                      className="inline-flex size-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-ink-800 dark:text-slate-200"
                      {...props}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                    </button>
                  ),
                )}
              {!editable && card.labels.length === 0 && (
                <span className="text-sm text-slate-500">—</span>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="card-due" className={clsx(fieldLabel, 'block')}>
              Due date
            </label>
            {editable ? (
              <div className="flex items-center gap-1">
                <input
                  ref={dueRef}
                  id="card-due"
                  type="datetime-local"
                  value={card.due_date ? toLocalInput(card.due_date) : ''}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (!value) return;
                    update.mutate({ due_date: new Date(value).toISOString() });
                  }}
                  className={clsx(chipButton, 'w-auto')}
                />
                {card.due_date && (
                  <button
                    type="button"
                    aria-label="Remove the due date"
                    onClick={() => update.mutate({ due_date: null })}
                    className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-ink-800"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            ) : (
              <p id="card-due" className="text-sm">
                {card.due_date ? dateTime(card.due_date) : '—'}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="card-priority" className={clsx(fieldLabel, 'block')}>
              Priority
            </label>
            {editable ? (
              <select
                id="card-priority"
                value={card.priority ?? ''}
                onChange={(event) =>
                  update.mutate({ priority: (event.target.value || null) as Priority | null })
                }
                className={clsx(
                  chipButton,
                  'appearance-none pr-3 font-semibold',
                  card.priority && PRIORITY_CLASS[card.priority],
                )}
              >
                <option value="">None</option>
                {PRIORITIES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <p id="card-priority" className="text-sm">
                {PRIORITIES.find((option) => option.value === card.priority)?.label ?? '—'}
              </p>
            )}
          </div>
        </div>

        <Description card={card} canEdit={editable} />
        <Checklists card={card} canEdit={editable} />
        <Attachments
          ref={attachmentsRef}
          card={card}
          canEdit={editable}
          canModerate={canModerate}
          userId={user?.id}
        />

        <section aria-label="Comments and history" className="flex flex-col gap-4">
          <div
            role="tablist"
            aria-label="Comments and history"
            className="flex gap-1 border-b border-slate-200 dark:border-ink-700"
          >
            {(
              [
                ['comments', `Comments (${card.comments_count})`],
                ['activity', 'Activity'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                id={`card-tab-${value}`}
                aria-selected={tab === value}
                aria-controls={`card-panel-${value}`}
                onClick={() => setTab(value)}
                className={clsx(
                  '-mb-px border-b-2 px-3 pb-2 text-sm font-semibold',
                  tab === value
                    ? 'border-primary-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div id={`card-panel-${tab}`} role="tabpanel" aria-labelledby={`card-tab-${tab}`}>
            {tab === 'comments' ? (
              <Comments
                card={card}
                people={board.members}
                user={user}
                canComment={canComment && !card.is_archived}
                canModerate={canModerate}
              />
            ) : (
              <Activity cardId={card.id} />
            )}
          </div>
        </section>
      </div>

      {canEdit && (
        <aside className="flex flex-col gap-6" aria-label="Card actions">
          {!card.is_archived && (
            <div className="flex flex-col gap-2">
              <p className={fieldLabel}>Add</p>
              {picker(
                'Assignees',
                () => (
                  <MemberPicker card={card} board={board} />
                ),
                (props) => (
                  <button type="button" className={sideButton} {...props}>
                    <Users className="size-4" aria-hidden="true" /> Members
                  </button>
                ),
                'end',
              )}
              {picker(
                'Labels',
                () => (
                  <LabelPicker card={card} board={board} canManage />
                ),
                (props) => (
                  <button type="button" className={sideButton} {...props}>
                    <Tag className="size-4" aria-hidden="true" /> Labels
                  </button>
                ),
                'end',
              )}
              <button
                type="button"
                className={sideButton}
                disabled={createChecklist.isPending}
                onClick={() => createChecklist.mutate('Checklist')}
              >
                <CheckSquare className="size-4" aria-hidden="true" /> Checklist
              </button>
              <button type="button" className={sideButton} onClick={() => dueRef.current?.focus()}>
                <CalendarClock className="size-4" aria-hidden="true" /> Due date & priority
              </button>
              <button
                type="button"
                className={sideButton}
                onClick={() => attachmentsRef.current?.pick()}
              >
                <Paperclip className="size-4" aria-hidden="true" /> Attachment
              </button>
              {picker(
                'Cover',
                (close) => (
                  <CoverPicker card={card} close={close} />
                ),
                (props) => (
                  <button type="button" className={sideButton} {...props}>
                    <ImageIcon className="size-4" aria-hidden="true" /> Cover
                  </button>
                ),
                'end',
              )}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <p className={fieldLabel}>Actions</p>
            {!card.is_archived && (
              <button type="button" className={sideButton} onClick={() => setMoving(true)}>
                <ArrowRightLeft className="size-4" aria-hidden="true" /> Move
              </button>
            )}
            <button
              type="button"
              className={sideButton}
              disabled={update.isPending}
              onClick={() =>
                update.mutate(
                  { is_archived: !card.is_archived },
                  { onSuccess: (updated) => updated.is_archived && onClose() },
                )
              }
            >
              {card.is_archived ? (
                <>
                  <ArchiveRestore className="size-4" aria-hidden="true" /> Restore
                </>
              ) : (
                <>
                  <Archive className="size-4" aria-hidden="true" /> Archive
                </>
              )}
            </button>
            <button
              type="button"
              className={clsx(
                sideButton,
                'bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-950/60 dark:text-red-300 dark:hover:bg-red-900/60',
              )}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="size-4" aria-hidden="true" /> Delete
            </button>
          </div>
        </aside>
      )}

      <MoveCardDialog open={moving} onClose={() => setMoving(false)} card={card} board={board} />
      <ConfirmDialog
        open={confirmDelete}
        title="Delete the card?"
        description={`"${card.title}" with its checklists, comments and attachments will be deleted. This cannot be undone.`}
        confirmLabel="Delete card"
        loading={deleteCard.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() =>
          deleteCard.mutate(undefined, {
            onSuccess: () => {
              setConfirmDelete(false);
              onClose();
            },
          })
        }
      />
    </div>
  );
}
