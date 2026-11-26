import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, CheckCircle2, Play, Save, Trash2 } from 'lucide-react';
import type { Workflow } from '../../../../shared/api';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Button, ButtonLink } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { Badge, EmptyState } from '../../../components/ui/Display';
import { ErrorSummary, type FormError } from '../../../components/ui/ErrorSummary';
import { useDialogState } from '../../../components/ui/FormDialog';
import { useToast } from '../../../components/ui/Toast';
import { WORKFLOW_STATUS_LABEL, WORKFLOW_STATUS_TONE } from '../../../lib/labels';
import { errorMessage } from '../../../lib/session';
import { useWorkspaceCtx } from '../context';
import { useActivateWorkflow, useDeleteWorkflow, useMembers, useSaveWorkflow, useWorkflow } from '../data';
import { LaunchDialog } from '../LaunchDialog';
import { PageHeader } from '../PageHeader';
import { WorkflowEditor, WorkflowSteps } from '../WorkflowEditor';
import { emptyWorkflow, fromWorkflow, validateWorkflow, workflowServerErrors, type WorkflowForm } from '../workflow-form';
import shared from '../shared.module.css';

/** Compares what the user would save: the keys React uses for steps are not part of the data. */
const snapshot = (form: WorkflowForm) => JSON.stringify({ ...form, steps: form.steps.map(({ key: _key, ...rest }) => rest) });

export function WorkflowPage() {
  const { orgId, canWrite } = useWorkspaceCtx();
  const { workflowId } = useParams();
  const isNew = workflowId === 'new';
  const workflow = useWorkflow(orgId, isNew ? undefined : workflowId);
  const base = `/app/w/${orgId}`;
  const back = (
    <Link to={`${base}/workflows`} className={shared.link}>
      <ArrowLeft size={16} aria-hidden="true" /> &nbsp;All workflows
    </Link>
  );

  if (isNew) {
    return canWrite ? (
      <div className={shared.page}>
        {back}
        <DraftEditor workflow={null} />
      </div>
    ) : (
      <div className={shared.page}>
        {back}
        <PageHeader title="New workflow" />
        <EmptyState titleAs="h2" title="Only owners and admins can create workflows" />
      </div>
    );
  }

  return (
    <div className={shared.page}>
      {back}
      <QueryBoundary query={workflow} label="Loading the workflow…">
        {(data) => (canWrite && data.status === 'DRAFT' ? <DraftEditor workflow={data} /> : <ActiveView workflow={data} />)}
      </QueryBoundary>
    </div>
  );
}

