import "server-only";
import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { csvCell } from "@/lib/pipeline";
import { fmtDate, fmtDateTime, type ColDef, type ListCfg } from "@/lib/sales-ui";

// Xuất danh sách doanh nghiệp (CSV UTF-8 BOM / Excel): quyền crm.export kiểm tra + ghi nhật ký ở CSDL (log_sales_export); chống chèn công thức (= + - @).
const safe = (v: string | number): string | number => (typeof v === "string" && /^[=+\-@\t\r\n]/.test(v) ? `'${v}` : v);
export function cellValue(c: ColDef, r: Record<string, unknown>, cfg: ListCfg): string | number {
  const v = r[c.key];
  if (v === null || v === undefined || v === "") return "";
  switch (c.type) {
    case "money": case "pct": case "number": case "days": return Number(v);
    case "date": return fmtDate(v);
    case "datetime": return fmtDateTime(v);
    case "bool": return v ? "Có" : "Không";
    case "badge": return cfg.badges[c.badge ?? ""]?.[String(v)]?.[0] ?? String(v);
    default: return String(v);
  }
}
export async function sendExport(opts: { cfg: ListCfg; rows: Record<string, unknown>[]; cols: string[]; costOk: boolean; xlsx: boolean; note: string; log: (count: number, note: string) => Promise<boolean>; sheet: string; file: string }): Promise<NextResponse> {
  const { cfg, rows, costOk } = opts;
  const keys = [cfg.fixedCol, ...opts.cols.filter((k) => k !== cfg.fixedCol)];
  const cols = keys.map((k) => cfg.cols.find((c) => c.key === k)).filter((c): c is ColDef => Boolean(c) && (costOk || !c!.cost));
  const header = cols.map((c) => c.label); const body = rows.map((r) => cols.map((c) => cellValue(c, r, cfg)));
  if (!(await opts.log(body.length, `${opts.xlsx ? "xlsx" : "csv"}: ${opts.note}`))) return new NextResponse("Bạn không có quyền xuất dữ liệu", { status: 403 });
  const stamp = new Date().toISOString().slice(0, 10);
  if (opts.xlsx) {
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet(opts.sheet);
    ws.addRow(header).font = { bold: true }; for (const r of body) ws.addRow(r.map(safe)); ws.columns.forEach((c) => { c.width = 20; });
    return new NextResponse(Buffer.from(await wb.xlsx.writeBuffer()), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${opts.file}-${stamp}.xlsx"`, "Cache-Control": "no-store" } });
  }
  const csv = "﻿" + [header, ...body].map((row) => row.map((x) => (typeof x === "number" ? String(x) : csvCell(x))).join(",")).join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${opts.file}-${stamp}.csv"`, "Cache-Control": "no-store" } });
}
