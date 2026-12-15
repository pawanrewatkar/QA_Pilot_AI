/**
 * Standard bug report format used by the Bug Report Analyzer, both for the Local rules draft and as the format the
 * external AI is asked to follow.
 */
export const BUG_REPORT_FIELDS = ["Issue Title", "Description", "Steps to Reproduce", "Actual Result", "Expected Result", "Affected Page", "Category", "Severity"] as const;

/** A complete example in the standard format (given to the AI as the style to follow). */
export const BUG_REPORT_EXAMPLE = `Issue Title: Image Zoom Functionality Is Missing in the Detox Center Image Gallery

Description: On the Detox Center page, clicking on an image in the slider opens the image gallery view. However, there is no option to zoom in on the displayed image, making it difficult for users to view images in detail.

Steps to Reproduce:
1. Navigate to the Detox Center page.
2. Click on any image in the image slider.
3. Observe the opened image gallery view.
4. Check whether an image zoom option is available.

Actual Result: The image gallery opens successfully, but users cannot zoom in on the displayed image.

Expected Result: Users should be able to zoom in on images within the gallery view to inspect image details more clearly.

Affected Page: Detox Center

Category: UI / Functional

Severity: Low to Medium`;

const TYPOS: Record<string, string> = { teh: "the", hte: "the", iamge: "image", imgae: "image", clcik: "click", clikc: "click", buton: "button", butto: "button", serach: "search", seach: "search", pgae: "page", optoin: "option", recieve: "receive", dosent: "doesn't", doesnt: "doesn't", isnt: "isn't", cant: "can't", wont: "won't" };

