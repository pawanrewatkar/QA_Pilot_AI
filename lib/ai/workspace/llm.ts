import type { AIWorkspaceRequest, AIWorkspaceResponse } from "./types";
import { BUG_REPORT_EXAMPLE, BUG_REPORT_FIELDS } from "./bug-report";
import { TEST_CASE_AI_FORMAT } from "./test-case-generator";
import { REQUIREMENT_AI_FORMAT } from "./requirement-analyzer";

const TASK_LABELS: Record<AIWorkspaceRequest["task"], string> = {
  "requirement-analysis": "analyse the software requirement and identify testable statements, ambiguities and clarification questions",
  "test-case-generation": "generate structured positive, negative, boundary and permission test cases with steps and expected results",
  "test-case-review": "review the supplied test cases for coverage gaps, ambiguity, missing expected results and possible duplicates",
  "bug-analysis": "turn the supplied observations into a bug report and suggest investigation hypotheses, clearly marking uncertainty",
  "api-test-generation": "generate API test scenarios from the supplied API description, avoiding undocumented assumptions",
  "automation-generation": "draft an automation test template for the selected framework, marking all unknown URLs, locators and assertions as TODOs",
  "result-analysis": "summarise the supplied execution results, identify failure themes and recommend follow-up without inventing counts",
};

/** The standard bug report format: exact headings in this order, written like the example. */
const BUG_REPORT_FORMAT = `\n\nOutput format: write the bug report in plain text using exactly these headings, in this order, and nothing else: ${BUG_REPORT_FIELDS.join(", ")}. Write a clear, specific Issue Title (not a copy of the input), a one- or two-sentence Description, numbered Steps to Reproduce, and choose Category (e.g. UI, Functional, UI / Functional, Performance, Security) and Severity (Low, Low to Medium, Medium, High, Critical). Use only facts from the input; write "Not specified" for anything not given. Correct spelling mistakes. Example of the expected format and style:\n\n${BUG_REPORT_EXAMPLE}`;

/** Time allowed for the provider. The route may run 60 s on Vercel; this leaves room to fall back to Local rules. */
export const LLM_TIMEOUT_MS = 50_000;
const DEFAULT_MAX_TOKENS = 8192; // room for large test case tables

/** A provider problem with a message that can be shown to the user (never contains the key). */
export class AIProviderError extends Error {}

const isGemini = (baseUrl: string) => /generativelanguage\.googleapis\.com/i.test(baseUrl);

/**
 * Request body. Replies are capped (OPENAI_MAX_TOKENS, default 8192) so a request cannot run on, and Google Gemini
 * "thinking" models are asked to think briefly (OPENAI_REASONING_EFFORT, default "low" for Gemini; "off" disables it),
 * which is what keeps them inside the time limit.
 */
export function buildLLMBody(env: Record<string, string | undefined>, baseUrl: string, model: string, prompt: string, withReasoning = true) {
  const maxTokens = Number(env.OPENAI_MAX_TOKENS);
  const body: Record<string, unknown> = {
    model,
    temperature: 0.2,
    max_tokens: Number.isInteger(maxTokens) && maxTokens > 0 ? maxTokens : DEFAULT_MAX_TOKENS,
    messages: [
      { role: "system", content: "You are an expert software quality assurance assistant. Answer directly and concisely in Markdown." },
      { role: "user", content: prompt },
    ],
  };
  const effort = (env.OPENAI_REASONING_EFFORT ?? (isGemini(baseUrl) ? "low" : "")).trim().toLowerCase();
  if (withReasoning && effort && effort !== "off") body.reasoning_effort = effort;
  return body;
}

function friendlyStatus(status: number, detail: string): string {
  if (status === 401 || status === 403) return "The AI provider rejected the API key. Check OPENAI_API_KEY.";
  if (status === 404) return `The AI provider could not find the model or address. Check OPENAI_MODEL and OPENAI_BASE_URL${detail ? ` (${detail})` : ""}.`;
  if (status === 429) return "The AI provider's free usage limit has been reached for now.";
  if (status >= 500) return `The AI provider had a temporary problem (HTTP ${status}).`;
  return `The AI provider returned HTTP ${status}${detail ? `: ${detail}` : ""}.`;
}

/** Short, safe excerpt of a provider error body (its "message" field), for diagnosis. */
async function errorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    const parsed = JSON.parse(text) as { error?: { message?: string } } | { error?: { message?: string } }[];
    const message = Array.isArray(parsed) ? parsed[0]?.error?.message : parsed.error?.message;
    return (message ?? "").replace(/\s+/g, " ").slice(0, 160);
  } catch {
    return "";
  }
}

export async function runLLMWorkspaceTask(request: AIWorkspaceRequest, options: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; timeoutMs?: number } = {}): Promise<AIWorkspaceResponse | null> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const key = env.OPENAI_API_KEY?.trim();
  if (!key) return null;
  const baseUrl = (env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
  const prompt = `You are a careful software QA assistant. Please ${TASK_LABELS[request.task]}.\n\nRules:\n- Use only supplied facts; never invent product behaviour, test execution results, evidence or API contracts.\n- Mark assumptions and missing information explicitly.\n- Keep output practical and clearly structured.\n- Generated tests and scripts are drafts requiring human review.\n- Never ask for or reproduce passwords, access tokens, API keys or real personal data.\n${request.task === "bug-analysis" ? BUG_REPORT_FORMAT : request.task === "test-case-generation" ? TEST_CASE_AI_FORMAT : request.task === "requirement-analysis" ? REQUIREMENT_AI_FORMAT : ""}\nFramework: ${request.framework ?? "not applicable"}\nContext: ${request.context ?? "none"}\nInput:\n${request.input}`;
  const deadline = Date.now() + (options.timeoutMs ?? LLM_TIMEOUT_MS);

  const call = async (withReasoning: boolean) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new AIProviderError("The AI took too long to answer.");
    try {
      return await fetchImpl(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(buildLLMBody(env, baseUrl, model, prompt, withReasoning)),
        signal: AbortSignal.timeout(remaining),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new AIProviderError("The AI took too long to answer.");
      throw new AIProviderError("The AI provider could not be reached.");
    }
  };

  let response = await call(true);
  // A provider that does not accept the thinking setting: ask once more without it.
  if (response.status === 400 && "reasoning_effort" in buildLLMBody(env, baseUrl, model, prompt, true)) {
    const detail = await errorDetail(response);
    if (/reason/i.test(detail) || !detail) response = await call(false);
    else throw new AIProviderError(friendlyStatus(400, detail));
  }
  if (!response.ok) throw new AIProviderError(friendlyStatus(response.status, await errorDetail(response)));
  const data = (await response.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new AIProviderError("The AI provider returned an empty answer.");
  return { task: request.task, provider: "openai-compatible", title: "AI-generated QA assistance", content, caveat: "LLM-generated draft. Verify all requirements, expected results, severity suggestions and code before use." };
}
