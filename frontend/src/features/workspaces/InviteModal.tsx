import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Copy, Link2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  invitationLink,
  useAddMember,
  useCreateInviteLink,
  useInvitations,
  useRevokeInvitation,
} from '@/features/workspaces/api';
import { ApiError } from '@/shared/api/errors';
import type { Role, Workspace } from '@/shared/api/types';
import { assignableRoles, ROLE_LABEL } from '@/shared/lib/roles';
import { Button } from '@/shared/ui/Button';
import { IconButton } from '@/shared/ui/IconButton';
import { Input } from '@/shared/ui/Input';
import { Modal } from '@/shared/ui/Modal';
import { Select } from '@/shared/ui/Select';
import { toast } from '@/shared/ui/toast';

const schema = z.object({
  email: z.email('Enter a valid email'),
  role: z.enum(['owner', 'admin', 'member', 'viewer']),
});

type Values = z.infer<typeof schema>;

const dateFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy. Select the link and copy it manually.');
    }
  };
  return (
    <div className="flex items-end gap-2">
      <Input
        label={label}
        value={value}
        readOnly
        onFocus={(event) => event.currentTarget.select()}
        containerClassName="flex-1"
      />
      <Button
        variant="secondary"
        className="h-11"
        onClick={() => void copy()}
        leftIcon={
          copied ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Copy className="size-4" aria-hidden="true" />
          )
        }
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

interface InviteModalProps {
  workspace: Workspace;
  onClose: () => void;
}

/** Invite people by email or with a shareable link (admins and owners). */
export function InviteModal({ workspace, onClose }: InviteModalProps) {
  const roles = assignableRoles(workspace.my_role);
  const roleOptions = roles.map((role) => ({ value: role, label: ROLE_LABEL[role] }));
  const addMember = useAddMember(workspace.id);
  const createLink = useCreateInviteLink(workspace.id);
  const revoke = useRevokeInvitation(workspace.id);
  const invitations = useInvitations(workspace.id, true);
  const [linkRole, setLinkRole] = useState<Role>('member');
  const [link, setLink] = useState<string | null>(null);
  const [emailLink, setEmailLink] = useState<{ email: string; url: string } | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', role: 'member' },
  });

  const onInvite = handleSubmit(async (values) => {
    setEmailLink(null);
    try {
      const result = await addMember.mutateAsync(values);
      if (result.status === 'added') {
        toast.success(`${result.member?.user.name ?? values.email} joined ${workspace.name}`);
      } else if (result.invitation?.url) {
        // The invitation was emailed; the link is shown too, for other ways to send it
        setEmailLink({ email: values.email, url: invitationLink(result.invitation.url) });
      }
      reset({ email: '', role: values.role });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'already_member') {
        setError('email', { message: 'This person is already a member' });
      } else {
        setError('email', {
          message: error instanceof ApiError ? error.message : 'Something went wrong.',
        });
      }
    }
  });

  const onCreateLink = async () => {
    try {
      const invitation = await createLink.mutateAsync(linkRole);
      if (invitation.url) setLink(invitationLink(invitation.url));
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Could not create a link.');
    }
  };

  const pending = invitations.data ?? [];

  return (
    <Modal open onClose={onClose} title={`Invite to ${workspace.name}`} size="md">
      <div className="flex flex-col gap-6">
        <form onSubmit={onInvite} noValidate className="flex flex-col gap-3">
          <h3 className="font-semibold">By email</h3>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <Input
              label="Email"
              type="email"
              autoComplete="off"
              placeholder="name@example.com"
              error={errors.email?.message}
              containerClassName="flex-1"
              {...register('email')}
            />
            <Select
              label="Role"
              options={roleOptions}
              containerClassName="sm:w-36"
              {...register('role')}
            />
          </div>
          <Button type="submit" loading={isSubmitting} className="self-start">
            Invite
          </Button>
          {emailLink && (
            <div className="flex flex-col gap-2 rounded-lg bg-slate-100 p-3 dark:bg-ink-800">
              <p className="text-sm">
                {emailLink.email} doesn&apos;t have an account yet. We&apos;ve emailed them an
                invitation; you can also share this link. It applies when they sign up with this
                email.
              </p>
              <CopyField label="Invitation link" value={emailLink.url} />
            </div>
          )}
        </form>

        <section className="flex flex-col gap-3 border-t border-slate-200 pt-5 dark:border-ink-700">
          <h3 className="font-semibold">By link</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Anyone with the link can join in the chosen role. Links expire after 7 days.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Select
              label="Role for the link"
              options={roleOptions}
              value={linkRole}
              onChange={(event) => setLinkRole(event.target.value as Role)}
              containerClassName="sm:w-44"
            />
            <Button
              variant="secondary"
              className="h-11"
              loading={createLink.isPending}
              onClick={() => void onCreateLink()}
              leftIcon={<Link2 className="size-4" aria-hidden="true" />}
            >
              Create link
            </Button>
          </div>
          {link && <CopyField label="Shareable link" value={link} />}
        </section>

        {pending.length > 0 && (
          <section className="flex flex-col gap-2 border-t border-slate-200 pt-5 dark:border-ink-700">
            <h3 className="font-semibold">Pending invitations</h3>
            <ul className="flex flex-col divide-y divide-slate-200 dark:divide-ink-700">
              {pending.map((invitation) => (
                <li key={invitation.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {invitation.email ?? 'Shareable link'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {ROLE_LABEL[invitation.role]} · expires{' '}
                      {dateFormat.format(new Date(invitation.expires_at))}
                    </p>
                  </div>
                  <IconButton
                    label={`Revoke invitation${invitation.email ? ` for ${invitation.email}` : ''}`}
                    icon={<Trash2 className="size-4" aria-hidden="true" />}
                    onClick={() =>
                      revoke.mutate(invitation.id, {
                        onSuccess: () => toast.success('Invitation revoked'),
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
