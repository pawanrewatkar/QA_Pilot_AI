import { describe, expect, it, vi } from "vitest";
import { BUG_REPORT_FIELDS, buildBugReport } from "@/lib/ai/workspace/bug-report";
import { runLLMWorkspaceTask } from "@/lib/ai/workspace/llm";
import { runLocalWorkspaceTask } from "@/lib/ai/workspace/local";

const field = (report: string, name: string) => new RegExp(`^${name}:\\s*([\\s\\S]*?)(?=\\n\\n[A-Z][A-Za-z ]+:|(?![\\s\\S]))`, "m").exec(report)?.[1]?.trim();
const headingsInOrder = (report: string) => [...report.matchAll(/^([A-Z][A-Za-z ]+):/gm)].map((m) => m[1]);

describe("bug report in the standard format", () => {
  it("always uses the 8 standard headings in order", () => {
    for (const input of ["on homepage, clicking the search icon in the header does nothing", "Checkout page shows a 500 server error when applying coupon code SAVE10", "write bug report for search icon is not clickable", "Something looks odd"]) {
      expect(headingsInOrder(buildBugReport(input)), input).toEqual([...BUG_REPORT_FIELDS]);
    }
    expect(runLocalWorkspaceTask({ task: "bug-analysis", input: "Logout button does nothing on the cart page" }).content).toMatch(/^Issue Title: /);
  });

  it("turns the Detox Center example into the expected report", () => {
    const r = buildBugReport("On the Detox center image zoom option in slider images is not available. After clicking on the slider image it opens teh image gallery view but there is no option to zoom in the iamge.\nIssue Title: Image Zoom Functionality Is Missing in the Detox Center Image Gallery");
    expect(field(r, "Issue Title")).toBe("Image Zoom Functionality Is Missing in the Detox Center Image Gallery");
    expect(field(r, "Steps to Reproduce")).toBe("1. Navigate to the Detox Center page.\n2. Click on the slider image.\n3. Observe the opened image gallery view.\n4. Check whether an option to zoom in the image is available.");
    expect(field(r, "Actual Result")).toBe("The image gallery view opens successfully, but there is no option to zoom in the image.");
    expect(field(r, "Expected Result")).toBe("Users should be able to zoom in the image.");
    expect(field(r, "Affected Page")).toBe("Detox Center");
    expect(field(r, "Category")).toBe("UI / Functional");
    expect(field(r, "Severity")).toBe("Low to Medium");
    expect(r).not.toMatch(/\bteh\b|\biamge\b/); // typos corrected
  });

  it("builds a title, page, steps and severity from short descriptions", () => {
    const search = buildBugReport("on homepage, clicking the search icon in the header does nothing. Tested in chrome on windows");
    expect(field(search, "Issue Title")).toBe("Search Icon Is Not Working When Clicked on the Homepage");
    expect(field(search, "Affected Page")).toBe("Homepage");
    expect(field(search, "Steps to Reproduce")).toContain("2. Click on the search icon.");
    expect(field(search, "Severity")).toBe("Medium");
    const coupon = buildBugReport("Checkout page shows a 500 server error when applying coupon code SAVE10");
    expect(field(coupon, "Affected Page")).toBe("Checkout");
    expect(field(coupon, "Steps to Reproduce")).toContain("Apply coupon code SAVE10.");
    expect(field(coupon, "Severity")).toBe("High to Critical");
    const instruction = buildBugReport("write bug report for search icon is not clickable");
    expect(field(instruction, "Description")).toBe("Search icon is not clickable.");
    expect(field(instruction, "Expected Result")).toBe("The search icon should be clickable and perform its intended action.");
  });

  it("asks the external AI for exactly this format (bug reports only)", async () => {
    const bodies: string[] = [];
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
    });
    const env = { OPENAI_API_KEY: "k", OPENAI_BASE_URL: "https://api.openai.com/v1" };
    await runLLMWorkspaceTask({ task: "bug-analysis", input: "Search icon does nothing on the homepage" }, { env, fetchImpl: fetchImpl as unknown as typeof fetch });
    await runLLMWorkspaceTask({ task: "test-case-generation", input: "Users can log out from any page" }, { env, fetchImpl: fetchImpl as unknown as typeof fetch });
    const bugPrompt = JSON.parse(bodies[0]).messages[1].content as string;
    for (const f of BUG_REPORT_FIELDS) expect(bugPrompt).toContain(f);
    expect(bugPrompt).toContain("Image Zoom Functionality Is Missing in the Detox Center Image Gallery"); // the example
    expect(JSON.parse(bodies[1]).messages[1].content).not.toContain("Issue Title");
  });
});