const fixTypos = (s: string) => s.replace(/\b[a-z]+\b/gi, (w) => {
  const fixed = TYPOS[w.toLowerCase()];
  if (!fixed) return w;
  return w[0] === w[0].toUpperCase() ? fixed[0].toUpperCase() + fixed.slice(1) : fixed;
});
const clean = (s: string) => fixTypos(s.replace(/\s+/g, " ").trim());
const sentenceCase = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const endWithStop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const titleCase = (s: string) => s.replace(/\b([a-z])([a-z']*)/g, (w, a: string, b: string) => (/^(a|an|the|of|in|on|at|to|for|and|or|but|with|is|are)$/.test(w) ? w : a.toUpperCase() + b));
const sentences = (s: string) => s.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);

/** Nouns that end a page name ("on the Detox center image slider" → "Detox center"). */
const PAGE_STOP = /^(page|screen|section|image|images|slider|header|footer|menu|navigation|nav|button|icon|link|form|banner|popup|modal|gallery|search|logo|video|card|tab|sidebar|field|dropdown|checkout|cart)$/i;
const VERB = /^(is|are|was|does|do|doesn't|don't|has|have|shows?|opens?|clicking|click|when|after|where|there|not|no|it)$/i;

function affectedPage(text: string): string {
  const explicit = /(?:affected page|page)\s*:\s*([^\n]+)/i.exec(text)?.[1];
  if (explicit) return clean(explicit).replace(/[.]+$/, "");
  const m = /\bon (?:the )?([a-z][\w&'-]*(?:\s+[a-z][\w&'-]*){0,3})/i.exec(text);
  if (!m) {
    const named = /(?:^|[\s,.])((?:[a-z][\w&'-]*\s+){0,2}?[a-z][\w&'-]*)\s+page\b/i.exec(text)?.[1];
    return named && !VERB.test(named) ? titleCase(named) : "Not specified";
  }
  const words: string[] = [];
  for (const w of m[1].split(/\s+/)) {
    if (PAGE_STOP.test(w) || VERB.test(w)) {
      if (/^page$/i.test(w) || words.length) break;
      words.push(w); // e.g. "on the checkout": keep a single noun
      break;
    }
    words.push(w);
  }
  const name = words.join(" ").replace(/[^\w&' -]+$/, "");
  return name ? titleCase(name.replace(/\bhomepage\b/i, "Homepage")) : "Not specified";
}

function category(t: string): string {
  const functional = /\bclick|tap|button|link|submit|form|search|zoom|login|log in|logout|redirect|does nothing|not working|doesn't work|cannot|can't|unable|no option|missing|error|fail|crash|open|close|navigate/.test(t);
  const ui = /\bimage|layout|align|overlap|font|colou?r|display|visible|hidden|cut off|clipped|responsive|mobile|style|icon|spacing|text|gallery|slider|banner/.test(t);
  if (/\bslow|load time|takes? .*seconds|performance|lag/.test(t)) return functional ? "Performance / Functional" : "Performance";
  if (/\bsecurity|password|token|xss|injection|unauthori[sz]ed|permission/.test(t)) return "Security";
  if (ui && functional) return "UI / Functional";
  if (ui) return "UI";
  return "Functional";
}

function severity(t: string): string {
  if (/data loss|security|payment|checkout|cannot log.?in|can't log.?in|crash|500|server error|production down|site down/.test(t)) return "High to Critical";
  if (/does nothing|not clickable|not working|doesn't work|error|fails?|failed|exception|timeout|broken|cannot|can't|unable/.test(t)) return "Medium";
  if (/no option|missing|not available|enhancement|cosmetic|alignment|typo|spelling|zoom/.test(t)) return "Low to Medium";
  return "To be assessed";
}

/** "applying coupon code X" → "Apply coupon code X". */
const IMPERATIVE: Record<string, string> = { applying: "Apply", entering: "Enter", submitting: "Submit", adding: "Add", selecting: "Select", opening: "Open", uploading: "Upload", typing: "Type", scrolling: "Scroll", hovering: "Hover", logging: "Log", signing: "Sign", searching: "Search", saving: "Save", deleting: "Delete", removing: "Remove", updating: "Update", changing: "Change", filling: "Fill", pressing: "Press", resizing: "Resize", refreshing: "Refresh", navigating: "Navigate", using: "Use", visiting: "Visit" };

/** Removes a leading "On (the) <page> (page)," so results read naturally. */
const stripLocation = (s: string, page: string) => {
  if (page === "Not specified") return s;
  const esc = page.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return s.replace(new RegExp(`^on (?:the )?${esc}(?: page)?,?\\s+`, "i"), "");
};
const pageRef = (page: string) => (/\bpage$|^homepage$/i.test(page) ? `the ${page}` : `the ${page} page`);

const NEGATIVE = /\b(no option|not|n't|nothing|cannot|unable|missing|error|fails?|failed|broken|wrong|incorrect|only)\b/i;

/** Builds a draft bug report in the standard format from a free-text description (Local rules). */
export function buildBugReport(input: string): string {
  const lines = input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const titleLine = lines.find((l) => /^(issue )?title\s*:/i.test(l));
  // Drop an instruction such as "Write a bug report for …" so only the problem itself is reported.
  const body = clean(lines.filter((l) => l !== titleLine).join(" ")).replace(/^(?:please\s+)?(?:write|create|generate|make|give me|prepare|draft)\s+(?:a\s+|the\s+)?bug\s+report\s+(?:for|on|about|that|where|regarding)?\s*:?\s*/i, "");
  const t = body.toLowerCase();
  const page = affectedPage(input);
  const all = sentences(body);
  const negatives = all.filter((s) => NEGATIVE.test(s));

  // Title: the user's own title, otherwise the first sentence (shortened) in title case.
  const where = page !== "Not specified" ? ` on ${pageRef(page).replace(/^the /, "the ")}` : "";
  const notClickable = /\b((?:the\s+)?[\w-]+(?:\s+[\w-]+)?)\s+(?:is|are)\s+not clickable/.exec(t)?.[1] ?? /\bclick(?:ing)?\s+(?:on\s+)?(?:the\s+)?([\w\s'-]+?)\s+(?:in the [\w\s-]+?\s+)?does nothing/.exec(t)?.[1];
  const missingTitle = /\bno (?:option|way|button|ability) to ([\w\s'-]+?)(?=[,.;]|\s+(?:and|but|so|which|making)\b|$)/.exec(t)?.[1]?.trim();
  const generated = notClickable
    ? `${notClickable.replace(/^the\s+/, "")} Is Not Working When Clicked${where}`
    : missingTitle
      ? `Option to ${missingTitle} Is Missing${where}`
      : stripLocation(clean((all[0] ?? body).replace(/[.!?]+$/, "")), page).slice(0, 110);
  const title = titleLine ? clean(titleLine.replace(/^(issue )?title\s*:/i, "")) : sentenceCase(titleCase(generated));

  // Steps: open the page, perform each action that was described, observe, check the expectation.
  const steps: string[] = [];
  steps.push(page !== "Not specified" ? `Navigate to ${pageRef(page)}.` : "Navigate to the affected page.");
  for (const m of t.matchAll(/\b(?:when|while|after|on)\s+([a-z]+ing)\s+([\w\s'-]+?)(?=[,.;]|\s+(?:it|and|but|then|the page|on the)\b|$)/g)) {
    const verb = IMPERATIVE[m[1]];
    if (verb && verb !== "Click") steps.push(`${verb} ${m[2].trim().replace(/\bsave10\b/gi, (x) => x.toUpperCase())}.`);
  }
  for (const m of t.matchAll(/\b(?:click(?:ing|ed|s)?|tap(?:ping|ped|s)?|select(?:ing|ed|s)?)\s+(?:on\s+)?((?:the|a|an|any)\s+)?([\w\s'-]+?)(?=\s+(?:it|and|but|then|which|that|in|on|from|does|do|is|are|opens?|shows?)\b|[,.;]|$)/g)) {
    const target = `${m[1] ?? "the "}${m[2]}`.trim();
    if (target && !steps.some((s) => s.includes(target))) steps.push(`Click on ${target}.`);
  }
  const unclickable = /\b((?:the\s+)?[\w-]+(?:\s+[\w-]+)?)\s+(?:is|are)\s+not clickable/.exec(t)?.[1];
  if (unclickable && !steps.some((s) => s.includes(unclickable.replace(/^the\s+/, "")))) steps.push(`Click on ${unclickable.startsWith("the ") ? unclickable : `the ${unclickable}`}.`);
  const opened = /\bopens?\s+(?:up\s+)?((?:the|a|an)\s+[\w\s-]+?)(?=\s+(?:but|and|however|where|which)\b|[,.;]|$)/.exec(t)?.[1];
  steps.push(opened ? `Observe the opened ${opened.replace(/^(the|a|an)\s+/, "")}.` : "Observe the result.");
  const missingOption = /\bno (?:option|way|button|ability) to ([\w\s'-]+?)(?=[,.;]|\s+(?:and|but|so|which|making)\b|$)/.exec(t)?.[1]?.trim();
  if (missingOption) steps.push(`Check whether an option to ${missingOption} is available.`);

  // Actual and expected results.
  const openedBut = /\bopens?\s+(?:up\s+)?(?:the\s+)?([\w\s-]+?)\s+but\s+(there is no [^.]+|[^.]+)/i.exec(body);
  const actualParts = openedBut
    ? [`The ${openedBut[1].trim()} opens successfully, but ${openedBut[2].trim().replace(/[.]+$/, "")}.`]
    : (negatives.length ? negatives : [body || "Not supplied"]).map((s) => endWithStop(sentenceCase(stripLocation(s, page))));
  const actual = actualParts.join(" ");
  let expected: string;
  if (missingOption) expected = `Users should be able to ${missingOption}.`;
  else if (/not clickable/.test(t)) expected = `The ${/\b([\w-]+(?:\s+[\w-]+)?)\s+(?:is|are)\s+not clickable/.exec(t)?.[1] ?? "element"} should be clickable and perform its intended action.`;
  else if (/does nothing|not working|doesn't work/.test(t)) {
    const clicked = /\bclick(?:ing)?\s+(?:on\s+)?((?:the\s+)?[\w\s'-]+?)\s+(?:in the [\w\s-]+?\s+)?(?:does nothing|is not working|doesn't work)/.exec(t)?.[1];
    expected = clicked ? `Clicking ${clicked.startsWith("the ") ? clicked : `the ${clicked}`} should perform its intended action and show the expected result.` : "The action should work as intended and show the expected result.";
  } else if (/\berror|fails?|failed|exception/.test(t)) expected = "The action should complete successfully without any error.";
  else if (/not available|missing/.test(t)) expected = "The missing feature should be available and work as intended.";
  else expected = "The feature should behave as described in the requirements.";

  const description = all.length ? all.map((s) => endWithStop(sentenceCase(s))).join(" ") : "Not supplied.";

  return [
    `Issue Title: ${title || "Unexpected Application Behaviour"}`,
    `Description: ${description}`,
    `Steps to Reproduce:\n${steps.map((s, i) => `${i + 1}. ${sentenceCase(s)}`).join("\n")}`,
    `Actual Result: ${actual}`,
    `Expected Result: ${expected}`,
    `Affected Page: ${page}`,
    `Category: ${category(t)}`,
    `Severity: ${severity(t)}`,
  ].join("\n\n");
}
