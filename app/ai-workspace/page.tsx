import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { AIWorkspace } from "@/components/ai/ai-workspace";
import { requestDb } from "@/lib/server/db";

export const metadata: Metadata = { title: "AI QA Workspace" };

export default async function AIWorkspacePage() {
  // Same identity check as every other page: signed-out visitors are sent to sign in.
  await requestDb();
  return <div className="space-y-6"><PageHeader title="AI QA Workspace" description="Generate and review QA artefacts with local heuristics or an optional external language model." /><AIWorkspace /></div>;
}
