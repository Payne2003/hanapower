"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { AlertTriangle, Clock, Footprints } from "lucide-react";
import { Avatar } from "@/components/ui/page-header";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/dates";
import { OPP_PRIORITY, vnd, type BoardStage, type OppRow } from "@/lib/opp-ui";
import { HealthBadge } from "@/components/opportunities/opp-table";
import { moveStageAction } from "@/app/(app)/co-hoi/actions";

/**
 * Kanban cơ hội: mỗi cột là một giai đoạn của quy trình; kéo thả (hoặc ô "Chuyển đến" trên điện thoại / bàn phím) gọi backend kiểm tra quyền,
 * điều kiện chuyển giai đoạn, trường bắt buộc, checklist và phê duyệt. Không đủ điều kiện → hiện lý do và thẻ trở về vị trí cũ.
 * Đóng Thắng / Thua cần nhập thông tin nên không kéo thả được: dùng nút "Đánh dấu thắng / thua" trong Opportunity 360.
 */
export function OppBoard({ columns: initial, openHref, canWrite, today }: { columns: BoardStage[]; openHref: (id: string) => string; canWrite: boolean; today: string }) {
  const [cols, setCols] = useState(initial);
  const [over, setOver] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [, start] = useTransition();
  const lockedKind = (k: string) => k === "won" || k === "lost";

  const move = (cardId: string, to: string) => {
    const from = cols.find((c) => c.cards.some((k) => k.id === cardId));
    const target = cols.find((c) => c.stage_id === to);
    if (!from || !target || from.stage_id === to) return;
    if (!canWrite) { setErr("Bạn không có quyền đổi giai đoạn."); return; }
    if (lockedKind(from.kind)) { setErr(`Cơ hội ở giai đoạn "${from.name}" không chuyển bằng kéo thả — dùng “Mở lại cơ hội” (cần quyền).`); return; }
    if (lockedKind(target.kind)) { setErr(`Đóng "${target.name}" cần nhập thông tin ${target.kind === "won" ? "thắng (lý do, giá trị đã thống nhất, bàn giao)" : "thua (lý do)"} — mở cơ hội và dùng nút Đánh dấu ${target.kind === "won" ? "thắng" : "thua"}.`); return; }
    const card = from.cards.find((k) => k.id === cardId)!;
    const before = cols;
    setErr(null); setOk(null);
    setCols(cols.map((c) => c.stage_id === from.stage_id ? { ...c, count: c.count - 1, value: c.value - Number(card.value), weighted: c.weighted - Number(card.weighted), cards: c.cards.filter((k) => k.id !== cardId) }
      : c.stage_id === to ? { ...c, count: c.count + 1, value: c.value + Number(card.value), weighted: c.weighted + Number(card.weighted), cards: [{ ...card, stage_id: to }, ...c.cards] } : c));
    start(async () => {
      const r = await moveStageAction(cardId, to, { version: card.version });
      if (!r.ok) { setCols(before); setErr(`${card.code}: ${r.error}`); } else setOk(`Đã chuyển ${card.code} sang "${target.name}".`);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {err ? <Alert tone="error" data-testid="board-error">{err}</Alert> : null}
      {ok ? <Alert tone="success" data-testid="board-ok">{ok}</Alert> : null}
      <div className="relative -mx-1 flex gap-3 overflow-x-auto px-1 pb-3" data-testid="kanban">
        {cols.map((c) => (
          <section key={c.stage_id} aria-label={`${c.name}: ${c.count} cơ hội`} data-column={c.stage_id} data-kind={c.kind}
            onDragOver={(e) => { if (canWrite && !lockedKind(c.kind)) { e.preventDefault(); setOver(c.stage_id); } }} onDragLeave={() => setOver((o) => (o === c.stage_id ? null : o))}
            onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData("text/plain"); if (id) move(id, c.stage_id); }}
            className={cn("flex w-80 shrink-0 flex-col gap-2 rounded-xl border bg-muted/40 p-2.5 transition-colors", over === c.stage_id && "border-primary bg-primary-soft/50")}>
            <header className="flex flex-col gap-1 px-1.5 pt-1">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><span className="size-2.5 rounded-full" style={{ background: c.color }} aria-hidden />{c.name}<span className="ml-auto rounded-full bg-card px-2 text-xs font-medium tabular-nums" data-testid="col-count">{c.count}</span></h3>
              <p className="text-xs text-muted-foreground" data-testid="col-totals">{vnd(c.value, true)} · kỳ vọng {vnd(c.weighted, true)}</p>
              {c.overdue || c.risk ? <p className="flex gap-2 text-xs">{c.overdue ? <span className="text-red-700">{c.overdue} quá hạn</span> : null}{c.risk ? <span className="text-orange-700">{c.risk} rủi ro</span> : null}</p> : null}
            </header>
            <ul className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto" role="list">
              {c.cards.map((r) => <Card key={r.id} r={r} href={openHref(r.id)} canWrite={canWrite && !lockedKind(c.kind)} stages={cols} onMove={move} today={today} />)}
              {c.cards.length === 0 ? <li className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">Chưa có cơ hội</li> : null}
              {c.count > c.cards.length ? <li className="px-1 text-xs text-muted-foreground">Hiển thị {c.cards.length}/{c.count} cơ hội giá trị lớn nhất — lọc để xem thêm.</li> : null}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Card({ r, href, canWrite, stages, onMove, today }: { r: OppRow; href: string; canWrite: boolean; stages: BoardStage[]; onMove: (id: string, to: string) => void; today: string }) {
  const warn = [r.overdue ? "Quá hạn chốt" : null, r.stale ? "Lâu không hoạt động" : null, r.needs_approval ? "Cần phê duyệt" : null, r.stage_kind === "open" && !r.has_dm && r.stage_position >= 5 ? "Thiếu người quyết định" : null].filter(Boolean) as string[];
  return (
    <li draggable={canWrite} onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)} data-card-id={r.id} data-testid="board-card"
      className={cn("rounded-lg border bg-card p-2.5 text-sm shadow-[var(--shadow-card)]", canWrite && "cursor-grab")}>
      <div className="flex items-start gap-2"><Avatar name={r.account_name} className="size-8 text-[11px]" />
        <div className="min-w-0 flex-1"><Link href={href} replace scroll={false} data-open data-testid="open-opp-card" className="block truncate font-semibold hover:text-primary hover:underline">{r.name}</Link>
          <p className="truncate text-xs text-muted-foreground">{r.code} · {r.account_name}</p></div></div>
      <div className="mt-2 flex items-center justify-between gap-2"><span className="font-semibold tabular-nums">{vnd(r.value, true)}</span><span className="text-xs tabular-nums text-muted-foreground">{Number(r.probability)}%</span><HealthBadge r={r} /></div>
      <dl className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 text-xs">
        <dt className="text-muted-foreground">Phụ trách</dt><dd className="truncate text-right">{r.owner_name ?? "Chưa giao"}</dd>
        <dt className="text-muted-foreground">Dự kiến chốt</dt><dd className={cn("text-right", r.overdue && "font-medium text-red-700")}>{r.expected_close_date ? formatDate(r.expected_close_date) : "—"}</dd>
        <dt className="text-muted-foreground">Ngày ở giai đoạn</dt><dd className="text-right tabular-nums">{r.days_in_stage}{r.expected_days && r.days_in_stage > r.expected_days ? <span className="text-amber-700"> / {r.expected_days}</span> : null}</dd>
        <dt className="text-muted-foreground">Tương tác</dt><dd className="text-right">{r.last_activity ? (r.days_since_activity === 0 ? "Hôm nay" : `${r.days_since_activity} ngày trước`) : "Chưa có"}</dd>
      </dl>
      {r.next_step ? <p className="mt-1.5 flex items-start gap-1 text-xs"><Footprints className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden /><span className="line-clamp-2">{r.next_step}</span></p> : null}
      {warn.length ? <p className="mt-1.5 flex flex-wrap gap-1">{warn.map((w) => <span key={w} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800"><AlertTriangle className="size-3" aria-hidden />{w}</span>)}</p> : null}
      <div className="mt-1.5 flex items-center gap-1.5"><span className={cn("rounded-full px-1.5 py-0.5 text-[11px]", OPP_PRIORITY[r.priority]?.tone)}>{OPP_PRIORITY[r.priority]?.label}</span><span className="sr-only">{today}</span>
        {canWrite ? (
          <select aria-label={`Chuyển ${r.name} đến`} value={r.stage_id} onChange={(e) => onMove(r.id, e.target.value)} data-testid="card-move" className="select-chevron ml-auto h-7 max-w-36 rounded-md border border-input bg-card pl-2 pr-6 text-xs">
            {stages.map((s) => <option key={s.stage_id} value={s.stage_id} disabled={s.kind === "won" || s.kind === "lost"}>{s.name}</option>)}
          </select>) : <Clock className="ml-auto size-3.5 text-muted-foreground" aria-hidden />}
      </div>
    </li>
  );
}
