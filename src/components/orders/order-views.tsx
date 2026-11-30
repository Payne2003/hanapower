import Link from "next/link";
import { ORDER_STATUS, PRIORITY } from "@/lib/order-ui";
import { fmtDate, vnd } from "@/lib/sales-ui";
import { cn } from "@/lib/utils";

type R = { id: string; code: string; status: string; account_name: string; due_date: string | null; start_date: string | null; total: number; priority: string; progress: number | null; overdue: boolean; owner_name: string | null };
const COLS = ["draft", "active", "ready", "in_production", "quality_check", "customer_review", "revision", "partial_delivery", "delivered", "accepted", "completed", "on_hold"];

/** Bảng trạng thái (Kanban chỉ đọc): trạng thái đơn hàng do hệ thống suy ra từ tiến độ các dòng nên không kéo-thả; mở thẻ để thao tác. */
export function OrderBoard({ rows, href }: { rows: R[]; href: (id: string) => string }) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-2" data-testid="order-board" role="list" aria-label="Bảng trạng thái đơn hàng">
      {COLS.map((c) => { const list = rows.filter((r) => r.status === c); const t = ORDER_STATUS[c]; return (
        <section key={c} className="w-64 shrink-0 rounded-xl border bg-muted/20" role="listitem" data-testid={`col-${c}`}><h3 className="flex items-center justify-between px-3 py-2 text-sm font-semibold"><span>{t?.[0]}</span><span className="rounded-full bg-card px-2 text-xs text-muted-foreground" data-testid={`col-count-${c}`}>{list.length}</span></h3>
          <ul className="flex flex-col gap-2 px-2 pb-2">{list.map((r) => <li key={r.id}><Link href={href(r.id)} replace scroll={false} className="block rounded-lg border bg-card p-2.5 text-sm hover:border-primary" data-testid="board-card">
            <p className="font-medium">{r.code} <span className={cn("ml-1 rounded px-1 text-[10px]", PRIORITY[r.priority]?.[1])}>{PRIORITY[r.priority]?.[0]}</span></p><p className="truncate text-xs text-muted-foreground">{r.account_name}</p>
            <p className="mt-1 flex justify-between text-xs"><span className="tabular-nums">{vnd(r.total)}</span><span className={cn(r.overdue && "font-medium text-red-700")}>{fmtDate(r.due_date)}</span></p>
            {r.progress !== null ? <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.min(100, r.progress)}%` }} /></div> : null}</Link></li>)}
            {list.length === 0 ? <li className="px-1 pb-1 text-xs text-muted-foreground">Không có</li> : null}</ul></section>); })}
    </div>
  );
}

/** Lịch theo hạn giao (tháng). */
export function OrderCalendar({ rows, month, href, prev, next }: { rows: R[]; month: string; href: (id: string) => string; prev: string; next: string }) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1)); const days = new Date(Date.UTC(y, m, 0)).getUTCDate(); const lead = (first.getUTCDay() + 6) % 7;
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]; while (cells.length % 7) cells.push(null);
  const by = (d: number) => rows.filter((r) => r.due_date === `${month}-${String(d).padStart(2, "0")}`);
  return (
    <div data-testid="order-calendar"><div className="mb-2 flex items-center justify-between"><Link href={prev} className="rounded-lg border px-3 py-1 text-sm hover:bg-muted">‹ Tháng trước</Link><h3 className="text-sm font-semibold">Tháng {m}/{y} — theo hạn giao</h3><Link href={next} className="rounded-lg border px-3 py-1 text-sm hover:bg-muted">Tháng sau ›</Link></div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border bg-border text-xs">{["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d) => <div key={d} className="bg-muted px-2 py-1 font-medium">{d}</div>)}
        {cells.map((d, i) => <div key={i} className="min-h-20 bg-card p-1">{d ? <><span className="text-muted-foreground">{d}</span><ul className="mt-0.5 flex flex-col gap-0.5">{by(d).map((r) => <li key={r.id}><Link href={href(r.id)} replace scroll={false} className={cn("block truncate rounded px-1 py-0.5 hover:underline", r.overdue ? "bg-red-50 text-red-800" : "bg-primary-soft text-primary")} data-testid="cal-order">{r.code} · {r.account_name}</Link></li>)}</ul></> : null}</div>)}</div></div>
  );
}

/** Dòng thời gian: thanh từ ngày bắt đầu đến hạn giao trên một trục chung. */
export function OrderTimeline({ rows, href }: { rows: R[]; href: (id: string) => string }) {
  const withDates = rows.filter((r) => r.due_date);
  if (!withDates.length) return <p className="text-sm text-muted-foreground" data-testid="order-timeline">Chưa có đơn hàng nào có hạn giao.</p>;
  const t = (v: string) => new Date(v).getTime();
  const lo = Math.min(...withDates.map((r) => t(r.start_date ?? r.due_date!))), hi = Math.max(...withDates.map((r) => t(r.due_date!))) + 86400000, span = Math.max(hi - lo, 86400000);
  return (
    <div className="flex flex-col gap-1.5" data-testid="order-timeline" role="list" aria-label="Dòng thời gian đơn hàng"><div className="flex justify-between text-xs text-muted-foreground"><span>{fmtDate(new Date(lo).toISOString())}</span><span>{fmtDate(new Date(hi - 86400000).toISOString())}</span></div>
      {withDates.map((r) => { const s = t(r.start_date ?? r.due_date!), e = t(r.due_date!) + 86400000; return (
        <div key={r.id} className="grid grid-cols-[9rem_1fr] items-center gap-2" role="listitem" data-testid="timeline-row"><Link href={href(r.id)} replace scroll={false} className="truncate text-sm font-medium text-primary hover:underline">{r.code}</Link>
          <div className="relative h-5 rounded bg-muted/50"><div className={cn("absolute h-5 rounded text-[10px] leading-5", r.overdue ? "bg-red-300" : "bg-primary/70")} style={{ left: `${((s - lo) / span) * 100}%`, width: `${Math.max(((e - s) / span) * 100, 1.5)}%` }} title={`${r.code}: ${fmtDate(r.start_date)} → ${fmtDate(r.due_date)}`}>{r.progress !== null ? <span className="px-1 text-white">{r.progress}%</span> : null}</div></div></div>); })}
    </div>
  );
}
