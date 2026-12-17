import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { csvCell } from "@/lib/pipeline";
import { COLUMNS, DEFAULT_COLS, FORECAST_CAT, HEALTH, LOST_REASONS, OPP_PRIORITY, OPP_TYPES, UUID_RE, type ColKey, type OppRow } from "@/lib/opp-ui";
import { oppFilterJson, parseOppQuery } from "@/lib/opportunities";
import { formatDate } from "@/lib/dates";
import { buildDailyExcelWorkbook, buildExcelWorkbook, excelFileResponse, type ExcelColumnSpec } from "@/lib/python-excel";

export const runtime = "nodejs";

// Xuất cơ hội (CSV UTF-8 BOM hoặc Excel qua Python + XlsxWriter) theo bộ lọc / dòng đã chọn / cột đã chọn; hoặc báo cáo Pipeline / Dự báo / Thắng-thua (?loai=).
// Quyền: crm.export (kiểm tra ở CSDL qua log_opportunity_export, đồng thời ghi nhật ký). Cột giá vốn / lợi nhuận chỉ xuất khi có quyền xem giá vốn.
const val = (r: OppRow, k: ColKey): string | number => {
  switch (k) {
    case "code": return r.code; case "name": return r.name; case "account": return r.account_name; case "contact": return r.contact_name ?? ""; case "dm": return r.dm_name ?? ""; case "pipeline": return r.pipeline_name;
    case "stage": return r.stage_name; case "type": return OPP_TYPES[r.opp_type] ?? r.opp_type; case "source": return r.source_name ?? ""; case "owner": return r.owner_name ?? ""; case "dept": return r.dept_name ?? "";
    case "products": return r.product_count; case "subtotal": return Number(r.subtotal); case "discount": return Number(r.discount_total); case "tax": return Number(r.tax_total); case "value": return Number(r.value);
    case "cost": return r.est_cost ?? ""; case "profit": return r.gross_profit ?? ""; case "margin": return r.margin_pct ?? ""; case "probability": return Number(r.probability); case "weighted": return Number(r.weighted);
    case "close": return r.expected_close_date ? formatDate(r.expected_close_date) : ""; case "closed": return r.closed_on ? formatDate(r.closed_on) : ""; case "days_in_stage": return r.days_in_stage; case "cycle": return r.cycle_days;
    case "priority": return OPP_PRIORITY[r.priority]?.label ?? r.priority; case "health": return r.health_scored && r.health_score !== null ? `${r.health_score} (${HEALTH[r.health_class ?? ""]?.label ?? ""})` : "Chưa đủ dữ liệu";
    case "forecast": return FORECAST_CAT[r.forecast]?.label ?? r.forecast; case "activity": return r.last_activity ? formatDate(r.last_activity.slice(0, 10)) : ""; case "next_step": return r.next_step ?? "";
    case "competitors": return r.competitor_count; case "quotes": return r.quote_count; case "contracts": return r.contract_count; case "created": return formatDate(r.created_at.slice(0, 10)); case "updated": return formatDate(r.updated_at.slice(0, 10));
    case "labels": return (r.labels ?? []).map((l) => l.name).join("; ");
  }
};

function oppColSpec(k: ColKey, label: string): ExcelColumnSpec {
  if (["subtotal", "discount", "tax", "value", "cost", "profit", "weighted"].includes(k)) {
    return { label, type: "money", sum: true };
  }
  if (["margin", "probability"].includes(k)) return { label, type: "pct" };
  if (["days_in_stage", "cycle"].includes(k)) return { label, type: "days" };
  if (["products", "competitors", "quotes", "contracts"].includes(k)) return { label, type: "number", sum: true };
  if (["close", "closed", "activity", "created", "updated"].includes(k)) return { label, type: "date" };
  return { label, type: "text" };
}

