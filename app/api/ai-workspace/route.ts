import { NextResponse } from "next/server";
import { z } from "zod";
import { runLocalWorkspaceTask } from "@/lib/ai/workspace/local";
import { runLLMWorkspaceTask } from "@/lib/ai/workspace/llm";
import { checkAIUsage } from "@/lib/ai/workspace/usage-limit";
import { AI_WORKSPACE_TASKS } from "@/lib/ai/workspace/types";
import { routeDb } from "@/lib/server/db";

export const runtime = "nodejs";
export const maxDuration = 60;
const requestSchema = z.object({
  task: z.enum(AI_WORKSPACE_TASKS),
  input: z.string().trim().min(10, "Please provide at least 10 characters of input.").max(20_000, "Input must be 20,000 characters or fewer."),
  context: z.string().max(4_000).optional(),
  framework: z.enum(["playwright-typescript", "selenium-java", "rest-assured-java"]).optional(),
  useExternalAI: z.boolean().optional().default(false),
});

export async function POST(request: Request) {
  // Same access check as every other route: signed-out or misconfigured requests are refused (401).
  const access = await routeDb();
  if (access.denied) return access.denied;
  let raw: unknown;
  try { raw = await request.json(); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  const { useExternalAI, ...input } = parsed.data;
  try {
    if (useExternalAI) {
      if (!process.env.OPENAI_API_KEY) return NextResponse.json({ error: "External AI is not configured. Add OPENAI_API_KEY to your local .env file, or use Local rules mode." }, { status: 400 });
      const usage = checkAIUsage(access.identity.ownerId);
      if (!usage.ok) return NextResponse.json({ error: usage.message }, { status: 429, headers: { "Retry-After": String(usage.retryAfterSeconds) } });
      const result = await runLLMWorkspaceTask(input);
      if (result) return NextResponse.json(result);
    }
    return NextResponse.json(runLocalWorkspaceTask(input));
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI workspace request failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
