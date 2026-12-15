"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { REL_KINDS } from "@/lib/contact-ui";
import { RpcButton } from "@/components/rpc-button";
import { saveRelationshipAction } from "@/app/(app)/lien-he/actions";

export type MapNode = { id: string; name: string; title: string | null; department: string | null; company: string | null; opps: string[] };
export type MapEdge = { id: string; from: string; to: string; kind: string; verified: boolean; source: string | null; note: string | null };

const W = 760, H = 480, R = 26;
const COLORS: Record<string, string> = { reports_to: "var(--chart-blue)", referred_by: "var(--chart-green)", influences: "var(--chart-rose)", works_with: "var(--chart-slate)", assistant_of: "var(--chart-violet)" };

/**
 * Sơ đồ quan hệ (SVG): kéo nền để di chuyển, cuộn / nút ± để thu phóng, kéo nút để sắp xếp lại, bấm nút hoặc đường để xem / sửa.
 * Chỉ vẽ quan hệ do người dùng khai báo — không suy diễn từ chức danh. Đường nét đứt = chưa xác minh. Lọc theo phòng ban / cơ hội.
 */
export function RelationshipMap({ focus, nodes, edges, departments, opportunities, canWrite }: {
  focus: string; nodes: MapNode[]; edges: MapEdge[]; departments: string[]; opportunities: [string, string][]; canWrite: boolean;
}) {
  const router = useRouter();
  const [dept, setDept] = useState("");
  const [opp, setOpp] = useState("");
  const [onlyVerified, setOnlyVerified] = useState(false);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [sel, setSel] = useState<{ type: "node" | "edge"; id: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const initial = useMemo(() => {
    const others = nodes.filter((n) => n.id !== focus);
    const pos: Record<string, { x: number; y: number }> = { [focus]: { x: W / 2, y: H / 2 } };
    others.forEach((n, i) => { const a = (2 * Math.PI * i) / Math.max(others.length, 1) - Math.PI / 2; pos[n.id] = { x: W / 2 + Math.cos(a) * 190, y: H / 2 + Math.sin(a) * 170 }; });
    return pos;
  }, [nodes, focus]);
  const [pos, setPos] = useState(initial);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ type: "pan" | "node"; id?: string; sx: number; sy: number; ox: number; oy: number } | null>(null);

  const visibleNodes = nodes.filter((n) => n.id === focus || ((!dept || n.department === dept) && (!opp || n.opps.includes(opp))));
  const vis = new Set(visibleNodes.map((n) => n.id));
  const visibleEdges = edges.filter((e) => vis.has(e.from) && vis.has(e.to) && (!onlyVerified || e.verified));
  const byId = new Map(nodes.map((n) => [n.id, n]));

  const svgPoint = (e: React.PointerEvent) => { const r = svgRef.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }; };
  const down = (e: React.PointerEvent, type: "pan" | "node", id?: string) => {
    e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = svgPoint(e); drag.current = { type, id, sx: p.x, sy: p.y, ox: type === "pan" ? view.x : pos[id!]?.x ?? 0, oy: type === "pan" ? view.y : pos[id!]?.y ?? 0 };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return; const p = svgPoint(e); const dx = p.x - d.sx, dy = p.y - d.sy;
    if (d.type === "pan") setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy })); else setPos((s) => ({ ...s, [d.id!]: { x: d.ox + dx / view.k, y: d.oy + dy / view.k } }));
  };
  const up = () => { drag.current = null; };
  const zoom = (f: number) => setView((v) => ({ ...v, k: Math.min(2.5, Math.max(0.4, v.k * f)) }));

  const selNode = sel?.type === "node" ? byId.get(sel.id) : null;
  const selEdge = sel?.type === "edge" ? edges.find((e) => e.id === sel.id) : null;
  const toggleVerified = (e: MapEdge) => {
    // Đánh dấu "đã xác minh" bắt buộc có nguồn xác minh (CSDL cũng kiểm tra)
    let source = e.source ?? "";
    if (!e.verified) { const v = window.prompt("Nguồn xác minh quan hệ này (VD: khách gửi sơ đồ tổ chức, họp ngày…):", source); if (v === null) return; source = v.trim(); }
    save(e, source);
  };
  const save = (e: MapEdge, source: string) => start(async () => {
    const fd = new FormData(); fd.set("from", e.from); fd.set("to", e.to); fd.set("kind", e.kind); if (!e.verified) fd.set("verified", "on"); fd.set("source", source); fd.set("note", e.note ?? "");
    const r = await saveRelationshipAction(null, fd); setMsg(r.ok ? (e.verified ? "Đã bỏ đánh dấu xác minh." : "Đã đánh dấu xác minh.") : r.error); if (r.ok) router.refresh();
  });

  return (
    <div className="flex flex-col gap-3" data-testid="relationship-map">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Lọc theo phòng ban" className="select-chevron h-9 rounded-lg border border-input bg-card px-2.5 pr-7 text-sm" data-testid="map-dept"><option value="">Mọi phòng ban</option>{departments.map((d) => <option key={d} value={d}>{d}</option>)}</select>
        <select value={opp} onChange={(e) => setOpp(e.target.value)} aria-label="Lọc theo cơ hội" className="select-chevron h-9 rounded-lg border border-input bg-card px-2.5 pr-7 text-sm" data-testid="map-opp"><option value="">Mọi cơ hội</option>{opportunities.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={onlyVerified} onChange={(e) => setOnlyVerified(e.target.checked)} className="size-4 accent-[var(--primary)]" />Chỉ quan hệ đã xác minh</label>
        <span className="ml-auto inline-flex gap-1">
          <button type="button" onClick={() => zoom(1.2)} aria-label="Phóng to" className="grid size-8 place-items-center rounded-lg border bg-card hover:bg-muted" data-testid="map-zoom-in"><Plus className="size-4" aria-hidden /></button>
          <button type="button" onClick={() => zoom(1 / 1.2)} aria-label="Thu nhỏ" className="grid size-8 place-items-center rounded-lg border bg-card hover:bg-muted" data-testid="map-zoom-out"><Minus className="size-4" aria-hidden /></button>
          <button type="button" onClick={() => { setView({ x: 0, y: 0, k: 1 }); setPos(initial); }} aria-label="Đặt lại khung nhìn" className="grid size-8 place-items-center rounded-lg border bg-card hover:bg-muted"><Maximize className="size-4" aria-hidden /></button>
        </span>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full touch-none select-none" role="img" aria-label="Sơ đồ quan hệ của liên hệ" data-testid="map-svg"
          onPointerMove={move} onPointerUp={up} onPointerLeave={up} onWheel={(e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1); }}>
          <defs>{Object.entries(COLORS).map(([k, c]) => <marker key={k} id={`arr-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" style={{ fill: c }} /></marker>)}</defs>
          <rect width={W} height={H} fill="transparent" onPointerDown={(e) => { setSel(null); down(e, "pan"); }} />
          <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
            {visibleEdges.map((e) => {
              const a = pos[e.from], b = pos[e.to]; if (!a || !b) return null;
              const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1; const x2 = b.x - (dx / len) * (R + 4), y2 = b.y - (dy / len) * (R + 4); const x1 = a.x + (dx / len) * R, y1 = a.y + (dy / len) * R;
              const on = sel?.type === "edge" && sel.id === e.id;
              return (
                <g key={e.id} data-testid="map-edge" data-verified={e.verified} onClick={() => setSel({ type: "edge", id: e.id })} className="cursor-pointer">
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={12} />
                  <line x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke: COLORS[e.kind] ?? "var(--chart-slate)" }} strokeWidth={on ? 3 : 1.8} strokeDasharray={e.verified ? undefined : "6 4"} markerEnd={`url(#arr-${e.kind})`} />
                  <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 4} textAnchor="middle" fontSize={9} fill="currentColor" className="fill-muted-foreground">{REL_KINDS[e.kind]}{e.verified ? "" : " (chưa xác minh)"}</text>
                </g>
              );
            })}
            {visibleNodes.map((n) => {
              const p = pos[n.id]; if (!p) return null; const isF = n.id === focus; const on = sel?.type === "node" && sel.id === n.id;
              return (
                <g key={n.id} transform={`translate(${p.x} ${p.y})`} data-testid="map-node" data-node-id={n.id} className="cursor-grab" onPointerDown={(e) => { setSel({ type: "node", id: n.id }); down(e, "node", n.id); }}>
                  <circle r={R} style={{ fill: isF ? "var(--chart-green)" : "var(--card)", stroke: on ? "var(--chart-green)" : "var(--chart-slate)" }} strokeWidth={on || isF ? 3 : 1.5} />
                  <text textAnchor="middle" dy="0.35em" fontSize={11} fontWeight={600} style={{ fill: isF ? "var(--card)" : "var(--ink)" }}>{n.name.split(" ").slice(-2).map((s) => s[0]).join("").toUpperCase()}</text>
                  <text y={R + 13} textAnchor="middle" fontSize={10} className="fill-foreground">{n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}</text>
                  <text y={R + 24} textAnchor="middle" fontSize={8.5} className="fill-muted-foreground">{(n.title ?? "").slice(0, 26)}</text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>
      <p className="text-xs text-muted-foreground" data-testid="map-legend">Đường liền = đã xác minh · nét đứt = chưa xác minh. Chỉ hiển thị quan hệ do người dùng khai báo; hệ thống không tự suy ra từ chức danh. {visibleEdges.length}/{edges.length} quan hệ, {visibleNodes.length}/{nodes.length} người.</p>
      {msg ? <Alert tone="info">{msg}</Alert> : null}
      {selNode ? (
        <div className="rounded-xl border bg-card p-3 text-sm" data-testid="map-detail">
          <p className="font-medium">{selNode.name}</p><p className="text-muted-foreground">{[selNode.title, selNode.department, selNode.company].filter(Boolean).join(" · ") || "—"}</p>
          {selNode.id !== focus ? <Link href={`/lien-he/${selNode.id}`} className="mt-1 inline-block text-primary hover:underline">Mở hồ sơ liên hệ</Link> : null}
        </div>
      ) : null}
      {selEdge ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 text-sm" data-testid="map-edge-detail">
          <span className="flex-1"><strong>{byId.get(selEdge.from)?.name}</strong> {REL_KINDS[selEdge.kind]} <strong>{byId.get(selEdge.to)?.name}</strong> · {selEdge.verified ? "Đã xác minh" : "Chưa xác minh"}{selEdge.source ? ` · Nguồn: ${selEdge.source}` : ""}{selEdge.note ? ` · ${selEdge.note}` : ""}</span>
          {canWrite ? <>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => toggleVerified(selEdge)} data-testid="map-toggle-verify">{selEdge.verified ? "Bỏ xác minh" : "Đánh dấu đã xác minh"}</Button>
            <RpcButton rpc="delete_relationship" args={{ p_id: selEdge.id }} label="Xóa quan hệ" confirm="Xóa quan hệ này?" revalidate={["/lien-he"]} />
          </> : null}
        </div>
      ) : null}
      <ul className={cn("sr-only")} aria-label="Danh sách quan hệ (dạng văn bản)">{edges.map((e) => <li key={e.id}>{byId.get(e.from)?.name} {REL_KINDS[e.kind]} {byId.get(e.to)?.name}{e.verified ? "" : " (chưa xác minh)"}</li>)}</ul>
    </div>
  );
}
