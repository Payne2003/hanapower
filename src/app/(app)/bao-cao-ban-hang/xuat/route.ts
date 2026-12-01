import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sendExport } from "@/lib/sales-export";
import type { ColDef, ListCfg } from "@/lib/sales-ui";

export const runtime = "nodejs";

// Xuất kết quả Trình tạo báo cáo (CSV / Excel): quyền crm.export; nguồn / chiều / chỉ số do CSDL kiểm trên danh sách trắng (không SQL tùy ý); ghi nhật ký xuất.
export async function GET(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  const me = ctx as { permissions?: string[] } | null;
  if (!me) return new NextResponse("Chưa đăng nhập", { status: 401 });
  if (!me.permissions?.includes("crm.export") || !me.permissions?.includes("sales.report_builder")) return new NextResponse("Bạn không có quyền xuất báo cáo", { status: 403 });
  const sp = req.nextUrl.searchParams;
  const dims = (sp.get("chieu") ?? "").split(",").filter(Boolean).slice(0, 2);
  const meas = (sp.get("chiso") ?? "").split(",").filter(Boolean).slice(0, 6).map((x) => { const [k, a] = x.split(":"); return { key: k ?? "", agg: a ?? "sum" }; });
  const filters: Record<string, string> = {};
  if (sp.get("tu")) filters.from = sp.get("tu")!;
  if (sp.get("den")) filters.to = sp.get("den")!;
  for (const [k, v] of sp.entries()) if (k.startsWith("loc_") && v) filters[`dim_${k.slice(4)}`] = v;
  const { data, error } = await supabase.rpc("bi_report_run", { p_source: sp.get("nguon") ?? "", p_dims: dims, p_measures: meas, p_filters: filters, p_limit: 1000 });
  if (error) return new NextResponse(error.message, { status: error.code === "42501" ? 403 : 400 });
  const res = data as { source_label: string; columns: { key: string; label: string; type: string }[]; rows: Record<string, unknown>[] };
  let di = 0, mi = 0;
  const cols: ColDef[] = res.columns.map((c) => { const key = c.type === "dim" ? `d${++di}` : `m${mi++}`; return { key, label: c.label, type: c.type === "dim" ? "text" : "number", align: c.type === "dim" ? undefined : "right" }; });
  const cfg: ListCfg = { module: "report", path: "/bao-cao-ban-hang", title: "Báo cáo", unit: "dòng", prefix: "report", cols, defaultCols: cols.map((c) => c.key), fixedCol: cols[0]!.key, filters: [], quick: [], sorts: [], defaultSort: "", searchHint: "", badges: {}, defaultKpis: [], exportPath: "/bao-cao-ban-hang/xuat", fileKinds: {}, costPerm: null };
  return sendExport({ cfg, rows: res.rows, cols: cols.map((c) => c.key), costOk: true, xlsx: sp.get("dinhdang") === "xlsx", sheet: "Báo cáo", file: "bao-cao-ban-hang", note: `${sp.get("nguon")} · ${dims.join("+")} · ${meas.map((m) => m.key).join(",")}`,
    log: async (count, note) => !(await supabase.rpc("log_sales_export", { p_module: "report", p_count: count, p_note: note })).error });
}
