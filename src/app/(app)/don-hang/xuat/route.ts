import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseListQuery } from "@/lib/sales-list";
import { getOrderList } from "@/lib/orders";
import { orderCfg } from "@/lib/order-ui";
import { sendExport } from "@/lib/sales-export";
import { UUID_RE } from "@/lib/sales-ui";

export const runtime = "nodejs";

// Xuất đơn hàng (CSV / Excel) theo bộ lọc / dòng đã chọn / cột đã chọn. Quyền crm.export; cột giá vốn / chi phí / lợi nhuận chỉ khi có orders.view_cost; ghi nhật ký.
export async function GET(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  const me = ctx as { permissions?: string[]; user_id?: string } | null;
  if (!me) return new NextResponse("Chưa đăng nhập", { status: 401 });
  if (!me.permissions?.includes("crm.export")) return new NextResponse("Bạn không có quyền xuất dữ liệu", { status: 403 });
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const cfg = orderCfg();
  const q = parseListQuery(sp, cfg, me.user_id ?? "");
  const ids = (sp.ids ?? "").split(",").filter((x) => UUID_RE.test(x)).slice(0, 2000);
  const list = await getOrderList(q, cfg, { ids: ids.length ? ids : undefined, all: true });
  return sendExport({ cfg, rows: list.rows, cols: q.cols, costOk: Boolean(me.permissions?.includes("orders.view_cost")), xlsx: sp.dinhdang === "xlsx", byDay: sp.theongay === "1", ngay: sp.ngay, fromDay: sp.tu, toDay: sp.den, sheet: "Đơn hàng", file: "don-hang",
    note: ids.length ? `${ids.length} dòng đã chọn` : req.nextUrl.search.slice(0, 230),
    log: async (count, note) => !(await supabase.rpc("log_sales_export", { p_module: "order", p_count: count, p_note: note })).error });
}
