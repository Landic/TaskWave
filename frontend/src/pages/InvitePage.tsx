import { MailX, Users } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import { useSessionStore } from '@/features/auth/sessionStore';
import { useAcceptInvitation, useInvitationPreview } from '@/features/workspaces/api';
import { isApiError } from '@/shared/api/errors';
import { ROLE_DESCRIPTION, ROLE_LABEL } from '@/shared/lib/roles';
import { Button } from '@/shared/ui/Button';
import { Logo } from '@/shared/ui/Logo';
import { FullPageSpinner } from '@/shared/ui/Spinner';
import { toast } from '@/shared/ui/toast';

const linkButton =
  'inline-flex h-11 items-center justify-center rounded-lg px-4 font-semibold transition-colors';

const GONE_MESSAGES: Record<string, string> = {
  invitation_expired: 'This invitation has expired. Ask for a new one.',
  invitation_revoked: 'This invitation was revoked.',
  invitation_used: 'This invitation has already been used.',
};

function Frame({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-md flex-col items-center gap-6 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8 dark:border-ink-700 dark:bg-ink-900">
        <Logo />
        {children}
      </div>
    </main>
  );
}

function problemText(error: unknown): string {
  if (isApiError(error)) {
    if (error.status === 404)
      return 'This invitation link is not valid. Check that you copied all of it.';
    if (error.code && GONE_MESSAGES[error.code]) return GONE_MESSAGES[error.code] ?? error.message;
    return error.message;
  }
  return 'Something went wrong. Please try again.';
}

/** /invite/:token — join a workspace by invitation (works signed in or out). */
export function InvitePage() {
  const { token = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const status = useSessionStore((state) => state.status);
  const user = useSessionStore((state) => state.user);
  const preview = useInvitationPreview(token);
  const accept = useAcceptInvitation(token);

  useEffect(() => {
    document.title = 'Invitation · TaskWave';
  }, []);

  if (status === 'unknown' || preview.isPending) return <FullPageSpinner />;

  if (preview.isError) {
    return (
      <Frame>
        <div className="flex size-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-ink-800 dark:text-red-400">
          <MailX className="size-6" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Invitation unavailable</h1>
          <p className="text-slate-600 dark:text-slate-400">{problemText(preview.error)}</p>
        </div>
        <Link to="/" className="font-medium text-primary-600 hover:underline dark:text-primary-300">
          Go to home page
        </Link>
      </Frame>
    );
  }

  const invitation = preview.data;
  const onAccept = () =>
    accept.mutate(undefined, {
      onSuccess: (workspace) => {
        toast.success(`Welcome to ${workspace.name}!`);
        navigate(`/workspaces/${workspace.id}`, { replace: true });
      },
      onError: () => undefined,
    });
  const wrongAccount =
    status === 'authenticated' &&
    invitation.email !== null &&
    user !== null &&
    invitation.email.toLowerCase() !== user.email.toLowerCase();

  return (
    <Frame>
      <div className="flex size-12 items-center justify-center rounded-full bg-primary-50 text-primary-600 dark:bg-ink-800 dark:text-primary-300">
        <Users className="size-6" aria-hidden="true" />
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Join {invitation.workspace.name}</h1>
        <p className="text-slate-600 dark:text-slate-400">
          {invitation.invited_by ? `${invitation.invited_by} invited you` : 'You are invited'} to
          the workspace as <strong>{ROLE_LABEL[invitation.role]}</strong>.{' '}
          {ROLE_DESCRIPTION[invitation.role]}.
        </p>
        {invitation.email && (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            This invitation is for {invitation.email}.
          </p>
        )}
      </div>

      {accept.isError && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {problemText(accept.error)}
        </p>
      )}

      {status === 'authenticated' ? (
        wrongAccount ? (
          <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
            You are signed in as {user?.email}. Sign in with {invitation.email} to accept.
          </p>
        ) : (
          <Button fullWidth size="lg" loading={accept.isPending} onClick={onAccept}>
            Join workspace
          </Button>
        )
      ) : (
        <div className="flex w-full flex-col gap-3">
          <Link
            to="/login"
            state={{ from: location }}
            className={`${linkButton} bg-primary-600 text-white hover:bg-primary-700`}
          >
            Sign in to accept
          </Link>
          <Link
            to="/register"
            state={{ from: location }}
            className={`${linkButton} border border-slate-300 hover:bg-slate-50 dark:border-ink-600 dark:hover:bg-ink-800`}
          >
            Create an account
          </Link>
        </div>
      )}
    </Frame>
  );
}
