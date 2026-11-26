import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { UserCheck } from 'lucide-react';
import type { AcceptInvitationResponse } from '../../../shared/api';
import { Button, ButtonLink } from '../../components/ui/Button';
import { SkeletonLines } from '../../components/ui/Display';
import { ErrorSummary, type FormError } from '../../components/ui/ErrorSummary';
import { api, ApiError } from '../../lib/api';
import { errorMessage, SESSION_KEY, useSession } from '../../lib/session';
import { useWarmDatabase } from '../../lib/warm';
import { AuthShell } from './AuthShell';
import styles from './Auth.module.css';

const TOKEN_KEY = 'doingall.inviteToken';

/**
 * The token arrives in the URL fragment (#token=…), which browsers never send to servers.
 * Move it to sessionStorage (so it survives a detour through login/register) and remove it
 * from the address bar, so it is not left in history or shared by copying the URL.
 */
function takeToken(): string | null {
  const match = /^#token=([^&]+)$/.exec(window.location.hash);
  if (match) {
    sessionStorage.setItem(TOKEN_KEY, decodeURIComponent(match[1]!));
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }
  return sessionStorage.getItem(TOKEN_KEY);
}

export function JoinPage() {
  useWarmDatabase();
  const [token] = useState(takeToken);
  const session = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [errors, setErrors] = useState<FormError[]>([]);
  const accept = useMutation({
    mutationFn: (t: string) => api<AcceptInvitationResponse>('/api/v1/invitations/accept', { method: 'POST', body: { token: t } }),
    onSuccess: async ({ workspace }) => {
      sessionStorage.removeItem(TOKEN_KEY);
      await qc.invalidateQueries({ queryKey: SESSION_KEY });
      navigate(`/app/w/${workspace.id}`);
    },
    onError: (err) => {
      // Used, revoked or expired links can never work again, so forget them.
      if (err instanceof ApiError && (err.status === 409 || err.status === 410)) sessionStorage.removeItem(TOKEN_KEY);
      setErrors([{ field: null, message: errorMessage(err) }]);
    },
  });

  const page = (body: ReactNode, intro?: string) => (
    <AuthShell title="Join a workspace" intro={intro}>
      <title>Join a workspace | DoingAll</title>
      {body}
    </AuthShell>
  );

  if (!token) {
    return page(
      <div className={styles.actions}>
        <ButtonLink to="/" variant="secondary">
          Go to the home page
        </ButtonLink>
      </div>,
      'This invitation link is incomplete. Open the full link you were sent, or ask the workspace owner for a new one.',
    );
  }

  if (session.isPending) return page(<SkeletonLines lines={3} label="Checking your session…" />);

  const user = session.data?.user;
  if (!user) {
    return page(
      <div className={styles.actions}>
        <ButtonLink to="/login?next=/join" size="lg" block>
          Log in to accept
        </ButtonLink>
        <ButtonLink to="/register?next=/join" variant="secondary" size="lg" block>
          Create an account
        </ButtonLink>
      </div>,
      'You have been invited to a DoingAll workspace. Log in or create an account with the email address the invitation was sent to.',
    );
  }

  if (user.isDemo) {
    return page(
      <div className={styles.actions}>
        <ButtonLink to="/register?next=/join" size="lg" block>
          Create a free account
        </ButtonLink>
      </div>,
      'Demo accounts cannot join other workspaces. Create a free account with the invited email address, then accept the invitation.',
    );
  }

  return page(
    <>
      <ErrorSummary errors={errors} title="The invitation could not be accepted" />
      <div className={styles.actions}>
        <Button
          size="lg"
          block
          icon={<UserCheck size={18} aria-hidden="true" />}
          loading={accept.isPending}
          loadingText="Joining…"
          onClick={() => {
            setErrors([]);
            accept.mutate(token);
          }}
        >
          Accept invitation
        </Button>
      </div>
    </>,
    `You are signed in as ${user.email}. Accept to join the workspace you were invited to.`,
  );
}
