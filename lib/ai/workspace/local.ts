import type { AIWorkspaceRequest, AIWorkspaceResponse, AIWorkspaceTask } from "./types";

const cleanLines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
const sentences = (value: string) => value.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 8);
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "feature";

function scenarios(input: string): string[] {
  const source = sentences(input);
  const subject = source[0] ?? input.trim();
  return [
    `Verify the expected successful behaviour for: ${subject}`,
    `Verify the behaviour when required input is missing.`,
    `Verify the behaviour when invalid input is provided.`,
    `Verify boundary values and maximum/minimum permitted values.`,
    `Verify the behaviour for an unauthenticated or unauthorised user, where applicable.`,
    `Verify validation, error messaging and recovery after a failed attempt.`,
    `Verify the feature remains usable on supported viewport sizes and browsers.`,
  ];
}

function generateCases(input: string): string {
  const lines = scenarios(input);
  return [
    "| ID | Scenario | Steps / data to consider | Expected result | Priority |",
    "|---|---|---|---|---|",
    ...lines.map((line, i) => `| TC-${String(i + 1).padStart(3, "0")} | ${line} | Prepare the relevant test data, perform the action, and capture the result. | Behaviour matches the approved requirement; no unexpected error occurs. | ${i < 2 ? "High" : "Medium"} |`),
    "",
    "Review these draft cases against the complete acceptance criteria before execution. The local generator uses general QA heuristics and does not infer undocumented business rules.",
  ].join("\n");
}

function analyzeRequirement(input: string): string {
  const lines = cleanLines(input);
  const bullets = lines.filter((line) => /\b(shall|must|required|should|allow|enable|display|provide|prevent|only|when|if)\b/i.test(line));
  const ambiguities = lines.filter((line) => /\b(fast|easy|user-friendly|appropriate|normal|quickly|etc\.?|and so on|as needed)\b/i.test(line));
  return [
    "## Requirement summary\n" + (sentences(input).slice(0, 5).map((s) => `- ${s}`).join("\n") || "- No readable requirement statements were identified."),
    "## Candidate requirements\n" + (bullets.map((s) => `- ${s}`).join("\n") || "- No explicit requirement keywords found; review the source manually."),
    "## Clarifications to request\n" + (ambiguities.map((s) => `- Define measurable acceptance criteria for: ${s}`).join("\n") || "- No obvious vague terms detected by the local rules. This is not proof that the requirement is complete."),
    "## Suggested QA checks\n" + scenarios(input).map((s) => `- ${s}`).join("\n"),
  ].join("\n\n");
}

function reviewCases(input: string): string {
  const lines = cleanLines(input);
  const duplicateGroups: string[] = [];
  const seen = new Map<string, string>();
  for (const line of lines) {
    // Compare without a leading test case ID ("TC1", "TC-001", "TC_12:", "1.", "| TC-003 |"), so cases that differ only
    // in their ID are still recognised as duplicates.
    // An ID is letters joined to digits ("TC1", "TC-001", "TC_12") or a plain number, never a word, space, number
    // ("Verify 2 items").
    const withoutId = line.replace(/^\s*\|?\s*(?:[a-z]{1,8}[_-]?\d+[a-z]?|\d+)\s*[|.):-]*\s+/i, "");
    const key = withoutId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 90);
    if (key.length > 12 && seen.has(key)) duplicateGroups.push(`- Possible duplicate: “${line}” resembles “${seen.get(key)}”.`);
    else if (key.length > 12) seen.set(key, line);
  }
  const missing: string[] = [];
  if (!lines.some((x) => /negative|invalid|incorrect|missing|required/i.test(x))) missing.push("- Add negative and invalid-input coverage.");
  if (!lines.some((x) => /boundary|minimum|maximum|limit/i.test(x))) missing.push("- Consider boundary-value coverage.");
  if (!lines.some((x) => /expected result|should|verify|assert/i.test(x))) missing.push("- Ensure every test case has an explicit, observable expected result.");
  if (!lines.some((x) => /permission|role|unauthor|access/i.test(x))) missing.push("- Consider role and permission coverage where relevant.");
  return ["## Review overview", `- ${lines.length} non-empty lines were inspected.`, "- This local review uses keyword heuristics; it does not understand the full business context.", "\n## Potential duplicate cases", ...(duplicateGroups.length ? duplicateGroups : ["- No exact normalized duplicates detected."]), "\n## Coverage gaps to consider", ...(missing.length ? missing : ["- The basic keyword checks did not identify the listed common gaps."]), "\n## Reviewer checklist", "- Confirm traceability to a requirement or acceptance criterion.", "- Confirm preconditions, test data, steps and expected result are unambiguous.", "- Confirm tests are independent, repeatable and safe to execute."].join("\n");
}

