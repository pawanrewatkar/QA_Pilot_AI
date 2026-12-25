import { normalizeValue, PRIORITIES, REQUIREMENT_SHEET, type WorkspaceTable } from "./table-schema";
import { detectModule, MAX_TEST_CASES, statements } from "./test-case-generator";

/**
 * Requirement Analyzer (Simple / Standard / Detailed formats share one set of fields). Local rules derive one row per
 * requirement statement; the AI returns the same fields as JSON. Requirement IDs from the input (e.g. REQ-001) are kept
 * so test cases can be traced back to them.
 */

type Row = Record<string, string>;
export const TESTABILITY = ["Testable", "Partially Testable", "Not Testable"] as const;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const noStop = (s: string) => s.replace(/[.!?]+$/, "");
const lowerFirst = (s: string) => (s && !/^[A-Z]{2}/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const list = (items: string[]) => (items.length > 1 ? items.map((s, i) => `${i + 1}. ${s}`).join("\n") : (items[0] ?? ""));

/** Words that make a requirement hard to verify. */
const VAGUE = /\b(fast|quick(?:ly)?|easy|easily|simple|user[- ]friendly|intuitive|appropriate(?:ly)?|normal(?:ly)?|reasonable|efficient(?:ly)?|robust|seamless(?:ly)?|flexible|optimal|minimal|several|many|some|etc\.?|and so on|as needed|if possible|where applicable|secure(?:ly)?|properly|correctly)\b/gi;
const AUTH = /\b(log ?in|log ?out|sign ?in|session|account|password|permission|role|admin|authori[sz]|authenticat)/i;
const INPUT = /\b(field|form|enter|input|email|password|name|phone|submit|search|code|quantity|upload)\b/i;

function dependencies(text: string): string {
  const found = [
    [/\be-?mail/i, "Email service"], [/\bsms|text message/i, "SMS service"], [/\bpayment|card|checkout/i, "Payment gateway"],
    [AUTH, "Authentication / session management"], [/\bupload|file/i, "File storage"], [/\bapi\b|endpoint|integration|third[- ]party/i, "External API / integration"],
    [/\bnotification|push/i, "Notification service"],
  ].filter(([re]) => (re as RegExp).test(text)).map(([, name]) => name as string);
  return found.join(", ") || "None identified";
}

function businessRules(text: string): string {
  const rules: string[] = [];
  for (const m of text.matchAll(/(\d+)\s*(?:to|-|–)\s*(\d+)\s*([a-z]+)?/gi)) rules.push(`Allowed range: ${m[1]} to ${m[2]}${m[3] ? ` ${m[3]}` : ""}.`);
  for (const m of text.matchAll(/\b(after|within|up to|maximum(?: of)?|max|at most|at least|minimum(?: of)?|min)\s+(\d+)\s*([a-z]+)/gi)) rules.push(`Limit: ${m[1].toLowerCase()} ${m[2]} ${m[3]}.`);
  if (/\bonly\b/i.test(text)) rules.push(`Restriction: ${noStop(clean(text))}.`);
  if (/\b(must not|cannot|can't|should not|never)\b/i.test(text)) rules.push("Prohibited behaviour is stated and must be verified as blocked.");
  return rules.join("\n") || "None stated";
}

function ambiguities(text: string): string[] {
  const out = [...new Set([...text.matchAll(VAGUE)].map((m) => m[0].toLowerCase()))].map((w) => `What does "${w}" mean in measurable terms?`);
  if (/\bshould\b/i.test(text) && !/\b(must|shall)\b/i.test(text)) out.push('Is this mandatory? "should" is not binding.');
  if (/\b(expire|timeout|time out|delay|wait|after|within)\b/i.test(text) && !/\d/.test(text)) out.push("What is the exact time limit?");
  if (/\b(error|message|notify|notification|warning)\b/i.test(text) && !/["“']/.test(text)) out.push("What is the exact message text?");
  if (/\b(user|users)\b/i.test(text) && !AUTH.test(text) && !/\b(guest|visitor|registered|admin|customer)\b/i.test(text)) out.push("Which users or roles does this apply to?");
  return out;
}

const priorityOf = (text: string) => (/\b(must|shall|required|security|secure|password|payment)\b/i.test(text) || AUTH.test(text) ? "High" : /\b(may|could|optional|nice to have)\b/i.test(text) ? "Low" : "Medium");

/** Local rules: one row per requirement statement. */
export function buildRequirementTable(input: string, context = ""): WorkspaceTable {
  const fallbackModule = detectModule(`${input}\n${context}`);
  const found = statements(input);
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const s of found) {
    const key = s.text.toLowerCase();
    if (seen.has(key) || rows.length >= MAX_TEST_CASES) continue;
    seen.add(key);
    const text = noStop(s.text);
    const moduleName = detectModule(s.text) === "General" ? fallbackModule : detectModule(s.text);
    const questions = ambiguities(s.text);
    const hasLimit = /\d/.test(s.text);
    const negative = [
      ...(INPUT.test(s.text) ? ["Verify the behaviour with missing or invalid input."] : []),
      ...(AUTH.test(s.text) ? ["Verify that an unauthenticated or unauthorised user cannot perform this action."] : []),
    ];
    if (!negative.length) negative.push("Verify the behaviour when the action fails or is interrupted.");
    const edge = [...(hasLimit ? ["Verify values exactly at, just below and just above each stated limit."] : []), "Verify the behaviour after page refresh, browser Back and repeated actions."];
    const positive = `Verify that ${lowerFirst(text)}.`;
    rows.push({
      id: s.req ?? "",
      module: moduleName,
      title: text.split(" ").slice(0, 8).join(" ").replace(/[,;:]$/, ""),
      description: `${text}.`,
      rules: businessRules(s.text),
      acceptance: list([`Given the preconditions are met, when the described action is performed, then ${lowerFirst(text)}.`, ...(hasLimit ? ["Values at each stated limit are handled exactly as specified."] : [])]),
      scenarios: list([positive, ...negative, ...edge]),
      positive,
      negative: list(negative),
      edge: list(edge),
      dependencies: dependencies(s.text),
      ambiguities: list(questions) || "None identified by local rules",
      priority: priorityOf(s.text),
      testability: questions.some((q) => q.includes("measurable")) ? "Partially Testable" : "Testable",
    });
  }
  if (!rows.length) {
    rows.push({ id: "", module: fallbackModule, title: "Unstructured input", description: clean(input).slice(0, 500), rules: "None stated", acceptance: "", scenarios: "", positive: "", negative: "", edge: "", dependencies: dependencies(input), ambiguities: "No clear requirement statements (what must happen) were found. Rewrite the input as statements such as \"The user must be able to …\".", priority: "Medium", testability: "Not Testable" });
  }
  numberRows(rows);
  return { title: "Requirements", sheets: [{ name: "Requirements", ...REQUIREMENT_SHEET, rows }] };
}

/** Keeps IDs from the input (traceability) and numbers the rest REQ-001, REQ-002, … without duplicates. */
function numberRows(rows: Row[]) {
  const used = new Set<string>();
  let n = 0;
  for (const r of rows) {
    if (/^[A-Z]{2,6}[-_]?\d+$/.test(r.id) && !used.has(r.id)) {
      used.add(r.id);
      continue;
    }
    do r.id = `REQ-${String(++n).padStart(3, "0")}`;
    while (used.has(r.id));
    used.add(r.id);
  }
}

/** Instructions given to the AI: exact JSON keys, values and rules. */
export const REQUIREMENT_AI_FORMAT = `\n\nOutput format: return ONLY a JSON array (no prose, no code fence). Each item is one requirement object with exactly these string keys:
"id" (keep IDs given in the input such as REQ-001; otherwise REQ-001, REQ-002, …), "module", "title" (short), "description", "rules" (business rules), "acceptance" (acceptance criteria, numbered lines separated by \\n), "scenarios" (test scenarios, numbered lines), "positive", "negative", "edge" (positive scenarios, negative scenarios, edge cases; numbered lines), "dependencies", "ambiguities" (open questions; "None" if there are none), "priority" (${PRIORITIES.join(" | ")}), "testability" (${TESTABILITY.join(" | ")}).
Split the input into one item per distinct requirement. Use only facts from the input; list anything unclear or missing under ambiguities instead of assuming it.`;

/** Reads the AI answer as requirements; null when it is not a usable JSON array. */
export function parseRequirementTable(text: string, fallbackModule = "General"): WorkspaceTable | null {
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
    .map((d) => ({
      id: str(d.id).toUpperCase(),
      module: str(d.module) || fallbackModule,
      title: str(d.title),
      description: str(d.description ?? d.requirement),
      rules: str(d.rules ?? d.businessRules),
      acceptance: str(d.acceptance ?? d.acceptanceCriteria),
      scenarios: str(d.scenarios ?? d.testScenarios),
      positive: str(d.positive ?? d.positiveScenarios),
      negative: str(d.negative ?? d.negativeScenarios),
      edge: str(d.edge ?? d.edgeCases),
      dependencies: str(d.dependencies),
      ambiguities: str(d.ambiguities ?? d.questions),
      priority: normalizeValue(d.priority, PRIORITIES, "Medium"),
      testability: normalizeValue(d.testability, TESTABILITY, "Testable"),
    }))
    .filter((r) => r.description)
    .slice(0, MAX_TEST_CASES);
  if (!rows.length) return null;
  numberRows(rows);
  return { title: "Requirements", sheets: [{ name: "Requirements", ...REQUIREMENT_SHEET, rows }] };
}
