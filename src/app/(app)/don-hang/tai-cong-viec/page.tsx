import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Tải công việc" };
type W = { from: string; to: string; working_days: number; capacity_hours_per_day: number; users: { user_id: string; user_name: string; hours: number; capacity: number; load_pct: number | null; orders: { id: string; code: string }[] }[] };

export default async function WorkloadPage({ searchParams }: { searchParams: Promise<{ tu?: string; den?: string }> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "orders.assign") && !can(ctx, "orders.manage") && !can(ctx, "sales.view_bi")) return <NoAccess what="Tải công việc" />;
  const supabase = await createSupabaseServerClient();
  const ok = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const { data, error } = await supabase.rpc("order_workload", { p_from: ok(sp.tu), p_to: ok(sp.den) });
  if (error) throw new Error(error.message);
  const w = data as W;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5" data-testid="workload-page">
      <Link href="/don-hang" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Đơn hàng</Link>
      <PageHeader title="Tải công việc" eyebrow="Order Management 360 — Nguồn lực" description={`Từ ${w.from} đến ${w.to}: ${w.working_days} ngày làm việc × ${w.capacity_hours_per_day} giờ. Giờ kế hoạch trải đều trên ngày làm việc của từng phân bổ; chưa trừ nghỉ phép / ngày lễ.`} />
      <form className="flex flex-wrap items-end gap-3" action="/don-hang/tai-cong-viec"><label className="text-sm">Từ ngày<input type="date" name="tu" defaultValue={w.from} className="ml-2 h-9 rounded-lg border bg-background px-2" /></label><label className="text-sm">Đến ngày<input type="date" name="den" defaultValue={w.to} className="ml-2 h-9 rounded-lg border bg-background px-2" /></label><button className="h-9 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted">Xem</button></form>
      {w.users.length === 0 ? <EmptyState title="Chưa có phân bổ nguồn lực trong khoảng này" /> : (
        <ul className="flex flex-col gap-2" data-testid="workload-list">{w.users.map((u) => { const pct = u.load_pct ?? 0; return (
          <li key={u.user_id} className="rounded-xl border bg-card p-3" data-testid="workload-row" data-over={pct > 100 ? "1" : "0"}><div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">{u.user_name}</span><span className="tabular-nums text-muted-foreground">{u.hours} giờ / {u.capacity} giờ</span><span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", pct > 100 ? "bg-red-50 text-red-800" : pct >= 80 ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800")} data-testid="load-pct">{pct}%{pct > 100 ? " — quá tải" : ""}</span>
            <span className="ml-auto flex flex-wrap gap-1.5 text-xs">{u.orders.map((o) => <Link key={o.id} href={`/don-hang/${o.id}?tab=nguon-luc`} className="text-primary hover:underline">{o.code}</Link>)}</span></div>
            <div className="mt-2 h-2 overflow-hidden rounded bg-muted"><div className={cn("h-full", pct > 100 ? "bg-red-500" : "bg-primary")} style={{ width: `${Math.min(100, pct)}%` }} /></div></li>); })}</ul>)}
    </div>
  );
}
