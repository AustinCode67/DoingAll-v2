import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Download, Lightbulb, Save, Search, Sparkles, Wand2 } from 'lucide-react';
import type { AiResponse } from '../../../../shared/api';
import { SOURCE_LABEL } from '../../../../shared/ai-labels';
import type { Analysis } from '../../../../shared/schemas/ai';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Button } from '../../../components/ui/Button';
import { Badge, Card, EmptyState } from '../../../components/ui/Display';
import { ErrorSummary, type FormError } from '../../../components/ui/ErrorSummary';
import { Field, Input, Select, Textarea } from '../../../components/ui/Field';
import { Tabs } from '../../../components/ui/Tabs';
import { useToast } from '../../../components/ui/Toast';
import { formatTime } from '../../../lib/format';
import { METRIC_LABEL, SEVERITY_LABEL, SEVERITY_TONE } from '../../../lib/labels';
import { errorMessage } from '../../../lib/session';
import { useWorkspaceCtx } from '../context';
import { fetchWorkflow, useAiAnalyze, useAiRecommendations, useAiRefine, useAiSuggest, useAiUsage, useSaveWorkflow, useWorkflows } from '../data';
import { PageHeader } from '../PageHeader';
import { WorkflowEditor } from '../WorkflowEditor';
import { emptyWorkflow, fromDraft, fromWorkflow, toAiDraft, validateWorkflow, workflowServerErrors, type WorkflowForm } from '../workflow-form';
import shared from '../shared.module.css';
import styles from './AiStudioPage.module.css';

const CATEGORY_LABEL: Record<Analysis['issues'][number]['category'], string> = {
  MISSING_STEP: 'Missing step',
  BOTTLENECK: 'Bottleneck',
  DEADLINE: 'Deadline',
  PRIORITY: 'Priority',
  CLARITY: 'Clarity',
};

/** Who produced a result, in the only two wordings the app uses: "AI-generated" or "Rule-based". */
function SourceNote({ response }: { response: Pick<AiResponse<unknown>, 'source' | 'notice'> }) {
  return (
    <p className={styles.source} data-testid="ai-source">
      <Badge tone={response.source === 'ai' ? 'violet' : 'neutral'}>{SOURCE_LABEL[response.source]}</Badge>
      {response.notice ? <span>{response.notice}</span> : null}
    </p>
  );
}

function UsageLine() {
  const usage = useAiUsage();
  if (!usage.data) return null;
  const { neuronsRemainingToday, neuronBudget, aiAvailable, resetsAt } = usage.data;
  return (
    <p className={shared.muted} data-testid="ai-usage">
      {aiAvailable ? `AI budget today: ${neuronsRemainingToday} of ${neuronBudget} units left (resets at ${formatTime(resetsAt)} Malaysia time).` : 'AI is not available right now, so results are rule-based.'} Nothing here saves data until you press Save.
    </p>
  );
}

// ---- Workflow assistant ------------------------------------------------------------------

