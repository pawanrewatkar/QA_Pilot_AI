# AI QA Workspace

The AI QA Workspace is an additive feature at `/ai-workspace`. It does not replace the existing crawler, Playwright execution engine, bug repository, external test-case importer, reports or database.

## Included tools

- Requirement Analyzer: extracts candidate requirement statements, highlights a few common vague terms and suggests QA checks.
- Test Case Generator: drafts a baseline set of positive, negative, boundary, validation and access-control scenarios.
- Test Case Reviewer: performs heuristic coverage checks and looks for normalized duplicate lines.
- Bug Report Analyzer: structures an observation into a bug-report draft and suggests investigation directions from explicit text patterns.
- API Test Assistant: drafts common API contract scenarios without assuming a specific status code.
- Automation Script Generator: drafts Playwright TypeScript, Selenium Java/TestNG or Rest Assured/JUnit starter templates. Unknown URLs, locators and assertions remain TODOs/placeholders.
- Test Result Analyzer: summarizes counts and failure signals only from text pasted by the user. It does not yet query stored run records.

## Local mode

Local mode is the default and requires no API key. It uses deterministic heuristics, not a generative language model. The UI labels this mode as `Local rules` and shows a caveat with every result.

## Optional external LLM mode

Copy `.env.example` to `.env.local` and configure:

```env
OPENAI_API_KEY=your-provider-api-key
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

Free option (no billing needed): Google Gemini through its OpenAI-compatible endpoint.

```env
OPENAI_API_KEY=your-gemini-api-key
OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
OPENAI_MODEL=gemini-2.5-flash-lite
```

On a free tier the provider refuses requests beyond its limits rather than billing; check the provider's current terms (Google may use free-tier input to improve its products, so do not submit confidential data). The app also limits each user to 10 external AI requests per minute and 200 per day (best effort, per server instance) so one person cannot use up a free key.

Google renames and retires Gemini models over time (the Gemini 2.0 models were shut down on 1 June 2026); if the provider reports that the model cannot be found, pick a current model name in Google AI Studio. Replies are capped at `OPENAI_MAX_TOKENS` (default 4096) and Gemini "thinking" models are asked to think briefly (`OPENAI_REASONING_EFFORT`, default `low`; set `off` to disable) so answers arrive within the time limit.

When external AI is requested but cannot answer (not configured, limit reached, too slow, wrong model or key, provider unavailable), the workspace still returns the Local rules result and shows a notice explaining why.

The integration uses the OpenAI-compatible Chat Completions HTTP format. A compatible provider may be configured with its own base URL and model name. Do not expose the key through a `NEXT_PUBLIC_` variable. Enabling external mode sends the submitted input and optional context to that provider. Do not submit credentials, secrets, or unnecessary personal information.

## Run

```bash
npm install
npm run dev
```

Sign in using the project's configured identity mode, then open `/ai-workspace` from the sidebar. The route uses the same request identity gate as the rest of the application.

## Important limitations

Outputs are drafts for human review. The current workspace does not automatically create records in the test-case repository, run generated scripts, open bugs, or execute API tests. Those integrations should be added after reviewing the existing domain services and adding project-scoped persistence/approval flows. Automation templates intentionally contain placeholders rather than invented application locators or endpoints.
