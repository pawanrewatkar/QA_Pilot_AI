import ExcelJS from "exceljs";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/lib/ai/workspace/table-schema";
import { columnsFor, TEST_CASE_SHEET, type OutputFormat } from "@/lib/ai/workspace/table-schema";
import { buildTestCaseTable, detectModule, parseTestCaseTable } from "@/lib/ai/workspace/test-case-generator";
import { resetAIUsage } from "@/lib/ai/workspace/usage-limit";

vi.mock("@/lib/server/db", () => ({ routeDb: async () => ({ db: {}, identity: { ownerId: "user-1", source: "local" } }) }));

const LABELS: Record<OutputFormat, string[]> = {
  simple: ["Test Case ID", "Module", "Test Scenario", "Test Steps", "Expected Result", "Status", "Remarks"],
  standard: ["Test Case ID", "Module", "Test Scenario", "Preconditions", "Test Steps", "Test Data", "Expected Result", "Priority", "Test Type", "Status", "Actual Result"],
  detailed: ["Test Case ID", "Module", "Feature", "Test Scenario", "Preconditions", "Test Steps", "Test Data", "Expected Result", "Priority", "Test Type", "Test Category", "Actual Result", "Execution Status", "Defect ID", "Remarks"],
};
const labels = (format: OutputFormat) => columnsFor(TEST_CASE_SHEET, format).map((c) => c.label);

describe("Output formats", () => {
  it("every tool's Simple, Standard and Detailed format uses only defined, unique columns", () => {
    const sheets = Object.entries(schema).filter(([name]) => name.endsWith("_SHEET")) as [string, typeof TEST_CASE_SHEET][];
    expect(sheets.map(([name]) => name).sort()).toEqual(["API_TEST_SHEET", "AUTOMATION_SHEET", "REQUIREMENT_SHEET", "RESULT_SHEET", "REVIEW_SHEET", "TEST_CASE_SHEET"]);
    for (const [, sheet] of sheets) {
      for (const format of ["simple", "standard", "detailed"] as const) {
        const keys = sheet.formats[format].map((item) => (typeof item === "string" ? item : item[0]));
        expect(columnsFor(sheet, format).length).toBe(keys.length);
        expect(new Set(keys).size).toBe(keys.length);
      }
    }
    expect(columnsFor(schema.API_TEST_SHEET, "simple").at(-1)!.label).toBe("Expected Result");
    expect(columnsFor(schema.RESULT_SHEET, "simple").at(-1)!.label).toBe("Overall Status");
  });
});

