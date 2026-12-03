import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';

import { useDeleteWorkspace, useRenameWorkspace } from '@/features/workspaces/api';
import { ApiError } from '@/shared/api/errors';
import { atLeast } from '@/shared/lib/roles';
import { Button } from '@/shared/ui/Button';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Input } from '@/shared/ui/Input';
import { toast } from '@/shared/ui/toast';
import { useWorkspaceContext } from '@/pages/workspace/workspaceContext';

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a workspace name').max(100, 'At most 100 characters'),
});

type Values = z.infer<typeof schema>;

export function WorkspaceSettingsPage() {
  const { workspace } = useWorkspaceContext();
  const navigate = useNavigate();
  const rename = useRenameWorkspace(workspace.id);
  const remove = useDeleteWorkspace(workspace.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canRename = atLeast(workspace.my_role, 'admin');
  const canDelete = !workspace.is_personal && workspace.my_role === 'owner';

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    values: { name: workspace.name },
  });

  useEffect(() => {
    document.title = `Settings · ${workspace.name} · TaskWave`;
  }, [workspace.name]);

  const onSubmit = handleSubmit(async ({ name }) => {
    try {
      await rename.mutateAsync(name);
      toast.success('Workspace renamed');
    } catch (error) {
      setError('name', {
        message: error instanceof ApiError ? error.message : 'Something went wrong.',
      });
    }
  });

  const onDelete = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        toast.success(`${workspace.name} was deleted`);
        navigate('/', { replace: true });
      },
    });

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-6 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-bold tracking-tight">Workspace settings</h1>

      <section
        aria-labelledby="general-heading"
        className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-ink-700 dark:bg-ink-900"
      >
        <h2 id="general-heading" className="font-semibold">
          General
        </h2>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <Input
            label="Workspace name"
            disabled={!canRename}
            hint={canRename ? undefined : 'Only admins and owners can rename the workspace.'}
            error={errors.name?.message}
            {...register('name')}
          />
          {canRename && (
            <Button type="submit" className="self-start" loading={isSubmitting} disabled={!isDirty}>
              Save
            </Button>
          )}
        </form>
      </section>

      {canDelete && (
        <section
          aria-labelledby="danger-heading"
          className="flex flex-col gap-3 rounded-xl border border-red-200 bg-white p-5 dark:border-red-900/60 dark:bg-ink-900"
        >
          <h2 id="danger-heading" className="font-semibold text-red-700 dark:text-red-400">
            Delete workspace
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            All boards, lists and cards of this workspace are deleted for good. This cannot be
            undone.
          </p>
          <Button variant="danger" className="self-start" onClick={() => setConfirmDelete(true)}>
            Delete workspace
          </Button>
        </section>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${workspace.name}?`}
        description="Every board in the workspace will be deleted with all its cards. This cannot be undone."
        confirmLabel="Delete workspace"
        loading={remove.isPending}
        onConfirm={onDelete}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
