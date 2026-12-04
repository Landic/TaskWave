import { clsx } from 'clsx';
import { Check, Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import {
  useLabelMutations,
  useToggleLabel,
  useToggleMember,
  useUpdateCard,
} from '@/features/card/api';
import type { BoardDetail, Card, Label, LabelColor } from '@/shared/api/types';
import { Avatar } from '@/shared/ui/Avatar';
import { LabelChip } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { LABEL_SWATCH } from '@/shared/lib/labelColors';

const heading =
  'mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400';

// --- Assignees --------------------------------------------------------------------------------

interface PickerProps {
  card: Card;
  board: BoardDetail;
}

/** Board people (workspace and board members) with a search; a click toggles the assignee. */
export function MemberPicker({ card, board }: PickerProps) {
  const [query, setQuery] = useState('');
  const toggle = useToggleMember(card);
  const assigned = new Set(card.members.map((member) => member.id));
  const needle = query.trim().toLowerCase();
  const people = board.members.filter(
    ({ user }) =>
      !needle ||
      user.name.toLowerCase().includes(needle) ||
      user.email.toLowerCase().includes(needle),
  );

  return (
    <div className="flex w-72 flex-col p-3">
      <p className={heading}>Assignees</p>
      <Input
        aria-label="Search people"
        placeholder="Search people"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="h-9"
      />
      <ul className="mt-2 flex max-h-64 flex-col overflow-y-auto" aria-label="Board members">
        {people.map(({ user }) => {
          const on = assigned.has(user.id);
          return (
            <li key={user.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle.mutate({ user, on: !on })}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-ink-800"
              >
                <Avatar user={user} size="xs" decorative />
                <span className="min-w-0 flex-1 truncate">{user.name}</span>
                {on && <Check className="size-4 text-primary-600" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
        {people.length === 0 && (
          <li className="px-2 py-3 text-sm text-slate-500 dark:text-slate-400">Nobody found</li>
        )}
      </ul>
    </div>
  );
}

// --- Labels -----------------------------------------------------------------------------------

const LABEL_COLORS: LabelColor[] = [
  'blue',
  'green',
  'orange',
  'red',
  'violet',
  'pink',
  'teal',
  'slate',
];

const SWATCH = LABEL_SWATCH;

function ColorSwatches({
  value,
  onChange,
}: {
  value: LabelColor;
  onChange: (color: LabelColor) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-1.5">
      {LABEL_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color}
          onClick={() => onChange(color)}
          className={clsx(
            'inline-flex size-7 items-center justify-center rounded-md text-white',
            SWATCH[color],
            value === color &&
              'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-ink-900',
          )}
        >
          {value === color && <Check className="size-4" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

function LabelForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  onDelete,
  busy,
}: {
  initial?: Label;
  submitLabel: string;
  onSubmit: (input: { name: string; color: LabelColor }) => void;
  onCancel: () => void;
  onDelete?: () => void;
  busy: boolean;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [color, setColor] = useState<LabelColor>(initial?.color ?? 'blue');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit({ name: name.trim(), color });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <LabelChip color={color} name={name.trim() || 'Preview'} className="self-start" />
      <Input
        label="Name"
        value={name}
        maxLength={30}
        onChange={(event) => setName(event.target.value)}
        placeholder="Optional"
        className="h-9"
      />
      <ColorSwatches value={color} onChange={setColor} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={busy}>
          {submitLabel}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {onDelete && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto text-red-600"
            onClick={onDelete}
          >
            Delete
          </Button>
        )}
      </div>
    </form>
  );
}

/** Board labels: toggle on the card, create, rename, recolor, delete. */
export function LabelPicker({ card, board, canManage }: PickerProps & { canManage: boolean }) {
  const toggle = useToggleLabel(card);
  const labels = useLabelMutations(board.id);
  const [mode, setMode] = useState<
    { kind: 'list' } | { kind: 'create' } | { kind: 'edit'; label: Label }
  >({ kind: 'list' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const on = new Set(card.labels.map((label) => label.id));

  if (mode.kind === 'create') {
    return (
      <div className="w-72 p-3">
        <p className={heading}>New label</p>
        <LabelForm
          submitLabel="Create"
          busy={labels.create.isPending}
          onCancel={() => setMode({ kind: 'list' })}
          onSubmit={(input) =>
            labels.create.mutate(input, {
              onSuccess: (label) => {
                toggle.mutate({ label, on: true });
                setMode({ kind: 'list' });
              },
            })
          }
        />
      </div>
    );
  }

  if (mode.kind === 'edit') {
    const { label } = mode;
    return (
      <div className="w-72 p-3">
        <p className={heading}>Edit label</p>
        {confirmDelete ? (
          <div className="flex flex-col gap-3 text-sm">
            <p>Delete this label? It is removed from every card on the board.</p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="danger"
                loading={labels.remove.isPending}
                onClick={() =>
                  labels.remove.mutate(label.id, {
                    onSuccess: () => {
                      setConfirmDelete(false);
                      setMode({ kind: 'list' });
                    },
                  })
                }
              >
                Delete label
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <LabelForm
            initial={label}
            submitLabel="Save"
            busy={labels.update.isPending}
            onCancel={() => setMode({ kind: 'list' })}
            onDelete={() => setConfirmDelete(true)}
            onSubmit={(input) =>
              labels.update.mutate(
                { id: label.id, ...input },
                { onSuccess: () => setMode({ kind: 'list' }) },
              )
            }
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex w-72 flex-col p-3">
      <p className={heading}>Labels</p>
      <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto" aria-label="Board labels">
        {board.labels.map((label) => {
          const selected = on.has(label.id);
          return (
            <li key={label.id} className="flex items-center gap-1">
              <button
                type="button"
                aria-pressed={selected}
                aria-label={label.name || `${label.color} label`}
                onClick={() => toggle.mutate({ label, on: !selected })}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-ink-800"
              >
                <span
                  className={clsx(
                    'inline-flex size-4 shrink-0 items-center justify-center rounded border',
                    selected
                      ? 'border-primary-600 bg-primary-600 text-white'
                      : 'border-slate-300 dark:border-ink-600',
                  )}
                  aria-hidden="true"
                >
                  {selected && <Check className="size-3" />}
                </span>
                <LabelChip color={label.color} name={label.name || ' '} className="min-w-12" />
              </button>
              {canManage && (
                <button
                  type="button"
                  aria-label={`Edit label ${label.name || label.color}`}
                  onClick={() => setMode({ kind: 'edit', label })}
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-ink-800"
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {canManage && (
        <Button
          size="sm"
          variant="secondary"
          className="mt-3"
          onClick={() => setMode({ kind: 'create' })}
        >
          Create a label
        </Button>
      )}
    </div>
  );
}

// --- Cover ------------------------------------------------------------------------------------

const COVER_COLORS = [
  '#2B4FCF',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#EC4899',
  '#7C3AED',
  '#64748B',
];

/** A palette color or an image attachment of the card. */
export function CoverPicker({ card, close }: { card: Card; close: () => void }) {
  const update = useUpdateCard(card);
  const images = card.attachments.filter((attachment) => attachment.is_image);
  const hasCover = Boolean(card.cover_color || card.cover_attachment_id);
  return (
    <div className="flex w-72 flex-col gap-3 p-3">
      <p className={clsx(heading, 'mb-0')}>Cover</p>
      <div role="radiogroup" aria-label="Cover color" className="grid grid-cols-4 gap-2">
        {COVER_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={card.cover_color === color}
            aria-label={`Color ${color}`}
            onClick={() => update.mutate({ cover_color: color }, { onSuccess: close })}
            className={clsx(
              'h-9 rounded-md',
              card.cover_color === color &&
                'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-ink-900',
            )}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
      {images.length > 0 && (
        <div>
          <p className={heading}>Images</p>
          <div className="grid grid-cols-3 gap-2">
            {images.map((image) => (
              <button
                key={image.id}
                type="button"
                aria-pressed={card.cover_attachment_id === image.id}
                aria-label={`Use ${image.filename} as the cover`}
                onClick={() =>
                  update.mutate({ cover_attachment_id: image.id }, { onSuccess: close })
                }
                className={clsx(
                  'h-14 overflow-hidden rounded-md bg-slate-100 dark:bg-ink-800',
                  card.cover_attachment_id === image.id &&
                    'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-ink-900',
                )}
              >
                <img src={image.url} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
      {hasCover && (
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<Trash2 className="size-4" aria-hidden="true" />}
          onClick={() =>
            update.mutate(
              card.cover_attachment_id ? { cover_attachment_id: null } : { cover_color: null },
              { onSuccess: close },
            )
          }
        >
          Remove cover
        </Button>
      )}
    </div>
  );
}
