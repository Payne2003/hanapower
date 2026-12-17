import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { csvCell } from "@/lib/pipeline";
import { COLUMNS, DEFAULT_COLS, SEGMENTS, STAGE, TIER, TYPES, PRIORITY, sizeLabel, UUID_RE, type AccountRow, type ColKey } from "@/lib/account-ui";
import { filterJson, parseAccountQuery } from "@/lib/accounts";
import { formatDate } from "@/lib/dates";
import { buildDailyExcelWorkbook, buildExcelWorkbook, excelFileResponse, type ExcelColumnSpec } from "@/lib/python-excel";

export const runtime = "nodejs";

function accountColSpec(k: ColKey, label: string): ExcelColumnSpec {
  if (["value", "revenue", "debt"].includes(k)) return { label, type: "money", sum: true };
  if (["contracts", "projects"].includes(k)) return { label, type: "number", sum: true };
  if (["tax_code", "phone"].includes(k)) return { label, type: "text", numFmt: "@" };
  if (["interaction", "care", "created", "updated"].includes(k)) return { label, type: "date" };
  return { label, type: "text" };
}

// Xuất tài khoản ra CSV (UTF-8 có BOM) hoặc Excel (Python + XlsxWriter) theo đúng bộ lọc / dòng đã chọn / cột đã chọn.
export async function GET(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  const me = ctx as { permissions?: string[]; user_id?: string } | null;
  if (!me) return new NextResponse("Chưa đăng nhập", { status: 401 });
  if (!me.permissions?.includes("crm.export")) return new NextResponse("Bạn không có quyền xuất dữ liệu khách hàng", { status: 403 });

  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const q = parseAccountQuery(sp, me.user_id ?? "", DEFAULT_COLS);
  const ids = (sp.ids ?? "").split(",").filter((x) => UUID_RE.test(x)).slice(0, 5000);
  const { data, error } = await supabase.rpc("account_list", {
    p_q: q.q || null, p_view: q.view || null, p_f: filterJson(q), p_mode: q.mode, p_archived: q.archived, p_ids: ids.length ? ids : null,
    p_sort: q.sort, p_dir: q.dir, p_limit: 5000, p_offset: 0,
  });
  if (error) return new NextResponse("Không tải được dữ liệu", { status: 500 });
  const rawRows = ((data as { rows?: AccountRow[] } | null)?.rows ?? []) as AccountRow[];
  const dayRe = /^\d{4}-\d{2}-\d{2}$/;
  const singleDay = sp.ngay && dayRe.test(sp.ngay) ? sp.ngay : null;
  const fromD = singleDay ?? (sp.tu && dayRe.test(sp.tu) ? sp.tu : null);
  const toD = singleDay ?? (sp.den && dayRe.test(sp.den) ? sp.den : null);
  const rows = (fromD || toD) ? rawRows.filter((r) => { const d = r.created_at.slice(0, 10); return (!fromD || d >= fromD) && (!toD || d <= toD); }) : rawRows;
  const money = rows.length ? rows[0]!.money_ok : false;
  const keys = (q.colsExplicit ? q.cols : DEFAULT_COLS).filter((k): k is ColKey => COLUMNS.some((c) => c.key === k && (money || !c.money)));
  const cols = ["name" as ColKey, ...keys.filter((k) => k !== "name")].map((k) => COLUMNS.find((c) => c.key === k)!);
  const val = (r: AccountRow, k: ColKey): string | number => {
    switch (k) {
      case "code": return r.code; case "name": return r.name; case "short_name": return r.short_name ?? ""; case "type": return TYPES[r.type] ?? r.type;
      case "segment": return r.segment ? SEGMENTS[r.segment] ?? r.segment : ""; case "industry": return r.industry_name ?? ""; case "size": return sizeLabel(r.employee_count);
      case "tax_code": return r.tax_code ?? ""; case "phone": return r.phone ?? ""; case "email": return r.email ?? ""; case "website": return r.website ?? ""; case "address": return r.address ?? "";
      case "province": return r.province ?? ""; case "contact": return r.primary_contact_name ?? ""; case "owner": return r.owner_name ?? ""; case "dept": return (r.owner_depts ?? []).join("; ");
      case "stage": return STAGE[r.stage]?.label ?? r.stage; case "priority": return PRIORITY[r.priority]?.label ?? r.priority;
      case "score": return r.scored && r.score !== null ? `${r.score} (${TIER[r.tier ?? ""]?.label ?? ""})` : "Chưa đủ dữ liệu";
      case "contracts": return r.contract_count; case "value": return Number(r.contract_value ?? 0); case "projects": return r.project_active;
      case "revenue": return r.revenue === null ? "" : Number(r.revenue); case "debt": return r.debt === null ? "" : Number(r.debt);
      case "interaction": return r.last_interaction ? formatDate(r.last_interaction.slice(0, 10)) : ""; case "care": return r.next_care_date ? formatDate(r.next_care_date) : "";
      case "created": return formatDate(r.created_at.slice(0, 10)); case "updated": return formatDate(r.updated_at.slice(0, 10));
    }
  };
  const body = rows.map((r) => cols.map((c) => val(r, c.key)));
  const xlsx = sp.dinhdang === "xlsx";
  const byDay = sp.theongay === "1";
  const { error: aerr } = await supabase.rpc("log_account_export", {
    p_count: rows.length,
    p_note: `${xlsx ? (byDay ? "xlsx theo ngày" : "xlsx") : "csv"}: ${ids.length ? `${ids.length} dòng đã chọn` : req.nextUrl.search.slice(0, 230)}`,
  });
  if (aerr) return new NextResponse("Bạn không có quyền xuất dữ liệu khách hàng", { status: 403 });

  const stamp = new Date().toISOString().slice(0, 10);
  if (xlsx) {
    const excelCols = cols.map((c) => accountColSpec(c.key, c.label));
    if (byDay) {
      const buf = await buildDailyExcelWorkbook({
        title: "HANA MEDIA — TÀI KHOẢN KHÁCH HÀNG",
        subtitlePrefix: `Xuất ngày ${formatDate(stamp)}`,
        columns: excelCols,
        items: rows.map((r, i) => ({ dayIso: r.created_at.slice(0, 10), row: body[i]! })),
      });
      return excelFileResponse(buf, `tai-khoan-theo-ngay-${stamp}.xlsx`);
    }
    const buf = await buildExcelWorkbook({
      mode: "report",
      sheet: "Tài khoản",
      title: "HANA MEDIA — TÀI KHOẢN KHÁCH HÀNG",
      subtitle: `Xuất ngày ${formatDate(stamp)} · ${rows.length} khách hàng`,
      columns: excelCols,
      rows: body,
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
    });
    return excelFileResponse(buf, `tai-khoan-${stamp}.xlsx`);
  }

  const csv = "\uFEFF" + [cols.map((c) => c.label), ...body].map((row) => row.map((x) => (typeof x === "number" ? String(x) : csvCell(x))).join(",")).join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="tai-khoan-${stamp}.csv"`, "Cache-Control": "no-store" } });
}
