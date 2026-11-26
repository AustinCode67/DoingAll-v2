import { useState } from 'react';
import { Save } from 'lucide-react';
import type { Workspace } from '../../../../shared/api';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Button } from '../../../components/ui/Button';
import { Badge, Card, EmptyState } from '../../../components/ui/Display';
import { ErrorSummary, type FormError } from '../../../components/ui/ErrorSummary';
import { useToast } from '../../../components/ui/Toast';
import { serverErrors } from '../../../lib/form';
import { formatDateTime } from '../../../lib/format';
import { ROLE_LABEL, ROLE_TONE } from '../../../lib/labels';
import { useWorkspaceCtx } from '../context';
import { useOrgProfile, useUpdateWorkspace } from '../data';
import { PageHeader } from '../PageHeader';
import { validateWorkspace, WORKSPACE_FIELDS, WorkspaceFields, type WorkspaceValues } from '../WorkspaceFields';
import shared from '../shared.module.css';

function ProfileForm({ workspace }: { workspace: Workspace }) {
  const { orgId } = useWorkspaceCtx();
  const update = useUpdateWorkspace(orgId);
  const toast = useToast();
  const [values, setValues] = useState<WorkspaceValues>({ name: workspace.name, industry: workspace.industry, description: workspace.description ?? '' });
  const [errors, setErrors] = useState<FormError[]>([]);
  return (
    <form
      noValidate
      className={shared.stack}
      onSubmit={(event) => {
        event.preventDefault();
        if (update.isPending) return;
        const result = validateWorkspace(values, 'settings');
        setErrors(result.errors);
        if (!result.input) return;
        update.mutate(result.input, {
          onSuccess: () => toast('Settings saved.', 'success'),
          onError: (err) => setErrors(serverErrors(err, 'settings', WORKSPACE_FIELDS)),
        });
      }}
    >
      <ErrorSummary errors={errors} />
      <WorkspaceFields prefix="settings" values={values} onChange={setValues} errors={errors} />
      <div>
        <Button type="submit" icon={<Save size={18} aria-hidden="true" />} loading={update.isPending} loadingText="Saving…">
          Save settings
        </Button>
      </div>
    </form>
  );
}

export function SettingsPage() {
  const { orgId, canWrite, workspace } = useWorkspaceCtx();
  const profile = useOrgProfile(orgId);
  if (!canWrite) {
    return (
      <div className={shared.page}>
        <PageHeader title="Settings" />
        <EmptyState titleAs="h2" title="Only owners and admins can change settings" />
      </div>
    );
  }
  return (
    <div className={shared.page}>
      <PageHeader title="Settings" description="Your workspace profile." />
      <QueryBoundary query={profile} label="Loading settings…" lines={5}>
        {(data) => (
          <>
            <Card as="section" title="Workspace profile">
              <ProfileForm workspace={data} />
            </Card>
            <Card as="section" title="About this workspace">
              <dl className={shared.stack}>
                <div>
                  <dt className={shared.muted}>Your role</dt>
                  <dd>
                    <Badge tone={ROLE_TONE[workspace.role]}>{ROLE_LABEL[workspace.role]}</Badge>
                  </dd>
                </div>
                <div>
                  <dt className={shared.muted}>Members</dt>
                  <dd>{data.memberCount}</dd>
                </div>
                <div>
                  <dt className={shared.muted}>Created</dt>
                  <dd>{formatDateTime(data.createdAt)}</dd>
                </div>
                {data.demoExpiresAt ? (
                  <div>
                    <dt className={shared.muted}>Demo ends</dt>
                    <dd>{formatDateTime(data.demoExpiresAt)}</dd>
                  </div>
                ) : null}
              </dl>
            </Card>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
