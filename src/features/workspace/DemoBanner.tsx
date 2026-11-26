import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import type { DemoResetResponse } from '../../../shared/api';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { Badge } from '../../components/ui/Display';
import { useToast } from '../../components/ui/Toast';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { errorMessage, SESSION_KEY } from '../../lib/session';
import { useWorkspaceCtx } from './context';
import styles from './WorkspaceLayout.module.css';

/** Always visible in the demo: it is fictional, temporary, and can be reset to the sample data. */
export function DemoBanner() {
  const { user } = useWorkspaceCtx();
  const [confirming, setConfirming] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const reset = useMutation({ mutationFn: () => api<DemoResetResponse>('/api/v1/demo/reset', { method: 'POST' }) });
  return (
    <section className={styles.banner} aria-label="Demo notice">
      <p>
        <Badge tone="violet">Demo</Badge> Demo workspace: data is fictional and resets automatically within 24 hours
        {user.demoExpiresAt ? ` (this demo ends ${formatDateTime(user.demoExpiresAt)}).` : '.'}
      </p>
      <Button variant="secondary" size="sm" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={() => setConfirming(true)}>
        Reset demo
      </Button>
      <ConfirmDialog
        open={confirming}
        title="Reset the demo workspace?"
        message="All changes you made in the demo are deleted and the sample data is restored."
        confirmLabel="Reset demo"
        danger
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          try {
            const { workspaceId } = await reset.mutateAsync();
            qc.removeQueries({ queryKey: ['org'] }); // everything cached belongs to the old workspace
            await qc.invalidateQueries({ queryKey: SESSION_KEY });
            setConfirming(false);
            navigate(`/app/w/${workspaceId}`, { replace: true });
            toast('The demo has been reset.', 'success');
          } catch (err) {
            setConfirming(false);
            toast(errorMessage(err), 'error');
          }
        }}
      />
    </section>
  );
}
