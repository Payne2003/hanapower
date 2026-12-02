"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { Archive, ArrowDown, ArrowUp, Download, Pin, PinOff, RotateCcw, Tag, UserRoundCheck, Workflow } from "lucide-react";
import { Avatar } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/dates";
import { COLUMNS, FORECAST_CAT, HEALTH, OPP_PRIORITY, OPP_TYPES, vnd, type ColKey, type Label, type OppRow } from "@/lib/opp-ui";
import { bulkOppAction, quickEditOppAction, type BulkResult } from "@/app/(app)/co-hoi/actions";

export type Caps = { write: boolean; assign: boolean; archive: boolean; export: boolean; cost: boolean };
const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
const WKEY = "hana.opp.colWidths", PKEY = "hana.opp.pins";

export function HealthBadge({ r }: { r: Pick<OppRow, "health_score" | "health_class" | "health_scored" | "stage_kind"> }) {
  if (r.stage_kind !== "open") return <span className="text-xs text-muted-foreground">—</span>;
  if (!r.health_scored || r.health_score === null || !r.health_class) return <span className="text-xs text-muted-foreground" title="Chưa đủ dữ liệu để chấm điểm sức khỏe">Chưa đủ dữ liệu</span>;
  const h = HEALTH[r.health_class]!;
  return <span className={cn(chip, h.tone)} title={`${h.label} (${r.health_score}/100)`}><span className="mr-1 size-1.5 rounded-full" style={{ background: h.color }} aria-hidden />{r.health_score} · {h.label}</span>;
}