describe("Test Case Generator", () => {
  it("uses the exact column names of each format and never pre-fills execution results", () => {
    for (const format of ["simple", "standard", "detailed"] as const) expect(labels(format)).toEqual(LABELS[format]);
    const t = buildTestCaseTable("REQ-001: Logout button in the header. After logout the user returns to the login page.\nREQ-002: The session ends and the Back button must not show account pages.");
    const rows = t.sheets[0].rows;
    expect(rows.map((r) => r.id)).toEqual(rows.map((_, i) => `TC-${String(i + 1).padStart(3, "0")}`));
    expect(rows.every((r) => r.status === "Not Executed" && r.actual === "" && r.defect === "")).toBe(true);
    expect(rows.every((r) => r.module === "Logout")).toBe(true);
    expect(rows.some((r) => r.scenario.startsWith("Verify that logout button"))).toBe(false); // a description, not behaviour
    expect(rows.filter((r) => r.type === "Positive" && r.category === "Functional").map((r) => r.remarks)).toEqual(["Requirement: REQ-001", "Requirement: REQ-002"]);
    expect(new Set(rows.map((r) => r.type))).toEqual(new Set(["Positive", "Negative", "Edge"]));
    expect(new Set(rows.map((r) => r.category))).toEqual(new Set(["Functional", "Security", "UI"]));
    expect(rows.find((r) => r.category === "Security")).toMatchObject({ type: "Negative", feature: "Access control" });
    expect(buildTestCaseTable("Module: Shop\nFeature: Coupon codes\nUsers can apply one coupon.").sheets[0].rows[0]).toMatchObject({ module: "Shop", feature: "Coupon codes" });
  });

  it("adds boundary cases for ranges and limits, and negative input cases for forms", () => {
    const rows = buildTestCaseTable("Quantity must be 1 to 10 items. The reset link expires after 30 minutes. Users enter their email.").sheets[0].rows;
    expect(rows.filter((r) => r.type === "Boundary").map((r) => r.testData)).toEqual(["0, 1, 10, 11", "29, 30, 31 minutes"]);
    expect(rows.filter((r) => r.type === "Negative" && r.feature === "Input validation").length).toBe(2);
    expect(detectModule("Module: Checkout Flow\nUsers pay")).toBe("Checkout Flow");
    expect(detectModule("Users can reset their password by email")).toBe("Password Reset");
  });

  it("reads the AI's JSON answer, normalises values and refuses fake execution results", () => {
    const ai = "```json\n" + JSON.stringify([
      { id: "X1", module: "Logout", scenario: "Logout from header", steps: ["Click Logout", "Observe"], expected: "Login page shown", priority: "HIGH", type: "negative test", status: "Pass", actual: "Worked", defect: "BUG-9" },
      { module: "Logout", scenario: "Logout needs a session", expected: "Redirect to login", type: "Security" },
      { scenario: "", expected: "" },
    ]) + "\n```";
    const t = parseTestCaseTable(ai)!;
    expect(t.sheets[0].rows).toEqual([
      { id: "TC-001", module: "Logout", feature: "Logout", scenario: "Logout from header", preconditions: "", steps: "1. Click Logout\n2. Observe", testData: "", expected: "Login page shown", priority: "High", type: "Negative", category: "Functional", status: "Not Executed", actual: "", defect: "", remarks: "" },
      { id: "TC-002", module: "Logout", feature: "Logout", scenario: "Logout needs a session", preconditions: "", steps: "", testData: "", expected: "Redirect to login", priority: "Medium", type: "Positive", category: "Security", status: "Not Executed", actual: "", defect: "", remarks: "" },
    ]);
    expect(parseTestCaseTable("Here are some ideas: test the logout.")).toBeNull();
    expect(parseTestCaseTable("[not json")).toBeNull();
  });
});

