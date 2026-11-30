"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Archive, ArrowDown, ArrowUp, Download, RotateCcw, Tag, UserRoundCheck, Workflow } from "lucide-react";
import { Avatar } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/dates";
import { CHANNELS, CLASS, COLUMNS, INFLUENCE, LEVELS, PRIORITY, STATUS, STATUSES, type ColKey, type ContactRow, type Label } from "@/lib/contact-ui";
import { bulkContactsAction, quickEditContactAction, type BulkResult } from "@/app/(app)/lien-he/actions";

export type Caps = { write: boolean; assign: boolean; archive: boolean; export: boolean };
const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
const daysAgo = (iso: string | null, today: string) => (iso ? Math.max(0, Math.round((Date.parse(today) - Date.parse(iso.slice(0, 10))) / 86400000)) : null);
const WKEY = "hana.contact.colWidths";

function Score({ v, ok, label }: { v: number | null; ok: boolean; label: string }) {
  return ok && v !== null ? <span className="font-semibold tabular-nums" title={label}>{v}</span> : <span className="text-xs text-muted-foreground" title="Chưa đủ dữ liệu để chấm điểm">—</span>;
}

export function Cell({ k, r, today, write, onQuick }: { k: ColKey; r: ContactRow; today: string; write?: boolean; onQuick?: (id: string, field: "status" | "priority", value: string) => void }) {
  switch (k) {
    case "code": return <span className="font-mono text-xs text-muted-foreground">{r.code}</span>;
    case "nickname": return <>{r.nickname ?? "—"}</>;
    case "company": return r.account_id ? <Link href={`/tai-khoan/${r.account_id}`} className="text-primary hover:underline">{r.account_name}</Link> : <span className="text-xs text-amber-700">Chưa gắn công ty</span>;
    case "industry": return <span className="whitespace-nowrap">{r.industry_name ?? "—"}</span>;
    case "title": return <>{r.job_title ?? "—"}</>;
    case "department": return <>{r.department ?? "—"}</>;
    case "level": return <>{r.management_level ? LEVELS[r.management_level] ?? r.management_level : "—"}</>;
    case "phone": return <span className="whitespace-nowrap tabular-nums">{r.phone ?? "—"}</span>;
    case "phone2": return <span className="whitespace-nowrap tabular-nums">{r.phone2 ?? "—"}</span>;
    case "email": return <span className="break-all">{r.email ?? "—"}</span>;
    case "email2": return <span className="break-all">{r.email2 ?? "—"}</span>;
    case "channel": return <>{r.preferred_channel ? CHANNELS[r.preferred_channel] ?? r.preferred_channel : "—"}</>;
    case "address": return <span className="line-clamp-2">{r.work_address ?? "—"}</span>;
    case "province": return <>{r.province ?? "—"}</>;
    case "owner": return r.owner_name ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Avatar name={r.owner_name} className="size-5 text-[9px]" />{r.owner_name}</span> : <span className={`${chip} bg-amber-50 text-amber-700`}>Chưa giao</span>;
    case "team": return <span className="whitespace-nowrap">{r.owner_depts?.length ? r.owner_depts.join(", ") : "—"}</span>;
    case "source": return <>{r.source_name ?? "—"}</>;
    case "influence": return <span className={cn(chip, INFLUENCE[r.influence]?.tone)} title={r.influence_verified ? "Đã xác minh" : "Chưa xác minh"}>{INFLUENCE[r.influence]?.label}{r.influence_verified ? " ✓" : ""}</span>;
    case "inf_score": return <Score v={r.influence_score} ok={r.influence_scored} label="Điểm ảnh hưởng (vai trò + mức ảnh hưởng đã xác minh)" />;
    case "eng_score": return <Score v={r.engagement_score} ok={r.engagement_scored} label="Điểm tương tác (tần suất, gần đây, phản hồi, hài lòng…)" />;
    case "class": return r.relationship_class ? <span className={cn(chip, CLASS[r.relationship_class]?.tone)}>{CLASS[r.relationship_class]?.label}</span> : <span className="text-xs text-muted-foreground">Chưa đủ dữ liệu</span>;
    case "status":
      return write && onQuick ? (
        <select value={r.status} aria-label={`Trạng thái của ${r.full_name}`} onChange={(e) => onQuick(r.id, "status", e.target.value)} data-testid="quick-status"
          className={cn("select-chevron h-7 rounded-full border-0 py-0 pl-2 pr-6 text-xs font-medium", STATUS[r.status]?.tone)}>{STATUSES.filter((s) => s.key !== "archived").map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
      ) : <span className={cn(chip, STATUS[r.status]?.tone)}>{STATUS[r.status]?.label ?? r.status}</span>;
    case "priority":
      return write && onQuick ? (
        <select value={r.priority} aria-label={`Ưu tiên của ${r.full_name}`} onChange={(e) => onQuick(r.id, "priority", e.target.value)} data-testid="quick-priority"
          className={cn("select-chevron h-7 rounded-full border-0 py-0 pl-2 pr-6 text-xs font-medium", PRIORITY[r.priority]?.tone)}>{Object.entries(PRIORITY).map(([v, p]) => <option key={v} value={v}>{p.label}</option>)}</select>
      ) : <span className={cn(chip, PRIORITY[r.priority]?.tone)}>{PRIORITY[r.priority]?.label ?? r.priority}</span>;
    case "primary": return r.is_primary ? <span className={cn(chip, "bg-emerald-50 text-emerald-700")}>Đại diện chính</span> : r.is_decision_maker ? <span className={cn(chip, "bg-violet-50 text-violet-700")}>Ra quyết định</span> : <>—</>;
    case "interaction": {
      const d = daysAgo(r.last_interaction, today);
      return d === null ? <span className="text-xs text-amber-700">Chưa có</span> : <span className="whitespace-nowrap">{formatDate(r.last_interaction!.slice(0, 10))}<span className="block text-xs text-muted-foreground">{d === 0 ? "Hôm nay" : `${d} ngày trước`}</span></span>;
    }
    case "care": return r.next_care_date ? <span className={cn("whitespace-nowrap", r.next_care_date < today && "font-medium text-red-700")}>{formatDate(r.next_care_date)}{r.next_care_date < today ? <span className="block text-xs">Quá hạn</span> : null}</span> : <>—</>;
    case "opps": return <span className="tabular-nums" title={`${r.opp_open} đang mở`}>{r.opp_count}</span>;
    case "completeness": return <span className={cn("tabular-nums", r.completeness < 60 && "text-amber-700")}>{r.completeness}%</span>;
    case "created": return <span className="whitespace-nowrap">{formatDate(r.created_at.slice(0, 10))}</span>;
    case "updated": return <span className="whitespace-nowrap">{formatDate(r.updated_at.slice(0, 10))}</span>;
    case "labels": return r.labels?.length ? <span className="flex flex-wrap gap-1">{r.labels.map((l) => <span key={l.id} className={cn(chip, "text-white")} style={{ background: l.color }}>{l.name}</span>)}</span> : <>—</>;
    default: return null;
  }
}

export function ContactTable({ rows, cols, archived, sortLinks, sort, dir, openHref, selectedId, people, labels, caps, exportHref, today }: {
  rows: ContactRow[]; cols: ColKey[]; archived: boolean; sortLinks: Record<string, string>; sort: string; dir: "asc" | "desc"; openHref: Record<string, string>; selectedId: string | null;
  people: [string, string][]; labels: Label[]; caps: Caps; exportHref: string; today: string;
}) {
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<BulkResult | null>(null);
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [label, setLabel] = useState("");
  const [widths, setWidths] = useState<Record<string, number>>({});
  const drag = useRef<{ k: string; x: number; w: number } | null>(null);
  const ordered = cols.map((k) => COLUMNS.find((c) => c.key === k && k !== "name")).filter((c): c is (typeof COLUMNS)[number] => Boolean(c));
  const ids = [...sel];
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  useEffect(() => { try { const w = JSON.parse(localStorage.getItem(WKEY) ?? "{}") as Record<string, number>; if (w && typeof w === "object") setWidths(w); } catch { /* bỏ qua */ } }, []);
  const startResize = (k: string, e: React.PointerEvent<HTMLElement>) => {
    const th = (e.currentTarget.parentElement as HTMLElement); drag.current = { k, x: e.clientX, w: th.offsetWidth }; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault();
  };
  const moveResize = (e: React.PointerEvent) => { const d = drag.current; if (d) setWidths((w) => ({ ...w, [d.k]: Math.max(70, Math.min(600, d.w + e.clientX - d.x)) })); };
  const endResize = () => { if (drag.current) { drag.current = null; try { setWidths((w) => { localStorage.setItem(WKEY, JSON.stringify(w)); return w; }); } catch { /* bỏ qua */ } } };

  const run = (op: "assign" | "status" | "archive" | "restore" | "label_add" | "label_remove") => {
    let note: string | undefined;
    if (op === "status" && ["lost_contact", "moved", "invalid"].includes(status)) { const v = window.prompt("Ghi chú / lý do (không bắt buộc):"); if (v === null) return; note = v; }
    if (op === "archive" && !window.confirm(`Lưu trữ ${ids.length} liên hệ đã chọn? Có thể khôi phục sau.`)) return;
    start(async () => { const r = await bulkContactsAction(op, ids, { owner, status, note, label }); setMsg(r); if (r.ok) { setSel(new Set()); router.refresh(); } });
  };
  const quick = (id: string, field: "status" | "priority", value: string) => start(async () => {
    const r = await quickEditContactAction(id, field, value);
    setMsg(r.ok ? { ok: true, message: "Đã cập nhật.", skipped: [] } : { ok: false, error: r.error });
    router.refresh();
  });
  const open = (id: string) => router.replace(openHref[id]!, { scroll: false });
  const th = "relative px-3 py-2.5 whitespace-nowrap";
  const selCls = "select-chevron h-8 rounded-lg border border-input bg-card px-2 pr-7 text-xs";

  return (
    <div className="flex flex-col gap-3">
      {sel.size > 0 ? (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft px-3 py-2 text-sm shadow-sm" role="region" aria-label="Thao tác hàng loạt" data-testid="bulk-bar">
          <span className="font-medium" data-testid="bulk-count">Đã chọn {sel.size}</span>
          {!archived && caps.assign ? (
            <span className="inline-flex items-center gap-1.5">
              <select value={owner} onChange={(e) => setOwner(e.target.value)} className={selCls} aria-label="Nhân viên phụ trách mới" data-testid="bulk-owner"><option value="">Giao cho…</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <Button size="sm" variant="outline" disabled={!owner || pending} onClick={() => run("assign")} data-testid="bulk-assign"><UserRoundCheck />Giao</Button>
            </span>
          ) : null}
          {!archived && caps.write ? (
            <span className="inline-flex items-center gap-1.5">
              <select value={status} onChange={(e) => setStatus(e.target.value)} className={selCls} aria-label="Trạng thái mới" data-testid="bulk-status"><option value="">Đổi trạng thái…</option>{STATUSES.filter((s) => s.key !== "archived").map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
              <Button size="sm" variant="outline" disabled={!status || pending} onClick={() => run("status")} data-testid="bulk-status-apply"><Workflow />Áp dụng</Button>
            </span>
          ) : null}
          {!archived && caps.write && labels.length ? (
            <span className="inline-flex items-center gap-1.5">
              <select value={label} onChange={(e) => setLabel(e.target.value)} className={selCls} aria-label="Nhãn" data-testid="bulk-label"><option value="">Nhãn…</option>{labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
              <Button size="sm" variant="outline" disabled={!label || pending} onClick={() => run("label_add")} data-testid="bulk-label-add"><Tag />Gắn</Button>
              <Button size="sm" variant="ghost" disabled={!label || pending} onClick={() => run("label_remove")}>Bỏ nhãn</Button>
            </span>
          ) : null}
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
      <div className="relative overflow-x-auto rounded-xl border bg-card shadow-[var(--shadow-card)]" data-testid="list-contact">
        <table className="w-full min-w-[900px] border-collapse text-sm" data-testid="contact-table" style={{ tableLayout: Object.keys(widths).length ? "fixed" : "auto" }}>
          <thead className="border-b bg-muted/50 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="sticky left-0 z-[2] w-10 bg-muted px-3 py-2.5"><input type="checkbox" aria-label="Chọn tất cả dòng trên trang" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4 accent-[var(--primary)]" data-testid="select-all" /></th>
              <th scope="col" className={cn(th, "sticky left-10 z-[2] min-w-[14rem] bg-muted")} style={widths.name ? { width: widths.name } : undefined} aria-sort={sort === "name" ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                <Link href={sortLinks.name ?? "#"} className="inline-flex items-center gap-1 hover:text-foreground">Liên hệ{sort === "name" ? (dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />) : null}</Link>
                <span role="separator" aria-orientation="vertical" aria-label="Kéo để đổi độ rộng cột" onPointerDown={(e) => startResize("name", e)} onPointerMove={moveResize} onPointerUp={endResize} className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize hover:bg-primary/30" />
              </th>
              {ordered.map((c) => (
                <th key={c.key} scope="col" className={cn(th, c.align === "right" && "text-right")} style={widths[c.key] ? { width: widths[c.key] } : undefined} aria-sort={c.sort && sort === c.sort ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                  {c.sort ? <Link href={sortLinks[c.sort] ?? "#"} className="inline-flex items-center gap-1 hover:text-foreground">{c.label}{sort === c.sort ? (dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />) : null}</Link> : c.label}
                  <span role="separator" aria-orientation="vertical" aria-label={`Kéo để đổi độ rộng cột ${c.label}`} onPointerDown={(e) => startResize(c.key, e)} onPointerMove={moveResize} onPointerUp={endResize} className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize hover:bg-primary/30" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} id={`row-${r.id}`} data-testid="contact-row" data-row-id={r.id} data-code={r.code} aria-selected={selectedId === r.id}
                className={cn("cursor-pointer bg-card hover:bg-muted/40", selectedId === r.id && "bg-primary-soft hover:bg-primary-soft")}
                onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button,input,select,label")) open(r.id); }}>
                <td className="sticky left-0 z-[1] w-10 bg-inherit px-3 py-3"><input type="checkbox" aria-label={`Chọn ${r.full_name}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} className="size-4 accent-[var(--primary)]" /></td>
                <td className="sticky left-10 z-[1] min-w-[14rem] bg-inherit px-3 py-3">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={r.full_name} className="size-8 text-xs" />
                    <div className="min-w-0">
                      <Link href={openHref[r.id]!} replace scroll={false} data-testid="open-contact" data-open className="block truncate font-semibold text-foreground hover:text-primary hover:underline">{r.full_name}</Link>
                      <span className="block truncate text-xs text-muted-foreground">{r.code}{r.job_title ? ` · ${r.job_title}` : ""}{r.dup_level ? <span className="ml-1 text-amber-700" title="Nghi trùng lặp">· nghi trùng</span> : null}</span>
                    </div>
                  </div>
                </td>
                {ordered.map((c) => <td key={c.key} className={cn("px-3 py-3 align-middle", c.align === "right" && "text-right")}><Cell k={c.key} r={r} today={today} write={caps.write && !archived} onQuick={quick} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