export function Cell({ k, r, write, costOk, onQuick }: { k: ColKey; r: OppRow; today: string; write?: boolean; costOk: boolean; onQuick?: (id: string, field: "priority" | "expected_close_date" | "next_step", value: string) => void }) {
  const money = (v: number | null) => (v === null ? <span className="text-xs text-muted-foreground" title="Chưa có dữ liệu / không có quyền xem">—</span> : <span className="tabular-nums">{vnd(v, true)}</span>);
  switch (k) {
    case "code": return <span className="font-mono text-xs text-muted-foreground">{r.code}</span>;
    case "account": return <Link href={`/tai-khoan/${r.account_id}`} className="text-primary hover:underline">{r.account_name}</Link>;
    case "contact": return r.contact_id ? <Link href={`/lien-he/${r.contact_id}`} className="text-primary hover:underline">{r.contact_name}</Link> : <span className="text-xs text-amber-700">Chưa có</span>;
    case "dm": return r.dm_id ? <span>{r.dm_name}{r.dm_verified ? " ✓" : ""}</span> : <span className="text-xs text-amber-700">Chưa có</span>;
    case "pipeline": return <>{r.pipeline_name}</>;
    case "stage": return <span className={cn(chip, "text-white")} style={{ background: r.stage_color }}>{r.stage_name}</span>;
    case "type": return <>{OPP_TYPES[r.opp_type] ?? r.opp_type}</>;
    case "source": return <>{r.source_name ?? "—"}</>;
    case "owner": return r.owner_name ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Avatar name={r.owner_name} className="size-5 text-[9px]" />{r.owner_name}</span> : <span className={`${chip} bg-amber-50 text-amber-700`}>Chưa giao</span>;
    case "dept": return <>{r.dept_name ?? "—"}</>;
    case "products": return <span className="tabular-nums">{r.product_count}</span>;
    case "subtotal": return money(r.subtotal);
    case "discount": return money(r.discount_total);
    case "tax": return money(r.tax_total);
    case "value": return <span className="font-medium tabular-nums">{vnd(r.value, true)}</span>;
    case "cost": return costOk ? money(r.est_cost) : null;
    case "profit": return costOk ? money(r.gross_profit) : null;
    case "margin": return costOk ? (r.margin_pct === null ? <>—</> : <span className={cn("tabular-nums", r.margin_pct < 15 && "text-amber-700")}>{r.margin_pct}%</span>) : null;
    case "probability": return <span className="tabular-nums">{Number(r.probability)}%</span>;
    case "weighted": return <span className="tabular-nums">{vnd(r.weighted, true)}</span>;
    case "close":
      return write && onQuick && r.stage_kind === "open"
        ? <input type="date" defaultValue={r.expected_close_date ?? ""} aria-label={`Ngày dự kiến chốt của ${r.name}`} onBlur={(e) => { if (e.target.value !== (r.expected_close_date ?? "")) onQuick(r.id, "expected_close_date", e.target.value); }}
            className={cn("h-7 rounded border border-transparent bg-transparent px-1 text-xs hover:border-input", r.overdue && "font-medium text-red-700")} data-testid="quick-close" />
        : r.expected_close_date ? <span className={cn("whitespace-nowrap", r.overdue && "font-medium text-red-700")}>{formatDate(r.expected_close_date)}{r.overdue ? <span className="block text-xs">Quá hạn</span> : null}</span> : <>—</>;
    case "closed": return r.closed_on ? <span className="whitespace-nowrap">{formatDate(r.closed_on)}</span> : <>—</>;
    case "days_in_stage": return <span className="tabular-nums">{r.stage_kind === "open" ? r.days_in_stage : "—"}</span>;
    case "cycle": return <span className="tabular-nums">{r.cycle_days}</span>;
    case "priority":
      return write && onQuick && r.stage_kind === "open"
        ? <select value={r.priority} aria-label={`Ưu tiên của ${r.name}`} onChange={(e) => onQuick(r.id, "priority", e.target.value)} data-testid="quick-priority"
            className={cn("select-chevron h-7 rounded-full border-0 py-0 pl-2 pr-6 text-xs font-medium", OPP_PRIORITY[r.priority]?.tone)}>{Object.entries(OPP_PRIORITY).map(([v, p]) => <option key={v} value={v}>{p.label}</option>)}</select>
        : <span className={cn(chip, OPP_PRIORITY[r.priority]?.tone)}>{OPP_PRIORITY[r.priority]?.label}</span>;
    case "health": return <HealthBadge r={r} />;
    case "forecast": return <span className={cn(chip, FORECAST_CAT[r.forecast]?.tone)}>{FORECAST_CAT[r.forecast]?.label ?? r.forecast}</span>;
    case "activity": {
      if (r.stage_kind !== "open") return <>—</>;
      return r.last_activity ? <span className="whitespace-nowrap">{formatDate(r.last_activity.slice(0, 10))}<span className={cn("block text-xs", r.stale ? "text-amber-700" : "text-muted-foreground")}>{r.days_since_activity === 0 ? "Hôm nay" : `${r.days_since_activity} ngày trước`}</span></span> : <span className="text-xs text-amber-700">Chưa có</span>;
    }
    case "next_step":
      return write && onQuick && r.stage_kind === "open"
        ? <input defaultValue={r.next_step ?? ""} placeholder="Đặt bước tiếp theo" aria-label={`Bước tiếp theo của ${r.name}`} onBlur={(e) => { if (e.target.value.trim() !== (r.next_step ?? "")) onQuick(r.id, "next_step", e.target.value); }}
            className="h-7 w-44 rounded border border-transparent bg-transparent px-1 text-xs hover:border-input" data-testid="quick-next" />
        : <span className="line-clamp-2">{r.next_step ?? "—"}</span>;
    case "competitors": return <span className="tabular-nums">{r.competitor_count}</span>;
    case "quotes": return <span className="tabular-nums" title={r.quote_code ?? ""}>{r.quote_count}</span>;
    case "contracts": return <span className="tabular-nums">{r.contract_count}</span>;
    case "created": return <span className="whitespace-nowrap">{formatDate(r.created_at.slice(0, 10))}</span>;
    case "updated": return <span className="whitespace-nowrap">{formatDate(r.updated_at.slice(0, 10))}</span>;
    case "labels": return r.labels?.length ? <span className="flex flex-wrap gap-1">{r.labels.map((l) => <span key={l.id} className={cn(chip, "text-white")} style={{ background: l.color }}>{l.name}</span>)}</span> : <>—</>;
    default: return null;
  }
}

