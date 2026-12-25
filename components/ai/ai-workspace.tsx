"use client";

import { useMemo, useState } from "react";
import { DEFAULT_FORMAT, type OutputFormat, type WorkspaceTable } from "@/lib/ai/workspace/table-schema";
import { FormatSelector, WorkspaceTableView } from "./workspace-table";
import { Bot, Clipboard, Download, FileSearch, FlaskConical, Bug, Code2, ShieldCheck, Activity, Loader2, Sparkles } from "lucide-react";

type Task = "requirement-analysis" | "test-case-generation" | "test-case-review" | "bug-analysis" | "api-test-generation" | "automation-generation" | "result-analysis";
type Result = { task: Task; provider: "local-rules" | "openai-compatible"; title: string; content: string; caveat: string; notice?: string; table?: WorkspaceTable };
const TASKS: { id: Task; title: string; description: string; icon: typeof Bot; placeholder: string }[] = [
  { id: "requirement-analysis", title: "Requirement Analyzer", description: "Extract testable statements, ambiguities and questions.", icon: FileSearch, placeholder: "Paste a requirement, acceptance criteria or user story..." },
  { id: "test-case-generation", title: "Test Case Generator", description: "Draft positive, negative, boundary and permission cases.", icon: FlaskConical, placeholder: "Describe the feature and its acceptance criteria..." },
  { id: "test-case-review", title: "Test Case Reviewer", description: "Review coverage, clarity, expected results and duplicates.", icon: ShieldCheck, placeholder: "Paste your existing test cases, one per line or in a table..." },
  { id: "bug-analysis", title: "Bug Report Analyzer", description: "Structure an issue and suggest investigation directions.", icon: Bug, placeholder: "Describe the observed issue, steps, expected and actual result..." },
  { id: "api-test-generation", title: "API Test Assistant", description: "Draft API scenarios from an endpoint or API description.", icon: Activity, placeholder: "Example: POST /api/login; required fields email and password; bearer token..." },
  { id: "automation-generation", title: "Automation Script Generator", description: "Create a starter script for your chosen framework.", icon: Code2, placeholder: "Describe the approved test case, steps, page and expected behaviour..." },
  { id: "result-analysis", title: "Test Result Analyzer", description: "Summarise pasted execution results and failure signals.", icon: Sparkles, placeholder: "Paste test run summary, pass/fail counts or failure messages..." },
];

/** Tools whose output is a table in the Simple / Standard / Detailed formats. */
const TABLE_TASKS: Task[] = ["requirement-analysis", "test-case-generation"];

