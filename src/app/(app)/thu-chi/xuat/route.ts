import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { csvCell } from "@/lib/pipeline";
import { formatDate } from "@/lib/dates";
import { expenseArgs, incomeArgs, parseFinanceQuery } from "@/lib/finance";
import { BUCKET, DATE_RE, UUID_RE } from "@/lib/finance-ui";
import { buildDailyExcelWorkbook, buildExcelWorkbook, excelFileResponse, type ExcelColumnSpec } from "@/lib/python-excel";

export const runtime = "nodejs";

// Xuất CSV UTF-8 có BOM hoặc Excel (Python + XlsxWriter, hỗ trợ ?dinhdang=xlsx và ?theongay=1).
// Dùng CHÍNH các hàm CSDL của màn hình (cùng bộ lọc, cùng quyền xem / RLS).
const APPROVAL: Record<string, string> = { draft: "Nháp", submitted: "Chờ duyệt", approved: "Đã duyệt", rejected: "Từ chối" };
const PAY: Record<string, string> = { unpaid: "Chưa thanh toán", paid: "Đã thanh toán" };
type R = Record<string, unknown>;

export async function GET(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  const c = ctx as { permissions?: string[]; today?: string; roles?: string[] } | null;
  if (!c) return new NextResponse("Chưa đăng nhập", { status: 401 });
  if (c.roles?.includes("collaborator")) return new NextResponse("Bạn không có quyền xuất dữ liệu tài chính", { status: 403 });
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  if (sp.ngay && DATE_RE.test(sp.ngay)) {
    sp.tu = sp.ngay;
    sp.den = sp.ngay;
  }
  const type = sp.type ?? "";
  const q = parseFinanceQuery(sp, c.today ?? new Date().toISOString().slice(0, 10));
  let header: string[] = [];
  let excelCols: ExcelColumnSpec[] = [];
  let rows: unknown[][] = [];
  let dayIsos: (string | null)[] | null = null;
  let file = "";
  let sheetTitle = "Thu chi";

  if (type === "incomes") {
    const { data, error } = await supabase.rpc("income_list", incomeArgs(q, false));
    if (error) return new NextResponse(error.message, { status: 403 });
    const list = data as { rows: R[] };
    header = ["Ngày thực thu", "Loại", "Dự án", "Khách hàng", "Mốc", "Nguồn thu", "Nội dung", "Số tiền", "Số hóa đơn", "Hình thức", "Phòng ban", "Người phụ trách", "Số chứng từ", "Trạng thái", "Lý do hủy"];
    excelCols = [
      { label: "Ngày thực thu", type: "date" },
      { label: "Loại", type: "text" },
      { label: "Dự án", type: "text" },
      { label: "Khách hàng", type: "text" },
      { label: "Mốc", type: "text" },
      { label: "Nguồn thu", type: "text" },
      { label: "Nội dung", type: "text" },
      { label: "Số tiền", type: "money", sum: true },
      { label: "Số hóa đơn", type: "text", numFmt: "@" },
      { label: "Hình thức", type: "text" },
      { label: "Phòng ban", type: "text" },
      { label: "Người phụ trách", type: "text" },
      { label: "Số chứng từ", type: "number", sum: true },
      { label: "Trạng thái", type: "text" },
      { label: "Lý do hủy", type: "text" },
    ];
    rows = list.rows.map((i) => [formatDate(i.occurred_on as string), i.is_milestone ? "Thu theo mốc" : "Thu khác", i.project_code ? `${i.project_code} - ${i.project_name}` : "", i.customer_name ?? "", i.milestone_name ?? "", i.source_name ?? "", i.description ?? "", Number(i.amount ?? 0), i.invoice_no ?? "", i.payment_method ?? "", i.department_name ?? "", i.owner_name ?? "", Number(i.file_count ?? 0), i.status === "cancelled" ? "Đã hủy" : "Đã ghi nhận", i.cancel_reason ?? ""]);
    dayIsos = list.rows.map((i) => String(i.occurred_on ?? "").slice(0, 10));
    file = "khoan-thu";
    sheetTitle = "Khoản thu";
  } else if (type === "expenses") {
    const { data, error } = await supabase.rpc("expense_list", expenseArgs(q, false));
    if (error) return new NextResponse(error.message, { status: 403 });
    const list = data as { rows: R[] };
    header = ["Ngày phát sinh", "Dự án", "Loại chi phí", "Người nhận", "Nội dung", "Số tiền", "Hạn thanh toán", "Duyệt", "Thanh toán", "Hình thức", "Phòng ban", "Người đề nghị", "Số chứng từ", "Link chứng từ"];
    excelCols = [
      { label: "Ngày phát sinh", type: "date" },
      { label: "Dự án", type: "text" },
      { label: "Loại chi phí", type: "text" },
      { label: "Người nhận", type: "text" },
      { label: "Nội dung", type: "text" },
      { label: "Số tiền", type: "money", sum: true },
      { label: "Hạn thanh toán", type: "date" },
      { label: "Duyệt", type: "text" },
      { label: "Thanh toán", type: "text" },
      { label: "Hình thức", type: "text" },
      { label: "Phòng ban", type: "text" },
      { label: "Người đề nghị", type: "text" },
      { label: "Số chứng từ", type: "number", sum: true },
      { label: "Link chứng từ", type: "text" },
    ];
    rows = list.rows.map((e) => [formatDate(e.occurred_on as string), e.project_code ? `${e.project_code} - ${e.project_name}` : "Chi chung", e.category_name ?? "", e.payee_name ?? "", e.description ?? "", Number(e.amount ?? 0), formatDate(e.due_date as string | null), APPROVAL[String(e.approval)] ?? "", PAY[String(e.payment)] ?? "", e.payment_method ?? "", e.department_name ?? "", e.owner_name ?? "", Number(e.file_count ?? 0), e.invoice_url ?? ""]);
    dayIsos = list.rows.map((e) => String(e.occurred_on ?? "").slice(0, 10));
    file = "khoan-chi";
    sheetTitle = "Khoản chi";
  } else if (type === "receivables") {
    const bucket = sp.nhom && sp.nhom !== "overdue" ? sp.nhom : null;
    const { data, error } = await supabase.rpc("receivables", { p_group: sp.gom === "project" ? "project" : "customer", p_customer: sp.kh && UUID_RE.test(sp.kh) ? sp.kh : null, p_project: sp.da && UUID_RE.test(sp.da) ? sp.da : null, p_bucket: bucket });
    if (error) return new NextResponse(error.message, { status: 403 });
    const groups = (data as { groups: { items: R[] }[] }).groups;
    header = ["Khách hàng", "Dự án", "Mốc", "Số tiền", "Hạn thu", "Số ngày trễ", "Nhóm tuổi nợ", "Quản lý dự án", "Việc tiếp theo"];
    excelCols = [
      { label: "Khách hàng", type: "text" },
      { label: "Dự án", type: "text" },
      { label: "Mốc", type: "text" },
      { label: "Số tiền", type: "money", sum: true },
      { label: "Hạn thu", type: "date" },
      { label: "Số ngày trễ", type: "days" },
      { label: "Nhóm tuổi nợ", type: "text" },
      { label: "Quản lý dự án", type: "text" },
      { label: "Việc tiếp theo", type: "text" },
    ];
    const items = groups.flatMap((g) => g.items).filter((i) => sp.nhom !== "overdue" || ["d1_30", "d31_60", "d61_90", "d90p"].includes(String(i.bucket)));
    rows = items.map((i) => [i.customer_name, `${i.project_code} - ${i.project_name}`, i.milestone, Number(i.amount ?? 0), formatDate(i.due_date as string | null), Number(i.days_late) > 0 ? Number(i.days_late) : 0, BUCKET[String(i.bucket)]?.[0] ?? i.bucket, i.managers, i.next_action]);
    dayIsos = items.map((i) => String(i.due_date ?? "").slice(0, 10));
    file = "phai-thu-theo-moc";
    sheetTitle = "Phải thu theo mốc";
  } else if (type === "report") {
    const dim = ["project", "customer", "month", "department", "source", "category"].includes(sp.dim ?? "") ? sp.dim! : "project";
    const { data, error } = await supabase.rpc("finance_report", { p_dim: dim, p_from: DATE_RE.test(sp.tu ?? "") ? sp.tu : null, p_to: DATE_RE.test(sp.den ?? "") ? sp.den : null });
    if (error) return new NextResponse(error.message, { status: 403 });
    header = ["Nhóm", "Thực thu", "Thực chi (đã duyệt)", "Chênh lệch thu–chi", "Dự kiến thu (mốc chưa thu)"];
    excelCols = [
      { label: "Nhóm", type: "text" },
      { label: "Thực thu", type: "money", sum: true },
      { label: "Thực chi (đã duyệt)", type: "money", sum: true },
      { label: "Chênh lệch thu–chi", type: "money", sum: true },
      { label: "Dự kiến thu (mốc chưa thu)", type: "money", sum: true },
    ];
    rows = (data as { rows: R[] }).rows.map((r) => [r.label, Number(r.income ?? 0), Number(r.expense ?? 0), Number(r.diff ?? 0), Number(r.expected ?? 0)]);
    file = `bao-cao-${dim}`;
    sheetTitle = "Báo cáo Thu chi";
  } else if (type === "pnl") {
    if (!c.permissions?.includes("finance.view")) return new NextResponse("Bạn không có quyền xuất dữ liệu tài chính", { status: 403 });
    const { data } = await supabase.from("project_financials").select("*").order("code");
    header = ["Mã dự án", "Tên dự án", "Giá trị hợp đồng", "Đã thu", "Chi phí đã duyệt", "Chi phí đã trả", "Chênh lệch thu–chi", "Phải thu", "Phải trả", "Ngân sách chi"];
    excelCols = [
      { label: "Mã dự án", type: "text" },
      { label: "Tên dự án", type: "text" },
      { label: "Giá trị hợp đồng", type: "money", sum: true },
      { label: "Đã thu", type: "money", sum: true },
      { label: "Chi phí đã duyệt", type: "money", sum: true },
      { label: "Chi phí đã trả", type: "money", sum: true },
      { label: "Chênh lệch thu–chi", type: "money", sum: true },
      { label: "Phải thu", type: "money", sum: true },
      { label: "Phải trả", type: "money", sum: true },
      { label: "Ngân sách chi", type: "money", sum: true },
    ];
    rows = ((data ?? []) as R[]).map((r) => [r.code, r.name, Number(r.contract_value ?? 0), Number(r.revenue ?? 0), Number(r.cost ?? 0), Number(r.cost_paid ?? 0), Number(r.revenue) - Number(r.cost), Number(r.receivable ?? 0), Number(r.payable ?? 0), Number(r.budget_cost ?? 0)]);
    file = "thu-chi-theo-du-an";
    sheetTitle = "Thu chi theo dự án";
  } else return new NextResponse("Loại xuất không hợp lệ", { status: 400 });

  if (sp.dinhdang === "xlsx") {
    const cleanRows = rows.map((r) => r.map((x) => (x === null || x === undefined ? "" : (x as string | number))));
    if (sp.theongay === "1" && dayIsos) {
      const buf = await buildDailyExcelWorkbook({
        title: `HANA MEDIA — ${sheetTitle.toUpperCase()}`,
        subtitlePrefix: `${formatDate(q.from)} → ${formatDate(q.to)}`,
        columns: excelCols,
        items: cleanRows.map((row, idx) => ({ dayIso: dayIsos![idx], row })),
      });
      return excelFileResponse(buf, `${file}-theo-ngay-${q.from}_${q.to}.xlsx`);
    }
    const buf = await buildExcelWorkbook({
      mode: "report",
      sheet: sheetTitle,
      title: `HANA MEDIA — ${sheetTitle.toUpperCase()}`,
      subtitle: `Từ ${formatDate(q.from)} đến ${formatDate(q.to)} · ${rows.length} dòng`,
      columns: excelCols,
      rows: cleanRows,
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
    });
    return excelFileResponse(buf, `${file}-${q.from}_${q.to}.xlsx`);
  }

  const csv = "\uFEFF" + [header, ...rows].map((r) => r.map((x) => (typeof x === "number" ? String(x) : csvCell(x))).join(",")).join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${file}-${q.from}_${q.to}.csv"`, "Cache-Control": "no-store" } });
}