function bugAnalysis(input: string): string {
  const text = input.toLowerCase();
  const severity = /data loss|security|payment|checkout|cannot log.?in|application crash|500|production down/.test(text) ? "Potentially High/Critical" : /error|failed|exception|timeout|not working/.test(text) ? "Potentially Medium" : "Undetermined";
  const cause = /timeout|timed out/.test(text) ? "Possible timing, network, or slow-response issue." : /401|403|unauthorized|forbidden/.test(text) ? "Possible authentication or authorization issue." : /404|not found/.test(text) ? "Possible missing route or resource." : /500|server error/.test(text) ? "Possible server-side failure." : "Insufficient evidence to suggest a likely cause.";
  return ["## Structured bug report", `**Title:** ${input.trim().split(/\r?\n/)[0]?.slice(0, 120) || "Unexpected application behaviour"}`, "**Description:** Record the observed behaviour, affected environment and user impact.", "**Steps to reproduce:**\n1. Record the exact starting URL and user role.\n2. Record each action in order.\n3. Record the input/test data used.\n4. Repeat and note whether the issue is consistent.", "**Expected result:** Describe the requirement-compliant behaviour.", `**Actual result:** ${input.trim() || "Not supplied."}`, `**Suggested severity for human review:** ${severity}`, `**Possible investigation direction:** ${cause}`, "## Evidence still needed", "- Screenshot or screen recording; browser, OS and viewport; timestamp; console/network logs; request/response details with secrets and personal data removed.", "\nDo not treat the suggested severity or cause as confirmed. A tester/triager must verify impact and reproduce the issue."].join("\n\n");
}

function apiCases(input: string): string {
  const endpoint = input.match(/(?:GET|POST|PUT|PATCH|DELETE)\s+\S+/i)?.[0] ?? "API endpoint (method/path not specified)";
  return [`## API test plan for ${endpoint}`, "| ID | Scenario | Expected validation |", "|---|---|---|", "| API-001 | Valid request with valid credentials/data | Expected 2xx status, response schema and business result |", "| API-002 | Missing required field | Validation error; no unintended state change |", "| API-003 | Invalid field format/type | Client error with safe, useful validation details |", "| API-004 | Boundary values | Documented limits are enforced consistently |", "| API-005 | Unauthenticated request | Authentication policy is enforced |", "| API-006 | Insufficient permissions | Access denied; protected data is not disclosed |", "| API-007 | Unsupported HTTP method | Method is rejected according to API contract |", "| API-008 | Malformed JSON / empty body | Safe client error; service remains available |", "| API-009 | Repeated request / idempotency | Behaviour matches the endpoint's idempotency contract |", "| API-010 | Unexpected server condition | Safe server error; no stack trace or secret leakage |", "", "## Details to confirm", `- Supplied input: ${input.trim() || "None"}`, "- Confirm the API contract, auth scheme, required fields, response schema, rate limits and side effects before execution.", "- Do not assume a particular status code unless the API specification defines it."].join("\n");
}

