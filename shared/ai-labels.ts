// The only wording the UI may use for where an AI-route result came from (Austin, 2026-11-26).
import type { AiResponse } from './api.ts';

export const SOURCE_LABEL: Record<AiResponse<unknown>['source'], string> = {
  ai: 'AI-generated',
  rules: 'Rule-based',
};
