-- DoingAll v2: AI daily budgets in neurons (Austin, 2026-11-25), replacing call counts.
-- ai_usage.count keeps the number of requests; neurons holds the estimated Workers AI neurons
-- (tokens x published per-model rate), including retries. Day = UTC day (Workers AI resets
-- its free allocation at 00:00 UTC).
ALTER TABLE ai_usage ADD COLUMN neurons numeric(12, 4) NOT NULL DEFAULT 0;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_neurons_non_negative CHECK (neurons >= 0);