export function AIWorkspace() {
  const [task, setTask] = useState<Task>("test-case-generation");
  const [input, setInput] = useState("");
  const [context, setContext] = useState("");
  const [framework, setFramework] = useState("playwright-typescript");
  const [external, setExternal] = useState(false);
  const [format, setFormat] = useState<OutputFormat>(DEFAULT_FORMAT);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const selected = useMemo(() => TASKS.find((item) => item.id === task)!, [task]);

  async function run() {
    setError(""); setResult(null); setLoading(true);
    try {
      const response = await fetch("/api/ai-workspace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ task, input, context, framework, useExternalAI: external }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not complete the request.");
      setResult(data as Result);
    } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setLoading(false); }
  }
  function download() {
    if (!result) return;
    const blob = new Blob([`${result.title}\n\n${result.content}\n\n${result.caveat}`], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `qa-pilot-${task}.md`; a.click(); URL.revokeObjectURL(url);
  }
  async function copy() { if (result) await navigator.clipboard.writeText(result.content); }

  return <div className="space-y-6">
    <div className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-3"><div className="rounded-lg bg-primary/10 p-2.5 text-primary"><Bot className="size-6" /></div><div><h2 className="text-xl font-semibold">AI QA Workspace</h2><p className="mt-1 text-sm text-muted-foreground">A set of QA assistance tools alongside your existing test execution engine.</p></div></div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {TASKS.map((item) => { const Icon = item.icon; const active = task === item.id; return <button key={item.id} type="button" onClick={() => { setTask(item.id); setResult(null); setError(""); }} className={`rounded-lg border p-4 text-left transition hover:border-primary/60 ${active ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "bg-background"}`}><div className="flex items-center gap-2"><Icon className="size-4 text-primary" /><span className="text-sm font-semibold">{item.title}</span></div><p className="mt-2 text-xs leading-5 text-muted-foreground">{item.description}</p></button>; })}
      </div>
    </div>
    <div className="grid gap-6 xl:grid-cols-2">
      <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
        <h3 className="font-semibold">{selected.title}</h3><p className="mt-1 text-sm text-muted-foreground">{selected.description}</p>
        <label className="mt-5 block text-sm font-medium" htmlFor="ai-input">Your input</label><textarea id="ai-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder={selected.placeholder} rows={12} maxLength={20000} className="mt-2 w-full resize-y rounded-lg border bg-background px-3 py-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
        <div className="mt-1 flex justify-between gap-3 text-xs text-muted-foreground"><span aria-live="polite">{input.trim().length < 10 ? "Please add at least 10 characters." : ""}</span><span>{input.length.toLocaleString()} / 20,000</span></div>
        <label className="mt-4 block text-sm font-medium" htmlFor="ai-context">Optional project context</label><textarea id="ai-context" value={context} onChange={(e) => setContext(e.target.value)} placeholder="Application type, user roles, supported browsers, relevant constraints..." rows={3} maxLength={4000} className="mt-2 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
        {task === "automation-generation" && <div className="mt-4"><label className="block text-sm font-medium" htmlFor="framework">Target framework</label><select id="framework" value={framework} onChange={(e) => setFramework(e.target.value)} className="mt-2 w-full rounded-lg border bg-background px-3 py-2 text-sm"><option value="playwright-typescript">Playwright + TypeScript</option><option value="selenium-java">Selenium + Java + TestNG</option><option value="rest-assured-java">Rest Assured + Java</option></select></div>}
        {TABLE_TASKS.includes(task) && <div className="mt-4"><span className="block text-sm font-medium">Output format</span><FormatSelector variant="cards" value={format} onChange={setFormat} /></div>}
        <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm"><input type="checkbox" checked={external} onChange={(e) => setExternal(e.target.checked)} className="mt-0.5" /><span><span className="font-medium">Use configured external LLM</span><span className="block text-xs text-muted-foreground">Sends the input and context to the configured provider. Leave off for free local heuristic mode.</span></span></label>
        <button type="button" onClick={run} disabled={loading || input.trim().length < 10} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">{loading ? <><Loader2 className="size-4 animate-spin" /> Working...</> : <><Sparkles className="size-4" /> Generate / Analyze</>}</button>
        {error && <p role="alert" className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      </section>
      <section className="min-h-[420px] rounded-xl border bg-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Output</h3><p className="mt-1 text-xs text-muted-foreground">Review generated suggestions before using them.</p></div>{result && !result.table && <div className="flex gap-2"><button onClick={copy} className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-xs hover:bg-muted"><Clipboard className="size-3.5" /> Copy</button><button onClick={download} className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-xs hover:bg-muted"><Download className="size-3.5" /> Export</button></div>}</div>
        {result ? <div className="mt-4 space-y-3"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">{result.provider === "local-rules" ? "Local rules" : "External LLM"}</span><span className="text-sm font-semibold">{result.title}</span></div>{result.notice && <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-5">{result.notice}</p>}{result.table ? <p className="rounded-lg bg-muted/50 p-4 text-sm">{result.table.sheets.reduce((n, s) => n + s.rows.length, 0)} rows generated. Review, edit and export them in the table below.</p> : <pre className="max-h-[620px] overflow-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-4 font-sans text-sm leading-6">{result.content}</pre>}<p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-5 text-muted-foreground">{result.caveat}</p></div> : <div className="flex min-h-[330px] flex-col items-center justify-center text-center"><div className="rounded-full bg-muted p-4"><Sparkles className="size-7 text-muted-foreground" /></div><p className="mt-4 text-sm font-medium">Your result will appear here</p><p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">Choose a tool, enter your requirement or test data, then select Generate / Analyze.</p></div>}
      </section>
    </div>
    {result?.table ? <WorkspaceTableView key={`${result.task}-${result.content.length}-${result.provider}`} initial={result.table} format={format} onFormatChange={setFormat} /> : null}
    <p className="text-xs leading-5 text-muted-foreground">Privacy: local rules mode processes input on this application server. External LLM mode sends the submitted text to the provider configured by the application owner. Do not submit credentials, API keys, secrets or unnecessary personal data.</p>
  </div>;
}
