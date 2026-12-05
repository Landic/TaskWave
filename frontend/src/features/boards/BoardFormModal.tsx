import { zodResolver } from '@hookform/resolvers/zod';
import { clsx } from 'clsx';
import { Check, Globe, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';

import { useCreateBoard, useUpdateBoard } from '@/features/boards/api';
import { useWorkspaces } from '@/features/workspaces/api';
import { ApiError } from '@/shared/api/errors';
import type { Board } from '@/shared/api/types';
import { BOARD_COLORS, backgroundStyle, DEFAULT_BACKGROUND } from '@/shared/lib/boardBackground';
import { atLeast } from '@/shared/lib/roles';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Modal } from '@/shared/ui/Modal';
import { Select } from '@/shared/ui/Select';
import { Textarea } from '@/shared/ui/Textarea';
import { toast } from '@/shared/ui/toast';

const schema = z
  .object({
    workspaceId: z.string().min(1, 'Choose a workspace'),
    title: z.string().trim().min(1, 'Enter a board title').max(100, 'At most 100 characters'),
    description: z.string().trim().max(5000, 'At most 5000 characters'),
    color: z.string(),
    imageUrl: z.string().trim(),
    is_public: z.boolean(),
  })
  .refine((v) => v.imageUrl === '' || /^https?:\/\/\S+$/.test(v.imageUrl), {
    path: ['imageUrl'],
    message: 'Enter an http(s) image link or leave it empty',
  });

type Values = z.infer<typeof schema>;

function splitBackground(background: string) {
  return background.startsWith('image:')
    ? { color: BOARD_COLORS[0].value, imageUrl: background.slice(6) }
    : { color: background.replace('color:', '').toUpperCase(), imageUrl: '' };
}

interface BoardFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Edit this board; otherwise a new board is created */
  board?: Board;
  /** Preselected workspace for a new board */
  workspaceId?: string;
}

export function BoardFormModal({ open, onClose, board, workspaceId }: BoardFormModalProps) {
  if (!open) return null;
  return <BoardForm onClose={onClose} board={board} workspaceId={workspaceId} />;
}

function BoardForm({ onClose, board, workspaceId }: Omit<BoardFormModalProps, 'open'>) {
  const navigate = useNavigate();
  const workspaces = useWorkspaces();
  const createBoard = useCreateBoard();
  const updateBoard = useUpdateBoard();
  const [formError, setFormError] = useState<string | null>(null);
  const editable = (workspaces.data ?? []).filter((w) => atLeast(w.my_role, 'member'));

  const initialBackground = splitBackground(board?.background ?? DEFAULT_BACKGROUND);
  const {
    register,
    handleSubmit,
    control,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      workspaceId: board?.workspace_id ?? workspaceId ?? editable[0]?.id ?? '',
      title: board?.title ?? '',
      description: board?.description ?? '',
      color: initialBackground.color,
      imageUrl: initialBackground.imageUrl,
      is_public: board?.is_public ?? false,
    },
  });

  // Opened before the workspaces arrived: the select shows the first one, so the form takes it too
  const firstEditable = editable[0]?.id;
  useEffect(() => {
    if (!board && firstEditable && !getValues('workspaceId')) {
      setValue('workspaceId', firstEditable);
    }
  }, [board, firstEditable, getValues, setValue]);

  const color = useWatch({ control, name: 'color' });
  const imageUrl = useWatch({ control, name: 'imageUrl' });
  const title = useWatch({ control, name: 'title' });
  const preview = imageUrl ? `image:${imageUrl}` : `color:${color}`;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const body = {
      title: values.title,
      description: values.description,
      background: values.imageUrl ? `image:${values.imageUrl}` : `color:${values.color}`,
      is_public: values.is_public,
    };
    try {
      if (board) {
        await updateBoard.mutateAsync({ id: board.id, ...body });
        toast.success('Board updated');
        onClose();
      } else {
        const created = await createBoard.mutateAsync({ workspaceId: values.workspaceId, ...body });
        onClose();
        navigate(`/boards/${created.id}`);
      }
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Something went wrong.');
    }
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={board ? 'Board settings' : 'Create board'}
      closeOnOverlayClick={false}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="board-form"
            // A new board needs the workspace list first
            loading={isSubmitting || (!board && workspaces.isPending)}
          >
            {board ? 'Save' : 'Create board'}
          </Button>
        </>
      }
    >
      <form id="board-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div
          aria-hidden="true"
          style={backgroundStyle(preview)}
          className="flex h-20 items-end rounded-xl p-3 font-semibold text-white"
        >
          {title || 'Board title'}
        </div>
        {formError && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {formError}
          </p>
        )}
        <Input label="Title" error={errors.title?.message} {...register('title')} />
        {!board && (
          <Select
            label="Workspace"
            error={errors.workspaceId?.message}
            options={editable.map((w) => ({ value: w.id, label: w.name }))}
            {...register('workspaceId')}
          />
        )}
        <Textarea
          label="Description"
          rows={2}
          placeholder="What is this board for?"
          error={errors.description?.message}
          {...register('description')}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">Background</legend>
          <Controller
            control={control}
            name="color"
            render={({ field }) => (
              <div className="flex flex-wrap gap-2">
                {BOARD_COLORS.map((option) => {
                  const selected = !imageUrl && field.value === option.value;
                  return (
                    <label key={option.value} className="relative cursor-pointer">
                      <input
                        type="radio"
                        name={field.name}
                        value={option.value}
                        checked={field.value === option.value}
                        onChange={() => field.onChange(option.value)}
                        className="peer sr-only"
                      />
                      <span
                        style={{ backgroundColor: option.value }}
                        className={clsx(
                          'flex size-9 items-center justify-center rounded-lg text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-500',
                          selected &&
                            'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-ink-900',
                        )}
                      >
                        {selected && <Check className="size-4" aria-hidden="true" />}
                      </span>
                      <span className="sr-only">{option.name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          />
          <Input
            label="Or an image link"
            placeholder="https://…"
            inputMode="url"
            error={errors.imageUrl?.message}
            {...register('imageUrl')}
          />
        </fieldset>
        <Controller
          control={control}
          name="is_public"
          render={({ field }) => (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium">Visibility</legend>
              {[
                {
                  value: false,
                  icon: Lock,
                  label: 'Private',
                  hint: 'Only workspace and board members',
                },
                {
                  value: true,
                  icon: Globe,
                  label: 'Public',
                  hint: 'Anyone with the link can view, even without an account',
                },
              ].map((option) => (
                <label
                  key={option.label}
                  className={clsx(
                    'grid cursor-pointer grid-cols-[auto_1fr] gap-x-3 rounded-lg border p-3 has-focus-visible:outline-2 has-focus-visible:outline-primary-500',
                    field.value === option.value
                      ? 'border-primary-500 bg-primary-50 dark:bg-ink-800'
                      : 'border-slate-300 dark:border-ink-600',
                  )}
                >
                  <input
                    type="radio"
                    name={field.name}
                    checked={field.value === option.value}
                    onChange={() => field.onChange(option.value)}
                    className="sr-only"
                  />
                  <option.icon className="row-span-2 mt-0.5 size-4" aria-hidden="true" />
                  <span className="text-sm font-medium">{option.label}</span>
                  <span className="text-sm text-slate-500 dark:text-slate-400">{option.hint}</span>
                </label>
              ))}
            </fieldset>
          )}
        />
      </form>
    </Modal>
  );
}
