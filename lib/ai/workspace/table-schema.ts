/**
 * Standard output tables for the AI QA Workspace tools. Each table holds every field once (the rows), and three
 * output formats (Simple, Standard, Detailed) choose which columns are shown, in which order and under which label.
 * Shared by the generators, the AI prompt, the editable table and the Excel/PDF/JSON exports, so names and values
 * stay identical everywhere. Switching format never loses data: hidden fields stay in the rows.
 */

export const PRIORITIES = ["High", "Medium", "Low"] as const;
export const SEVERITIES = ["Critical", "High", "Medium", "Low"] as const;
export const TEST_TYPES = ["Positive", "Negative", "Boundary", "Edge"] as const;
export const TEST_CATEGORIES = ["Functional", "Security", "UI", "Usability", "Performance", "Compatibility"] as const;
/** Execution status. Generated items always start as "Not Executed": nothing is ever marked as passed by the generator. */
export const EXECUTION_STATUSES = ["Not Executed", "Pass", "Fail", "Blocked"] as const;
export const REVIEW_STATUSES = ["Open", "Accepted", "Fixed", "Rejected"] as const;
export const AUTOMATION_STATUSES = ["Not Started", "In Progress", "Automated", "Not Automatable"] as const;
export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;

export type OutputFormat = "simple" | "standard" | "detailed";
export const DEFAULT_FORMAT: OutputFormat = "standard";
export const OUTPUT_FORMATS: { id: OutputFormat; label: string; description: string }[] = [
  { id: "simple", label: "Simple", description: "Minimal columns for quick testing." },
  { id: "standard", label: "Standard", description: "Balanced detail for regular QA work." },
  { id: "detailed", label: "Detailed", description: "All columns for advanced testing and documentation." },
];

export interface TableColumn {
  key: string;
  label: string;
  /** Excel column width in characters. */
  width: number;
  /** Allowed values; offered as a dropdown when editing and in Excel. */
  values?: readonly string[];
  /** Filled by a person during execution; generators leave it empty. */
  execution?: boolean;
}

/** A format's columns in display order: a key, or [key, label] when the format names the column differently. */
export type FormatColumns = (string | [string, string])[];

export interface TableSheet {
  name: string;
  /** Every field of the rows (width, allowed values, default label). */
  columns: TableColumn[];
  formats: Record<OutputFormat, FormatColumns>;
  rows: Record<string, string>[];
}

export interface WorkspaceTable {
  /** File name base and report title, e.g. "Test Cases". */
  title: string;
  sheets: TableSheet[];
}

/** The columns a format shows, in order, with the format's labels. */
export function columnsFor(sheet: Pick<TableSheet, "columns" | "formats">, format: OutputFormat): TableColumn[] {
  return (sheet.formats[format] ?? []).flatMap((item) => {
    const [key, label] = typeof item === "string" ? [item, undefined] : item;
    const column = sheet.columns.find((c) => c.key === key);
    return column ? [label ? { ...column, label } : column] : [];
  });
}

const col = (key: string, label: string, width: number, extra: Partial<TableColumn> = {}): TableColumn => ({ key, label, width, ...extra });
const execution = { values: EXECUTION_STATUSES, execution: true } as const;

export const TEST_CASE_SHEET = {
  columns: [
    col("id", "Test Case ID", 12), col("module", "Module", 18), col("feature", "Feature", 20), col("scenario", "Test Scenario", 40),
    col("preconditions", "Preconditions", 30), col("steps", "Test Steps", 50), col("testData", "Test Data", 26), col("expected", "Expected Result", 44),
    col("priority", "Priority", 10, { values: PRIORITIES }), col("type", "Test Type", 12, { values: TEST_TYPES }), col("category", "Test Category", 14, { values: TEST_CATEGORIES }),
    col("status", "Status", 14, execution), col("actual", "Actual Result", 30, { execution: true }), col("defect", "Defect ID", 12, { execution: true }), col("remarks", "Remarks", 28),
  ],
  formats: {
    simple: ["id", "module", "scenario", "steps", "expected", "status", "remarks"],
    standard: ["id", "module", "scenario", "preconditions", "steps", "testData", "expected", "priority", "type", "status", "actual"],
    detailed: ["id", "module", "feature", "scenario", "preconditions", "steps", "testData", "expected", "priority", "type", "category", "actual", ["status", "Execution Status"], "defect", "remarks"],
  },
} satisfies Omit<TableSheet, "name" | "rows">;

export const REQUIREMENT_SHEET = {
  columns: [
    col("id", "Requirement ID", 14), col("module", "Module", 18), col("title", "Requirement Title", 28), col("description", "Requirement Description", 44),
    col("rules", "Business Rules", 36), col("acceptance", "Acceptance Criteria", 44), col("scenarios", "Test Scenarios", 44), col("positive", "Positive Scenarios", 36),
    col("negative", "Negative Scenarios", 36), col("edge", "Edge Cases", 32), col("dependencies", "Dependencies", 24), col("ambiguities", "Ambiguities / Questions", 40),
    col("priority", "Priority", 10, { values: PRIORITIES }), col("testability", "Testability", 14, { values: ["Testable", "Partially Testable", "Not Testable"] }),
  ],
  formats: {
    simple: ["id", "module", "description", "acceptance", "priority"],
    standard: ["id", "module", "description", "acceptance", "scenarios", "priority", "ambiguities"],
    detailed: ["id", "module", "title", "description", "rules", "acceptance", "positive", "negative", "edge", "dependencies", "ambiguities", "priority", "testability"],
  },
} satisfies Omit<TableSheet, "name" | "rows">;

