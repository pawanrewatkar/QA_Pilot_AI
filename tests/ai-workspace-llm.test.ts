import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AIProviderError, buildLLMBody, runLLMWorkspaceTask } from "@/lib/ai/workspace/llm";
import { resetAIUsage } from "@/lib/ai/workspace/usage-limit";

vi.mock("@/lib/server/db", () => ({
  routeDb: async () => ({ db: {}, identity: { ownerId: "user-1", source: "local" } }),
}));

const GEMINI = { OPENAI_API_KEY: "test-key", OPENAI_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai/", OPENAI_MODEL: "gemini-2.5-flash-lite" };
const request = { task: "test-case-generation" as const, input: "Users can log out from any page using the Logout button." };
const ok = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
const fail = (status: number, message = "") => new Response(JSON.stringify({ error: { message } }), { status });

describe("external AI provider", () => {
  it("returns the AI answer and sends a capped, fast request (Gemini thinks briefly)", async () => {
    const fetchImpl = vi.fn(async () => ok("| TC-001 | Logout from dashboard |"));
    const result = await runLLMWorkspaceTask(request, { env: GEMINI, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result).toMatchObject({ provider: "openai-compatible", content: "| TC-001 | Logout from dashboard |" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"); // trailing slash handled
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ model: "gemini-2.5-flash-lite", max_tokens: 8192, reasoning_effort: "low" });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
  });

  it("does not send the thinking setting to non-Gemini providers unless configured", () => {
    expect(buildLLMBody({}, "https://api.openai.com/v1", "gpt-4o-mini", "p")).not.toHaveProperty("reasoning_effort");
    expect(buildLLMBody({ OPENAI_REASONING_EFFORT: "medium" }, "https://api.openai.com/v1", "m", "p")).toMatchObject({ reasoning_effort: "medium" });
    expect(buildLLMBody({ OPENAI_REASONING_EFFORT: "off" }, GEMINI.OPENAI_BASE_URL, "m", "p")).not.toHaveProperty("reasoning_effort");
    expect(buildLLMBody({ OPENAI_MAX_TOKENS: "1500" }, GEMINI.OPENAI_BASE_URL, "m", "p")).toMatchObject({ max_tokens: 1500 });
  });

  it("retries once without the thinking setting when the provider rejects it", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(fail(400, "Unknown name \"reasoning_effort\"")).mockResolvedValueOnce(ok("answer"));
    const result = await runLLMWorkspaceTask(request, { env: GEMINI, fetchImpl });
    expect(result?.content).toBe("answer");
    expect(JSON.parse(String((fetchImpl.mock.calls[1] as [string, RequestInit])[1].body))).not.toHaveProperty("reasoning_effort");
  });

  it("explains slow, missing-model, wrong-key, limit and provider errors in plain words", async () => {
    const slow = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason))));
    await expect(runLLMWorkspaceTask(request, { env: GEMINI, fetchImpl: slow as unknown as typeof fetch, timeoutMs: 50 })).rejects.toThrow(/took too long/);
    await expect(runLLMWorkspaceTask(request, { env: GEMINI, fetchImpl: vi.fn(async () => fail(404, "models/gemini-2.0-flash is not found")) })).rejects.toThrow(/OPENAI_MODEL.*not found/);
    await expect(runLLMWorkspaceTask(request, { env: GEMINI, fetchImpl: vi.fn(async () => fail(403)) })).rejects.toThrow(/rejected the API key/);
    await expect(runLLMWorkspaceTask(request, { env: GEMINI, fetchImpl: vi.fn(async () => fail(429)) })).rejects.toThrow(/free usage limit/);
    await expect(runLLMWorkspaceTask(request, { env: GEMINI, fetchImpl: vi.fn(async () => fail(503)) })).rejects.toThrow(/temporary problem/);
    await expect(runLLMWorkspaceTask(request, { env: GEMINI, fetchImpl: vi.fn(async () => ok("")) })).rejects.toBeInstanceOf(AIProviderError);
    await expect(runLLMWorkspaceTask(request, { env: { ...GEMINI, OPENAI_API_KEY: "" }, fetchImpl: vi.fn() })).resolves.toBeNull();
  });
});

describe("AI workspace route always answers", () => {
  const saved = { ...process.env };
  beforeEach(() => resetAIUsage());
  afterEach(() => {
    process.env = { ...saved };
    vi.unstubAllGlobals();
  });
  const post = async (body: unknown) => {
    const { POST } = await import("@/app/api/ai-workspace/route");
    const res = await POST(new Request("http://localhost/api/ai-workspace", { method: "POST", body: JSON.stringify(body) }));
    return { status: res.status, json: (await res.json()) as { provider?: string; content?: string; notice?: string; error?: string } };
  };

  it("falls back to Local rules with a notice when the AI is not configured or fails, for every tool", async () => {
    delete process.env.OPENAI_API_KEY;
    const tasks = ["requirement-analysis", "test-case-generation", "test-case-review", "bug-analysis", "api-test-generation", "automation-generation", "result-analysis"];
    for (const task of tasks) {
      const { status, json } = await post({ task, input: "Users can log out from any page using the Logout button.", useExternalAI: true });
      expect(status, task).toBe(200);
      expect(json.provider, task).toBe("local-rules");
      expect(json.content?.length, task).toBeGreaterThan(50);
      expect(json.notice, task).toMatch(/not configured.*Local rules result instead/);
    }
    Object.assign(process.env, GEMINI);
    vi.stubGlobal("fetch", vi.fn(async () => fail(404, "models/x is not found")));
    const failed = await post({ task: "bug-analysis", input: "Logout button does nothing on the cart page", useExternalAI: true });
    expect(failed).toMatchObject({ status: 200, json: { provider: "local-rules", notice: expect.stringMatching(/could not find the model/) } });
  });

  it("returns the AI answer when the provider responds, and Local rules when AI is not requested", async () => {
    Object.assign(process.env, GEMINI);
    vi.stubGlobal("fetch", vi.fn(async () => ok("AI answer")));
    expect(await post({ task: "requirement-analysis", input: "Users can log out from any page.", useExternalAI: true })).toMatchObject({ status: 200, json: { provider: "openai-compatible", content: "AI answer" } });
    expect(await post({ task: "test-case-generation", input: "Users can log out from any page." })).toMatchObject({ status: 200, json: { provider: "local-rules" } });
  });
});
