import { normalizeValue, PRIORITIES, TEST_CASE_SHEET, TEST_CATEGORIES, TEST_TYPES, type WorkspaceTable } from "./table-schema";

/**
 * Test Case Generator (Simple / Standard / Detailed formats share one set of fields). Local rules derive cases from the
 * requirement text; the AI returns the same fields as JSON. Execution fields (Status, Actual Result, Defect ID) are never
 * filled in by the generator.
 */

type Row = Record<string, string>;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const endStop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const lowerFirst = (s: string) => (s && !/^[A-Z]{2}/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const titleCase = (s: string) => s.replace(/\b([a-z])/g, (c) => c.toUpperCase());
/** Upper limit on generated test cases, so very long input cannot freeze the table. */
export const MAX_TEST_CASES = 200;
const steps = (list: string[]) => list.map((s, i) => `${i + 1}. ${s}`).join("\n");

/** Recognised features → module names (first match wins). */
const FEATURES: [RegExp, string][] = [
  [/\blog ?out|sign ?out/i, "Logout"], [/\bpassword reset|reset (?:their |the |your )?password|forgot password/i, "Password Reset"],
  [/\blog ?in|sign ?in/i, "Login"], [/\bsign ?up|regist(?:er|ration)/i, "Registration"], [/\bcheckout/i, "Checkout"],
  [/\bcart|basket/i, "Cart"], [/\bpayment/i, "Payment"], [/\bsearch/i, "Search"], [/\bcontact form|contact us/i, "Contact Form"],
  [/\bnewsletter|subscribe/i, "Newsletter"], [/\bprofile|account settings/i, "Profile"], [/\bupload/i, "File Upload"],
  [/\bfilter|sort/i, "Filter & Sort"], [/\bdashboard/i, "Dashboard"], [/\bcoupon|discount|promo/i, "Coupon"],
];

export function detectModule(text: string): string {
  const explicit = /^\s*module\s*:\s*(.+)$/im.exec(text)?.[1];
  if (explicit) return clean(explicit).replace(/[.]+$/, "");
  for (const [re, name] of FEATURES) if (re.test(text)) return name;
  const named = /\b((?:[a-z]+\s){0,2}[a-z]+)\s+(?:page|button|form|screen|feature|module|section|menu|link|icon)\b/i.exec(text)?.[1];
  return named ? titleCase(named) : "General";
}

/** A statement describes behaviour (and so becomes a test case) only when it says what happens or must happen. */
const BEHAVIOUR = /\b(is|are|must|should|can|cannot|will|shall|may|returns?|shows?|ends?|opens?|closes?|displays?|allows?|sends?|redirects?|appears?|works?|loads?|saves?|expires?|logs?|navigates?|accepts?|rejects?|requires?|prevents?|blocks?|validates?|creates?|deletes?|updates?|receives?)\b/i;

/** Requirement statements, each with its requirement ID when the input gives one ("REQ-001: …"). */
export function statements(text: string): { req?: string; text: string }[] {
  const out: { req?: string; text: string }[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    if (/^(?:module|feature)\s*:/i.test(line)) continue;
    const ref = /^([A-Z]{2,6}[-_]?\d+)\s*[:.)-]\s*(.+)$/.exec(line);
    const body = clean(ref ? ref[2] : line.replace(/^[-*•\d.)\s]+/, ""));
    for (const s of body.split(/(?<=[.!?;])\s+/).map((x) => x.replace(/[;]$/, "").trim()).filter((x) => x.length > 8 && BEHAVIOUR.test(x))) out.push({ req: ref?.[1], text: s });
  }
  return out;
}