function WorkflowAssistant() {
  const { orgId } = useWorkspaceCtx();
  const navigate = useNavigate();
  const toast = useToast();
  const suggest = useAiSuggest(orgId);
  const refine = useAiRefine(orgId);
  const analyze = useAiAnalyze(orgId);
  const saveWorkflow = useSaveWorkflow(orgId);
  const saved = useWorkflows(orgId, { pageSize: 100 });

  const [goal, setGoal] = useState('');
  const [goalError, setGoalError] = useState('');
  const [loadId, setLoadId] = useState('');
  const [loading, setLoading] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [instructionError, setInstructionError] = useState('');
  const [form, setForm] = useState<WorkflowForm | null>(null);
  const [errors, setErrors] = useState<FormError[]>([]);
  const [note, setNote] = useState<Pick<AiResponse<unknown>, 'source' | 'notice'> | null>(null);
  const [analysis, setAnalysis] = useState<AiResponse<Analysis> | null>(null);
  const [version, setVersion] = useState(0);
  const draftHeading = useRef<HTMLHeadingElement>(null);

  // A new draft appeared: move focus to its heading so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (version > 0) draftHeading.current?.focus();
  }, [version]);

  const startDraft = (next: WorkflowForm, response: Pick<AiResponse<unknown>, 'source' | 'notice'> | null) => {
    setForm(next);
    setNote(response);
    setAnalysis(null);
    setErrors([]);
    setVersion((v) => v + 1);
  };

  const onSuggest = () => {
    const text = goal.trim();
    if (text.length < 5) return setGoalError('Describe the goal in at least 5 characters.');
    if (text.length > 600) return setGoalError('Use at most 600 characters.');
    setGoalError('');
    suggest.mutate(text, {
      onSuccess: (response) => startDraft(fromDraft(response.result), response),
      onError: (err) => toast(errorMessage(err), 'error'),
    });
  };

  const onLoad = async () => {
    if (!loadId) return;
    setLoading(true);
    try {
      startDraft(fromWorkflow(await fetchWorkflow(orgId, loadId)), null);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  const onRefine = () => {
    if (!form) return;
    const text = instruction.trim();
    if (text.length < 5) return setInstructionError('Describe the change in at least 5 characters.');
    if (text.length > 500) return setInstructionError('Use at most 500 characters.');
    setInstructionError('');
    const { draft, errors: draftErrors } = toAiDraft(form);
    setErrors(draftErrors);
    if (!draft) return;
    refine.mutate(
      { instruction: text, workflow: draft },
      {
        onSuccess: (response) => {
          startDraft(fromDraft(response.result), response);
          setInstruction('');
        },
        onError: (err) => toast(errorMessage(err), 'error'),
      },
    );
  };

  const onAnalyze = () => {
    if (!form) return;
    const { draft, errors: draftErrors } = toAiDraft(form);
    setErrors(draftErrors);
    if (!draft) return;
    analyze.mutate(draft, { onSuccess: setAnalysis, onError: (err) => toast(errorMessage(err), 'error') });
  };

  const onSave = () => {
    if (!form) return;
    const result = validateWorkflow(form);
    setErrors(result.errors);
    if (!result.input) return;
    saveWorkflow.mutate(
      { input: result.input },
      {
        onSuccess: (created) => {
          toast('Saved as a draft workflow. Review it, then activate it to launch.', 'success');
          navigate(`/app/w/${orgId}/workflows/${created.id}`);
        },
        onError: (err) => setErrors(workflowServerErrors(form, err)),
      },
    );
  };

  const busy = suggest.isPending || refine.isPending || analyze.isPending;

  return (
    <div className={shared.stack}>
      <section aria-labelledby="ai-start" className={styles.panel}>
        <h2 id="ai-start" className={styles.h2}>
          1. Start a draft
        </h2>
        <div className={styles.start}>
          <div className={shared.stack}>
            <Field id="ai-goal" label="What should the workflow achieve?" required hint="For example: onboard a new retail customer from first enquiry to first order." error={goalError}>
              {(props) => <Textarea {...props} rows={3} value={goal} maxLength={600} onChange={(e) => setGoal(e.target.value)} />}
            </Field>
            <div>
              <Button icon={<Sparkles size={18} aria-hidden="true" />} loading={suggest.isPending} loadingText="Suggesting…" aria-disabled={busy && !suggest.isPending ? true : undefined} onClick={onSuggest}>
                Suggest a workflow
              </Button>
            </div>
          </div>
          <div className={shared.stack}>
            <Field id="ai-load" label="Or start from a saved workflow" required hint="Opens a copy in the editor. The saved one is not changed.">
              {(props) => (
                <Select {...props} value={loadId} onChange={(e) => setLoadId(e.target.value)}>
                  <option value="">{saved.isPending ? 'Loading workflows…' : 'Choose a workflow'}</option>
                  {saved.data?.items.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div>
              <Button variant="secondary" icon={<Download size={18} aria-hidden="true" />} loading={loading} loadingText="Loading…" aria-disabled={!loadId || undefined} onClick={() => void onLoad()}>
                Load into the editor
              </Button>
            </div>
          </div>
        </div>
      </section>

      {form ? (
        <section aria-labelledby="ai-draft" className={styles.panel}>
          <h2 id="ai-draft" ref={draftHeading} tabIndex={-1} className={styles.h2}>
            2. Review and edit the draft
          </h2>
          <div aria-live="polite">{note ? <SourceNote response={note} /> : null}</div>
          <p className={shared.muted}>You can change anything. People are assigned after you save, because the assistant does not see them.</p>
          <ErrorSummary errors={errors} />
          <WorkflowEditor form={form} onChange={setForm} errors={errors} members={[]} assignees={false} />

          <h3 className={styles.h3}>Improve the draft</h3>
          <div className={styles.improve}>
            <Field id="ai-instruction" label="Ask for a change" required hint="For example: add a review step after step 2." error={instructionError}>
              {(props) => <Input {...props} value={instruction} maxLength={500} onChange={(e) => setInstruction(e.target.value)} />}
            </Field>
            <Button variant="secondary" icon={<Wand2 size={18} aria-hidden="true" />} loading={refine.isPending} loadingText="Refining…" aria-disabled={busy && !refine.isPending ? true : undefined} onClick={onRefine}>
              Refine draft
            </Button>
            <Button variant="secondary" icon={<Search size={18} aria-hidden="true" />} loading={analyze.isPending} loadingText="Analyzing…" aria-disabled={busy && !analyze.isPending ? true : undefined} onClick={onAnalyze}>
              Analyze draft
            </Button>
          </div>

          {analysis ? (
            <Card as="section" title="Review of the draft" titleAs="h3">
              <div aria-live="polite">
                <SourceNote response={analysis} />
              </div>
              <p>
                <Badge tone={analysis.result.readiness === 'READY_WITH_CAVEATS' ? 'success' : 'warning'}>{analysis.result.readiness === 'READY_WITH_CAVEATS' ? 'Ready, with caveats' : 'Needs review'}</Badge>
              </p>
              <p>{analysis.result.summary}</p>
              {analysis.result.issues.length === 0 ? (
                <p className={shared.muted}>No issues found.</p>
              ) : (
                <ul className={`${styles.issues} ${shared.plain}`}>
                  {analysis.result.issues.map((issue, i) => (
                    <li key={`${issue.title}-${i}`} className={styles.issue}>
                      <p className={shared.badges}>
                        <Badge tone={SEVERITY_TONE[issue.severity]}>{SEVERITY_LABEL[issue.severity]}</Badge>
                        <Badge>{CATEGORY_LABEL[issue.category]}</Badge>
                        {issue.stepNumber ? <span className={shared.muted}>Step {issue.stepNumber}</span> : null}
                      </p>
                      <p className={styles.issueTitle}>{issue.title}</p>
                      <p>{issue.explanation}</p>
                      <p>
                        <strong>Suggestion:</strong> {issue.recommendation}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          <div className={shared.actions}>
            <Button icon={<Save size={18} aria-hidden="true" />} loading={saveWorkflow.isPending} loadingText="Saving…" onClick={onSave}>
              Save as a draft workflow
            </Button>
            <Button variant="ghost" onClick={() => startDraft(emptyWorkflow(), null)}>
              Start from a blank draft
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

// ---- Business recommendations ------------------------------------------------------------

function Recommendations() {
  const { orgId } = useWorkspaceCtx();
  const toast = useToast();
  const recommend = useAiRecommendations(orgId);
  const response = recommend.data;
  return (
    <div className={shared.stack}>
      <section aria-labelledby="rec-title" className={styles.panel}>
        <h2 id="rec-title" className={styles.h2}>
          Suggestions from your numbers
        </h2>
        <p className={shared.muted}>Reads the 13 figures on the Reports page and suggests what to look at. It never changes any data.</p>
        <div>
          <Button icon={<Lightbulb size={18} aria-hidden="true" />} loading={recommend.isPending} loadingText="Thinking…" onClick={() => recommend.mutate(undefined, { onError: (err) => toast(errorMessage(err), 'error') })}>
            Get recommendations
          </Button>
        </div>
      </section>
      <div aria-live="polite">
        {response ? (
          <Card as="section" title="Recommendations" titleAs="h2">
            <SourceNote response={response} />
            <p>{response.result.summary}</p>
            {response.result.recommendations.length === 0 ? (
              <EmptyState titleAs="h3" title="Nothing needs attention right now" />
            ) : (
              <ul className={`${styles.issues} ${shared.plain}`}>
                {response.result.recommendations.map((rec) => (
                  <li key={rec.title} className={styles.issue}>
                    <p className={shared.badges}>
                      <Badge tone={SEVERITY_TONE[rec.severity]}>{SEVERITY_LABEL[rec.severity]}</Badge>
                    </p>
                    <p className={styles.issueTitle}>{rec.title}</p>
                    <p>{rec.rationale}</p>
                    <p>
                      <strong>Action:</strong> {rec.action}
                    </p>
                    <p className={shared.muted}>
                      Based on: {METRIC_LABEL[rec.evidenceMetric]} ({rec.evidenceValue})
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}
      </div>
    </div>
  );
}

export function AiStudioPage() {
  const { canWrite, orgId } = useWorkspaceCtx();
  const usage = useAiUsage();
  if (!canWrite) {
    return (
      <div className={shared.page}>
        <PageHeader title="AI Studio" />
        <EmptyState titleAs="h2" title="AI Studio is for owners and admins" />
      </div>
    );
  }
  return (
    <div className={shared.page}>
      <PageHeader title="AI Studio" description="Draft, review and improve workflows, and get suggestions from your own numbers." />
      <QueryBoundary query={usage} label="Loading AI Studio…" lines={1}>
        {() => <UsageLine />}
      </QueryBoundary>
      <Tabs
        key={orgId}
        label="AI Studio"
        tabs={[
          { id: 'workflow', label: 'Workflow assistant', content: <WorkflowAssistant /> },
          { id: 'insights', label: 'Business recommendations', content: <Recommendations /> },
        ]}
      />
    </div>
  );
}
