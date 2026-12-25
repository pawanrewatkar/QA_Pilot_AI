import { NextResponse } from "next/server";
import { z } from "zod";
import { runLocalWorkspaceTask } from "@/lib/ai/workspace/local";
import { AIProviderError, runLLMWorkspaceTask } from "@/lib/ai/workspace/llm";
import { checkAIUsage } from "@/lib/ai/workspace/usage-limit";
import { tableToText } from "@/lib/ai/workspace/table-schema";
import { detectModule, parseTestCaseTable } from "@/lib/ai/workspace/test-case-generator";
import { parseRequirementTable } from "@/lib/ai/workspace/requirement-analyzer";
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
    if (!useExternalAI) return NextResponse.json(runLocalWorkspaceTask(input));
    // External AI requested: always answer. When the AI cannot (not configured, limit reached, slow, unavailable),
    // return the Local rules result with a notice that says why.
    let reason: string;
    if (!process.env.OPENAI_API_KEY?.trim()) reason = "External AI is not configured (OPENAI_API_KEY is not set).";
    else {
      const usage = checkAIUsage(access.identity.ownerId);
      if (!usage.ok) reason = usage.message;
      else {
        try {
          const result = await runLLMWorkspaceTask(input);
          if (result && input.task === "test-case-generation") {
            const table = parseTestCaseTable(result.content, detectModule(input.input));
            if (table) return NextResponse.json({ ...result, title: "Generated test cases", table, content: tableToText(table) });
            throw new AIProviderError("The AI answer could not be read as a test case table.");
          }
          if (result && input.task === "requirement-analysis") {
            const table = parseRequirementTable(result.content, detectModule(input.input));
            if (table) return NextResponse.json({ ...result, table });
            throw new AIProviderError("The AI answer could not be read as a requirements table.");
          }
          if (result) return NextResponse.json(result);
          reason = "External AI is not configured.";
        } catch (error) {
          reason = error instanceof AIProviderError ? error.message : "The AI request failed.";
          // Logs the reason only, never the user's input or the key.
          console.warn(`[ai-workspace] external AI unavailable for ${input.task}: ${reason}`);
        }
      }
    }
    return NextResponse.json({ ...runLocalWorkspaceTask(input), notice: `${reason} Showing the Local rules result instead.` });
  } catch (error) {
    console.error("[ai-workspace] request failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "AI workspace request failed. Please try again." }, { status: 502 });
  }
}