describe("AI workspace route and Excel export", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    vi.unstubAllGlobals();
    resetAIUsage();
  });
  const call = async (body: unknown) => {
    const { POST } = await import("@/app/api/ai-workspace/route");
    const res = await POST(new Request("http://x/api/ai-workspace", { method: "POST", body: JSON.stringify(body) }));
    return (await res.json()) as { provider: string; table?: { sheets: { rows: Record<string, string>[] }[] }; notice?: string };
  };

  it("returns a table from local rules, from AI JSON, and falls back when the AI answer is not a table", async () => {
    const input = { task: "test-case-generation", input: "Users can log out from any page and return to the login page." };
    expect((await call(input)).table?.sheets[0].rows.length).toBeGreaterThan(3);
    Object.assign(process.env, { OPENAI_API_KEY: "k", OPENAI_BASE_URL: "https://api.openai.com/v1" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify([{ scenario: "Logout works", expected: "Login page", priority: "High", type: "Positive" }]) } }] }))));
    const ai = await call({ ...input, useExternalAI: true });
    expect(ai).toMatchObject({ provider: "openai-compatible", table: { sheets: [{ rows: [{ id: "TC-001", status: "Not Executed" }] }] } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "Sure! Test that logout works." } }] }))));
    const fallback = await call({ ...input, useExternalAI: true });
    expect(fallback.provider).toBe("local-rules");
    expect(fallback.notice).toMatch(/could not be read as a test case table/);
    expect(fallback.table?.sheets[0].rows.length).toBeGreaterThan(3);
  });

  it("exports Excel in the chosen format with frozen header, filters and dropdowns; rejects bad input", async () => {
    const { POST } = await import("@/app/api/ai-workspace/export/route");
    const table = buildTestCaseTable("Users can log out from any page and return to the login page.");
    const xlsx = async (format: OutputFormat) => {
      const res = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ table, format }) }));
      expect(res.headers.get("content-disposition")).toMatch(/QA_Test_Cases_\d{4}-\d{2}-\d{2}\.xlsx/);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await res.arrayBuffer()) as ArrayBuffer);
      return wb.getWorksheet("Test Cases")!;
    };
    const detailed = await xlsx("detailed");
    expect((detailed.getRow(1).values as unknown[]).slice(1)).toEqual(LABELS.detailed);
    let dataRows = 0;
    detailed.eachRow((row, n) => { if (n > 1 && row.getCell(1).value) dataRows++; });
    expect(dataRows).toBe(table.sheets[0].rows.length);
    expect(detailed.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(detailed.autoFilter).toBeTruthy();
    expect(detailed.getCell("M2").value).toBe("Not Executed");
    expect(detailed.getCell("M2").dataValidation).toMatchObject({ type: "list", formulae: ['"Not Executed,Pass,Fail,Blocked"'] });
    expect((await xlsx("standard")).getRow(1).values).toEqual([undefined, ...LABELS.standard]);
    expect((await xlsx("simple")).getRow(1).values).toEqual([undefined, ...LABELS.simple]);
    const bad = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ table: { title: "", sheets: [] } }) }));
    expect(bad.status).toBe(400);
  });
});

describe("Security fixes", () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });

  it("caps generated test cases and drops duplicates", async () => {
    const { MAX_TEST_CASES } = await import("@/lib/ai/workspace/test-case-generator");
    const rows = buildTestCaseTable("1 to 2 ".repeat(2800)).sheets[0].rows;
    expect(rows.length).toBeLessThanOrEqual(MAX_TEST_CASES);
    expect(new Set(rows.map((r) => r.scenario)).size).toBe(rows.length);
  });

  it("exports sheets with unsafe or duplicate names instead of failing", async () => {
    const { POST } = await import("@/app/api/ai-workspace/export/route");
    const base = buildTestCaseTable("Users can log out and return to the login page.").sheets[0];
    const table = { title: "T", sheets: [{ ...base, name: "'=cmd|' /C calc'!A0" }, { ...base, name: "Same" }, { ...base, name: "same" }] };
    const res = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ table, format: "simple" }) }));
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await res.arrayBuffer()) as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["=cmd|'  C calc'!A0", "Same", "same 2"]);
  });

  it("blocks internal addresses on the hosted app but keeps localhost for local testing", async () => {
    const { normalizeWebsiteUrl } = await import("@/lib/validation/url");
    delete process.env.VERCEL;
    expect(normalizeWebsiteUrl("http://localhost:3000").ok).toBe(true);
    process.env.VERCEL = "1";
    for (const u of ["http://localhost:3000", "http://127.0.0.1", "http://169.254.169.254/latest", "http://10.0.0.5", "http://192.168.1.1", "http://172.16.0.1", "http://[::1]/"]) expect(normalizeWebsiteUrl(u).ok, u).toBe(false);
    for (const u of ["https://example.com", "http://8.8.8.8", "https://172.32.0.1"]) expect(normalizeWebsiteUrl(u).ok, u).toBe(true);
  });
});

