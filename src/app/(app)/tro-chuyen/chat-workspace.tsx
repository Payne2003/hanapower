"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellOff, Bookmark, CornerUpLeft, Hash, Megaphone, MessagesSquare, Pencil, Pin, Plus, Search, Send, SquareCheck, Trash2, Users, X, ChevronDown, ChevronRight, MessageSquareReply, Eye } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Conv = { id: string; kind: "direct" | "group" | "channel" | "announcement"; visibility: string; name: string | null; description: string | null; last_at: string | null; archived: boolean; role: string; pinned: boolean; favorite: boolean; muted: boolean; notify_level: string; post_policy: string; member_count: number; unread: number; mentions: number; last_message: { body: string; sender: string | null; kind: string } | null; other_title: string | null };
type Msg = { id: string; seq: number; kind: string; sender_id: string | null; sender_name: string | null; body: string | null; deleted: boolean; edited: boolean; created_at: string; client_id: string | null; entity: { type: string; id: string } | null; thread_root: string | null; reply_to: { id: string; seq: number; sender_name: string | null; body: string | null } | null; thread_count: number; reactions: { emoji: string; count: number; mine: boolean }[]; pinned: boolean; bookmarked: boolean; mentions_me: boolean };
type Pending = { client_id: string; body: string; reply_to: string | null; thread: string | null; state: "sending" | "failed"; created_at: string };
type Person = { id: string; name: string; job_title: string | null; department: string | null };
type Member = { user_id: string; name: string; job_title: string | null; role: string };
type Task = { id: string; title: string; status: string; priority: string; scheduled_at: string | null };

