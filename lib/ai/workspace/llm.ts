import type { AIWorkspaceRequest, AIWorkspaceResponse } from "./types";

const TASK_LABELS: Record<AIWorkspaceRequest["task"], string> = {
  "requirement-analysis": "analyse the software requirement and identify testable statements, ambiguities and clarification questions",
  "test-case-generation": "generate structured positive, negative, boundary and permission test cases with steps and expected results",
  "test-case-review": "review the supplied test cases for coverage gaps, ambiguity, missing expected results and possible duplicates",
  "bug-analysis": "turn the supplied observations into a bug report and suggest investigation hypotheses, clearly marking uncertainty",
  "api-test-generation": "generate API test scenarios from the supplied API description, avoiding undocumented assumptions",
  "automation-generation": "draft an automation test template for the selected framework, marking all unknown URLs, locators and assertions as TODOs",
  "result-analysis": "summarise the supplied execution results, identify failure themes and recommend follow-up without inventing counts",
};

export async function runLLMWorkspaceTask(request: AIWorkspaceRequest): Promise<AIWorkspaceResponse | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const prompt = `You are a careful software QA assistant. Please ${TASK_LABELS[request.task]}.\n\nRules:\n- Use only supplied facts; never invent product behaviour, test execution results, evidence or API contracts.\n- Mark assumptions and missing information explicitly.\n- Keep output practical and clearly structured.\n- Generated tests and scripts are drafts requiring human review.\n- Never ask for or reproduce passwords, access tokens, API keys or real personal data.\n\nFramework: ${request.framework ?? "not applicable"}\nContext: ${request.context ?? "none"}\nInput:\n${request.input}`;
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, temperature: 0.2, messages: [{ role: "system", content: "You are an expert software quality assurance assistant." }, { role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(45_000),
  });
  if (response.status === 429) throw new Error("The AI provider's free usage limit has been reached for now. Try again in a few minutes, or untick \"Use configured external LLM\" to use Local rules.");
  if (!response.ok) throw new Error(`AI provider returned HTTP ${response.status}. Check the configured provider, model and API key.`);
  const data = await response.json() as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error("AI provider returned an empty response.");
  return { task: request.task, provider: "openai-compatible", title: "AI-generated QA assistance", content, caveat: "LLM-generated draft. Verify all requirements, expected results, severity suggestions and code before use." };
}
