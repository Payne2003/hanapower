import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { STAGE, vnd } from "@/lib/account-ui";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Báo cáo khách hàng" };
type SP = Record<string, string | undefined>;
type Line = { key: string; label: string; count: number; revenue: number | null };
type Report = {
  money_ok: boolean; from: string; to: string; scope_all: boolean;
  growth: { month: string; new: number; total: number }[]; by_stage: { key: string; count: number }[];
  by_industry: Line[]; by_province: Line[]; by_department: Line[];
  by_owner: (Line & { won: number; uncared: number; activities: number; conversion_pct: number | null })[];
  top_revenue: { id: string; code: string; name: string; revenue: number }[]; debt_aging: { bucket: string; customers: number; amount: number }[];
  opportunities: { stage: string; count: number; value: number; weighted: number }[]; win_rate_pct: number | null;
  clv: { enough: boolean; customers: number; average?: number };
  conversion_pct: number | null; retention_pct: number | null; renewal_pct: number | null; churn_pct: number | null;
};
const AGING: Record<string, string> = { not_due: "Chưa đến hạn", d1_30: "Quá hạn 1–30 ngày", d31_60: "Quá hạn 31–60 ngày", d61_90: "Quá hạn 61–90 ngày", d90_plus: "Quá hạn trên 90 ngày" };
const OPP: Record<string, string> = { needs_analysis: "Phân tích nhu cầu", presentation: "Trình bày", negotiation: "Đàm phán", won: "Thắng", lost: "Thua" };
const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const day = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function Bars({ items, valueKey = "count" }: { items: { label: string; value: number; href?: string }[]; valueKey?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="flex flex-col gap-1.5" data-testid={`bars-${valueKey}`}>
      {items.map((i) => (
        <li key={i.label} className="grid grid-cols-[minmax(7rem,12rem)_1fr_auto] items-center gap-2 text-sm">
          {i.href ? <Link href={i.href} className="truncate text-primary hover:underline">{i.label}</Link> : <span className="truncate">{i.label}</span>}
          <div className="h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary/80" style={{ width: `${(i.value / max) * 100}%` }} /></div>
          <span className="tabular-nums text-xs text-muted-foreground">{i.value.toLocaleString("vi-VN")}</span>
        </li>
      ))}
    </ul>
  );
}
function Box({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) {
  return <section className="min-w-0 rounded-xl border bg-card p-4 shadow-[var(--shadow-card)]" data-testid={testId}><h2 className="text-sm font-semibold">{title}</h2>{hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}<div className="mt-3 overflow-x-auto">{children}</div></section>;
}
const pct = (v: number | null) => (v === null ? "Chưa có dữ liệu" : `${v}%`);

export default async function AccountReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "crm.view")) return <NoAccess what="Báo cáo khách hàng" />;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("account_report", { p_from: day(sp.tu), p_to: day(sp.den) });
  if (error) throw new Error(`Không tải được báo cáo khách hàng: ${error.message}`);
  const r = data as Report;
  const link = (qs: string) => `/tai-khoan?${qs}`;
  const hasData = r.growth.some((g) => g.total > 0);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4" data-testid="account-report">
      <Link href="/tai-khoan" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Tài khoản khách hàng</Link>
      <PageHeader title="Báo cáo khách hàng" description={`Dữ liệu thực tế trong khoảng ${r.from} → ${r.to}.${r.scope_all ? "" : " Bạn chỉ thấy khách hàng mình phụ trách."}`}
        actions={<form method="get" className="flex flex-wrap items-end gap-2" data-testid="report-range">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Từ ngày<input type="date" name="tu" defaultValue={r.from} className="h-9 rounded-lg border border-input bg-card px-2 text-sm text-foreground" /></label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Đến ngày<input type="date" name="den" defaultValue={r.to} className="h-9 rounded-lg border border-input bg-card px-2 text-sm text-foreground" /></label>
          <button className="h-9 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover">Xem</button></form>} />
      {!hasData ? <EmptyState title="Chưa có dữ liệu khách hàng để báo cáo" /> : (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="report-rates">
            {[["Tỷ lệ chuyển đổi", r.conversion_pct], ["Tỷ lệ giữ chân", r.retention_pct], ["Tỷ lệ tái ký", r.renewal_pct], ["Tỷ lệ rời bỏ", r.churn_pct], ["Tỷ lệ thắng cơ hội", r.win_rate_pct]].map(([l, v]) => (
              <li key={l as string} className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{l as string}</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{pct(v as number | null)}</p></li>))}
            <li className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Giá trị vòng đời (CLV)</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums" data-testid="report-clv">{r.money_ok ? (r.clv.enough ? vnd(r.clv.average, true) : "Chưa đủ dữ liệu") : "Không có quyền xem"}</p>
              {r.money_ok && !r.clv.enough ? <p className="text-xs text-muted-foreground">Cần ≥ 5 khách có doanh thu (hiện {r.clv.customers}).</p> : r.clv.enough ? <p className="text-xs text-muted-foreground">Doanh thu trung bình / khách có doanh thu</p> : null}</li>
          </ul>
          <div className="grid gap-4 lg:grid-cols-2">
            <Box title="Tăng trưởng khách hàng theo tháng" hint="Số khách mới tạo trong tháng." testId="rp-growth"><Bars items={r.growth.map((g) => ({ label: g.month, value: g.new }))} valueKey="growth" /></Box>
            <Box title="Phễu vòng đời khách hàng" hint="Bấm để xem danh sách." testId="rp-stage"><Bars items={r.by_stage.map((s) => ({ label: STAGE[s.key]?.label ?? s.key, value: s.count, href: link(`gd=${s.key}&loai=customer`) }))} valueKey="stage" /></Box>
            <Box title="Khách hàng theo ngành nghề" testId="rp-industry"><Bars items={r.by_industry.map((s) => ({ label: s.label, value: s.count, href: s.key ? link(`nganh=${s.key}`) : undefined }))} valueKey="industry" /></Box>
            <Box title="Khách hàng theo khu vực" testId="rp-province"><Bars items={r.by_province.map((s) => ({ label: s.label, value: s.count, href: s.key ? link(`tinh=${encodeURIComponent(s.key)}`) : undefined }))} valueKey="province" /></Box>
            <Box title="Khách hàng theo phòng ban phụ trách" testId="rp-dept"><Bars items={r.by_department.map((s) => ({ label: s.label, value: s.count, href: link(`pb=${s.key}`) }))} valueKey="dept" />{r.by_department.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có dữ liệu phòng ban.</p> : null}</Box>
            {r.money_ok ? <Box title="Doanh thu theo ngành" hint="Doanh thu đã thu trong kỳ, tính qua dự án của khách hàng." testId="rp-industry-rev"><Bars items={[...r.by_industry].sort((a, b) => Number(b.revenue) - Number(a.revenue)).map((s) => ({ label: s.label, value: Number(s.revenue ?? 0), href: s.key ? link(`nganh=${s.key}`) : undefined }))} valueKey="industry-rev" /></Box> : null}
          </div>
          {r.money_ok ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Box title="Top khách hàng theo doanh thu (trong kỳ)" testId="rp-top">
                {r.top_revenue.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có doanh thu trong kỳ.</p> : (
                  <ol className="divide-y text-sm">{r.top_revenue.map((t, i) => <li key={t.id} className="flex items-center gap-2 py-1.5"><span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span><Link href={`/tai-khoan/${t.id}`} className="flex-1 truncate text-primary hover:underline">{t.code} · {t.name}</Link><span className="tabular-nums">{vnd(t.revenue, true)}</span></li>)}</ol>)}
              </Box>
              <Box title="Phân tích công nợ theo tuổi nợ" hint="Các mốc thanh toán chưa thu." testId="rp-aging">
                {r.debt_aging.length === 0 ? <p className="text-sm text-muted-foreground">Không có công nợ.</p> : (
                  <table className="w-full text-sm"><thead><tr><th className={th}>Nhóm</th><th className={cn(th, "text-right")}>Khách</th><th className={cn(th, "text-right")}>Số tiền</th></tr></thead>
                    <tbody className="divide-y">{["not_due", "d1_30", "d31_60", "d61_90", "d90_plus"].map((b) => r.debt_aging.find((x) => x.bucket === b)).filter(Boolean).map((x) => (
                      <tr key={x!.bucket}><td className="px-3 py-1.5">{b2(x!.bucket)}</td><td className="px-3 py-1.5 text-right tabular-nums">{x!.customers}</td><td className="px-3 py-1.5 text-right tabular-nums">{vnd(x!.amount, true)}</td></tr>))}</tbody></table>)}
                <p className="mt-2 text-xs"><Link href={link("loc=overdue_debt")} className="text-primary hover:underline">Xem danh sách khách nợ quá hạn →</Link></p>
              </Box>
            </div>
          ) : null}
          <Box title="Hiệu suất nhân viên kinh doanh và chăm sóc khách hàng" hint="Số khách phụ trách, tỷ lệ chuyển đổi, khách chưa chăm sóc, số tương tác đã ghi nhận trong kỳ." testId="rp-owner">
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className={th}>Nhân viên</th><th className={cn(th, "text-right")}>Khách phụ trách</th><th className={cn(th, "text-right")}>Đã ký / đang triển khai</th><th className={cn(th, "text-right")}>Chuyển đổi</th><th className={cn(th, "text-right")}>Chưa chăm sóc</th><th className={cn(th, "text-right")}>Tương tác trong kỳ</th>{r.money_ok ? <th className={cn(th, "text-right")}>Doanh thu</th> : null}</tr></thead>
              <tbody className="divide-y">{r.by_owner.map((o) => (
                <tr key={o.key}><td className="px-3 py-1.5"><Link className="text-primary hover:underline" href={link(`nguoi=${o.key}`)}>{o.label}</Link></td><td className="px-3 py-1.5 text-right tabular-nums">{o.count}</td><td className="px-3 py-1.5 text-right tabular-nums">{o.won}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{o.conversion_pct === null ? "—" : `${o.conversion_pct}%`}</td><td className="px-3 py-1.5 text-right tabular-nums">{o.uncared}</td><td className="px-3 py-1.5 text-right tabular-nums">{o.activities}</td>
                  {r.money_ok ? <td className="px-3 py-1.5 text-right tabular-nums">{vnd(o.revenue, true)}</td> : null}</tr>))}</tbody></table></div>
          </Box>
          <Box title="Phân tích cơ hội kinh doanh" hint="Cơ hội của các khách hàng bạn được xem." testId="rp-opps">
            <table className="w-full text-sm"><thead><tr><th className={th}>Giai đoạn</th><th className={cn(th, "text-right")}>Số cơ hội</th><th className={cn(th, "text-right")}>Giá trị</th><th className={cn(th, "text-right")}>Có trọng số</th></tr></thead>
              <tbody className="divide-y">{r.opportunities.map((o) => <tr key={o.stage}><td className="px-3 py-1.5">{OPP[o.stage] ?? o.stage}</td><td className="px-3 py-1.5 text-right tabular-nums">{o.count}</td><td className="px-3 py-1.5 text-right tabular-nums">{vnd(o.value, true)}</td><td className="px-3 py-1.5 text-right tabular-nums">{vnd(o.weighted, true)}</td></tr>)}</tbody></table>
          </Box>
        </>
      )}
    </div>
  );
}
function b2(k: string) { return AGING[k] ?? k; }
