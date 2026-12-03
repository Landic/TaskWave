import { LogOut, UserMinus, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useCurrentUser } from '@/features/auth/sessionStore';
import { useChangeMemberRole, useMembers, useRemoveMember } from '@/features/workspaces/api';
import { InviteModal } from '@/features/workspaces/InviteModal';
import type { Role, WorkspaceMember } from '@/shared/api/types';
import {
  ALL_ROLES,
  atLeast,
  canAssignRole,
  ROLE_DESCRIPTION,
  ROLE_LABEL,
} from '@/shared/lib/roles';
import { Avatar } from '@/shared/ui/Avatar';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { ErrorState } from '@/shared/ui/EmptyState';
import { IconButton } from '@/shared/ui/IconButton';
import { Select } from '@/shared/ui/Select';
import { Skeleton } from '@/shared/ui/Skeleton';
import { toast } from '@/shared/ui/toast';
import { useWorkspaceContext } from '@/pages/workspace/workspaceContext';

export function MembersPage() {
  const { workspace } = useWorkspaceContext();
  const me = useCurrentUser();
  const navigate = useNavigate();
  const members = useMembers(workspace.id);
  const changeRole = useChangeMemberRole(workspace.id);
  const removeMember = useRemoveMember(workspace.id);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [toRemove, setToRemove] = useState<WorkspaceMember | null>(null);
  const canInvite = !workspace.is_personal && atLeast(workspace.my_role, 'admin');
  const leaving = toRemove?.user.id === me.id;

  useEffect(() => {
    document.title = `Members · ${workspace.name} · TaskWave`;
  }, [workspace.name]);

  const onRoleChange = (member: WorkspaceMember, role: Role) =>
    changeRole.mutate(
      { userId: member.user.id, role },
      { onSuccess: () => toast.success(`${member.user.name} is now ${ROLE_LABEL[role]}`) },
    );

  const confirmRemove = () => {
    if (!toRemove) return;
    removeMember.mutate(toRemove.user.id, {
      onSuccess: () => {
        setToRemove(null);
        if (leaving) {
          toast.success(`You left ${workspace.name}`);
          navigate('/', { replace: true });
        } else {
          toast.success(`${toRemove.user.name} was removed`);
        }
      },
    });
  };

  let list;
  if (members.isPending) {
    list = (
      <div className="flex flex-col gap-3 p-4">
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    );
  } else if (members.isError) {
    list = <ErrorState onRetry={() => void members.refetch()} />;
  } else {
    list = (
      <ul className="divide-y divide-slate-200 dark:divide-ink-700">
        {members.data.map((member, _index, all) => {
          const isMe = member.user.id === me.id;
          const roleOptions = ALL_ROLES.filter(
            (role) => role === member.role || canAssignRole(workspace.my_role, member.role, role),
          ).map((role) => ({ value: role, label: ROLE_LABEL[role] }));
          const editable = !isMe && roleOptions.length > 1;
          // The last owner can't leave or be removed (the server answers 409 last_owner)
          const lastOwner =
            member.role === 'owner' && all.filter((m) => m.role === 'owner').length === 1;
          const removable =
            !workspace.is_personal &&
            !lastOwner &&
            (isMe || canAssignRole(workspace.my_role, member.role, member.role));
          return (
            <li key={member.user.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Avatar user={member.user} size="md" decorative />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {member.user.name}
                  {isMe && <span className="text-slate-500 dark:text-slate-400"> (you)</span>}
                </p>
                <p className="truncate text-sm text-slate-500 dark:text-slate-400">
                  {member.user.email}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {editable ? (
                  <Select
                    aria-label={`Role of ${member.user.name}`}
                    options={roleOptions}
                    value={member.role}
                    disabled={changeRole.isPending}
                    onChange={(event) => onRoleChange(member, event.target.value as Role)}
                    className="h-9 w-32 py-1"
                  />
                ) : (
                  <Badge tone={member.role === 'owner' ? 'primary' : 'neutral'}>
                    {ROLE_LABEL[member.role]}
                  </Badge>
                )}
                {removable && (
                  <IconButton
                    label={isMe ? 'Leave workspace' : `Remove ${member.user.name}`}
                    icon={
                      isMe ? (
                        <LogOut className="size-4" aria-hidden="true" />
                      ) : (
                        <UserMinus className="size-4" aria-hidden="true" />
                      )
                    }
                    onClick={() => setToRemove(member)}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Members</h1>
          <p className="text-slate-600 dark:text-slate-400">
            {workspace.is_personal
              ? 'Your personal workspace is private. Create a workspace to work with others.'
              : `People with access to every board in ${workspace.name}.`}
          </p>
        </div>
        {canInvite && (
          <Button
            onClick={() => setInviteOpen(true)}
            leftIcon={<UserPlus className="size-4" aria-hidden="true" />}
          >
            Invite
          </Button>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white dark:border-ink-700 dark:bg-ink-900">
        {list}
      </div>

      <section aria-labelledby="roles-heading" className="flex flex-col gap-3">
        <h2 id="roles-heading" className="font-semibold">
          Roles
        </h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          {ALL_ROLES.map((role) => (
            <div key={role} className="rounded-lg bg-slate-100 px-4 py-3 dark:bg-ink-800">
              <dt className="font-medium">{ROLE_LABEL[role]}</dt>
              <dd className="text-sm text-slate-600 dark:text-slate-400">
                {ROLE_DESCRIPTION[role]}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {inviteOpen && <InviteModal workspace={workspace} onClose={() => setInviteOpen(false)} />}
      <ConfirmDialog
        open={Boolean(toRemove)}
        title={leaving ? 'Leave workspace?' : 'Remove member?'}
        description={
          leaving
            ? `You will lose access to ${workspace.name} and its boards.`
            : `${toRemove?.user.name ?? ''} will lose access to ${workspace.name} and its boards.`
        }
        confirmLabel={leaving ? 'Leave' : 'Remove'}
        loading={removeMember.isPending}
        onConfirm={confirmRemove}
        onClose={() => setToRemove(null)}
      />
    </div>
  );
}
