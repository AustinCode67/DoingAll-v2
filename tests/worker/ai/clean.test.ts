import { describe, expect, it } from 'vitest';
import type { Metrics } from '../../../shared/api';
import { recommendationsSchema, type Recommendations } from '../../../shared/schemas/ai';
import { cleanRecommendations, PROBLEM_METRICS, stripDeadlines } from '../../../worker/ai/clean';

const METRICS: Metrics = {
  tasksTotal: 25, tasksDone: 14, tasksOverdue: 3, tasksInProgress: 5, tasksUnassignedOpen: 1, tasksUrgentOpen: 2,
  customersTotal: 12, customersLeads: 4, workflowRunsTotal: 2, workflowRunsIncomplete: 0, workflowRunsMissingTasks: 0,
  workflowLinkedTasksTotal: 10, workflowLinkedTasksDone: 10,
};

// Granite's real output from the Phase 5 evaluation (run 2), unchanged.
const GRANITE_RUN_2: Recommendations = {
  summary: 'In the professional services industry, the snapshot shows 25 total tasks with 14 completed, leaving 3 overdue tasks and 5 currently in progress.',
  recommendations: [
    { title: 'Prioritize Overdue Tasks', severity: 'HIGH', rationale: 'There are 3 overdue tasks out of 25 total tasks, representing 12% of the workload.', action: 'Assign the 1 unassigned open task and focus team resources on completing the 3 overdue tasks within the next 48 hours.', evidenceMetric: 'tasksOverdue' },
    { title: 'Address Urgent Open Tasks', severity: 'HIGH', rationale: 'There are 2 urgent open tasks out of 25 total tasks, indicating a need for immediate focus.', action: 'Urgently allocate resources to resolve the 2 urgent open tasks as soon as possible to maintain service quality.', evidenceMetric: 'tasksUrgentOpen' },
    { title: 'Follow Up on Leads', severity: 'MEDIUM', rationale: 'The firm has 4 leads. Proactive follow-up is essential to convert these leads into clients.', action: 'Schedule follow-up meetings or calls with the 4 leads within the next week to discuss potential opportunities.', evidenceMetric: 'customersLeads' },
    { title: 'Monitor Workflow Efficiency', severity: 'LOW', rationale: 'Workflow runs total 2, and all of them are complete with no incomplete or missing tasks.', action: 'Continue monitoring workflow efficiency to ensure ongoing smooth operation.', evidenceMetric: 'workflowRunsTotal' },
    { title: 'Complete Linked Tasks', severity: 'LOW', rationale: 'There are 10 linked tasks in total, and all 10 have been completed.', action: 'Maintain the current workflow for linked tasks and continue to monitor completion rates.', evidenceMetric: 'workflowLinkedTasksDone' },
  ],
};

describe('stripDeadlines', () => {
  it.each([
    ['Finish the 3 overdue tasks within the next 48 hours.', 'Finish the 3 overdue tasks.'],
    ['Call each lead within the next week to discuss options.', 'Call each lead to discuss options.'],
    ['Assign an owner by next week.', 'Assign an owner.'],
    ['Review the list by the end of this month, then decide.', 'Review the list, then decide.'],
    ['Resolve them as soon as possible to keep quality high.', 'Resolve them to keep quality high.'],
    ['Review each overdue task today.', 'Review each overdue task.'],
    ['Send the quote in 2 business days.', 'Send the quote.'],
    ['Plan the next steps carefully.', 'Plan the next steps carefully.'], // no deadline: unchanged
  ])('%s', (input, expected) => {
    expect(stripDeadlines(input)).toBe(expected);
  });
});

describe('cleanRecommendations', () => {
  it('removes invented deadlines and filler items from real granite output', () => {
    const cleaned = cleanRecommendations(GRANITE_RUN_2, METRICS);
    expect(recommendationsSchema.safeParse(cleaned).success).toBe(true);
    // Filler about healthy metrics (workflowRunsTotal, workflowLinkedTasksDone) is gone.
    expect(cleaned.recommendations.map((r) => r.evidenceMetric)).toEqual(['tasksOverdue', 'tasksUrgentOpen', 'customersLeads']);
    // No invented time frames remain anywhere.
    const text = JSON.stringify(cleaned);
    expect(text).not.toMatch(/48 hours|next week|as soon as possible/i);
    expect(cleaned.recommendations[0]!.action).toBe('Assign the 1 unassigned open task and focus team resources on completing the 3 overdue tasks.');
  });

  it('drops a recommendation whose problem metric is actually zero', () => {
    const report: Recommendations = {
      summary: 'A summary that is long enough to pass.',
      recommendations: [{ title: 'Repair runs', severity: 'MEDIUM', rationale: 'Some runs have missing tasks to repair.', action: 'Open each run and repair it.', evidenceMetric: 'workflowRunsMissingTasks' }],
    };
    expect(cleanRecommendations(report, METRICS).recommendations).toEqual([]);
  });

  it('only treats problem metrics as evidence worth acting on', () => {
    expect([...PROBLEM_METRICS].sort()).toEqual(['customersLeads', 'tasksOverdue', 'tasksUnassignedOpen', 'tasksUrgentOpen', 'workflowRunsIncomplete', 'workflowRunsMissingTasks']);
  });
});
