import { describe, expect, it } from "vitest";
import { runLocalWorkspaceTask } from "@/lib/ai/workspace/local";
import { AI_USAGE_LIMITS, checkAIUsage, resetAIUsage } from "@/lib/ai/workspace/usage-limit";

describe("AI QA workspace usage limits", () => {
  it("limits external AI calls per user per minute and per day, independently for each user", () => {
    resetAIUsage();
    const t0 = Date.UTC(2026, 0, 1);
    for (let i = 0; i < AI_USAGE_LIMITS.perMinute; i++) expect(checkAIUsage("alice", t0 + i).ok).toBe(true);
    const blocked = checkAIUsage("alice", t0 + 100);
    expect(blocked).toMatchObject({ ok: false, message: expect.stringMatching(/per minute/) });
    expect(checkAIUsage("bob", t0 + 100).ok).toBe(true); // other users are not affected
    expect(checkAIUsage("alice", t0 + 61_000).ok).toBe(true); // a minute later it works again
    resetAIUsage();
    for (let i = 0; i < AI_USAGE_LIMITS.perDay; i++) expect(checkAIUsage("carol", t0 + i * 61_000).ok).toBe(true);
    expect(checkAIUsage("carol", t0 + AI_USAGE_LIMITS.perDay * 61_000)).toMatchObject({ ok: false, message: expect.stringMatching(/Daily/) });
    expect(checkAIUsage("carol", t0 + 25 * 3_600_000).ok).toBe(true); // next day
    resetAIUsage();
  });
});

describe("AI QA workspace local tools", () => {
  it("generates test case drafts", () => {
    const result = runLocalWorkspaceTask({ task: "test-case-generation", input: "Users can log in with a registered email and password." });
    expect(result.provider).toBe("local-rules");
    expect(result.content).toContain("TC-001");
    expect(result.content).toContain("invalid input");
  });
  it("analyses requirements without claiming complete coverage", () => {
    const result = runLocalWorkspaceTask({ task: "requirement-analysis", input: "The system must allow a registered user to log in." });
    expect(result.content).toContain("Candidate requirements");
    expect(result.caveat).toContain("draft suggestion");
  });
  it("finds duplicate test cases that differ only in their ID, but not distinct cases", () => {
    const review = (input: string) => runLocalWorkspaceTask({ task: "test-case-review", input }).content;
    expect(review("TC1 Verify login with valid credentials\nTC2 Verify login with valid credentials\nTC3 Verify logout from the dashboard")).toContain("Possible duplicate");
    expect(review("TC-001: Verify login with valid credentials\nTC-002: Verify login with valid credentials")).toContain("Possible duplicate");
    expect(review("1. Verify login with valid credentials\n2. Verify login with valid credentials")).toContain("Possible duplicate");
    expect(review("| TC-001 | Verify login with valid credentials |\n| TC-002 | Verify login with valid credentials |")).toContain("Possible duplicate");
    expect(review("Verify login with valid credentials\nVerify login with valid credentials")).toContain("Possible duplicate");
    // Different cases with different IDs are not duplicates.
    expect(review("TC1 Verify login with valid credentials\nTC2 Verify logout from the dashboard\nTC3 Verify password reset email")).toContain("No exact normalized duplicates detected");
    // A step that merely starts with a number is not mistaken for an ID-only difference.
    expect(review("Verify 2 items appear in the cart summary\nVerify 3 items appear in the cart summary")).toContain("No exact normalized duplicates detected");
  });

  it("creates API scenario drafts without hardcoding response codes", () => {
    const result = runLocalWorkspaceTask({ task: "api-test-generation", input: "POST /api/login accepts email and password" });
    expect(result.content).toContain("API-001");
    expect(result.content).toContain("Do not assume a particular status code");
  });
  it("creates a framework-specific Playwright starter", () => {
    const result = runLocalWorkspaceTask({ task: "automation-generation", input: "Verify login", framework: "playwright-typescript" });
    expect(result.content).toContain("@playwright/test");
    expect(result.content).toContain("TODO");
  });
});
