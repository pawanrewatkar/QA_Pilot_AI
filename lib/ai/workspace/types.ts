import type { WorkspaceTable } from "./table-schema";

export const AI_WORKSPACE_TASKS = [
  "requirement-analysis",
  "test-case-generation",
  "test-case-review",
  "bug-analysis",
  "api-test-generation",
  "automation-generation",
  "result-analysis",
] as const;
export type AIWorkspaceTask = (typeof AI_WORKSPACE_TASKS)[number];

export interface AIWorkspaceRequest {
  task: AIWorkspaceTask;
  input: string;
  context?: string;
  framework?: "playwright-typescript" | "selenium-java" | "rest-assured-java";
}
export interface AIWorkspaceResponse {
  task: AIWorkspaceTask;
  provider: "local-rules" | "openai-compatible";
  title: string;
  content: string;
  caveat: string;
  /** Set when external AI was requested but could not answer, so the Local rules result is shown instead. */
  notice?: string;
  /** Structured result in the tool's standard columns (shown as an editable table and exported). */
  table?: WorkspaceTable;
}
