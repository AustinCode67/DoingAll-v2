import { describe, expect, it } from 'vitest';
import { ApiError } from '../../src/lib/api';
import { emptyStep, emptyWorkflow, fromDraft, stepFieldId, toAiDraft, validateWorkflow, workflowServerErrors, type WorkflowForm } from '../../src/features/workspace/workflow-form';

const filled = (): WorkflowForm => {
  const form = emptyWorkflow();
  form.name = 'Onboarding';
  form.description = 'From enquiry to first order';
  form.steps[0] = { ...form.steps[0]!, title: 'Send a welcome email', description: 'Use the template', dueInDays: '2' };
  return form;
};

describe('validateWorkflow', () => {
  it('accepts a valid form and converts text fields to the API shape', () => {
    const { input, errors } = validateWorkflow(filled());
    expect(errors).toEqual([]);
    expect(input).toEqual({
      name: 'Onboarding',
      description: 'From enquiry to first order',
      steps: [{ title: 'Send a welcome email', description: 'Use the template', priority: 'MEDIUM', dueInDays: 2, assignedTo: null }],
    });
  });

  it('treats blank optional fields as null', () => {
    const form = filled();
    form.description = '   ';
    form.steps[0]!.description = '';
    form.steps[0]!.dueInDays = '';
    const { input } = validateWorkflow(form);
    expect(input?.description).toBeNull();
    expect(input?.steps[0]).toMatchObject({ description: null, dueInDays: null });
  });

  it('points each error at the field it belongs to, in step order', () => {
    const form = emptyWorkflow();
    form.steps.push(emptyStep());
    const { input, errors } = validateWorkflow(form);
    expect(input).toBeNull();
    expect(errors.map((e) => e.field)).toEqual(['wf-name', stepFieldId(form.steps[0]!.key, 'title'), stepFieldId(form.steps[1]!.key, 'title')]);
    expect(errors[0]!.message).toBe('Enter a workflow name.');
  });

  it.each(['1.5', '-1', 'abc', '366', '1e2'])('rejects "%s" days with one clear message', (days) => {
    const form = filled();
    form.steps[0]!.dueInDays = days;
    const { input, errors } = validateWorkflow(form);
    expect(input).toBeNull();
    expect(errors).toEqual([{ field: stepFieldId(form.steps[0]!.key, 'dueInDays'), message: 'Use a whole number of days from 0 to 365, or leave it empty.' }]);
  });

  it.each(['0', '365', ' 7 '])('accepts "%s" days', (days) => {
    const form = filled();
    form.steps[0]!.dueInDays = days;
    expect(validateWorkflow(form).errors).toEqual([]);
  });

  it('allows up to 20 steps and rejects 21 with a form-level message', () => {
    const form = filled();
    form.steps = Array.from({ length: 20 }, (_, i) => ({ ...emptyStep(), title: `Step ${i + 1}` }));
    expect(validateWorkflow(form).errors).toEqual([]);
    form.steps.push({ ...emptyStep(), title: 'One too many' });
    expect(validateWorkflow(form).errors).toEqual([{ field: null, message: 'Use at most 20 steps.' }]);
  });
});

describe('toAiDraft', () => {
  it('requires the descriptions the AI contract needs, and says so plainly', () => {
    const form = filled();
    form.description = '';
    form.steps[0]!.description = '';
    const { draft, errors } = toAiDraft(form);
    expect(draft).toBeNull();
    expect(errors.map((e) => e.field)).toEqual(['wf-description', stepFieldId(form.steps[0]!.key, 'description')]);
    expect(errors.map((e) => e.message)).toEqual(Array(2).fill('Fill this in so the assistant can use the draft.'));
  });

  it('drops assignees (not part of the AI contract) and keeps due days', () => {
    const form = filled();
    form.steps[0]!.assignedTo = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const { draft } = toAiDraft(form);
    expect(draft?.steps[0]).toEqual({ title: 'Send a welcome email', description: 'Use the template', priority: 'MEDIUM', dueInDays: 2 });
  });
});

describe('fromDraft', () => {
  it('turns an AI draft into editable text fields with fresh unique keys', () => {
    const form = fromDraft({
      name: 'Plan',
      description: 'A plan',
      steps: [
        { title: 'One', description: 'First', priority: 'HIGH', dueInDays: 0 },
        { title: 'Two', description: 'Second', priority: 'LOW', dueInDays: null },
      ],
    });
    expect(form.steps.map((s) => s.dueInDays)).toEqual(['0', '']);
    expect(new Set(form.steps.map((s) => s.key)).size).toBe(2);
    expect(validateWorkflow(form).errors).toEqual([]);
  });
});

describe('workflowServerErrors', () => {
  it('maps the API validation paths ("steps.1.title") onto step fields', () => {
    const form = filled();
    form.steps.push({ ...emptyStep(), title: 'Second' });
    const err = new ApiError(400, 'VALIDATION_FAILED', 'Invalid', [
      { path: 'name', message: 'Name is taken.' },
      { path: 'steps.1.title', message: 'Too long.' },
      { path: 'steps', message: 'Something about all steps.' },
    ]);
    expect(workflowServerErrors(form, err)).toEqual([
      { field: 'wf-name', message: 'Name is taken.' },
      { field: stepFieldId(form.steps[1]!.key, 'title'), message: 'Too long.' },
      { field: null, message: 'Something about all steps.' },
    ]);
  });

  it('shows any other failure as one form-level message', () => {
    expect(workflowServerErrors(filled(), new ApiError(409, 'CONFLICT', 'Only a draft can be edited.'))).toEqual([{ field: null, message: 'Only a draft can be edited.' }]);
    expect(workflowServerErrors(filled(), new Error('boom'))).toEqual([{ field: null, message: 'Something went wrong. Please try again.' }]);
  });
});
