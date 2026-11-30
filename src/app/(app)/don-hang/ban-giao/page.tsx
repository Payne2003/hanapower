import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/sales-ui";
import { DELIVERY_STATUS, ITEM_STATUS } from "@/lib/order-ui";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Trung tâm bàn giao" };
type It = { id: string; order_id: string; description: string; status: string; quantity: number; due_date: string | null };
const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset";

export default async function DeliveryCenter() {
  const ctx = await requireContext();
  if (!can(ctx, "crm.view")) return <NoAccess what="Trung tâm bàn giao" />;
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: ds }] = await Promise.all([
    supabase.from("order_items").select("id, order_id, description, status, quantity, due_date").in("status", ["review", "delivered"]).order("due_date", { nullsFirst: false }).limit(300),
    supabase.from("order_deliveries").select("id, order_id, order_item_id, quantity, delivered_on, status").order("delivered_on", { ascending: false }).limit(20),
  ]);
  const items = (data ?? []) as It[]; const dels = (ds ?? []) as { id: string; order_id: string; order_item_id: string; quantity: number; delivered_on: string; status: string }[];
  const oids = [...new Set([...items.map((i) => i.order_id), ...dels.map((d) => d.order_id)])];
  const { data: os } = oids.length ? await supabase.from("orders").select("id, code, status").in("id", oids).neq("status", "cancelled") : { data: [] };
  const om = new Map(((os ?? []) as { id: string; code: string; status: string }[]).map((o) => [o.id, o]));
  const today = new Date().toISOString().slice(0, 10);
  const waiting = items.filter((i) => i.status === "review" && om.has(i.order_id)), toAccept = items.filter((i) => i.status === "delivered" && om.has(i.order_id));
  const row = (i: It) => <li key={i.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm" data-testid="delivery-item"><Link href={`/don-hang/${i.order_id}?tab=${i.status === "review" ? "ban-giao" : "nghiem-thu"}`} className="font-medium text-primary hover:underline">{om.get(i.order_id)?.code}</Link><span className="flex-1">{i.description} · SL {i.quantity}</span>
    <span className={cn(chip, ITEM_STATUS[i.status]?.[1])}>{ITEM_STATUS[i.status]?.[0]}</span><span className={cn("text-xs", i.due_date && i.due_date < today ? "font-medium text-red-700" : "text-muted-foreground")}>Hạn {fmtDate(i.due_date)}{i.due_date && i.due_date < today ? " — quá hạn" : ""}</span></li>;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5" data-testid="delivery-center">
      <Link href="/don-hang" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Đơn hàng</Link>
      <PageHeader title="Trung tâm bàn giao" eyebrow="Order Management 360" description="Dòng đã qua kiểm tra chất lượng chờ bàn giao cho khách, dòng đã bàn giao chờ nghiệm thu, và các lần bàn giao gần đây." />
      <section className="rounded-xl border bg-card p-4"><h2 className="text-sm font-semibold">Chờ bàn giao ({waiting.length})</h2>{waiting.length === 0 ? <div className="mt-3"><EmptyState title="Không có dòng nào chờ bàn giao" /></div> : <ul className="mt-3 flex flex-col gap-2" data-testid="waiting-list">{waiting.map(row)}</ul>}</section>
      <section className="rounded-xl border bg-card p-4"><h2 className="text-sm font-semibold">Chờ nghiệm thu ({toAccept.length})</h2>{toAccept.length === 0 ? <div className="mt-3"><EmptyState title="Không có dòng nào chờ nghiệm thu" /></div> : <ul className="mt-3 flex flex-col gap-2" data-testid="accept-list">{toAccept.map(row)}</ul>}</section>
      <section className="rounded-xl border bg-card p-4"><h2 className="text-sm font-semibold">Bàn giao gần đây</h2>{dels.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Chưa có bàn giao.</p> : <ul className="mt-3 flex flex-col gap-1.5" data-testid="recent-deliveries">{dels.filter((d) => om.has(d.order_id)).map((d) => <li key={d.id} className="flex flex-wrap items-center gap-2 text-sm"><Link href={`/don-hang/${d.order_id}?tab=ban-giao`} className="font-medium text-primary hover:underline">{om.get(d.order_id)?.code}</Link><span>SL {d.quantity}</span><span className="text-xs text-muted-foreground">{fmtDate(d.delivered_on)}</span><span className={cn(chip, DELIVERY_STATUS[d.status]?.[1])}>{DELIVERY_STATUS[d.status]?.[0]}</span></li>)}</ul>}</section>
    </div>
  );
}
