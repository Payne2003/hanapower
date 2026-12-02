"use client";
import Link from "next/link";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Pin } from "lucide-react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { fmtDate, fmtDateTime, vnd, type ColDef, type ListCfg } from "@/lib/sales-ui";

type Row = Record<string, unknown> & { id: string };
const th = "relative px-3 py-2.5 whitespace-nowrap";

function tpl(t: string, r: Row): string { return t.replace(/\{([a-z_]+)\}/g, (_, k: string) => encodeURIComponent(String(r[k] ?? ""))); }

function Cell({ c, r, cfg }: { c: ColDef; r: Row; cfg: ListCfg }) {
  const v = r[c.key];
  const empty = <span className="text-muted-foreground">{c.empty ?? "—"}</span>;
  if (v === null || v === undefined || v === "") return empty;
  switch (c.type) {
    case "money": return <span className="tabular-nums">{vnd(Number(v))}</span>;
    case "pct": return <span className="tabular-nums">{Number(v)}%</span>;
    case "number": return <span className="tabular-nums">{Number(v).toLocaleString("vi-VN")}</span>;
    case "days": { const n = Number(v); return <span className={cn("tabular-nums", n < 0 && "text-red-700", n >= 0 && n <= 7 && "text-amber-700")}>{n < 0 ? `Quá ${-n} ngày` : `${n} ngày`}</span>; }
    case "date": return <>{fmtDate(v)}</>;
    case "datetime": return <>{fmtDateTime(v)}</>;
    case "bool": return <>{v ? "Có" : "Không"}</>;
    case "badge": { const t = cfg.badges[c.badge ?? ""]?.[String(v)]; return t ? <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap", t[1])}>{t[0]}</span> : <>{String(v)}</>; }
    case "link": return c.href ? <Link href={tpl(c.href, r)} className="text-primary hover:underline">{String(v)}</Link> : <>{String(v)}</>;
    case "text2": return <span className="block min-w-0"><span className="block truncate">{String(v)}</span>{r[c.sub ?? ""] ? <span className="block truncate text-xs text-muted-foreground">{String(r[c.sub!])}</span> : null}</span>;
    default: return <span className="block max-w-[22rem] truncate">{String(v)}</span>;
  }
}

/** Enterprise Data Grid: chọn nhiều, đổi độ rộng cột (kéo mép), ghim cột, cột cố định bên trái, sắp xếp phía máy chủ, xuất mục đã chọn.
 *  Cấu hình cột / thứ tự do ColumnPicker; độ rộng và ghim lưu riêng cho từng trình duyệt (localStorage). */
export function SalesGrid({ rows, cols, cfg, sortLinks, sort, dir, openHref, selectedId, exportHref, costOk, testId }: {
  rows: Row[]; cols: string[]; cfg: ListCfg; sortLinks: Record<string, string>; sort: string; dir: "asc" | "desc"; openHref: Record<string, string>; selectedId: string | null; exportHref: string | null; costOk: boolean; testId: string;
}) {
  const router = useRouter();
  const WKEY = `hana.${cfg.prefix}.colWidths`, PKEY = `hana.${cfg.prefix}.pins`;
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [pins, setPins] = useState<string[]>([]);
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const drag = useRef<{ k: string; x: number; w: number } | null>(null);
  const head = useRef<HTMLTableRowElement>(null);
  const fixed = cfg.cols.find((c) => c.key === cfg.fixedCol)!;
  const ordered = cols.map((k) => cfg.cols.find((c) => c.key === k && k !== cfg.fixedCol && (costOk || !c.cost))).filter((c): c is ColDef => Boolean(c));
  const view = [...ordered.filter((c) => pins.includes(c.key)), ...ordered.filter((c) => !pins.includes(c.key))];
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  useEffect(() => { try { setWidths(JSON.parse(localStorage.getItem(WKEY) ?? "{}") as Record<string, number>); setPins(JSON.parse(localStorage.getItem(PKEY) ?? "[]") as string[]); } catch { /* không có localStorage */ } }, [WKEY, PKEY]);
  useLayoutEffect(() => {
    const ths = head.current ? [...head.current.querySelectorAll<HTMLElement>("th[data-col]")] : [];
    let left = 40; const o: Record<string, number> = {};
    for (const t of ths) { const k = t.dataset.col!; if (k === cfg.fixedCol) { left += t.offsetWidth; continue; } if (pins.includes(k)) { o[k] = left; left += t.offsetWidth; } }
    setOffsets(o);
  }, [pins, widths, cols, rows.length, cfg.fixedCol]);
  const togglePin = (k: string) => setPins((p) => { const n = p.includes(k) ? p.filter((x) => x !== k) : [...p, k]; try { localStorage.setItem(PKEY, JSON.stringify(n)); } catch { /* bỏ qua */ } return n; });
  const startResize = (k: string, e: React.PointerEvent<HTMLElement>) => { const t = e.currentTarget.parentElement as HTMLElement; drag.current = { k, x: e.clientX, w: t.offsetWidth }; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); };
  const moveResize = (e: React.PointerEvent) => { const d = drag.current; if (d) setWidths((w) => ({ ...w, [d.k]: Math.max(70, Math.min(600, d.w + e.clientX - d.x)) })); };
  const endResize = () => { if (drag.current) { drag.current = null; try { setWidths((w) => { localStorage.setItem(WKEY, JSON.stringify(w)); return w; }); } catch { /* bỏ qua */ } } };
  const stick = (k: string): React.CSSProperties | undefined => (pins.includes(k) && offsets[k] !== undefined ? { position: "sticky", left: offsets[k], zIndex: 1 } : undefined);
  const sortIcon = (key: string | undefined) => (!key ? null : sort === key ? (dir === "asc" ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden />) : <ArrowUpDown className="size-3.5 opacity-40" aria-hidden />);
  const head1 = (c: ColDef, key: string) => (
    <span className="inline-flex items-center gap-1">{c.sort && sortLinks[c.sort] ? <Link href={sortLinks[c.sort]!} replace scroll={false} className="inline-flex items-center gap-1 hover:text-foreground">{c.label}{sortIcon(c.sort)}</Link> : c.label}
      {key !== cfg.fixedCol ? <button type="button" onClick={() => togglePin(key)} aria-label={pins.includes(key) ? `Bỏ ghim cột ${c.label}` : `Ghim cột ${c.label}`} aria-pressed={pins.includes(key)} className="p-2 -m-2 opacity-0 hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-60"><Pin className={cn("size-3", pins.includes(key) && "fill-current")} aria-hidden /></button> : null}</span>
  );
  const resizer = (k: string, label: string) => <span role="separator" aria-orientation="vertical" aria-label={`Kéo để đổi độ rộng cột ${label}`} onPointerDown={(e) => startResize(k, e)} onPointerMove={moveResize} onPointerUp={endResize} className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize hover:bg-primary/30" />;

  return (
    <div className="flex flex-col gap-2">
      {sel.size > 0 ? (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft px-3 py-2 text-sm shadow-sm" role="region" aria-label="Thao tác hàng loạt" data-testid="bulk-bar">
          <span className="font-medium" data-testid="bulk-count">Đã chọn {sel.size}</span>
          {exportHref ? <a href={`${exportHref}${exportHref.includes("?") ? "&" : "?"}ids=${[...sel].join(",")}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs font-medium hover:bg-muted" data-testid="bulk-export"><Download className="size-3.5" aria-hidden />Xuất mục đã chọn</a> : null}
          <button type="button" className="ml-auto text-xs text-muted-foreground hover:text-foreground" onClick={() => setSel(new Set())}>Bỏ chọn</button>
        </div>
      ) : null}
      <div className="overflow-x-auto rounded-xl border bg-card shadow-[var(--shadow-card)]">
        <table className="w-full min-w-[900px] border-collapse text-sm" data-testid={testId} style={{ tableLayout: Object.keys(widths).length ? "fixed" : "auto" }}>
          <thead className="bg-muted text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <tr ref={head}>
              <th scope="col" className="sticky left-0 z-[2] w-10 bg-muted px-3 py-2.5"><input type="checkbox" aria-label="Chọn tất cả" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4 accent-[var(--primary)]" data-testid="select-all" /></th>
              <th scope="col" data-col={cfg.fixedCol} className={cn(th, "group sticky left-10 z-[2] min-w-[12rem] bg-muted")} style={widths[cfg.fixedCol] ? { width: widths[cfg.fixedCol] } : undefined} aria-sort={sort === fixed.sort ? (dir === "asc" ? "ascending" : "descending") : "none"}>{head1(fixed, cfg.fixedCol)}{resizer(cfg.fixedCol, fixed.label)}</th>
              {view.map((c) => (
                <th key={c.key} scope="col" data-col={c.key} className={cn(th, "group", c.align === "right" && "text-right", pins.includes(c.key) && "bg-muted")} style={{ ...(widths[c.key] ? { width: widths[c.key] } : null), ...stick(c.key) }} aria-sort={sort === c.sort ? (dir === "asc" ? "ascending" : "descending") : "none"}>{head1(c, c.key)}{resizer(c.key, c.label)}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} data-testid={`${testId}-row`} data-row-id={r.id} aria-selected={selectedId === r.id} className={cn("group/row hover:bg-muted/40", selectedId === r.id && "bg-primary-soft/60")}>
                <td className="sticky left-0 z-[1] w-10 bg-card px-3 py-3 group-hover/row:bg-muted/40"><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Chọn ${String(r[cfg.fixedCol] ?? "")}`} className="size-4 accent-[var(--primary)]" /></td>
                <td className="sticky left-10 z-[1] bg-card px-3 py-3 group-hover/row:bg-muted/40" style={widths[cfg.fixedCol] ? { width: widths[cfg.fixedCol] } : undefined}>
                  <Link href={openHref[r.id] ?? "#"} replace scroll={false} data-open data-testid="open-row" className="block truncate font-semibold text-foreground hover:text-primary hover:underline" onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); router.replace(openHref[r.id] ?? "#", { scroll: false }); }}>{String(r[cfg.fixedCol] ?? "—")}</Link>
                  {fixed.sub && r[fixed.sub] ? <span className="block truncate text-xs text-muted-foreground">{String(r[fixed.sub])}</span> : null}
                </td>
                {view.map((c) => <td key={c.key} className={cn("px-3 py-3 align-middle", c.align === "right" && "text-right", pins.includes(c.key) && "bg-card")} style={stick(c.key)}><Cell c={c} r={r} cfg={cfg} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
