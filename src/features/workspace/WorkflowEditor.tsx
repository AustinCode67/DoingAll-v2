import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { Member, Workflow } from '../../../shared/api';
import { PRIORITIES } from '../../../shared/schemas/business';
import { Button, IconButton } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Display';
import type { FormError } from '../../components/ui/ErrorSummary';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { fieldError } from '../../lib/form';
import { PRIORITY_LABEL, PRIORITY_TONE } from '../../lib/labels';
import { emptyStep, MAX_STEPS, stepFieldId, type StepForm, type WorkflowForm } from './workflow-form';
import styles from './WorkflowEditor.module.css';

const focusSoon = (id: string) => setTimeout(() => document.getElementById(id)?.focus(), 30);

/**
 * Name, description and 1-20 ordered steps. Steps are reordered with buttons (never drag-only),
 * and focus is moved to where the user expects it after adding, moving or removing a step.
 */
export function WorkflowEditor({
  form,
  onChange,
  errors,
  members,
  assignees = true,
}: {
  form: WorkflowForm;
  onChange: (next: WorkflowForm) => void;
  errors: FormError[];
  members: Member[];
  /** False in the AI Studio: the AI contract has no assignees, so people are chosen after saving. */
  assignees?: boolean;
}) {
  const setStep = (key: string, patch: Partial<StepForm>) => onChange({ ...form, steps: form.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) });

  const move = (index: number, delta: -1 | 1, key: string) => {
    const target = index + delta;
    if (target < 0 || target >= form.steps.length) return;
    const steps = [...form.steps];
    [steps[index], steps[target]] = [steps[target]!, steps[index]!];
    onChange({ ...form, steps });
    focusSoon(stepFieldId(key, delta < 0 ? 'up' : 'down'));
  };

  const remove = (index: number) => {
    if (form.steps.length <= 1) return;
    onChange({ ...form, steps: form.steps.filter((_, i) => i !== index) });
    focusSoon('wf-add-step');
  };

  const add = () => {
    if (form.steps.length >= MAX_STEPS) return;
    const step = emptyStep();
    onChange({ ...form, steps: [...form.steps, step] });
    focusSoon(stepFieldId(step.key, 'title'));
  };

  return (
    <div className={styles.editor}>
      <Field id="wf-name" label="Workflow name" required error={fieldError(errors, 'wf-name')}>
        {(props) => <Input {...props} value={form.name} maxLength={150} onChange={(e) => onChange({ ...form, name: e.target.value })} autoComplete="off" />}
      </Field>
      <Field id="wf-description" label="Description" required={!assignees} hint={assignees ? undefined : 'The assistant needs a short description.'} error={fieldError(errors, 'wf-description')}>
        {(props) => <Textarea {...props} rows={2} value={form.description} maxLength={1000} onChange={(e) => onChange({ ...form, description: e.target.value })} />}
      </Field>

      <h2 className={styles.stepsTitle}>Steps ({form.steps.length} of {MAX_STEPS})</h2>
      <ol className={styles.steps}>
        {form.steps.map((step, index) => {
          const id = (field: string) => stepFieldId(step.key, field);
          const number = index + 1;
          return (
            <li key={step.key}>
              <fieldset className={styles.step}>
                <legend className={styles.legend}>Step {number}</legend>
                <Field id={id('title')} label="Title" required error={fieldError(errors, id('title'))}>
                  {(props) => <Input {...props} value={step.title} maxLength={180} onChange={(e) => setStep(step.key, { title: e.target.value })} autoComplete="off" />}
                </Field>
                <Field id={id('description')} label="Description" required={!assignees} error={fieldError(errors, id('description'))}>
                  {(props) => <Textarea {...props} rows={2} value={step.description} maxLength={2000} onChange={(e) => setStep(step.key, { description: e.target.value })} />}
                </Field>
                <div className={styles.row}>
                  <Field id={id('priority')} label="Priority" required error={fieldError(errors, id('priority'))}>
                    {(props) => (
                      <Select {...props} value={step.priority} onChange={(e) => setStep(step.key, { priority: e.target.value as StepForm['priority'] })}>
                        {PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            {PRIORITY_LABEL[p]}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field id={id('dueInDays')} label="Due in (days)" hint="Counted from launch." error={fieldError(errors, id('dueInDays'))}>
                    {(props) => <Input {...props} type="number" inputMode="numeric" min={0} max={365} value={step.dueInDays} onChange={(e) => setStep(step.key, { dueInDays: e.target.value })} />}
                  </Field>
                  {assignees ? (
                    <Field id={id('assignedTo')} label="Assigned to" error={fieldError(errors, id('assignedTo'))}>
                      {(props) => (
                        <Select {...props} value={step.assignedTo} onChange={(e) => setStep(step.key, { assignedTo: e.target.value })}>
                          <option value="">Unassigned</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.fullName}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  ) : null}
                </div>
                <div className={styles.stepActions}>
                  <IconButton id={id('up')} label={`Move step ${number} up`} aria-disabled={index === 0 || undefined} icon={<ArrowUp size={18} aria-hidden="true" />} onClick={() => move(index, -1, step.key)} />
                  <IconButton id={id('down')} label={`Move step ${number} down`} aria-disabled={index === form.steps.length - 1 || undefined} icon={<ArrowDown size={18} aria-hidden="true" />} onClick={() => move(index, 1, step.key)} />
                  <IconButton id={id('remove')} label={`Remove step ${number}`} aria-disabled={form.steps.length <= 1 || undefined} icon={<Trash2 size={18} aria-hidden="true" />} onClick={() => remove(index)} />
                </div>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <div>
        <Button id="wf-add-step" variant="secondary" icon={<Plus size={18} aria-hidden="true" />} aria-disabled={form.steps.length >= MAX_STEPS || undefined} onClick={add}>
          Add step
        </Button>
        {form.steps.length >= MAX_STEPS ? <p className={styles.limit}>A workflow can have at most {MAX_STEPS} steps.</p> : null}
      </div>
    </div>
  );
}

/** A saved (ACTIVE) workflow's steps, read-only. Active workflows cannot be edited, only launched. */
export function WorkflowSteps({ steps }: { steps: Workflow['steps'] }) {
  return (
    <ol className={styles.steps}>
      {steps.map((step) => (
        <li key={step.id} className={styles.readStep}>
          <h3 className={styles.readTitle}>
            {step.stepOrder}. {step.title}
          </h3>
          {step.description ? <p>{step.description}</p> : null}
          <div className={styles.meta}>
            <Badge tone={PRIORITY_TONE[step.priority]}>{PRIORITY_LABEL[step.priority]}</Badge>
            <span>{step.dueInDays === null ? 'No due date' : step.dueInDays === 0 ? 'Due on launch day' : `Due ${step.dueInDays} day${step.dueInDays === 1 ? '' : 's'} after launch`}</span>
            <span>{step.assignee?.fullName ?? 'Unassigned'}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}