export const REVIEW_SHEET = {
  columns: [
    col("id", "Test Case ID", 12), col("module", "Module", 18), col("original", "Original Test Scenario", 40), col("issue", "Issue Found", 44),
    col("category", "Issue Category", 20), col("severity", "Severity", 10, { values: SEVERITIES }), col("suggestion", "Suggested Improvement", 48),
    col("revisedScenario", "Revised Test Scenario", 40), col("revisedSteps", "Revised Test Steps", 48), col("revisedExpected", "Revised Expected Result", 40),
    col("status", "Review Status", 14, { values: REVIEW_STATUSES }),
  ],
  formats: {
    simple: ["id", "issue", "suggestion", "status"],
    standard: ["id", "module", "issue", "category", "severity", "suggestion", "status"],
    detailed: ["id", "module", "original", "issue", "category", "severity", "suggestion", "revisedScenario", "revisedSteps", "revisedExpected", "status"],
  },
} satisfies Omit<TableSheet, "name" | "rows">;

export const API_TEST_SHEET = {
  columns: [
    col("id", "API Test Case ID", 14), col("apiName", "API Name", 22), col("module", "Module", 18), col("endpoint", "Endpoint", 28), col("method", "Method", 9, { values: HTTP_METHODS }),
    col("preconditions", "Preconditions", 28), col("scenario", "Test Scenario", 40), col("request", "Request Headers / Body", 40), col("headers", "Headers", 30),
    col("auth", "Authentication", 20), col("params", "Query / Path Parameters", 26), col("body", "Request Body", 36), col("expectedStatus", "Expected Status Code", 12),
    col("expectedResponse", "Expected Response", 40), col("validation", "Validation Checks", 40), col("actualStatus", "Actual Status Code", 12, { execution: true }),
    col("execution", "Execution Status", 14, execution), col("remarks", "Remarks", 28),
  ],
  formats: {
    simple: ["id", "endpoint", "method", "scenario", "expectedStatus", ["expectedResponse", "Expected Result"]],
    standard: ["id", "module", "endpoint", "method", "scenario", "request", "expectedStatus", "expectedResponse", "execution"],
    detailed: ["id", "apiName", "endpoint", "method", "preconditions", "headers", "auth", "params", "body", "expectedStatus", "expectedResponse", "validation", "actualStatus", "execution", "remarks"],
  },
} satisfies Omit<TableSheet, "name" | "rows">;

export const AUTOMATION_SHEET = {
  columns: [
    col("id", "Test Case ID", 12), col("module", "Module", 18), col("scenario", "Test Scenario", 40), col("script", "Script Name", 30), col("framework", "Framework", 18),
    col("language", "Programming Language", 14), col("path", "Page Object / File Path", 34), col("testData", "Test Data", 24), col("assertions", "Assertions", 40),
    col("automation", "Automation Status", 16, { values: AUTOMATION_STATUSES }), col("execution", "Execution Status", 14, execution), col("error", "Error Details", 30, { execution: true }),
    col("remarks", "Remarks", 30),
  ],
  formats: {
    simple: ["id", "scenario", "script", "automation"],
    standard: ["id", "module", "scenario", "script", "framework", "automation", "execution", "remarks"],
    detailed: ["id", "module", "scenario", "script", "framework", "language", "path", "testData", "assertions", "automation", "execution", "error", "remarks"],
  },
} satisfies Omit<TableSheet, "name" | "rows">;

/** Test Result Analyzer: counts and percentages come only from the results the user supplies. */
export const RESULT_SHEET = {
  columns: [
    col("project", "Project Name", 20), col("cycle", "Testing Cycle", 16), col("module", "Module", 18), col("total", "Total Test Cases", 10), col("passed", "Passed", 9),
    col("failed", "Failed", 9), col("blocked", "Blocked", 9), col("notRun", "Not Run", 9), col("passPct", "Pass Percentage", 11), col("failPct", "Fail Percentage", 11),
    col("critical", "Critical Issues", 24), col("major", "Major Issues", 24), col("minor", "Minor Issues", 24), col("defects", "Defect Summary", 36), col("keyIssues", "Key Issues", 40),
    col("overall", "Overall Testing Status", 16), col("recommendation", "Recommendation", 44),
  ],
  formats: {
    simple: [["total", "Total Test Cases"], "passed", "failed", "blocked", "passPct", ["overall", "Overall Status"]],
    standard: ["project", "cycle", "total", "passed", "failed", "blocked", "notRun", "passPct", "keyIssues", "recommendation"],
    detailed: ["project", "cycle", "module", "total", "passed", "failed", "blocked", "notRun", "passPct", "failPct", "critical", "major", "minor", "defects", "keyIssues", "overall", "recommendation"],
  },
} satisfies Omit<TableSheet, "name" | "rows">;

/** Tab-separated text of a table in the given format (for Copy). */
export function tableToText(table: WorkspaceTable, format: OutputFormat = DEFAULT_FORMAT): string {
  return table.sheets
    .map((s) => {
      const cols = columnsFor(s, format);
      return [s.name, cols.map((c) => c.label).join("\t"), ...s.rows.map((r) => cols.map((c) => (r[c.key] ?? "").replace(/\s*\n\s*/g, " | ")).join("\t"))].join("\n");
    })
    .join("\n\n");
}

/** Snaps a free-text value to the allowed list (case-insensitive, also by first word), or returns the fallback. */
export function normalizeValue(value: unknown, allowed: readonly string[], fallback: string): string {
  const v = String(value ?? "").trim().toLowerCase();
  if (!v) return fallback;
  return allowed.find((a) => a.toLowerCase() === v) ?? allowed.find((a) => v.startsWith(a.toLowerCase()) || a.toLowerCase().startsWith(v.split(/\W/)[0])) ?? fallback;
}
