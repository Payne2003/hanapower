import "server-only";
import { NextResponse } from "next/server";
import { csvCell } from "@/lib/pipeline";
import { formatDate } from "@/lib/dates";
import {
  buildDailyExcelWorkbook,
  buildExcelWorkbook,
  excelFileResponse,
  type ExcelColumnSpec,
  type ExcelColumnType,
} from "@/lib/python-excel";
import { fmtDate, fmtDateTime, type ColDef, type ListCfg } from "@/lib/sales-ui";

// Xuất danh sách doanh nghiệp (CSV UTF-8 BOM / Excel qua Python + XlsxWriter): quyền crm.export kiểm tra + ghi nhật ký ở CSDL; chống chèn công thức (= + - @).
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

function defaultDayIso(r: Record<string, unknown>): string | null {
  const raw = r.created_at ?? r.start_date ?? r.effective_date ?? r.sent_at ?? r.occurred_on ?? null;
  if (!raw) return null;
  const s = String(raw).trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function sendExport(opts: {
  cfg: ListCfg;
  rows: Record<string, unknown>[];
  cols: string[];
  costOk: boolean;
  xlsx: boolean;
  byDay?: boolean;
  ngay?: string | null;
  fromDay?: string | null;
  toDay?: string | null;
  dateOf?: (r: Record<string, unknown>) => string | null;
  note: string;
  log: (count: number, note: string) => Promise<boolean>;
  sheet: string;
  file: string;
}): Promise<NextResponse> {
  const { cfg, costOk } = opts;
  const getDay = opts.dateOf ?? defaultDayIso;
  const singleDay = opts.ngay && DAY_RE.test(opts.ngay) ? opts.ngay : null;
  const fromD = singleDay ?? (opts.fromDay && DAY_RE.test(opts.fromDay) ? opts.fromDay : null);
  const toD = singleDay ?? (opts.toDay && DAY_RE.test(opts.toDay) ? opts.toDay : null);

  const rows = (fromD || toD)
    ? opts.rows.filter((r) => {
        const d = getDay(r);
        if (!d) return false;
        if (fromD && d < fromD) return false;
        if (toD && d > toD) return false;
        return true;
      })
    : opts.rows;

  const keys = [cfg.fixedCol, ...opts.cols.filter((k) => k !== cfg.fixedCol)];
  const cols = keys.map((k) => cfg.cols.find((c) => c.key === k)).filter((c): c is ColDef => Boolean(c) && (costOk || !c!.cost));
  const header = cols.map((c) => c.label);
  const body = rows.map((r) => cols.map((c) => cellValue(c, r, cfg)));
  if (!(await opts.log(body.length, `${opts.xlsx ? (opts.byDay ? "xlsx theo ngày" : "xlsx") : "csv"}: ${opts.note}`))) {
    return new NextResponse("Bạn không có quyền xuất dữ liệu", { status: 403 });
  }
  const stamp = singleDay ?? new Date().toISOString().slice(0, 10);
  if (opts.xlsx) {
    const cleanNote = opts.note.replace(/^\?/, "").trim();
    const dayInfo = singleDay
      ? `Ngày ${formatDate(singleDay)}`
      : fromD || toD
        ? `${fromD ? formatDate(fromD) : "đầu"} → ${toD ? formatDate(toD) : "nay"}`
        : "";
    const columns: ExcelColumnSpec[] = cols.map((c) => ({
      label: c.label,
      type: (c.type ?? "text") as ExcelColumnType,
      sum: c.type === "money",
    }));
    if (opts.byDay) {
      const buf = await buildDailyExcelWorkbook({
        title: `HANA MEDIA — ${opts.sheet.toUpperCase()}`,
        subtitlePrefix: `Xuất ngày ${formatDate(new Date().toISOString().slice(0, 10))}${dayInfo ? ` · ${dayInfo}` : ""}${cleanNote ? ` · ${cleanNote}` : ""}`,
        columns,
        items: rows.map((r, idx) => ({ dayIso: getDay(r), row: body[idx]! })),
      });
      return excelFileResponse(buf, `${opts.file}-theo-ngay-${stamp}.xlsx`);
    }
    const buf = await buildExcelWorkbook({
      mode: "report",
      sheet: opts.sheet,
      title: `HANA MEDIA — ${opts.sheet.toUpperCase()}`,
      subtitle: `Xuất ngày ${formatDate(new Date().toISOString().slice(0, 10))}${dayInfo ? ` · ${dayInfo}` : ""} · ${body.length} dòng${cleanNote ? ` · ${cleanNote}` : ""}`,
      columns,
      rows: body,
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
    });
    return excelFileResponse(buf, `${opts.file}-${stamp}.xlsx`);
  }
  const csv = "\uFEFF" + [header, ...body].map((row) => row.map((x) => (typeof x === "number" ? String(x) : csvCell(x))).join(",")).join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${opts.file}-${stamp}.csv"`, "Cache-Control": "no-store" } });
}