export async function GET(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  const me = ctx as { permissions?: string[]; user_id?: string } | null;
  if (!me) return new NextResponse("Chưa đăng nhập", { status: 401 });
  if (!me.permissions?.includes("crm.export")) return new NextResponse("Bạn không có quyền xuất dữ liệu cơ hội", { status: 403 });
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const xlsx = sp.dinhdang === "xlsx";
  const stamp = new Date().toISOString().slice(0, 10);
  const byDay = sp.theongay === "1";
  let header: string[] = [];
  let excelCols: ExcelColumnSpec[] = [];
  let body: (string | number)[][] = [];
  let dayIsos: string[] | null = null;
  let name = "co-hoi";
  let sheetTitle = "Cơ hội";
  let note = "";

  if (sp.loai === "du-bao" || sp.loai === "bao-cao" || sp.loai === "thang-thua") {
    if (sp.loai === "du-bao") {
      const { data, error } = await supabase.rpc("forecast_view", { p_period: ["month", "quarter", "year"].includes(sp.ky ?? "") ? sp.ky : "month", p_start: null, p_group: ["owner", "dept", "stage", "industry", "source", "none"].includes(sp.nhom ?? "") ? sp.nhom : "owner" });
      if (error) return new NextResponse("Bạn không có quyền xem dự báo", { status: 403 });
      const d = data as { rows: Record<string, number | string>[] };
      header = ["Nhóm", "Số cơ hội", "Pipeline", "Best Case", "Commit", "Closed Won", "Weighted", "Dự báo thận trọng", "Dự báo cơ sở", "Dự báo lạc quan", "Giá trị hợp đồng", "Đã thu"];
      excelCols = [
        { label: "Nhóm", type: "text" },
        { label: "Số cơ hội", type: "number", sum: true },
        { label: "Pipeline", type: "money", sum: true },
        { label: "Best Case", type: "money", sum: true },
        { label: "Commit", type: "money", sum: true },
        { label: "Closed Won", type: "money", sum: true },
        { label: "Weighted", type: "money", sum: true },
        { label: "Dự báo thận trọng", type: "money", sum: true },
        { label: "Dự báo cơ sở", type: "money", sum: true },
        { label: "Dự báo lạc quan", type: "money", sum: true },
        { label: "Giá trị hợp đồng", type: "money", sum: true },
        { label: "Đã thu", type: "money", sum: true },
      ];
      body = d.rows.map((r) => [String(r.label), Number(r.n), Number(r.pipeline), Number(r.best_case), Number(r.commit), Number(r.closed), Number(r.weighted), Number(r.conservative), Number(r.base), Number(r.optimistic), Number(r.contract_value), Number(r.collected)]);
      name = "du-bao"; sheetTitle = "Dự báo cơ hội"; note = "dự báo";
    } else {
      const { data, error } = await supabase.rpc("opportunity_report", { p_from: /^\d{4}-\d{2}-\d{2}$/.test(sp.tu ?? "") ? sp.tu : null, p_to: /^\d{4}-\d{2}-\d{2}$/.test(sp.den ?? "") ? sp.den : null });
      if (error) return new NextResponse("Không có quyền xem báo cáo", { status: 403 });
      const d = data as { by_stage: { name: string; count: number; value: number; weighted: number }[]; win_loss: { lost_reasons: { code: string; count: number; value: number }[]; by_owner: { owner: string; won: number; lost: number; rate: number | null }[] } };
      if (sp.loai === "bao-cao") {
        header = ["Giai đoạn", "Số cơ hội", "Giá trị", "Doanh thu kỳ vọng"];
        excelCols = [
          { label: "Giai đoạn", type: "text" },
          { label: "Số cơ hội", type: "number", sum: true },
          { label: "Giá trị", type: "money", sum: true },
          { label: "Doanh thu kỳ vọng", type: "money", sum: true },
        ];
        body = d.by_stage.map((s) => [s.name, s.count, Number(s.value), Number(s.weighted)]);
        name = "pipeline"; sheetTitle = "Báo cáo Pipeline"; note = "pipeline";
      } else {
        header = ["Lý do thua", "Số cơ hội", "Giá trị"];
        excelCols = [
          { label: "Lý do thua", type: "text" },
          { label: "Số cơ hội", type: "number", sum: true },
          { label: "Giá trị", type: "money", sum: true },
        ];
        body = d.win_loss.lost_reasons.map((r) => [LOST_REASONS[r.code] ?? r.code, r.count, Number(r.value)]);
        name = "thang-thua"; sheetTitle = "Phân tích Thắng / Thua"; note = "thắng/thua";
      }
    }
  } else {
    const q = parseOppQuery(sp, me.user_id ?? "", DEFAULT_COLS);
    const ids = (sp.ids ?? "").split(",").filter((x) => UUID_RE.test(x)).slice(0, 5000);
    const { data, error } = await supabase.rpc("opportunity_list", { p_q: q.q || null, p_view: q.view || null, p_f: oppFilterJson(q), p_mode: q.mode, p_archived: q.archived, p_ids: ids.length ? ids : null, p_sort: q.sort, p_dir: q.dir, p_limit: 5000, p_offset: 0, p_board: false, p_pipeline: q.pipeline || null });
    if (error) return new NextResponse("Không tải được dữ liệu", { status: 500 });
    const rawRows = ((data as { rows?: OppRow[] } | null)?.rows ?? []) as OppRow[];
    const dayRe = /^\d{4}-\d{2}-\d{2}$/;
    const singleDay = sp.ngay && dayRe.test(sp.ngay) ? sp.ngay : null;
    const fromD = singleDay ?? (sp.tu && dayRe.test(sp.tu) ? sp.tu : null);
    const toD = singleDay ?? (sp.den && dayRe.test(sp.den) ? sp.den : null);
    const rows = (fromD || toD) ? rawRows.filter((r) => { const d = r.created_at.slice(0, 10); return (!fromD || d >= fromD) && (!toD || d <= toD); }) : rawRows;
    const cost = Boolean(me.permissions?.includes("opportunities.view_cost"));
    const keys = (q.colsExplicit ? q.cols : DEFAULT_COLS);
    const cols = ["name" as ColKey, ...keys.filter((k) => k !== "name")].map((k) => COLUMNS.find((c) => c.key === k)!).filter((c) => c && (cost || !c.cost));
    header = cols.map((c) => c.label);
    excelCols = cols.map((c) => oppColSpec(c.key, c.label));
    body = rows.map((r) => cols.map((c) => val(r, c.key)));
    dayIsos = rows.map((r) => r.created_at.slice(0, 10));
    note = ids.length ? `${ids.length} dòng đã chọn` : req.nextUrl.search.slice(0, 230);
  }
  const { error: aerr } = await supabase.rpc("log_opportunity_export", { p_count: body.length, p_note: `${xlsx ? (byDay ? "xlsx theo ngày" : "xlsx") : "csv"} ${sp.loai ?? "danh sách"}: ${note}` });
  if (aerr) return new NextResponse("Bạn không có quyền xuất dữ liệu cơ hội", { status: 403 });
  if (xlsx) {
    if (byDay && dayIsos) {
      const buf = await buildDailyExcelWorkbook({
        title: `HANA MEDIA — ${sheetTitle.toUpperCase()}`,
        subtitlePrefix: `Xuất ngày ${formatDate(stamp)}`,
        columns: excelCols,
        items: body.map((row, i) => ({ dayIso: dayIsos![i], row })),
      });
      return excelFileResponse(buf, `${name}-theo-ngay-${stamp}.xlsx`);
    }
    const buf = await buildExcelWorkbook({
      mode: "report",
      sheet: sheetTitle,
      title: `HANA MEDIA — ${sheetTitle.toUpperCase()}`,
      subtitle: `Xuất ngày ${formatDate(stamp)} · ${body.length} dòng`,
      columns: excelCols,
      rows: body,
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
    });
    return excelFileResponse(buf, `${name}-${stamp}.xlsx`);
  }
  const csv = "\uFEFF" + [header, ...body].map((row) => row.map((x) => (typeof x === "number" ? String(x) : csvCell(x))).join(",")).join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-${stamp}.csv"`, "Cache-Control": "no-store" } });
}