describe("Requirement Analyzer", () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; vi.unstubAllGlobals(); resetAIUsage(); });
  const REQ_LABELS: Record<OutputFormat, string[]> = {
    simple: ["Requirement ID", "Module", "Requirement Description", "Acceptance Criteria", "Priority"],
    standard: ["Requirement ID", "Module", "Requirement Description", "Acceptance Criteria", "Test Scenarios", "Priority", "Ambiguities / Questions"],
    detailed: ["Requirement ID", "Module", "Requirement Title", "Requirement Description", "Business Rules", "Acceptance Criteria", "Positive Scenarios", "Negative Scenarios", "Edge Cases", "Dependencies", "Ambiguities / Questions", "Priority", "Testability"],
  };

  it("uses the exact column names of each format", () => {
    for (const f of ["simple", "standard", "detailed"] as const) expect(columnsFor(schema.REQUIREMENT_SHEET, f).map((c) => c.label)).toEqual(REQ_LABELS[f]);
  });

  it("builds one row per requirement, keeps input IDs and flags vague wording", async () => {
    const { buildRequirementTable } = await import("@/lib/ai/workspace/requirement-analyzer");
    const rows = buildRequirementTable("REQ-007: The reset link must expire after 30 minutes.\nThe login page should load fast.\nUsers can upload a profile photo.").sheets[0].rows;
    expect(rows.map((r) => r.id)).toEqual(["REQ-007", "REQ-001", "REQ-002"]);
    expect(rows[0]).toMatchObject({ priority: "High", testability: "Testable", rules: "Limit: after 30 minutes." });
    expect(rows[0].dependencies).toBe("None identified");
    expect(rows[1]).toMatchObject({ module: "Login", testability: "Partially Testable" });
    expect(rows[1].ambiguities).toContain('"fast"');
    expect(rows[1].ambiguities).toContain("not binding");
    expect(rows[2].dependencies).toContain("File storage");
    expect(buildRequirementTable("hello world nothing here").sheets[0].rows[0]).toMatchObject({ id: "REQ-001", testability: "Not Testable" });
  });

  it("keeps the existing text analysis and adds the table in local mode", async () => {
    const { runLocalWorkspaceTask } = await import("@/lib/ai/workspace/local");
    const result = runLocalWorkspaceTask({ task: "requirement-analysis", input: "The system must allow a registered user to log in." });
    expect(result.content).toContain("Candidate requirements");
    expect(result.table?.sheets[0].rows[0]).toMatchObject({ id: "REQ-001", module: "Login" });
  });

  it("reads the AI's JSON answer and falls back to local rules when it is not a table", async () => {
    const { parseRequirementTable } = await import("@/lib/ai/workspace/requirement-analyzer");
    const t = parseRequirementTable(JSON.stringify([{ id: "req-5", description: "Logout ends the session", priority: "high", testability: "partially", acceptance: ["Session cookie removed", "Login page shown"] }, { description: "" }]))!;
    expect(t.sheets[0].rows).toEqual([expect.objectContaining({ id: "REQ-5", priority: "High", testability: "Partially Testable", acceptance: "1. Session cookie removed\n2. Login page shown" })]);
    expect(parseRequirementTable("Some prose")).toBeNull();

    const { POST } = await import("@/app/api/ai-workspace/route");
    const call = async () => (await (await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ task: "requirement-analysis", input: "Users can log out from any page.", useExternalAI: true }) }))).json()) as { provider: string; notice?: string; table?: { sheets: { rows: Record<string, string>[] }[] } };
    Object.assign(process.env, { OPENAI_API_KEY: "k", OPENAI_BASE_URL: "https://api.openai.com/v1" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify([{ id: "REQ-001", module: "Logout", description: "Users can log out from any page.", priority: "Medium" }]) } }] }))));
    expect(await call()).toMatchObject({ provider: "openai-compatible", table: { sheets: [{ rows: [{ id: "REQ-001", module: "Logout" }] }] } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "Here is my analysis in prose." } }] }))));
    const fallback = await call();
    expect(fallback.provider).toBe("local-rules");
    expect(fallback.notice).toMatch(/requirements table/);
    expect(fallback.table?.sheets[0].rows.length).toBe(1);
  });
});
