import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Download, FileSpreadsheet } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { NoAccess } from "@/components/data-table";
import { AnalyticsView } from "@/components/opportunities/views";

export const metadata: Metadata = { title: "Báo cáo cơ hội" };
const day = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export default async function OpportunityReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "crm.view")) return <NoAccess what="Báo cáo cơ hội" />;
  const from = day(sp.tu), to = day(sp.den);
  const q = new URLSearchParams({ loai: "bao-cao", ...(from ? { tu: from } : {}), ...(to ? { den: to } : {}) });
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4" data-testid="opportunity-report">
      <Link href="/co-hoi" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Cơ hội</Link>
      <PageHeader title="Báo cáo cơ hội" eyebrow="Sales Pipeline 360" description="Phễu bán hàng, thắng / thua, chu kỳ bán, hiệu suất theo nhân viên và chất lượng dữ liệu — tính từ cùng nguồn số liệu với danh sách và KPI, trong phạm vi bạn được xem."
        actions={can(ctx, "crm.export") ? <><a href={`/co-hoi/xuat?${q}`} className="inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-3.5 text-sm font-medium hover:bg-muted" data-testid="export-report"><Download className="size-4" aria-hidden />Xuất CSV</a><a href={`/co-hoi/xuat?${q}&dinhdang=xlsx`} className="inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-3.5 text-sm font-medium hover:bg-muted" data-testid="export-report-xlsx"><FileSpreadsheet className="size-4" aria-hidden />Xuất Excel</a></> : undefined} />
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3 text-sm" data-testid="report-filter">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Từ ngày<input type="date" name="tu" defaultValue={from} className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Đến ngày<input type="date" name="den" defaultValue={to} className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm" /></label>
        <button type="submit" className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="report-apply">Xem báo cáo</button>
        <span className="text-xs text-muted-foreground">Mặc định: 12 tháng gần nhất.</span>
      </form>
      <AnalyticsView from={from} to={to} costOk={can(ctx, "opportunities.view_cost")} />
    </div>
  );
}