/** Local rules: positive cases from each statement plus negative, boundary, edge, security and UI cases. */
export function buildTestCaseTable(input: string, context = ""): WorkspaceTable {
  const all = `${input}\n${context}`;
  const moduleName = detectModule(all);
  const t = all.toLowerCase();
  const rows: Row[] = [];
  const featureName = clean(/^\s*feature\s*:\s*(.+)$/im.exec(all)?.[1] ?? "").replace(/[.]+$/, "") || moduleName;
  const seen = new Set<string>();
  const add = (r: Omit<Row, "id" | "module" | "status" | "actual" | "defect">) => {
    const key = r.scenario.toLowerCase();
    if (seen.has(key) || rows.length >= MAX_TEST_CASES) return;
    seen.add(key);
    rows.push({ id: "", module: moduleName, status: "Not Executed", actual: "", defect: "", ...r });
  };
  const pre = /log ?out|account|profile|dashboard|checkout|cart/.test(t) ? "User is logged in." : "Application is accessible.";
  const open = `Open the ${moduleName === "General" ? "application" : `${moduleName} feature`}.`;

  for (const [i, s] of statements(input).entries()) {
    add({
      scenario: `Verify that ${lowerFirst(s.text.replace(/[.!?]+$/, ""))}`,
      preconditions: pre,
      steps: steps([open, `Perform the action described: ${lowerFirst(s.text.replace(/[.!?]+$/, ""))}.`, "Observe the result."]),
      testData: "Valid test data",
      expected: endStop(s.text.charAt(0).toUpperCase() + s.text.slice(1)),
      priority: i === 0 ? "High" : "Medium",
      type: "Positive",
      feature: featureName,
      category: "Functional",
      remarks: s.req ? `Requirement: ${s.req}` : `Derived from requirement statement ${i + 1}`,
    });
  }

  const hasInput = /\b(field|form|enter|input|email|password|name|phone|type|submit|search|coupon|code|quantity)\b/.test(t);
  if (hasInput) {
    add({ scenario: `Verify ${moduleName} with required fields left empty`, preconditions: pre, steps: steps([open, "Leave the required fields empty.", "Submit the action."]), testData: "Empty values", expected: "A clear validation message is shown and the action is not completed.", priority: "High", type: "Negative", feature: "Input validation", category: "Functional", remarks: "" });
    add({ scenario: `Verify ${moduleName} with invalid input`, preconditions: pre, steps: steps([open, "Enter invalid values (wrong format, special characters).", "Submit the action."]), testData: "Invalid format, e.g. test@, 123, <script>", expected: "Invalid input is rejected with a clear error message; no data is saved.", priority: "High", type: "Negative", feature: "Input validation", category: "Functional", remarks: "" });
  } else {
    add({ scenario: `Verify ${moduleName} when the action fails or is interrupted`, preconditions: pre, steps: steps([open, "Interrupt the action (e.g. lose the network connection) and retry."]), testData: "N/A", expected: "A clear error message is shown and the application stays usable.", priority: "Medium", type: "Negative", feature: "Error handling", category: "Functional", remarks: "" });
  }

  for (const m of all.matchAll(/(\d+)\s*(?:to|-|–)\s*(\d+)\s*([a-z]+)?/gi)) {
    add({ scenario: `Verify ${moduleName} at the limits ${m[1]} and ${m[2]}${m[3] ? ` ${m[3]}` : ""}`, preconditions: pre, steps: steps([open, `Use the minimum value (${m[1]}), then the maximum value (${m[2]}).`, `Use values just outside the range (${Number(m[1]) - 1} and ${Number(m[2]) + 1}).`]), testData: `${Number(m[1]) - 1}, ${m[1]}, ${m[2]}, ${Number(m[2]) + 1}`, expected: "Values inside the range are accepted; values outside it are rejected with a clear message.", priority: "Medium", type: "Boundary", feature: "Limits", category: "Functional", remarks: "" });
  }
  for (const m of all.matchAll(/(?:after|within|up to|maximum(?: of)?|max(?:imum)?|at most|at least|minimum(?: of)?|min)\s+(\d+)\s*([a-z]+)/gi)) {
    add({ scenario: `Verify ${moduleName} at the limit of ${m[1]} ${m[2]}`, preconditions: pre, steps: steps([open, `Test exactly at ${m[1]} ${m[2]}.`, `Test just below and just above ${m[1]} ${m[2]}.`]), testData: `${Number(m[1]) - 1}, ${m[1]}, ${Number(m[1]) + 1} ${m[2]}`, expected: `Behaviour changes exactly at ${m[1]} ${m[2]} as specified.`, priority: "Medium", type: "Boundary", feature: "Limits", category: "Functional", remarks: "" });
  }

  add({ scenario: `Verify ${moduleName} after page refresh and browser Back`, preconditions: pre, steps: steps([open, "Complete the action.", "Refresh the page, then use the browser Back button."]), testData: "N/A", expected: "No duplicate action, stale data or error; the state shown is correct.", priority: "Medium", type: "Edge", feature: "Navigation", category: "Functional", remarks: "" });
  add({ scenario: `Verify ${moduleName} when the action is triggered twice quickly`, preconditions: pre, steps: steps([open, "Trigger the action twice in quick succession (e.g. double-click)."]), testData: "N/A", expected: "The action is performed only once.", priority: "Low", type: "Edge", feature: "Duplicate actions", category: "Functional", remarks: "" });
  if (/log ?in|log ?out|session|account|password|permission|role|admin|user/.test(t)) {
    add({ scenario: `Verify ${moduleName} cannot be accessed by an unauthenticated or unauthorised user`, preconditions: "User is not logged in, or has insufficient permissions.", steps: steps(["Open the feature's URL directly without logging in.", "Repeat with a user that lacks permission."]), testData: "No session / low-privilege user", expected: "Access is denied or the user is redirected to log in; no protected data is shown.", priority: "High", type: "Negative", feature: "Access control", category: "Security", remarks: "" });
  }
  add({ scenario: `Verify ${moduleName} on mobile and desktop screen sizes`, preconditions: pre, steps: steps([open, "Repeat the main scenario at 375 px (mobile) and 1366 px (desktop) width."]), testData: "Viewports: 375×812, 1366×768", expected: "Layout is usable with no overlapping or cut-off elements.", priority: "Low", type: "Positive", feature: "Responsive layout", category: "UI", remarks: "" });

  rows.forEach((r, i) => (r.id = `TC-${String(i + 1).padStart(3, "0")}`));
  return { title: "Test Cases", sheets: [{ name: "Test Cases", ...TEST_CASE_SHEET, rows }] };
}

