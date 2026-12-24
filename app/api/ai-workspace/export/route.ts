import ExcelJS from "exceljs";
import { z } from "zod";
import { columnsFor } from "@/lib/ai/workspace/table-schema";
import { routeDb } from "@/lib/server/db";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Excel export of an AI QA Workspace table (the edited version the user sees), with the columns of the chosen format
 * (Simple, Standard or Detailed). Limits keep one request bounded.
 */
const column = z.object({ key: z.string().max(40), label: z.string().max(60), width: z.number().min(4).max(80), values: z.array(z.string().max(40)).max(20).optional(), execution: z.boolean().optional() });
const formatColumns = z.array(z.union([z.string().max(40), z.tuple([z.string().max(40), z.string().max(60)])])).min(1).max(30);
const schema = z.object({
  format: z.enum(["simple", "standard", "detailed"]).default("standard"),
  table: z.object({
    title: z.string().trim().min(1).max(60),
    sheets: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(31),
          columns: z.array(column).min(1).max(30),
          formats: z.object({ simple: formatColumns, standard: formatColumns, detailed: formatColumns }),
          rows: z.array(z.record(z.string(), z.string().max(10_000))).max(5_000),
        }),
      )
      .min(1)
      .max(10),
  }),
});

/** Excel-safe, unique sheet name: no : \\ / ? * [ ], no leading/trailing apostrophe, at most 31 characters. */
const sheetName = (name: string, used: Set<string>) => {
  const base = name.replace(/[:\\/?*[\]]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || "Sheet";
  let n = base;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
  used.add(n.toLowerCase());
  return n;
};

/** Best-effort per-user limit (in this server instance's memory) so exports cannot be used to tie up the server. */
const EXPORTS_PER_MINUTE = 20;
const recentExports = new Map<string, number[]>();
function exportAllowed(userId: string, now = Date.now()): boolean {
  const recent = (recentExports.get(userId) ?? []).filter((t) => now - t < 60_000);
  const ok = recent.length < EXPORTS_PER_MINUTE;
  if (ok) recent.push(now);
  recentExports.set(userId, recent);
  return ok;
}

const safeName = (s: string) => s.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "QA_Report";

export async function POST(request: Request) {
  const access = await routeDb();
  if (access.denied) return access.denied;
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return Response.json({ error: "The table could not be exported (invalid or too large)." }, { status: 400 });
  const { table, format } = parsed.data;
  if (!exportAllowed(access.identity.ownerId)) return Response.json({ error: `Export limit reached: at most ${EXPORTS_PER_MINUTE} exports per minute. Wait a moment and try again.` }, { status: 429, headers: { "Retry-After": "60" } });
  const used = new Set<string>();

  const wb = new ExcelJS.Workbook();
  wb.creator = "QA Pilot AI";
  wb.created = new Date();
  for (const sheet of table.sheets) {
    const columns = columnsFor(sheet, format);
    if (!columns.length) return Response.json({ error: "The table has no columns for this format." }, { status: 400 });
    const ws = wb.addWorksheet(sheetName(sheet.name, used), { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = columns.map((c) => ({ header: c.label, key: c.key, width: c.width }));
    for (const row of sheet.rows) ws.addRow(Object.fromEntries(columns.map((c) => [c.key, row[c.key] ?? ""])));
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3864" } };
    header.alignment = { vertical: "middle", wrapText: true };
    ws.eachRow((r, i) => {
      if (i > 1) r.alignment = { vertical: "top", wrapText: true };
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
    // Dropdowns for columns with fixed values, including room for rows the user adds later.
    columns.forEach((c, idx) => {
      if (!c.values?.length) return;
      const letter = ws.getColumn(idx + 1).letter;
      for (let r = 2; r <= sheet.rows.length + 200; r++) ws.getCell(`${letter}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`"${c.values.join(",")}"`] };
    });
  }
  let buffer: ArrayBuffer;
  try {
    buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  } catch {
    return Response.json({ error: "The table could not be exported." }, { status: 400 });
  }
  const file = `QA_${safeName(table.title)}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "no-store",
    },
  });
}