async function api<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<{ data?: T; error?: string; offline?: boolean }> {
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fn, args }), cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { data: j.data as T } : { error: (j.error as string) ?? "Có lỗi xảy ra" };
  } catch { return { error: "Mất kết nối mạng", offline: true }; }
}
const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}-xxxxxxxx`);
const initials = (n: string | null) => (n ?? "?").split(/\s+/).filter(Boolean).slice(-2).map((x) => x[0]).join("").toUpperCase();
const hhmm = (s: string) => new Date(s).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
const day = (s: string) => { const d = new Date(s), t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1); return d.toDateString() === t.toDateString() ? "Hôm nay" : d.toDateString() === y.toDateString() ? "Hôm qua" : d.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }); };
const short = (s: string | null) => { if (!s) return ""; const d = new Date(s), t = new Date(); return d.toDateString() === t.toDateString() ? hhmm(s) : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }); };
const EMOJI = ["👍", "❤️", "😂", "✅", "🎉"];

function Avatar({ name, kind }: { name: string | null; kind?: string }) {
  return <span className={cn("grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold", kind === "channel" || kind === "announcement" ? "bg-primary-soft text-primary" : "bg-muted text-foreground")}>
    {kind === "channel" ? <Hash className="size-4" /> : kind === "announcement" ? <Megaphone className="size-4" /> : initials(name)}</span>;
}

export function ChatWorkspace({ me, initialList, people, canCreateChannel, canAnnounce, initialConv }: { me: { id: string; name: string }; initialList: Conv[]; people: Person[]; canCreateChannel: boolean; canAnnounce: boolean; initialConv: string | null }) {
  const [list, setList] = useState<Conv[]>(initialList);
  const [active, setActive] = useState<string | null>(initialConv && initialList.some((c) => c.id === initialConv) ? initialConv : null);
  const [filter, setFilter] = useState<"all" | "unread" | "mentions" | "favorite">("all");
  const [q, setQ] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [thread, setThread] = useState<Msg | null>(null);
  const [threadMsgs, setThreadMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [reply, setReply] = useState<Msg | null>(null);
  const [editing, setEditing] = useState<Msg | null>(null);
  const [panel, setPanel] = useState<null | "members" | "pins" | "saved" | "search">(null);
  const [online, setOnline] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [newDlg, setNewDlg] = useState(false);
  const [tasks, setTasks] = useState<Record<string, Task | null>>({});
  const [sideW, setSideW] = useState(300);
  const lastSeq = useRef(0);
  const activeRef = useRef<string | null>(active);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  activeRef.current = active;
  const conv = list.find((c) => c.id === active) ?? null;
  const canPost = !!conv && !conv.archived && conv.role !== "readonly" && !(conv.post_policy === "admins" && !["owner", "admin", "moderator"].includes(conv.role));
  const isMod = !!conv && ["owner", "admin", "moderator"].includes(conv.role);

  const refreshList = useCallback(async () => { const r = await api<Conv[]>("chat_list"); if (r.data) { setList(r.data); setOnline(true); } else if (r.offline) setOnline(false); }, []);
  const asked = useRef(new Set<string>());
  const loadTasks = useCallback(async (ms: Msg[]) => { // thẻ công việc đọc trực tiếp từ module Công việc theo quyền người xem
    for (const m of ms) if (m.entity?.type === "task" && !asked.current.has(m.entity.id)) {
      const id = m.entity.id; asked.current.add(id);
      const r = await api<Task | null>("task_card", { id }); setTasks((t) => ({ ...t, [id]: r.data ?? null }));
    }
  }, []);

  const open = useCallback(async (id: string) => {
    setActive(id); setThread(null); setReply(null); setEditing(null); setMsgs([]); setPending([]); setLoading(true); lastSeq.current = 0; stick.current = true;
    history.replaceState(null, "", `/tro-chuyen?c=${id}`);
    const r = await api<{ messages: Msg[]; has_more: boolean; last_seq: number }>("chat_messages", { p_conv: id, p_limit: 40 });
    if (activeRef.current !== id) return;
    setLoading(false);
    if (r.data) { setMsgs(r.data.messages); setHasMore(r.data.has_more); lastSeq.current = r.data.last_seq; loadTasks(r.data.messages); await api("chat_mark_read", { p_conv: id }); refreshList(); }
    else setNotice(r.error ?? "Không tải được tin nhắn");
  }, [loadTasks, refreshList]);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; if (active) void open(active); } }, [active, open]);

  // Đồng bộ: kéo tin mới theo con trỏ seq (Realtime chỉ là gợi ý, nguồn sự thật là CSDL) — thăm dò 3 giây khi tab hiển thị, 20 giây khi ẩn
  useEffect(() => {
    let stop = false; let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      const id = activeRef.current;
      if (id) {
        const r = await api<{ messages: Msg[]; last_seq: number }>("chat_messages", { p_conv: id, p_after: lastSeq.current, p_limit: 100 });
        if (r.data && activeRef.current === id) {
          setOnline(true);
          if (r.data.messages.length) {
            setMsgs((cur) => { const ids = new Set(cur.map((m) => m.id)); return [...cur, ...r.data!.messages.filter((m) => !ids.has(m.id))]; });
            setPending((p) => p.filter((x) => !r.data!.messages.some((m) => m.client_id === x.client_id)));
            lastSeq.current = Math.max(lastSeq.current, ...r.data.messages.map((m) => m.seq)); loadTasks(r.data.messages);
            if (document.visibilityState === "visible") void api("chat_mark_read", { p_conv: id });
          }
        } else if (r.offline) setOnline(false);
      }
      await refreshList();
      t = setTimeout(tick, document.visibilityState === "visible" ? 3000 : 20000);
    };
    t = setTimeout(tick, 3000);
    const on = () => { setOnline(true); void tick(); }; const off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { stop = true; clearTimeout(t); window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [refreshList, loadTasks]);

  useEffect(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [msgs, pending, thread, threadMsgs]);
  const olderPage = async () => {
    if (!active || !msgs.length) return; const el = scroller.current; const h = el?.scrollHeight ?? 0;
    const r = await api<{ messages: Msg[]; has_more: boolean }>("chat_messages", { p_conv: active, p_before: msgs[0]!.seq, p_limit: 40 });
    if (r.data) { stick.current = false; setMsgs((cur) => [...r.data!.messages, ...cur]); setHasMore(r.data.has_more); requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - h; }); }
  };

  const doSend = async (p: Pending) => {
    if (!active) return;
    const r = await api<{ id: string; seq: number }>("chat_send", { p_conv: active, p_client_id: p.client_id, p_body: p.body, p_reply_to: p.reply_to, p_thread_root: p.thread });
    if (r.data) { setPending((x) => x.filter((y) => y.client_id !== p.client_id)); stick.current = true; setOnline(true);
      const rr = await api<{ messages: Msg[] }>("chat_messages", { p_conv: active, p_after: lastSeq.current, p_limit: 100 });
      if (rr.data?.messages.length) { setMsgs((cur) => { const ids = new Set(cur.map((m) => m.id)); return [...cur, ...rr.data!.messages.filter((m) => !ids.has(m.id))]; }); lastSeq.current = Math.max(lastSeq.current, ...rr.data.messages.map((m) => m.seq)); }
      if (thread) { const t = await api<{ messages: Msg[] }>("chat_messages", { p_conv: active, p_thread: thread.id, p_limit: 100 }); if (t.data) setThreadMsgs(t.data.messages); }
      refreshList();
    } else { setPending((x) => x.map((y) => (y.client_id === p.client_id ? { ...y, state: "failed" } : y))); if (!r.offline) setNotice(r.error ?? "Gửi thất bại"); else setOnline(false); }
  };
  const submit = async () => {
    const body = text.trim(); if (!body || !active) return;
    if (editing) { const r = await api("chat_edit", { p_msg: editing.id, p_body: body }); if (r.error) setNotice(r.error); else { setMsgs((c) => c.map((m) => (m.id === editing.id ? { ...m, body, edited: true } : m))); setEditing(null); setText(""); } return; }
    const p: Pending = { client_id: uid(), body, reply_to: reply?.id ?? null, thread: thread?.id ?? null, state: "sending", created_at: new Date().toISOString() };
    setPending((x) => [...x, p]); setText(""); setReply(null); void doSend(p);
  };
  const openThread = async (m: Msg) => {
    setThread(m); setPanel(null); const r = await api<{ messages: Msg[] }>("chat_messages", { p_conv: active, p_thread: m.id, p_limit: 100 }); if (r.data) setThreadMsgs(r.data.messages);
  };
  const act = async (fn: string, args: Record<string, unknown>, after?: () => void) => { const r = await api(fn, args); if (r.error) setNotice(r.error); else { after?.(); if (active) { const rr = await api<{ messages: Msg[] }>("chat_messages", { p_conv: active, p_limit: Math.max(msgs.length, 40) }); if (rr.data) setMsgs(rr.data.messages); } refreshList(); } return r; };

  const visible = useMemo(() => list.filter((c) => !c.archived || c.id === active).filter((c) => (filter === "unread" ? c.unread > 0 : filter === "mentions" ? c.mentions > 0 : filter === "favorite" ? c.favorite : true))
    .filter((c) => !q.trim() || (c.name ?? "").toLowerCase().includes(q.trim().toLowerCase())), [list, filter, q, active]);
  const sections: { key: string; label: string; items: Conv[] }[] = [
    { key: "pin", label: "Đã ghim", items: visible.filter((c) => c.pinned) },
    { key: "ch", label: "Kênh", items: visible.filter((c) => !c.pinned && (c.kind === "channel" || c.kind === "announcement")) },
    { key: "gr", label: "Nhóm", items: visible.filter((c) => !c.pinned && c.kind === "group") },
    { key: "dm", label: "Tin nhắn trực tiếp", items: visible.filter((c) => !c.pinned && c.kind === "direct") },
  ].filter((s) => s.items.length);
  const totalUnread = list.reduce((s, c) => s + (c.muted ? 0 : c.unread), 0);

  const dragSide = (e: React.PointerEvent) => { const sx = e.clientX, w0 = sideW; const mv = (ev: PointerEvent) => setSideW(Math.min(320, Math.max(260, w0 + ev.clientX - sx))); const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); }; window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); };

  const renderMsg = (m: Msg, prev: Msg | undefined, inThread = false) => {
    const mine = m.sender_id === me.id; const sys = m.kind === "system";
    const grouped = !!prev && prev.sender_id === m.sender_id && !sys && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60000 && !prev.deleted;
    const task = m.entity?.type === "task" ? tasks[m.entity.id] : undefined;
    return (
      <div key={m.id} id={`m-${m.seq}`} className={cn("group relative flex gap-3 px-4 py-0.5 hover:bg-muted/50", !grouped && "mt-3", m.mentions_me && "bg-primary-soft/40")}>
        <div className="w-9 shrink-0">{!grouped && <Avatar name={m.sender_name} />}</div>
        <div className="min-w-0 flex-1">
          {!grouped && <div className="flex items-baseline gap-2"><span className="text-sm font-semibold">{m.sender_name ?? "Hệ thống"}</span><span className="text-xs text-muted-foreground">{hhmm(m.created_at)}</span>{m.edited && <span className="text-xs text-muted-foreground">(đã sửa)</span>}</div>}
          {m.reply_to && <div className="mb-0.5 flex items-center gap-1 border-l-2 border-primary/40 pl-2 text-xs text-muted-foreground"><CornerUpLeft className="size-3" />{m.reply_to.sender_name}: {m.reply_to.body ?? "Tin nhắn đã bị xóa"}</div>}
          {m.deleted ? <p className="text-sm italic text-muted-foreground">Tin nhắn đã bị xóa</p> : <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>}
          {m.entity?.type === "task" && !m.deleted && (
            <Link href="/cong-viec" className="mt-1 flex max-w-sm items-center gap-2 rounded-lg border bg-card p-2 text-sm hover:bg-muted">
              <SquareCheck className="size-4 text-primary" />{task === undefined ? "Đang tải…" : task ? <span className="min-w-0 flex-1 truncate"><b>{task.title}</b> · {task.status}</span> : <span className="text-muted-foreground">Công việc không còn hoặc bạn không có quyền xem</span>}
            </Link>)}
          {m.reactions.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{m.reactions.map((r) => <button key={r.emoji} onClick={() => act("chat_react", { p_msg: m.id, p_emoji: r.emoji })} className={cn("rounded-full border px-2 py-0.5 text-xs", r.mine ? "border-primary bg-primary-soft" : "bg-card")}>{r.emoji} {r.count}</button>)}</div>}
          {!inThread && m.thread_count > 0 && <button onClick={() => openThread(m)} className="mt-1 flex items-center gap-1 text-xs font-medium text-primary hover:underline"><MessageSquareReply className="size-3" />{m.thread_count} trả lời</button>}
          {(m.pinned || m.bookmarked) && <div className="mt-0.5 flex gap-2 text-xs text-muted-foreground">{m.pinned && <span className="flex items-center gap-0.5"><Pin className="size-3" />Đã ghim</span>}{m.bookmarked && <span className="flex items-center gap-0.5"><Bookmark className="size-3" />Đã lưu</span>}</div>}
        </div>
        {!m.deleted && !sys && (
          <div className="absolute -top-3 right-4 hidden items-center gap-0.5 rounded-lg border bg-card p-0.5 shadow-sm group-hover:flex" role="toolbar" aria-label="Thao tác tin nhắn">
            {EMOJI.slice(0, 3).map((e) => <button key={e} className="rounded px-1 text-sm hover:bg-muted" aria-label={`Thả ${e}`} onClick={() => act("chat_react", { p_msg: m.id, p_emoji: e })}>{e}</button>)}
            <button title="Trả lời" aria-label="Trả lời" className="rounded p-1 hover:bg-muted" onClick={() => setReply(m)}><CornerUpLeft className="size-3.5" /></button>
            {!inThread && <button title="Chuỗi trả lời" aria-label="Chuỗi trả lời" className="rounded p-1 hover:bg-muted" onClick={() => openThread(m)}><MessageSquareReply className="size-3.5" /></button>}
            <button title={m.bookmarked ? "Bỏ lưu" : "Lưu tin"} aria-label="Lưu tin" className="rounded p-1 hover:bg-muted" onClick={() => act("chat_bookmark", { p_msg: m.id, p_on: !m.bookmarked })}><Bookmark className="size-3.5" /></button>
            {(isMod || conv?.kind === "direct") && <button title={m.pinned ? "Bỏ ghim" : "Ghim"} aria-label="Ghim" className="rounded p-1 hover:bg-muted" onClick={() => act("chat_pin", { p_msg: m.id, p_on: !m.pinned })}><Pin className="size-3.5" /></button>}
            <button title="Đánh dấu chưa đọc từ đây" aria-label="Đánh dấu chưa đọc" className="rounded p-1 hover:bg-muted" onClick={async () => { await api("chat_mark_unread", { p_msg: m.id }); refreshList(); }}><Eye className="size-3.5" /></button>
            <button title="Tạo công việc" aria-label="Tạo công việc" className="rounded p-1 hover:bg-muted" onClick={() => act("chat_task_from_message", { p_msg: m.id, p_assignees: [] }, () => setNotice("Đã tạo công việc từ tin nhắn"))}><SquareCheck className="size-3.5" /></button>
            {mine && <button title="Sửa" aria-label="Sửa" className="rounded p-1 hover:bg-muted" onClick={() => { setEditing(m); setText(m.body ?? ""); }}><Pencil className="size-3.5" /></button>}
            {(mine || isMod) && <button title="Xóa" aria-label="Xóa" className="rounded p-1 text-destructive hover:bg-muted" onClick={() => { if (confirm("Xóa tin nhắn này?")) void act("chat_delete", { p_msg: m.id }); }}><Trash2 className="size-3.5" /></button>}
          </div>)}
      </div>);
  };

  const renderList = (ms: Msg[], inThread = false) => ms.map((m, i) => (<div key={m.id}>{(i === 0 || day(ms[i - 1]!.created_at) !== day(m.created_at)) && <div className="my-3 flex items-center gap-3 px-4 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />{day(m.created_at)}<span className="h-px flex-1 bg-border" /></div>}{renderMsg(m, ms[i - 1], inThread)}</div>));

  return (
    <div className="-mx-4 -my-5 flex h-[calc(100dvh-0px)] overflow-hidden border bg-card sm:-mx-6 lg:-mx-8 lg:-my-8" aria-label="Trung tâm trao đổi HANA Connect">
      {/* Danh sách cuộc trò chuyện */}
      <aside className={cn("relative flex shrink-0 flex-col border-r bg-card", active && "max-md:hidden")} style={{ width: sideW }}>
        <div className="flex items-center gap-2 border-b p-3">
          <h1 className="flex-1 text-base font-semibold">Trò chuyện{totalUnread > 0 && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground" aria-label={`${totalUnread} chưa đọc`}>{totalUnread}</span>}</h1>
          <Button size="icon-sm" variant="soft" onClick={() => setNewDlg(true)} aria-label="Cuộc trò chuyện mới" title="Cuộc trò chuyện mới"><Plus /></Button>
        </div>
        <div className="space-y-2 border-b p-3">
          <label className="relative block"><Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Lọc theo tên…" aria-label="Lọc cuộc trò chuyện" className="h-9 w-full rounded-lg border bg-background pl-8 pr-2 text-sm" /></label>
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Bộ lọc">{([["all", "Tất cả"], ["unread", "Chưa đọc"], ["mentions", "Nhắc tên"], ["favorite", "Yêu thích"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={cn("rounded-full px-2.5 py-1 text-xs", filter === k ? "bg-primary text-primary-foreground" : "bg-muted")}>{l}</button>)}</div>
        </div>
        <nav className="flex-1 overflow-y-auto" aria-label="Danh sách cuộc trò chuyện">
          {sections.length === 0 && <p className="p-4 text-sm text-muted-foreground">{list.length === 0 ? "Chưa có cuộc trò chuyện nào. Bấm + để bắt đầu." : "Không có cuộc trò chuyện phù hợp."}</p>}
          {sections.map((s) => (
            <div key={s.key}>
              <button className="flex w-full items-center gap-1 px-3 py-1.5 text-xs font-semibold uppercase text-muted-foreground" onClick={() => setCollapsed((c) => ({ ...c, [s.key]: !c[s.key] }))} aria-expanded={!collapsed[s.key]}>{collapsed[s.key] ? <ChevronRight className="size-3" /> : <ChevronDown className="size-3" />}{s.label}</button>
              {!collapsed[s.key] && s.items.map((c) => (
                <button key={c.id} onClick={() => open(c.id)} className={cn("flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted", active === c.id && "bg-primary-soft")} aria-current={active === c.id}>
                  <Avatar name={c.name} kind={c.kind} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1"><span className={cn("truncate text-sm", c.unread > 0 ? "font-semibold" : "font-medium")}>{c.name}</span>{c.muted && <BellOff className="size-3 shrink-0 text-muted-foreground" />}{c.pinned && <Pin className="size-3 shrink-0 text-muted-foreground" />}<span className="ml-auto shrink-0 text-xs text-muted-foreground">{short(c.last_at)}</span></span>
                    <span className="flex items-center gap-1"><span className="truncate text-xs text-muted-foreground">{c.last_message ? `${c.last_message.sender ? c.last_message.sender + ": " : ""}${c.last_message.body}` : "Chưa có tin nhắn"}</span>
                      {c.unread > 0 && <span className={cn("ml-auto shrink-0 rounded-full px-1.5 text-xs font-medium", c.muted ? "bg-muted" : c.mentions > 0 ? "bg-destructive text-white" : "bg-primary text-primary-foreground")}>{c.unread}</span>}</span>
                  </span>
                </button>))}
            </div>))}
        </nav>
        <div className="absolute right-0 top-0 hidden h-full w-1 cursor-col-resize hover:bg-primary/30 md:block" onPointerDown={dragSide} role="separator" aria-orientation="vertical" aria-label="Đổi độ rộng danh sách" />
      </aside>

      {/* Không gian trò chuyện */}
      <section className={cn("flex min-w-0 flex-1 flex-col", !active && "max-md:hidden")}>
        {!conv ? (
          <div className="grid flex-1 place-items-center p-8 text-center text-muted-foreground"><div><MessagesSquare className="mx-auto mb-3 size-10" /><p className="font-medium text-foreground">Chọn một cuộc trò chuyện</p><p className="text-sm">hoặc bấm + để nhắn tin cho đồng nghiệp, tạo nhóm hay kênh.</p></div></div>
        ) : (<>
          <header className="flex items-center gap-3 border-b px-4 py-2.5">
            <button className="md:hidden" aria-label="Quay lại" onClick={() => { setActive(null); history.replaceState(null, "", "/tro-chuyen"); }}><ChevronRight className="size-5 rotate-180" /></button>
            <Avatar name={conv.name} kind={conv.kind} />
            <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-semibold">{conv.name}</h2><p className="truncate text-xs text-muted-foreground">{conv.kind === "direct" ? conv.other_title ?? "Tin nhắn trực tiếp" : `${conv.member_count} thành viên${conv.description ? " · " + conv.description : ""}`}{conv.archived ? " · Đã lưu trữ" : ""}</p></div>
            <Button size="icon-sm" variant="ghost" aria-label="Tìm trong cuộc trò chuyện" title="Tìm kiếm" onClick={() => setPanel(panel === "search" ? null : "search")}><Search /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Tin đã ghim" title="Tin đã ghim" onClick={() => setPanel(panel === "pins" ? null : "pins")}><Pin /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Tin đã lưu" title="Tin đã lưu của tôi" onClick={() => setPanel(panel === "saved" ? null : "saved")}><Bookmark /></Button>
            <Button size="icon-sm" variant="ghost" aria-label={conv.muted ? "Bật thông báo" : "Tắt thông báo"} title={conv.muted ? "Bật thông báo" : "Tắt thông báo"} onClick={async () => { await api("chat_set_pref", { p_conv: conv.id, p_muted: !conv.muted }); refreshList(); }}>{conv.muted ? <BellOff /> : <Bell />}</Button>
            <Button size="icon-sm" variant="ghost" aria-label="Thành viên" title="Thành viên" onClick={() => setPanel(panel === "members" ? null : "members")}><Users /></Button>
          </header>
          {!online && <div className="bg-amber-100 px-4 py-1.5 text-xs text-amber-900" role="status">Mất kết nối — tin chưa gửi được giữ lại và sẽ gửi lại khi bạn bấm “Gửi lại”.</div>}
          {notice && <div className="flex items-center gap-2 bg-muted px-4 py-1.5 text-xs" role="status">{notice}<button className="ml-auto" aria-label="Đóng" onClick={() => setNotice(null)}><X className="size-3" /></button></div>}
          <div className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              <div ref={scroller} className="flex-1 overflow-y-auto py-2" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} aria-live="polite">
                {loading && <div className="space-y-3 p-4" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="flex gap-3"><div className="size-9 animate-pulse rounded-full bg-muted" /><div className="flex-1 space-y-2"><div className="h-3 w-32 animate-pulse rounded bg-muted" /><div className="h-3 w-3/4 animate-pulse rounded bg-muted" /></div></div>)}</div>}
                {hasMore && <div className="text-center"><Button size="sm" variant="ghost" onClick={olderPage}>Xem tin cũ hơn</Button></div>}
                {!loading && msgs.length === 0 && pending.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Chưa có tin nhắn. Hãy gửi lời chào đầu tiên.</p>}
                {renderList(thread ? [] : msgs)}
                {thread && <div><div className="mx-4 mb-2 flex items-center gap-2 text-sm"><Button size="sm" variant="ghost" onClick={() => setThread(null)}><CornerUpLeft />Quay lại</Button><b>Chuỗi trả lời</b></div>{renderList(threadMsgs, true)}</div>}
                {pending.filter((p) => (thread ? p.thread === thread.id : !p.thread)).map((p) => (
                  <div key={p.client_id} className="flex gap-3 px-4 py-1 opacity-70"><div className="w-9 shrink-0" /><div className="flex-1"><p className="whitespace-pre-wrap break-words text-sm">{p.body}</p>
                    {p.state === "sending" ? <span className="text-xs text-muted-foreground">Đang gửi…</span> : <span className="text-xs text-destructive">Chưa gửi được · <button className="underline" onClick={() => { setPending((x) => x.map((y) => (y.client_id === p.client_id ? { ...y, state: "sending" } : y))); void doSend(p); }}>Gửi lại</button> · <button className="underline" onClick={() => setPending((x) => x.filter((y) => y.client_id !== p.client_id))}>Hủy</button></span>}</div></div>))}
              </div>
              {canPost ? (
                <div className="border-t p-3">
                  {(reply || editing) && <div className="mb-2 flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs">{editing ? <><Pencil className="size-3" />Đang sửa tin nhắn</> : <><CornerUpLeft className="size-3" />Trả lời {reply?.sender_name}: <span className="truncate text-muted-foreground">{reply?.body}</span></>}<button className="ml-auto" aria-label="Hủy" onClick={() => { setReply(null); setEditing(null); setText(""); }}><X className="size-3" /></button></div>}
                  <div className="flex items-end gap-2">
                    <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={8000} aria-label="Soạn tin nhắn" placeholder={thread ? "Trả lời trong chuỗi…" : "Nhập tin nhắn — Enter để gửi, Shift+Enter xuống dòng"}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } if (e.key === "Escape") { setReply(null); setEditing(null); } }}
                      className="max-h-40 min-h-10 flex-1 resize-none rounded-lg border bg-background px-3 py-2 text-sm" />
                    <Button onClick={submit} disabled={!text.trim()} aria-label="Gửi"><Send />Gửi</Button>
                  </div>
                </div>
              ) : <p className="border-t p-3 text-center text-xs text-muted-foreground">{conv.archived ? "Cuộc trò chuyện đã lưu trữ." : "Bạn chỉ có quyền đọc trong kênh này."}</p>}
            </div>
            {panel && <ContextPanel kind={panel} conv={conv} me={me} people={people} close={() => setPanel(null)} jump={(seq) => { document.getElementById(`m-${seq}`)?.scrollIntoView({ block: "center" }); }} onChanged={refreshList} />}
          </div>
        </>)}
      </section>
      {newDlg && <NewDialog people={people} canCreateChannel={canCreateChannel} canAnnounce={canAnnounce} close={() => setNewDlg(false)} created={async (id) => { setNewDlg(false); await refreshList(); await open(id); }} />}
    </div>
  );
}

function ContextPanel({ kind, conv, me, people, close, jump, onChanged }: { kind: "members" | "pins" | "saved" | "search"; conv: Conv; me: { id: string }; people: Person[]; close: () => void; jump: (seq: number) => void; onChanged: () => void }) {
  const [rows, setRows] = useState<unknown[] | null>(null); const [term, setTerm] = useState(""); const [add, setAdd] = useState(""); const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setRows(null);
    if (kind === "members") setRows((await api<Member[]>("chat_members", { p_conv: conv.id })).data ?? []);
    if (kind === "pins") setRows((await api<unknown[]>("chat_pins", { p_conv: conv.id })).data ?? []);
    if (kind === "saved") setRows((await api<unknown[]>("chat_bookmarks")).data ?? []);
    if (kind === "search") setRows([]);
  }, [kind, conv.id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (kind !== "search") return; const t = setTimeout(async () => { if (term.trim().length < 2) { setRows([]); return; } setRows((await api<unknown[]>("chat_search", { p_q: term, p_conv: conv.id })).data ?? []); }, 300); return () => clearTimeout(t); }, [term, kind, conv.id]);
  const admin = ["owner", "admin"].includes(conv.role) && conv.kind !== "direct";
  const title = { members: "Thành viên", pins: "Tin đã ghim", saved: "Tin đã lưu", search: "Tìm trong cuộc trò chuyện" }[kind];
  const mem = (rows ?? []) as Member[]; const other = people.filter((p) => !mem.some((m) => m.user_id === p.id));
  return (
    <aside className="hidden w-72 shrink-0 flex-col border-l md:flex lg:w-80" aria-label={title}>
      <div className="flex items-center border-b px-3 py-2.5"><h3 className="flex-1 text-sm font-semibold">{title}</h3><button onClick={close} aria-label="Đóng"><X className="size-4" /></button></div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
        {err && <p className="text-xs text-destructive" role="alert">{err}</p>}
        {kind === "search" && <input autoFocus value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Gõ từ khóa (không cần dấu)…" aria-label="Từ khóa" className="h-9 w-full rounded-lg border bg-background px-3 text-sm" />}
        {rows === null && <p className="text-muted-foreground">Đang tải…</p>}
        {rows !== null && rows.length === 0 && kind !== "members" && <p className="text-muted-foreground">{kind === "search" ? (term.trim().length < 2 ? "Nhập ít nhất 2 ký tự." : "Không tìm thấy kết quả.") : "Chưa có mục nào."}</p>}
        {kind === "members" && mem.map((m) => (
          <div key={m.user_id} className="flex items-center gap-2"><Avatar name={m.name} /><div className="min-w-0 flex-1"><p className="truncate font-medium">{m.name}{m.user_id === me.id && " (bạn)"}</p><p className="truncate text-xs text-muted-foreground">{m.job_title ?? ""} · {({ owner: "Chủ sở hữu", admin: "Quản trị", moderator: "Điều hành", member: "Thành viên", guest: "Khách", readonly: "Chỉ đọc" } as Record<string, string>)[m.role]}</p></div>
            {admin && m.user_id !== me.id && m.role !== "owner" && <button className="rounded p-1 text-destructive hover:bg-muted" aria-label={`Gỡ ${m.name}`} title="Gỡ khỏi kênh" onClick={async () => { if (!confirm(`Gỡ ${m.name} khỏi cuộc trò chuyện?`)) return; const r = await api("chat_member_remove", { p_conv: conv.id, p_user: m.user_id }); if (r.error) setErr(r.error); else { void load(); onChanged(); } }}><X className="size-3.5" /></button>}
          </div>))}
        {kind === "members" && conv.kind !== "direct" && (admin || conv.kind === "group") && (
          <div className="flex gap-2 border-t pt-3"><select value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Thêm thành viên" className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm"><option value="">Thêm thành viên…</option>{other.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <Button size="sm" disabled={!add} onClick={async () => { const r = await api("chat_member_add", { p_conv: conv.id, p_user: add }); if (r.error) setErr(r.error); else { setAdd(""); setErr(null); void load(); onChanged(); } }}>Thêm</Button></div>)}
        {kind !== "members" && (rows as { id: string; seq: number; body: string; sender_name: string | null; conversation?: string | null }[]).map((r) => (
          <button key={r.id} className="block w-full rounded-lg border p-2 text-left hover:bg-muted" onClick={() => jump(r.seq)}><p className="text-xs text-muted-foreground">{r.sender_name}{r.conversation ? ` · ${r.conversation}` : ""}</p><p className="line-clamp-3 break-words">{r.body}</p></button>))}
      </div>
    </aside>);
}

function NewDialog({ people, canCreateChannel, canAnnounce, close, created }: { people: Person[]; canCreateChannel: boolean; canAnnounce: boolean; close: () => void; created: (id: string) => void }) {
  const [mode, setMode] = useState<"direct" | "group" | "channel" | "announcement" | "browse">("direct");
  const [name, setName] = useState(""); const [desc, setDesc] = useState(""); const [vis, setVis] = useState("private"); const [sel, setSel] = useState<string[]>([]); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [pubs, setPubs] = useState<{ id: string; name: string; description: string | null; members: number }[]>([]); const [find, setFind] = useState("");
  useEffect(() => { if (mode === "browse") void api<typeof pubs>("chat_browse").then((r) => setPubs(r.data ?? [])); }, [mode]);
  const modes = [["direct", "Nhắn trực tiếp"], ["group", "Nhóm"], ...(canCreateChannel ? [["channel", "Kênh"]] : []), ...(canAnnounce ? [["announcement", "Thông báo"]] : []), ["browse", "Tham gia kênh"]] as [typeof mode, string][];
  const shown = people.filter((p) => !find.trim() || p.name.toLowerCase().includes(find.trim().toLowerCase()));
  const go = async () => {
    setBusy(true); setErr(null);
    const r = mode === "direct" ? await api<string>("chat_open_direct", { p_user: sel[0] }) : await api<string>("chat_create", { p_kind: mode, p_name: name, p_description: desc || null, p_members: sel, p_visibility: vis });
    setBusy(false); if (r.error) setErr(r.error); else if (r.data) created(r.data);
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Cuộc trò chuyện mới" onKeyDown={(e) => e.key === "Escape" && close()}>
      <div className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-xl bg-card shadow-pop">
        <div className="flex items-center border-b p-4"><h2 className="flex-1 font-semibold">Cuộc trò chuyện mới</h2><button onClick={close} aria-label="Đóng"><X className="size-4" /></button></div>
        <div className="flex flex-wrap gap-1 border-b p-3">{modes.map(([k, l]) => <button key={k} onClick={() => { setMode(k); setSel([]); setErr(null); }} className={cn("rounded-full px-3 py-1 text-xs", mode === k ? "bg-primary text-primary-foreground" : "bg-muted")}>{l}</button>)}</div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
          {mode === "browse" ? (pubs.length === 0 ? <p className="text-muted-foreground">Không có kênh công khai nào để tham gia.</p> : pubs.map((p) => <div key={p.id} className="flex items-center gap-2 rounded-lg border p-2"><div className="min-w-0 flex-1"><p className="font-medium">{p.name}</p><p className="truncate text-xs text-muted-foreground">{p.members} thành viên{p.description ? " · " + p.description : ""}</p></div><Button size="sm" onClick={async () => { const r = await api("chat_join", { p_conv: p.id }); if (r.error) setErr(r.error); else created(p.id); }}>Tham gia</Button></div>)) : (<>
            {mode !== "direct" && <><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tên" aria-label="Tên" maxLength={80} className="h-10 w-full rounded-lg border bg-background px-3" /><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Mô tả (không bắt buộc)" aria-label="Mô tả" maxLength={500} className="h-10 w-full rounded-lg border bg-background px-3" /></>}
            {(mode === "channel" || mode === "announcement") && <label className="flex items-center gap-2">Hiển thị<select value={vis} onChange={(e) => setVis(e.target.value)} className="h-9 rounded-lg border bg-background px-2"><option value="private">Riêng tư (chỉ thành viên)</option><option value="public">Công khai (mọi người tự tham gia)</option></select></label>}
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={mode === "direct" ? "Tìm đồng nghiệp…" : "Tìm thành viên để thêm…"} aria-label="Tìm người" className="h-10 w-full rounded-lg border bg-background px-3" />
            <ul className="max-h-56 overflow-y-auto rounded-lg border">{shown.map((p) => { const on = sel.includes(p.id); return <li key={p.id}><button className={cn("flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted", on && "bg-primary-soft")} onClick={() => setSel(mode === "direct" ? [p.id] : on ? sel.filter((x) => x !== p.id) : [...sel, p.id])} aria-pressed={on}><Avatar name={p.name} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-xs text-muted-foreground">{[p.job_title, p.department].filter(Boolean).join(" · ")}</span></span></button></li>; })}{shown.length === 0 && <li className="p-3 text-muted-foreground">Không có ai.</li>}</ul></>)}
          {err && <p className="text-xs text-destructive" role="alert">{err}</p>}
        </div>
        {mode !== "browse" && <div className="flex justify-end gap-2 border-t p-3"><Button variant="ghost" onClick={close}>Hủy</Button><Button disabled={busy || (mode === "direct" ? sel.length !== 1 : !name.trim())} onClick={go}>{mode === "direct" ? "Mở cuộc trò chuyện" : "Tạo"}</Button></div>}
      </div>
    </div>);
}
