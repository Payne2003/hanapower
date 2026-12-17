import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { csvCell } from "@/lib/pipeline";
import { CHANNELS, CLASS, COLUMNS, DEFAULT_COLS, INFLUENCE, LEVELS, PRIORITY, STATUS, UUID_RE, type ColKey, type ContactRow } from "@/lib/contact-ui";
import { contactFilterJson, parseContactQuery } from "@/lib/contacts";
import { formatDate } from "@/lib/dates";
import { buildDailyExcelWorkbook, buildExcelWorkbook, excelFileResponse, type ExcelColumnSpec } from "@/lib/python-excel";

export const runtime = "nodejs";

// Xuất liên hệ ra CSV (UTF-8 có BOM) hoặc Excel (Python + XlsxWriter) theo đúng bộ lọc / dòng đã chọn / cột đã chọn.
// Quyền: cần crm.export (kiểm tra ở CSDL qua log_contact_export, đồng thời ghi nhật ký) và chỉ thấy liên hệ trong phạm vi của mình.
// Ngày sinh không bao giờ được xuất.
const val = (r: ContactRow, k: ColKey): string | number => {
  switch (k) {
    case "code": return r.code; case "name": return r.full_name; case "nickname": return r.nickname ?? ""; case "company": return r.account_name ?? ""; case "industry": return r.industry_name ?? "";
    case "title": return r.job_title ?? ""; case "department": return r.department ?? ""; case "level": return r.management_level ? LEVELS[r.management_level] ?? "" : "";
    case "phone": return r.phone ?? ""; case "phone2": return r.phone2 ?? ""; case "email": return r.email ?? ""; case "email2": return r.email2 ?? "";
    case "channel": return r.preferred_channel ? CHANNELS[r.preferred_channel] ?? "" : ""; case "address": return r.work_address ?? ""; case "province": return r.province ?? "";
    case "owner": return r.owner_name ?? ""; case "team": return (r.owner_depts ?? []).join("; "); case "source": return r.source_name ?? "";
    case "influence": return INFLUENCE[r.influence]?.label ?? r.influence; case "inf_score": return r.influence_scored && r.influence_score !== null ? r.influence_score : "Chưa đủ dữ liệu";
    case "eng_score": return r.engagement_scored && r.engagement_score !== null ? r.engagement_score : "Chưa đủ dữ liệu";
    case "class": return r.relationship_class ? CLASS[r.relationship_class]?.label ?? "" : "Chưa đủ dữ liệu"; case "status": return STATUS[r.status]?.label ?? r.status;
    case "priority": return PRIORITY[r.priority]?.label ?? r.priority; case "primary": return r.is_primary ? "Đại diện chính" : r.is_decision_maker ? "Ra quyết định" : "";
    case "interaction": return r.last_interaction ? formatDate(r.last_interaction.slice(0, 10)) : ""; case "care": return r.next_care_date ? formatDate(r.next_care_date) : "";
    case "opps": return r.opp_count; case "completeness": return r.completeness; case "created": return formatDate(r.created_at.slice(0, 10)); case "updated": return formatDate(r.updated_at.slice(0, 10));
    case "labels": return (r.labels ?? []).map((l) => l.name).join("; ");
  }
};

function contactColSpec(k: ColKey, label: string): ExcelColumnSpec {
  if (k === "phone" || k === "phone2") return { label, type: "text", numFmt: "@" };
  if (k === "opps") return { label, type: "number", sum: true };
  if (k === "completeness") return { label, type: "pct" };
  if (k === "inf_score" || k === "eng_score") return { label, type: "number" };
  if (["interaction", "care", "created", "updated"].includes(k)) return { label, type: "date" };
  return { label, type: "text" };
}

export async function GET(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  const me = ctx as { permissions?: string[]; user_id?: string } | null;
  if (!me) return new NextResponse("Chưa đăng nhập", { status: 401 });
  if (!me.permissions?.includes("crm.export")) return new NextResponse("Bạn không có quyền xuất dữ liệu liên hệ", { status: 403 });

  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const q = parseContactQuery(sp, me.user_id ?? "", DEFAULT_COLS);
  const ids = (sp.ids ?? "").split(",").filter((x) => UUID_RE.test(x)).slice(0, 5000);
  const { data, error } = await supabase.rpc("contact_list", {
    p_q: q.q || null, p_view: q.view || null, p_f: contactFilterJson(q), p_mode: q.mode, p_archived: q.archived, p_ids: ids.length ? ids : null, p_sort: q.sort, p_dir: q.dir, p_limit: 5000, p_offset: 0,
  });
  if (error) return new NextResponse("Không tải được dữ liệu", { status: 500 });
  const rawRows = ((data as { rows?: ContactRow[] } | null)?.rows ?? []) as ContactRow[];
  const dayRe = /^\d{4}-\d{2}-\d{2}$/;
  const singleDay = sp.ngay && dayRe.test(sp.ngay) ? sp.ngay : null;
  const fromD = singleDay ?? (sp.tu && dayRe.test(sp.tu) ? sp.tu : null);
  const toD = singleDay ?? (sp.den && dayRe.test(sp.den) ? sp.den : null);
  const rows = (fromD || toD) ? rawRows.filter((r) => { const d = r.created_at.slice(0, 10); return (!fromD || d >= fromD) && (!toD || d <= toD); }) : rawRows;
  const keys = (q.colsExplicit ? q.cols : DEFAULT_COLS);
  const cols = ["name" as ColKey, ...keys.filter((k) => k !== "name")].map((k) => COLUMNS.find((c) => c.key === k)!).filter(Boolean);
  const { error: aerr } = await supabase.rpc("log_contact_export", { p_count: rows.length, p_note: `${sp.dinhdang === "xlsx" ? "xlsx" : "csv"}: ${ids.length ? `${ids.length} dòng đã chọn` : req.nextUrl.search.slice(0, 230)}` });
  if (aerr) return new NextResponse("Bạn không có quyền xuất dữ liệu liên hệ", { status: 403 });
  const stamp = new Date().toISOString().slice(0, 10);

  if (sp.dinhdang === "xlsx") {
    const excelCols = cols.map((c) => contactColSpec(c.key, c.label));
    if (sp.theongay === "1") {
      const buf = await buildDailyExcelWorkbook({
        title: "HANA MEDIA — DANH SÁCH LIÊN HỆ",
        subtitlePrefix: `Xuất ngày ${formatDate(stamp)}`,
        columns: excelCols,
        items: rows.map((r) => ({ dayIso: r.created_at.slice(0, 10), row: cols.map((c) => val(r, c.key)) })),
      });
      return excelFileResponse(buf, `lien-he-theo-ngay-${stamp}.xlsx`);
    }
    const buf = await buildExcelWorkbook({
      mode: "report",
      sheet: "Liên hệ",
      title: "HANA MEDIA — DANH SÁCH LIÊN HỆ",
      subtitle: `Xuất ngày ${formatDate(stamp)} · ${rows.length} dòng`,
      columns: excelCols,
      rows: rows.map((r) => cols.map((c) => val(r, c.key))),
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
    });
    return excelFileResponse(buf, `lien-he-${stamp}.xlsx`);
  }
  const csv = "\uFEFF" + [cols.map((c) => c.label), ...rows.map((r) => cols.map((c) => val(r, c.key)))].map((row) => row.map((x) => (typeof x === "number" ? String(x) : csvCell(x))).join(",")).join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="lien-he-${stamp}.csv"`, "Cache-Control": "no-store" } });
}