/** Instructions given to the AI: exact JSON keys, values and rules. */
export const TEST_CASE_AI_FORMAT = `\n\nOutput format: return ONLY a JSON array (no prose, no code fence). Each item is one test case object with exactly these string keys:
"id" (TC-001, TC-002, …), "module", "feature", "scenario", "preconditions", "steps" (numbered lines separated by \\n), "testData", "expected", "priority" (${PRIORITIES.join(" | ")}), "type" (${TEST_TYPES.join(" | ")}), "category" (${TEST_CATEGORIES.join(" | ")}), "remarks".
Cover positive, negative, boundary and edge cases, plus security or UI cases where relevant. Group related cases by module. If the input gives requirement IDs (e.g. REQ-001), put "Requirement: REQ-001" in remarks. Never invent execution results.`;

/** Reads the AI answer as test cases; null when it is not a usable JSON array. */
export function parseTestCaseTable(text: string, fallbackModule = "General"): WorkspaceTable | null {
  const json = /\[[\s\S]*\]/.exec(text.replace(/```(?:json)?/gi, ""))?.[0];
  if (!json) return null;
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(data) || !data.length) return null;
  const str = (v: unknown) => (Array.isArray(v) ? v.map((x, i) => (/^\d+\./.test(String(x)) ? String(x) : `${i + 1}. ${x}`)).join("\n") : String(v ?? "")).trim();
  const rows: Row[] = data
    .filter((d): d is Record<string, unknown> => !!d && typeof d === "object")
    .map((d, i) => ({
      id: `TC-${String(i + 1).padStart(3, "0")}`,
      module: str(d.module) || fallbackModule,
      scenario: str(d.scenario ?? d.title),
      preconditions: str(d.preconditions),
      steps: str(d.steps),
      testData: str(d.testData ?? d.test_data),
      expected: str(d.expected ?? d.expectedResult),
      priority: normalizeValue(d.priority, PRIORITIES, "Medium"),
      type: normalizeValue(d.type ?? d.testType, TEST_TYPES, "Positive"),
      // An AI that puts the category in "type" (e.g. "Security") still gets the right category.
      category: normalizeValue(d.category ?? d.testCategory ?? (normalizeValue(d.type, TEST_CATEGORIES, "") || undefined), TEST_CATEGORIES, "Functional"),
      feature: str(d.feature) || str(d.module) || fallbackModule,
      status: "Not Executed",
      actual: "",
      defect: "",
      remarks: str(d.remarks),
    }))
    .filter((r) => r.scenario && r.expected)
    .slice(0, MAX_TEST_CASES);
  return rows.length ? { title: "Test Cases", sheets: [{ name: "Test Cases", ...TEST_CASE_SHEET, rows }] } : null;
}
