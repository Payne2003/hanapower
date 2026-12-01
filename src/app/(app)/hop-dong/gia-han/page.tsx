import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fmtDate, vnd } from "@/lib/sales-ui";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { RunButton } from "@/components/opportunities/run-button";
import { renewalAction } from "@/app/(app)/hop-dong/actions";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Trung tâm gia hạn hợp đồng" };
type R = { id: string; code: string; account_name: string; status: string; current_value: number; expiry_date: string | null; days_to_expiry: number | null; owner_name: string | null; obligations_open: number; receivable: number; accepted_value: number; risk_level: string };

export default async function RenewalCenter() {
  const ctx = await requireContext();
  if (!can(ctx, "crm.view")) return <NoAccess what="Hợp đồng" />;
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: st }] = await Promise.all([
    supabase.rpc("contract_list", { p_view: "expiring", p_limit: 200 }),
    supabase.rpc("contract_list", { p_view: "expired", p_limit: 200 }),
  ]);
  const days = ((await supabase.from("sales_settings").select("contract_expiry_days").maybeSingle()).data?.contract_expiry_days as number[] | undefined) ?? [7, 30, 60, 90];
  const soon = ((data as { rows: R[] } | null)?.rows ?? []); const over = ((st as { rows: R[] } | null)?.rows ?? []);
  const sorted = [...days].sort((a, b) => a - b);
  const bucket = (d: number | null) => sorted.find((x) => (d ?? 0) <= x) ?? sorted[sorted.length - 1]!;
  const canRenew = can(ctx, "crm.manage");
  const row = (r: R, over?: boolean) => (
    <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm" data-testid="renewal-row">
      <Link href={`/hop-dong/${r.id}`} className="font-medium text-primary hover:underline">{r.code}</Link><span>{r.account_name}</span><span className="tabular-nums text-muted-foreground">{vnd(r.current_value)}</span>
      <span className={cn("text-xs", over ? "text-red-700" : "text-amber-700")}>{over ? `Hết hạn ${fmtDate(r.expiry_date)}` : `Còn ${r.days_to_expiry} ngày (${fmtDate(r.expiry_date)})`}</span>
      {r.obligations_open ? <span className="text-xs text-muted-foreground">{r.obligations_open} nghĩa vụ mở</span> : null}
      <span className="ml-auto inline-flex gap-1.5">{canRenew ? <RunButton run={renewalAction.bind(null, r.id, "opportunity", 12)} label="Tạo cơ hội gia hạn" testId="renew-opp" /> : null}</span>
    </li>
  );
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5" data-testid="renewal-center">
      <Link href="/hop-dong" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Hợp đồng</Link>
      <PageHeader title="Trung tâm gia hạn" eyebrow="Contract 360 — Gia hạn" description={`Hợp đồng sắp hết hạn theo các mốc ${sorted.join(" / ")} ngày (cấu hình ở Cấu hình bán hàng). Gia hạn tạo cơ hội / phụ lục / hợp đồng mới — không tự động gia hạn và không gửi email ra ngoài.`} />
      {[...new Set(soon.map((r) => bucket(r.days_to_expiry)))].sort((a, b) => a - b).map((b) => (
        <section key={b} className="rounded-xl border bg-card p-4" data-testid={`bucket-${b}`}><h2 className="text-sm font-semibold">Trong {b} ngày tới ({soon.filter((r) => bucket(r.days_to_expiry) === b).length})</h2>
          <ul className="mt-3 flex flex-col gap-2">{soon.filter((r) => bucket(r.days_to_expiry) === b).map((r) => row(r))}</ul></section>))}
      {soon.length === 0 ? <EmptyState title="Không có hợp đồng sắp hết hạn" /> : null}
      <section className="rounded-xl border bg-card p-4" data-testid="bucket-expired"><h2 className="text-sm font-semibold">Đã hết hạn chưa xử lý ({over.length})</h2>
        {over.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Không có.</p> : <ul className="mt-3 flex flex-col gap-2">{over.map((r) => row(r, true))}</ul>}</section>
    </div>
  );
}
