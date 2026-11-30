import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { csvCell } from "@/lib/pipeline";
import { CHANNELS, CLASS, COLUMNS, DEFAULT_COLS, INFLUENCE, LEVELS, PRIORITY, STATUS, UUID_RE, type ColKey, type ContactRow } from "@/lib/contact-ui";
import { contactFilterJson, parseContactQuery } from "@/lib/contacts";
import { formatDate } from "@/lib/dates";

export const runtime = "nodejs";

// Xuất liên hệ ra CSV (UTF-8 có BOM) hoặc Excel theo đúng bộ lọc / dòng đã chọn / cột đã chọn.
// Quyền: cần crm.export (kiểm tra ở CSDL qua log_contact_export, đồng thời ghi nhật ký) và chỉ thấy liên hệ trong phạm vi của mình.
// Ô bắt đầu bằng = + - @ (hoặc tab / xuống dòng) được chống chèn công thức. Ngày sinh không bao giờ được xuất.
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
const safe = (v: string | number): string | number => (typeof v === "string" && /^[=+\-@\t\r\n]/.test(v) ? `'${v}` : v);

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
  const rows = ((data as { rows?: ContactRow[] } | null)?.rows ?? []) as ContactRow[];
  const keys = (q.colsExplicit ? q.cols : DEFAULT_COLS);
  const cols = ["name" as ColKey, ...keys.filter((k) => k !== "name")].map((k) => COLUMNS.find((c) => c.key === k)!).filter(Boolean);
  const { error: aerr } = await supabase.rpc("log_contact_export", { p_count: rows.length, p_note: `${sp.dinhdang === "xlsx" ? "xlsx" : "csv"}: ${ids.length ? `${ids.length} dòng đã chọn` : req.nextUrl.search.slice(0, 230)}` });
  if (aerr) return new NextResponse("Bạn không có quyền xuất dữ liệu liên hệ", { status: 403 });
  const stamp = new Date().toISOString().slice(0, 10);

  if (sp.dinhdang === "xlsx") {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Liên hệ");
    ws.addRow(cols.map((c) => c.label)).font = { bold: true };
    for (const r of rows) ws.addRow(cols.map((c) => safe(val(r, c.key))));
    ws.columns.forEach((c) => { c.width = 20; });
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(buf, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="lien-he-${stamp}.xlsx"`, "Cache-Control": "no-store" } });
  }
  const csv = "﻿" + [cols.map((c) => c.label), ...rows.map((r) => cols.map((c) => val(r, c.key)))].map((row) => row.map((x) => (typeof x === "number" ? String(x) : csvCell(x))).join(",")).join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="lien-he-${stamp}.csv"`, "Cache-Control": "no-store" } });
}