/** Create (workflow === null) or edit a DRAFT: save, activate, delete. */
function DraftEditor({ workflow }: { workflow: Workflow | null }) {
  const { orgId } = useWorkspaceCtx();
  const base = `/app/w/${orgId}`;
  const navigate = useNavigate();
  const toast = useToast();
  const members = useMembers(orgId);
  const save = useSaveWorkflow(orgId);
  const activate = useActivateWorkflow(orgId);
  const del = useDeleteWorkflow(orgId);
  const [form, setForm] = useState<WorkflowForm>(() => (workflow ? fromWorkflow(workflow) : emptyWorkflow()));
  const [saved, setSaved] = useState(() => snapshot(form));
  const [errors, setErrors] = useState<FormError[]>([]);
  const activating = useDialogState();
  const deleting = useDialogState();
  const dirty = snapshot(form) !== saved;

  const submit = () => {
    const result = validateWorkflow(form);
    setErrors(result.errors);
    if (!result.input) return;
    save.mutate(
      { id: workflow?.id, input: result.input },
      {
        onSuccess: (created) => {
          toast(workflow ? 'Changes saved.' : 'Workflow saved as a draft.', 'success');
          setSaved(snapshot(form));
          if (!workflow) navigate(`${base}/workflows/${created.id}`, { replace: true });
        },
        onError: (err) => setErrors(workflowServerErrors(form, err)),
      },
    );
  };

  return (
    <>
      <PageHeader
        title={workflow ? workflow.name : 'New workflow'}
        description={workflow ? <Badge tone={WORKFLOW_STATUS_TONE.DRAFT}>{WORKFLOW_STATUS_LABEL.DRAFT}</Badge> : 'Add 1 to 20 steps. You can activate it once it is saved.'}
        actions={
          <>
            <Button type="submit" form="workflow-form" icon={<Save size={18} aria-hidden="true" />} loading={save.isPending} loadingText="Saving…">
              {workflow ? 'Save changes' : 'Save as draft'}
            </Button>
            {workflow ? (
              <>
                <Button variant="secondary" icon={<CheckCircle2 size={18} aria-hidden="true" />} aria-disabled={dirty || undefined} onClick={() => (dirty ? toast('Save your changes before activating.', 'info') : activating.show())}>
                  Activate
                </Button>
                <Button variant="secondary" icon={<Trash2 size={18} aria-hidden="true" />} onClick={() => deleting.show()}>
                  Delete
                </Button>
              </>
            ) : null}
          </>
        }
      />
      {workflow ? <p className={shared.muted}>{dirty ? 'You have unsaved changes.' : 'Activating makes the workflow launchable and locks its steps.'}</p> : null}
      <form
        id="workflow-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!save.isPending) submit();
        }}
      >
        <div className={shared.stack}>
          <ErrorSummary errors={errors} />
          <WorkflowEditor form={form} onChange={setForm} errors={errors} members={members.data?.items ?? []} />
        </div>
      </form>
      <ConfirmDialog
        open={activating.open}
        title="Activate this workflow?"
        message="An active workflow can be launched, but its steps can no longer be edited."
        confirmLabel="Activate workflow"
        onCancel={activating.hide}
        onConfirm={async () => {
          try {
            await activate.mutateAsync(workflow!.id);
            toast('Workflow activated.', 'success');
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
          activating.hide();
        }}
      />
      <ConfirmDialog
        open={deleting.open}
        title="Delete this draft?"
        message={`Delete "${workflow?.name ?? ''}"? This cannot be undone.`}
        confirmLabel="Delete workflow"
        danger
        onCancel={deleting.hide}
        onConfirm={async () => {
          try {
            await del.mutateAsync(workflow!.id);
            toast('Workflow deleted.', 'success');
            deleting.hide();
            navigate(`${base}/workflows`);
          } catch (err) {
            toast(errorMessage(err), 'error');
            deleting.hide();
          }
        }}
      />
    </>
  );
}

/** A workflow you cannot edit: ACTIVE ones (launch them), or any workflow for a member. */
function ActiveView({ workflow }: { workflow: Workflow }) {
  const { orgId, canWrite } = useWorkspaceCtx();
  const base = `/app/w/${orgId}`;
  const navigate = useNavigate();
  const launcher = useDialogState();
  return (
    <>
      <PageHeader
        title={workflow.name}
        description={
          <>
            <Badge tone={WORKFLOW_STATUS_TONE[workflow.status]}>{WORKFLOW_STATUS_LABEL[workflow.status]}</Badge>
            {workflow.description ? <span> &nbsp;{workflow.description}</span> : null}
          </>
        }
        actions={
          <>
            {canWrite && workflow.status === 'ACTIVE' ? (
              <Button icon={<Play size={18} aria-hidden="true" />} onClick={() => launcher.show()}>
                Launch
              </Button>
            ) : null}
            {workflow.runCount > 0 ? (
              <ButtonLink to={`${base}/runs?workflowId=${workflow.id}`} variant="secondary">
                View runs ({workflow.runCount})
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <WorkflowSteps steps={workflow.steps} />
      <LaunchDialog key={launcher.id} open={launcher.open} onClose={launcher.hide} workflow={{ id: workflow.id, name: workflow.name, stepCount: workflow.steps.length }} onLaunched={(result) => navigate(`${base}/runs/${result.runId}`)} />
    </>
  );
}