export function OppTable({ rows, cols, archived, sortLinks, sort, dir, openHref, selectedId, people, stages, labels, caps, exportHref, today }: {
  rows: OppRow[]; cols: ColKey[]; archived: boolean; sortLinks: Record<string, string>; sort: string; dir: "asc" | "desc"; openHref: Record<string, string>; selectedId: string | null;
  people: [string, string][]; stages: { id: string; name: string; kind: string }[]; labels: Label[]; caps: Caps; exportHref: string; today: string;
}) {
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<BulkResult | null>(null);
  const [owner, setOwner] = useState(""); const [stage, setStage] = useState(""); const [label, setLabel] = useState("");
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [pins, setPins] = useState<string[]>([]);
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const drag = useRef<{ k: string; x: number; w: number } | null>(null);
  const head = useRef<HTMLTableRowElement>(null);
  const ordered = cols.map((k) => COLUMNS.find((c) => c.key === k && k !== "name" && (caps.cost || !c.cost))).filter((c): c is (typeof COLUMNS)[number] => Boolean(c));
  const pinned = ordered.filter((c) => pins.includes(c.key)), rest = ordered.filter((c) => !pins.includes(c.key));
  const view = [...pinned, ...rest];
  const ids = [...sel];
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  useEffect(() => { try { setWidths(JSON.parse(localStorage.getItem(WKEY) ?? "{}") as Record<string, number>); setPins(JSON.parse(localStorage.getItem(PKEY) ?? "[]") as string[]); } catch { /* bỏ qua */ } }, []);
  useLayoutEffect(() => {
    // vị trí dính trái của cột ghim = tổng độ rộng các cột đứng trước (checkbox 40 + tên + cột ghim trước đó)
    const ths = head.current ? [...head.current.querySelectorAll<HTMLElement>("th[data-col]")] : [];
    let left = 40; const o: Record<string, number> = {};
    for (const th of ths) { const k = th.dataset.col!; if (k === "name") { left += th.offsetWidth; continue; } if (pins.includes(k)) { o[k] = left; left += th.offsetWidth; } }
    setOffsets(o);
  }, [pins, widths, cols, rows.length]);
  const togglePin = (k: string) => setPins((p) => { const n = p.includes(k) ? p.filter((x) => x !== k) : [...p, k]; try { localStorage.setItem(PKEY, JSON.stringify(n)); } catch { /* bỏ qua */ } return n; });
  const startResize = (k: string, e: React.PointerEvent<HTMLElement>) => { const th = e.currentTarget.parentElement as HTMLElement; drag.current = { k, x: e.clientX, w: th.offsetWidth }; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); };
  const moveResize = (e: React.PointerEvent) => { const d = drag.current; if (d) setWidths((w) => ({ ...w, [d.k]: Math.max(70, Math.min(600, d.w + e.clientX - d.x)) })); };
  const endResize = () => { if (drag.current) { drag.current = null; try { setWidths((w) => { localStorage.setItem(WKEY, JSON.stringify(w)); return w; }); } catch { /* bỏ qua */ } } };

  const run = (op: "move" | "assign" | "archive" | "restore" | "label_add" | "label_remove") => {
    if (op === "archive" && !window.confirm(`Lưu trữ ${ids.length} cơ hội đã chọn? Có thể khôi phục sau.`)) return;
    start(async () => { const r = await bulkOppAction(op, ids, { owner, stage, label }); setMsg(r); if (r.ok) { setSel(new Set()); router.refresh(); } });
  };
  const quick = (id: string, field: "priority" | "expected_close_date" | "next_step", value: string) => start(async () => {
    const r = await quickEditOppAction(id, field, value);
    setMsg(r.ok ? { ok: true, message: "Đã cập nhật.", skipped: [] } : { ok: false, error: r.error }); router.refresh();
  });
  const open = (id: string) => router.replace(openHref[id]!, { scroll: false });
  const th = "relative px-3 py-2.5 whitespace-nowrap";
  const selCls = "select-chevron h-8 rounded-lg border border-input bg-card px-2 pr-7 text-xs";
  const stick = (k: string): React.CSSProperties | undefined => (pins.includes(k) && offsets[k] !== undefined ? { position: "sticky", left: offsets[k], zIndex: 1 } : undefined);

  return (
    <div className="flex flex-col gap-3">
      {sel.size > 0 ? (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft px-3 py-2 text-sm shadow-sm" role="region" aria-label="Thao tác hàng loạt" data-testid="bulk-bar">
          <span className="font-medium" data-testid="bulk-count">Đã chọn {sel.size}</span>
          {!archived && caps.assign ? <span className="inline-flex items-center gap-1.5"><select value={owner} onChange={(e) => setOwner(e.target.value)} className={selCls} aria-label="Nhân viên phụ trách mới" data-testid="bulk-owner"><option value="">Giao cho…</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <Button size="sm" variant="outline" disabled={!owner || pending} onClick={() => run("assign")} data-testid="bulk-assign"><UserRoundCheck />Giao</Button></span> : null}
          {!archived && caps.write ? <span className="inline-flex items-center gap-1.5"><select value={stage} onChange={(e) => setStage(e.target.value)} className={selCls} aria-label="Giai đoạn mới" data-testid="bulk-stage"><option value="">Đổi giai đoạn…</option>{stages.filter((s) => s.kind === "open" || s.kind === "hold").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <Button size="sm" variant="outline" disabled={!stage || pending} onClick={() => run("move")} data-testid="bulk-stage-apply"><Workflow />Áp dụng</Button></span> : null}
          {!archived && caps.write && labels.length ? <span className="inline-flex items-center gap-1.5"><select value={label} onChange={(e) => setLabel(e.target.value)} className={selCls} aria-label="Nhãn" data-testid="bulk-label"><option value="">Nhãn…</option>{labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <Button size="sm" variant="outline" disabled={!label || pending} onClick={() => run("label_add")} data-testid="bulk-label-add"><Tag />Gắn</Button><Button size="sm" variant="ghost" disabled={!label || pending} onClick={() => run("label_remove")}>Bỏ nhãn</Button></span> : null}
          {caps.export ? <a className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input bg-card px-3 text-xs font-medium hover:bg-muted" href={`${exportHref}${exportHref.includes("?") ? "&" : "?"}ids=${ids.join(",")}`} data-testid="bulk-export"><Download className="size-4" aria-hidden />Xuất đã chọn</a> : null}
          {caps.archive && !archived ? <Button size="sm" variant="outline" disabled={pending} onClick={() => run("archive")} data-testid="bulk-archive"><Archive />Lưu trữ</Button> : null}
          {caps.archive && archived ? <Button size="sm" variant="outline" disabled={pending} onClick={() => run("restore")} data-testid="bulk-restore"><RotateCcw />Khôi phục</Button> : null}
          <button type="button" className="ml-auto text-xs underline" onClick={() => setSel(new Set())}>Bỏ chọn</button>
        </div>
      ) : null}
      {msg ? (
        <Alert tone={msg.ok ? (msg.skipped.length ? "warning" : "success") : "error"} data-testid="bulk-message">
          {msg.ok ? msg.message : msg.error}
          {msg.ok && msg.skipped.length ? <ul className="mt-1 list-disc pl-5 text-xs">{msg.skipped.slice(0, 8).map((s) => <li key={s.id}>{s.code ?? s.id}: {s.reason}</li>)}</ul> : null}
        </Alert>
      ) : null}
      <div className="relative overflow-x-auto rounded-xl border bg-card shadow-[var(--shadow-card)]" data-testid="list-opp">
        <table className="w-full min-w-[900px] border-collapse text-sm" data-testid="opp-table" style={{ tableLayout: Object.keys(widths).length ? "fixed" : "auto" }}>
          <thead className="border-b bg-muted/50 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <tr ref={head}>
              <th scope="col" className="sticky left-0 z-[2] w-10 bg-muted px-3 py-2.5"><input type="checkbox" aria-label="Chọn tất cả dòng trên trang" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4 accent-[var(--primary)]" data-testid="select-all" /></th>
              <th scope="col" data-col="name" className={cn(th, "sticky left-10 z-[2] min-w-[15rem] bg-muted")} style={widths.name ? { width: widths.name } : undefined} aria-sort={sort === "name" ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                <Link href={sortLinks.name ?? "#"} className="inline-flex items-center gap-1 hover:text-foreground">Cơ hội{sort === "name" ? (dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />) : null}</Link>
                <span role="separator" aria-orientation="vertical" aria-label="Kéo để đổi độ rộng cột" onPointerDown={(e) => startResize("name", e)} onPointerMove={moveResize} onPointerUp={endResize} className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize hover:bg-primary/30" />
              </th>
              {view.map((c) => (
                <th key={c.key} scope="col" data-col={c.key} className={cn(th, c.align === "right" && "text-right", pins.includes(c.key) && "bg-muted")} style={{ ...(widths[c.key] ? { width: widths[c.key] } : {}), ...stick(c.key) }} aria-sort={c.sort && sort === c.sort ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                  <span className="inline-flex items-center gap-1">
                    {c.sort ? <Link href={sortLinks[c.sort] ?? "#"} className="inline-flex items-center gap-1 hover:text-foreground">{c.label}{sort === c.sort ? (dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />) : null}</Link> : c.label}
                    <button type="button" onClick={() => togglePin(c.key)} aria-label={pins.includes(c.key) ? `Bỏ ghim cột ${c.label}` : `Ghim cột ${c.label}`} aria-pressed={pins.includes(c.key)} className="rounded p-2 -m-2 opacity-40 hover:opacity-100" data-testid={`pin-${c.key}`}>{pins.includes(c.key) ? <PinOff className="size-3" aria-hidden /> : <Pin className="size-3" aria-hidden />}</button>
                  </span>
                  <span role="separator" aria-orientation="vertical" aria-label={`Kéo để đổi độ rộng cột ${c.label}`} onPointerDown={(e) => startResize(c.key, e)} onPointerMove={moveResize} onPointerUp={endResize} className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize hover:bg-primary/30" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} id={`row-${r.id}`} data-testid="opp-row" data-row-id={r.id} data-code={r.code} aria-selected={selectedId === r.id}
                className={cn("cursor-pointer bg-card hover:bg-muted/40", selectedId === r.id && "bg-primary-soft hover:bg-primary-soft")}
                onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button,input,select,label")) open(r.id); }}>
                <td className="sticky left-0 z-[1] w-10 bg-inherit px-3 py-3"><input type="checkbox" aria-label={`Chọn ${r.name}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} className="size-4 accent-[var(--primary)]" /></td>
                <td className="sticky left-10 z-[1] min-w-[15rem] bg-inherit px-3 py-3">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={r.account_name} className="size-8 text-xs" />
                    <div className="min-w-0">
                      <Link href={openHref[r.id]!} replace scroll={false} data-testid="open-opp" data-open className="block truncate font-semibold text-foreground hover:text-primary hover:underline">{r.name}</Link>
                      <span className="block truncate text-xs text-muted-foreground">{r.code} · {r.account_name}{r.needs_approval ? <span className="ml-1 text-amber-700">· cần phê duyệt</span> : null}</span>
                    </div>
                  </div>
                </td>
                {view.map((c) => <td key={c.key} className={cn("px-3 py-3 align-middle", c.align === "right" && "text-right", pins.includes(c.key) && "bg-inherit")} style={stick(c.key)}><Cell k={c.key} r={r} today={today} write={caps.write && !archived} costOk={caps.cost} onQuick={quick} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
