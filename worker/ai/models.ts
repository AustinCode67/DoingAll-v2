// Workers AI model adapters. Neuron rates are from the official pricing table
// (https://developers.cloudflare.com/workers-ai/platform/pricing/, read 2026-11-25).
import type { AiOperation } from '../../shared/schemas/ai';
import { JSON_SCHEMAS, MAX_OUTPUT_TOKENS, SYSTEM_PROMPTS, temperature, userPrompt } from './contracts';

export interface ModelSpec {
  id: string;
  /** Neurons per million input / output tokens. */
  neuronsPerMIn: number;
  neuronsPerMOut: number;
  /** How the model is asked for JSON. */
  json: 'response_format' | 'response_format_openai' | 'guided_json';
  /** Extra input fields (e.g. reasoning effort). */
  extra?: Record<string, unknown>;
  /** Uses max_completion_tokens instead of max_tokens. */
  maxCompletionTokens?: boolean;
}

export const MODELS: Record<string, ModelSpec> = {
  '@cf/ibm-granite/granite-4.0-h-micro': { id: '@cf/ibm-granite/granite-4.0-h-micro', neuronsPerMIn: 1542, neuronsPerMOut: 10158, json: 'response_format' },
  '@cf/google/gemma-4-26b-a4b-it': {
    id: '@cf/google/gemma-4-26b-a4b-it',
    neuronsPerMIn: 9091,
    neuronsPerMOut: 27273,
    json: 'response_format_openai',
    maxCompletionTokens: true,
  },
  '@cf/openai/gpt-oss-20b': {
    id: '@cf/openai/gpt-oss-20b',
    neuronsPerMIn: 18182,
    neuronsPerMOut: 27273,
    json: 'response_format',
    // Reasoning tokens are billed as output; "low" keeps them (and neurons) down.
    extra: { reasoning: { effort: 'low' } },
  },
  '@cf/mistralai/mistral-small-3.1-24b-instruct': {
    id: '@cf/mistralai/mistral-small-3.1-24b-instruct',
    neuronsPerMIn: 31876,
    neuronsPerMOut: 50488,
    json: 'guided_json',
  },
};

/** AI_MODEL value that disables AI: every request gets the template result. */
export const TEMPLATE_ONLY = 'template-only';

export function modelSpec(id: string | undefined): ModelSpec | null {
  return id && id !== TEMPLATE_ONLY ? (MODELS[id] ?? null) : null;
}

export function buildInput(spec: ModelSpec, op: AiOperation, input: Record<string, unknown>, retry: boolean) {
  const schema = JSON_SCHEMAS[op];
  const body: Record<string, unknown> = {
    messages: [
      { role: 'system', content: SYSTEM_PROMPTS[op] },
      { role: 'user', content: userPrompt(op, input, retry) },
    ],
    temperature: temperature(op, retry),
    [spec.maxCompletionTokens ? 'max_completion_tokens' : 'max_tokens']: MAX_OUTPUT_TOKENS[op],
    ...spec.extra,
  };
  if (spec.json === 'response_format') body.response_format = { type: 'json_schema', json_schema: schema };
  if (spec.json === 'response_format_openai') {
    body.response_format = { type: 'json_schema', json_schema: { name: `doingall_${op}`, schema, strict: true } };
  }
  if (spec.json === 'guided_json') body.guided_json = schema;
  return body;
}

export interface ModelOutput {
  /** Parsed JSON object, or undefined if the output was not a JSON object. */
  value: unknown;
  inputTokens: number | null;
  outputTokens: number | null;
}

/** Pull the first JSON object out of text (handles stray prose or ```json fences). */
function parseJsonText(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start === -1 || end <= start) return undefined;
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return undefined;
    }
  }
}

/** Normalize the different Workers AI response shapes (response / choices / output). */
export function readOutput(raw: unknown): ModelOutput {
  const r = (raw ?? {}) as Record<string, unknown>;
  const usage = (r.usage ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const tokens = {
    inputTokens: num(usage.prompt_tokens ?? usage.input_tokens),
    outputTokens: num(usage.completion_tokens ?? usage.output_tokens),
  };

  let candidate: unknown = r.response;
  if (candidate === undefined && Array.isArray(r.choices)) {
    candidate = ((r.choices[0] as Record<string, unknown> | undefined)?.message as Record<string, unknown> | undefined)?.content;
  }
  if (candidate === undefined && Array.isArray(r.output)) {
    // Responses-API style: [{type:"reasoning",...},{type:"message",content:[{type:"output_text",text:"..."}]}]
    for (const item of r.output as Record<string, unknown>[]) {
      if (item?.type === 'message' && Array.isArray(item.content)) {
        const part = (item.content as Record<string, unknown>[]).find((c) => typeof c?.text === 'string');
        if (part) candidate = part.text;
      }
    }
  }
  const value = typeof candidate === 'string' ? parseJsonText(candidate) : candidate;
  return { value: value && typeof value === 'object' && !Array.isArray(value) ? value : undefined, ...tokens };
}

/**
 * Upper bound for one AI request (first try + one retry), reserved from the budget before
 * calling: input counted as 1 token per 3 characters (English averages ~4) plus the full
 * output limit, at this model's rates.
 */
export function worstCaseNeurons(spec: ModelSpec, op: AiOperation, input: Record<string, unknown>): number {
  let total = 0;
  for (const retry of [false, true]) {
    const body = buildInput(spec, op, input, retry);
    const chars = (body.messages as { content: string }[]).reduce((n, m) => n + m.content.length, 0);
    total += (Math.ceil(chars / 3) * spec.neuronsPerMIn + MAX_OUTPUT_TOKENS[op] * spec.neuronsPerMOut) / 1_000_000;
  }
  return Math.round(total * 10_000) / 10_000;
}

export function estimateNeurons(spec: ModelSpec, inputTokens: number | null, outputTokens: number | null): number | null {
  if (inputTokens === null || outputTokens === null) return null;
  return (inputTokens * spec.neuronsPerMIn + outputTokens * spec.neuronsPerMOut) / 1_000_000;
}
