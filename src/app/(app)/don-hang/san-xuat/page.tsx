import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/sales-ui";
import { ITEM_STATUS, ORDER_STATUS } from "@/lib/order-ui";
import { PageHeader } from "@/components/ui/page-header";
import { NoAccess } from "@/components/data-table";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Bảng sản xuất" };
const COLS = ["planned", "in_production", "qc", "review", "revision", "delivered"];
type It = { id: string; order_id: string; description: string; status: string; quantity: number; due_date: string | null; owner_id: string | null; video_id: string | null };

export default async function ProductionBoard() {
  const ctx = await requireContext();
  if (!can(ctx, "crm.view")) return <NoAccess what="Bảng sản xuất" />;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("order_items").select("id, order_id, description, status, quantity, due_date, owner_id, video_id").in("status", COLS).order("due_date", { nullsFirst: false }).limit(400);
  const items = (data ?? []) as It[];
  const oids = [...new Set(items.map((i) => i.order_id))], uids = [...new Set(items.map((i) => i.owner_id).filter(Boolean))] as string[];
  const [{ data: os }, { data: ps }] = await Promise.all([oids.length ? supabase.from("orders").select("id, code, status").in("id", oids).neq("status", "cancelled").neq("status", "draft") : Promise.resolve({ data: [] }), uids.length ? supabase.from("profiles").select("id, full_name").in("id", uids) : Promise.resolve({ data: [] })]);
  const om = new Map(((os ?? []) as { id: string; code: string; status: string }[]).map((o) => [o.id, o])), pm = new Map(((ps ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const vis = items.filter((i) => om.has(i.order_id)); const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="mx-auto flex max-w-[110rem] flex-col gap-4" data-testid="production-board">
      <Link href="/don-hang" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Đơn hàng</Link>
      <PageHeader title="Bảng sản xuất" eyebrow="Order Management 360" description="Các dòng đơn hàng đang thực hiện theo trạng thái. Mở dòng để chuyển bước, kiểm tra chất lượng, bàn giao." />
      <div className="flex gap-3 overflow-x-auto pb-2">{COLS.map((c) => { const list = vis.filter((i) => i.status === c); return (
        <section key={c} className="w-72 shrink-0 rounded-xl border bg-muted/20" data-testid={`pcol-${c}`}><h3 className="flex items-center justify-between px-3 py-2 text-sm font-semibold"><span>{ITEM_STATUS[c]?.[0]}</span><span className="rounded-full bg-card px-2 text-xs text-muted-foreground" data-testid={`pcount-${c}`}>{list.length}</span></h3>
          <ul className="flex flex-col gap-2 px-2 pb-2">{list.map((i) => { const o = om.get(i.order_id)!; const late = i.due_date !== null && i.due_date < today; return (
            <li key={i.id}><Link href={`/don-hang/${i.order_id}?tab=san-xuat`} className="block rounded-lg border bg-card p-2.5 text-sm hover:border-primary" data-testid="prod-card"><p className="font-medium">{i.description}</p><p className="text-xs text-muted-foreground">{o.code} · {ORDER_STATUS[o.status]?.[0]} · SL {i.quantity}</p>
              <p className="mt-1 flex justify-between text-xs"><span>{i.owner_id ? pm.get(i.owner_id) : <span className="text-amber-700">Chưa phân công</span>}</span><span className={cn(late && "font-medium text-red-700")}>{fmtDate(i.due_date)}</span></p></Link></li>); })}
            {list.length === 0 ? <li className="px-1 pb-1 text-xs text-muted-foreground">Không có</li> : null}</ul></section>); })}</div>
    </div>
  );
}
