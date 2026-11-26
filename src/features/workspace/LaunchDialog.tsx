import { useState } from 'react';
import type { LaunchResult } from '../../../shared/api';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { useToast } from '../../components/ui/Toast';
import { plural } from '../../lib/format';
import { errorMessage } from '../../lib/session';
import { useWorkspaceCtx } from './context';
import { useLaunchWorkflow } from './data';

/**
 * Confirms and launches a workflow. Mount it with a fresh `key` each time it opens (see
 * useDialogState): the Idempotency-Key is created once per mount, so a double click or a
 * second press while the first request is running returns the same run instead of a second one.
 */
export function LaunchDialog({ open, onClose, workflow, onLaunched }: { open: boolean; onClose: () => void; workflow: { id: string; name: string; stepCount: number } | null; onLaunched: (result: LaunchResult) => void }) {
  const { orgId } = useWorkspaceCtx();
  const launch = useLaunchWorkflow(orgId);
  const toast = useToast();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  return (
    <ConfirmDialog
      open={open}
      title={`Launch "${workflow?.name ?? 'workflow'}"?`}
      message={`This creates ${plural(workflow?.stepCount ?? 0, 'task')}, one for each step. Due dates count from today.`}
      confirmLabel="Launch workflow"
      onCancel={onClose}
      onConfirm={async () => {
        if (!workflow) return;
        try {
          const result = await launch.mutateAsync({ id: workflow.id, idempotencyKey });
          onClose();
          toast(`Workflow launched: ${plural(result.tasksCreated, 'task')} created.`, 'success');
          onLaunched(result);
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      }}
    />
  );
}