function automation(input: string, framework: AIWorkspaceRequest["framework"]): string {
  const name = slug(input.split(/\r?\n/)[0] || "sample_test");
  if (framework === "selenium-java") return `// Draft Selenium Java / TestNG template. Replace locators and assertions with verified application details.\nimport org.openqa.selenium.*;\nimport org.openqa.selenium.chrome.ChromeDriver;\nimport org.testng.Assert;\nimport org.testng.annotations.*;\n\npublic class ${name.replace(/(^|_)([a-z])/g, (_, __, c) => c.toUpperCase())}Test {\n  private WebDriver driver;\n  @BeforeMethod public void setUp() { driver = new ChromeDriver(); }\n  @Test public void verifyRequirement() {\n    driver.get("https://your-test-environment.example");\n    // TODO: Add steps based on the approved test case: ${input.slice(0, 180).replace(/\n/g, " ")}\n    Assert.assertTrue(driver.getTitle().length() > 0, "Page should have a title");\n  }\n  @AfterMethod(alwaysRun = true) public void tearDown() { if (driver != null) driver.quit(); }\n}`;
  if (framework === "rest-assured-java") return `// Draft Rest Assured / JUnit template. Confirm the API contract before execution.\nimport static io.restassured.RestAssured.given;\nimport static org.hamcrest.Matchers.notNullValue;\nimport org.junit.jupiter.api.Test;\n\nclass ApiGeneratedTest {\n  @Test void verifyApiContract() {\n    given()\n      .baseUri("https://your-api.example")\n      // TODO: Add auth, headers and request body for: ${input.slice(0, 140).replace(/\n/g, " ")}\n    .when()\n      .get("/replace-with-path")\n    .then()\n      .body(notNullValue()); // TODO: Assert contract-defined status and response fields\n  }\n}`;
  return `// Draft Playwright TypeScript test. Replace URL, locators and assertions with verified details.\nimport { test, expect } from "@playwright/test";\n\ntest("${name}", async ({ page }) => {\n  await page.goto("https://your-test-environment.example");\n  // TODO: Implement the approved steps: ${input.slice(0, 180).replace(/\n/g, " ")}\n  await expect(page).toHaveTitle(/.+/);\n});`;
}

function resultAnalysis(input: string): string {
  const counts = [...input.matchAll(/(passed|pass|failed|fail|warning|skipped|not executed)\s*[:=]\s*(\d+)/gi)].map((m) => `${m[1]}: ${m[2]}`);
  const errors = cleanLines(input).filter((line) => /fail|error|exception|timeout|warning/i.test(line));
  return ["## Execution summary", counts.length ? counts.map((x) => `- ${x}`).join("\n") : "- No structured result counts detected. Provide counts such as Passed: 12, Failed: 2, Warning: 1.", "\n## Failure signals", errors.length ? errors.slice(0, 20).map((x) => `- ${x}`).join("\n") : "- No obvious failure keywords found in the supplied text.", "\n## Recommended follow-up", "- Investigate failures using the original test evidence and reproduce them.", "- Separate product defects from environment, test-data and automation issues.", "- Rerun only after recording the cause and preserving the original run evidence.", "- This analysis is based only on the text supplied; it does not query your test-run database."].join("\n");
}

export function runLocalWorkspaceTask(request: AIWorkspaceRequest): AIWorkspaceResponse {
  const map: Record<AIWorkspaceTask, { title: string; run: () => string }> = {
    "requirement-analysis": { title: "Requirement analysis", run: () => analyzeRequirement(request.input) },
    "test-case-generation": { title: "Generated test cases", run: () => generateCases(request.input) },
    "test-case-review": { title: "Test case review", run: () => reviewCases(request.input) },
    "bug-analysis": { title: "Bug analysis", run: () => bugAnalysis(request.input) },
    "api-test-generation": { title: "API test scenarios", run: () => apiCases(request.input) },
    "automation-generation": { title: "Automation script draft", run: () => automation(request.input, request.framework) },
    "result-analysis": { title: "Test result analysis", run: () => resultAnalysis(request.input) },
  };
  const selected = map[request.task];
  return { task: request.task, provider: "local-rules", title: selected.title, content: selected.run(), caveat: "Local heuristic mode: output is a draft suggestion, not verified test evidence. Review it against the project requirements before use." };
}
