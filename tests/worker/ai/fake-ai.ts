import type { AiRunner } from '../../../worker/ai/service';

/** A scripted stand-in for the Workers AI binding. Each call takes the next response. */
export class FakeAi implements AiRunner {
  readonly calls: { model: string; input: Record<string, unknown> }[] = [];
  private readonly script: (() => unknown)[];
  constructor(script: (() => unknown)[] = []) {
    this.script = script;
  }
  push(...responses: (() => unknown)[]) {
    this.script.push(...responses);
    return this;
  }
  async run(model: string, input: Record<string, unknown>): Promise<unknown> {
    this.calls.push({ model, input });
    const next = this.script.shift();
    if (!next) throw new Error('FakeAi: no scripted response left');
    return next();
  }
}

/** Workers AI "response" style output with token usage. */
export const ok = (value: unknown, prompt = 900, completion = 400) => () => ({
  response: typeof value === 'string' ? value : JSON.stringify(value),
  usage: { prompt_tokens: prompt, completion_tokens: completion },
});
export const fail = (message: string) => () => {
  throw new Error(message);
};
export const hang = () => () => new Promise(() => {});

export const VALID_SUGGESTION = {
  name: 'Client onboarding',
  description: 'From first call to kick-off.',
  steps: [
    { title: 'Discovery call', description: 'Understand goals and budget.', priority: 'HIGH', dueInDays: 0 },
    { title: 'Proposal', description: 'Send the proposal for signature.', priority: 'MEDIUM', dueInDays: 3 },
    { title: 'Kick-off', description: 'Agree the schedule.', priority: 'LOW', dueInDays: 7 },
  ],
};
