/**
 * Per-user limits on external AI calls, so a free provider key is not used up by one person or a runaway client.
 * Best effort: counts are kept in this server instance's memory (each serverless instance keeps its own and they reset
 * when it restarts). The provider's own free-tier limits still apply; when reached, its requests are refused, not billed.
 */
export const AI_USAGE_LIMITS = { perMinute: 10, perDay: 200 } as const;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const calls = new Map<string, number[]>();

export type AIUsageCheck = { ok: true } | { ok: false; retryAfterSeconds: number; message: string };

/** Records one external AI call for the user, or refuses it when a limit is reached. */
export function checkAIUsage(userId: string, now = Date.now()): AIUsageCheck {
  const recent = (calls.get(userId) ?? []).filter((t) => now - t < DAY);
  const lastMinute = recent.filter((t) => now - t < MINUTE);
  if (lastMinute.length >= AI_USAGE_LIMITS.perMinute) {
    calls.set(userId, recent);
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((MINUTE - (now - lastMinute[0])) / 1000)), message: `AI limit reached: at most ${AI_USAGE_LIMITS.perMinute} AI requests per minute. Wait a moment and try again, or untick "Use configured external LLM" to use Local rules.` };
  }
  if (recent.length >= AI_USAGE_LIMITS.perDay) {
    calls.set(userId, recent);
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((DAY - (now - recent[0])) / 1000)), message: `Daily AI limit reached (${AI_USAGE_LIMITS.perDay} requests). Try again tomorrow, or untick "Use configured external LLM" to use Local rules.` };
  }
  recent.push(now);
  calls.set(userId, recent);
  return { ok: true };
}

/** Test helper. */
export function resetAIUsage() {
  calls.clear();
}
