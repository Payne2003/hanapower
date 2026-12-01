import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type Period = { from: string; to: string; prev_from: string; prev_to: string; label: string; compare: string };
export type Exec = { period: Period; fin_ok: boolean; cost_ok: boolean; current: Record<string, number | null>; previous: Record<string, number | null>; series: { month: string; bookings: string; accepted: string; cash: string | null }[];
  snapshot: { pipeline_value: number; pipeline_weighted: number; pipeline_count: number; active_contracts: number; active_value: number; orders_in_progress: number; orders_overdue: number; receivable: number | null } };
export const PERIODS: { key: string; label: string }[] = [{ key: "month", label: "Tháng này" }, { key: "last_month", label: "Tháng trước" }, { key: "quarter", label: "Quý này" }, { key: "last_quarter", label: "Quý trước" }, { key: "year", label: "Năm nay" }, { key: "last_year", label: "Năm trước" }];
export const BI_TABS: { key: string; label: string; fin?: boolean; builder?: boolean }[] = [
  { key: "tong-quan", label: "Tổng quan điều hành" }, { key: "doanh-so", label: "Doanh số · nghiệm thu · thực thu" }, { key: "pipeline", label: "Phễu & dự báo" }, { key: "khach-hang", label: "Khách hàng" }, { key: "nhan-vien", label: "Nhân viên kinh doanh" },
  { key: "san-pham", label: "Sản phẩm" }, { key: "san-xuat", label: "Sản xuất" }, { key: "cong-no", label: "Công nợ", fin: true }, { key: "dong-tien", label: "Dòng tiền", fin: true }, { key: "tao-bao-cao", label: "Tạo báo cáo", builder: true },
];
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(`Không tải được báo cáo: ${error.message}`);
  return data as T;
}
export const biExecutive = (period: string, from: string | null, to: string | null, compare: string) => rpc<Exec>("bi_executive", { p_period: period, p_from: from, p_to: to, p_compare: compare });
export const biCustomers = (period: string, from: string | null, to: string | null) => rpc<Record<string, any>>("bi_customers", { p_period: period, p_from: from, p_to: to }); // eslint-disable-line @typescript-eslint/no-explicit-any
export const biPeople = (period: string, from: string | null, to: string | null) => rpc<Record<string, any>>("bi_sales_people", { p_period: period, p_from: from, p_to: to }); // eslint-disable-line @typescript-eslint/no-explicit-any
export const biProducts = (period: string, from: string | null, to: string | null) => rpc<Record<string, any>>("bi_products", { p_period: period, p_from: from, p_to: to }); // eslint-disable-line @typescript-eslint/no-explicit-any
export const biProduction = (period: string, from: string | null, to: string | null) => rpc<Record<string, any>>("bi_production", { p_period: period, p_from: from, p_to: to }); // eslint-disable-line @typescript-eslint/no-explicit-any
export const biAr = () => rpc<Record<string, any>>("bi_ar", {}); // eslint-disable-line @typescript-eslint/no-explicit-any
export const biCashflow = (weeks: number) => rpc<Record<string, any>>("bi_cashflow", { p_weeks: weeks }); // eslint-disable-line @typescript-eslint/no-explicit-any
export const biReportSources = () => rpc<{ key: string; label: string; date_label: string; dims: { key: string; label: string }[]; measures: { key: string; label: string }[] }[]>("bi_report_sources", {});
export const biReportRun = (source: string, dims: string[], measures: { key: string; agg?: string }[], filters: Record<string, string>, limit = 200) => rpc<{ source: string; source_label: string; columns: { key: string; label: string; type: string }[]; rows: Record<string, unknown>[]; truncated: boolean }>("bi_report_run", { p_source: source, p_dims: dims, p_measures: measures, p_filters: filters, p_limit: limit });
export const pipelineReport = (from: string, to: string) => rpc<Record<string, any>>("opportunity_report", { p_from: from, p_to: to }); // eslint-disable-line @typescript-eslint/no-explicit-any
export const forecastView = (period: string) => rpc<Record<string, any>>("forecast_view", { p_period: period, p_start: null, p_group: "none" }); // eslint-disable-line @typescript-eslint/no-explicit-any
