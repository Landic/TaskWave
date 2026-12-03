import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';

import { useCreateWorkspace } from '@/features/workspaces/api';
import { ApiError } from '@/shared/api/errors';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Modal } from '@/shared/ui/Modal';

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a workspace name').max(100, 'At most 100 characters'),
});

type Values = z.infer<typeof schema>;

export function CreateWorkspaceModal({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const createWorkspace = useCreateWorkspace();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: '' } });

  const onSubmit = handleSubmit(async ({ name }) => {
    setFormError(null);
    try {
      const workspace = await createWorkspace.mutateAsync(name);
      onClose();
      navigate(`/workspaces/${workspace.id}`);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Something went wrong.');
    }
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Create workspace"
      description="A workspace groups boards and the people who work on them."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="workspace-form" loading={isSubmitting}>
            Create workspace
          </Button>
        </>
      }
    >
      <form id="workspace-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {formError}
          </p>
        )}
        <Input
          label="Name"
          placeholder="e.g. Marketing team"
          error={errors.name?.message}
          {...register('name')}
        />
      </form>
    </Modal>
  );
}
