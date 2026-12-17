"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellOff, BarChart3, Bookmark, Download, Link2, Mic, Paperclip, ShieldCheck, SmilePlus, Square, CornerUpLeft, Hash, Megaphone, MessagesSquare, Pencil, Pin, Plus, Search, Send, SquareCheck, Trash2, Users, X, Phone, Video, MoreVertical, ChevronDown, ChevronRight, MessageSquareReply, Eye } from "lucide-react";
import Link from "next/link";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import type { PublicEnv } from "@/lib/env";
import { avatarSrc } from "@/lib/avatar";
import { Avatar as SharedAvatar } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useCall } from "@/components/call/call-provider";
import { EmojiPicker } from "./emoji-picker";
import { GifPicker } from "./gif-picker";
import type { BuiltinGif } from "./gif-library";

type Conv = { id: string; kind: "direct" | "group" | "channel" | "announcement"; visibility: string; name: string | null; description: string | null; last_at: string | null; archived: boolean; role: string; pinned: boolean; favorite: boolean; muted: boolean; notify_level: string; post_policy: string; member_count: number; unread: number; mentions: number; last_message: { body: string; sender: string | null; kind: string } | null; other_id?: string | null; other_title: string | null };
type Msg = { id: string; seq: number; kind: string; sender_id: string | null; sender_name: string | null; body: string | null; deleted: boolean; edited: boolean; created_at: string; client_id: string | null; entity: ({ type: string; id: string } & Record<string, unknown>) | null; thread_root: string | null; reply_to: { id: string; seq: number; sender_name: string | null; body: string | null } | null; thread_count: number; reactions: { emoji: string; count: number; mine: boolean }[]; pinned: boolean; bookmarked: boolean; mentions_me: boolean };
type Pending = { entity?: Record<string, unknown>; client_id: string; body: string; reply_to: string | null; thread: string | null; state: "sending" | "failed"; created_at: string };
type Person = { id: string; name: string; job_title: string | null; department: string | null };
type Member = { user_id: string; name: string; job_title: string | null; role: string };
type Status = { me: { hide_online: boolean; hide_receipts: boolean } | null; online: string[]; typing: { id: string; name: string }[]; receipts: { user_id: string; name: string; last_read_seq: number }[] };
type Task = { id: string; title: string; status: string; priority: string; scheduled_at: string | null };

async function api<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<{ data?: T; error?: string; offline?: boolean }> {
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fn, args }), cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { data: j.data as T } : { error: (j.error as string) ?? "Có lỗi xảy ra" };
  } catch { return { error: "Mất kết nối mạng", offline: true }; }
}
const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}-xxxxxxxx`);
const hhmm = (s: string) => new Date(s).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
const day = (s: string) => { const d = new Date(s), t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1); return d.toDateString() === t.toDateString() ? "Hôm nay" : d.toDateString() === y.toDateString() ? "Hôm qua" : d.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }); };
const short = (s: string | null) => { if (!s) return ""; const d = new Date(s), t = new Date(); return d.toDateString() === t.toDateString() ? hhmm(s) : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }); };
const EMOJI = ["👍", "❤️", "😂", "✅", "🎉"];

function Avatar({ name, kind, userId, avatars }: { name: string | null; kind?: string; userId?: string | null; avatars?: Record<string, string | null> }) {
  if (kind === "channel" || kind === "announcement") {
    return (
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
        {kind === "channel" ? <Hash className="size-4" /> : <Megaphone className="size-4" />}
      </span>
    );
  }
  return <SharedAvatar name={name} src={avatarSrc(userId, userId ? avatars?.[userId] : null)} className="size-9 text-xs" />;
}

export function ChatWorkspace({ me, initialList, people, avatars = {}, canCreateChannel, canAnnounce, canAdmin, rtEnv, initialConv }: { rtEnv: PublicEnv; canAdmin: boolean; me: { id: string; name: string }; initialList: Conv[]; people: Person[]; avatars?: Record<string, string | null>; canCreateChannel: boolean; canAnnounce: boolean; initialConv: string | null }) {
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
  const [status, setStatus] = useState<Status | null>(null);
  const [pollDlg, setPollDlg] = useState(false);
  const [shareDlg, setShareDlg] = useState(false);
  const [recording, setRecording] = useState<null | { rec: MediaRecorder; chunks: Blob[]; started: number }>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const insertEmoji = useCallback((emoji: string) => {
    const el = composerRef.current;
    if (!el) { setText((t) => t + emoji); return; }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    setText((prev) => {
      const next = prev.slice(0, start) + emoji + prev.slice(end);
      return next.length <= 8000 ? next : prev;
    });
    requestAnimationFrame(() => {
      el.focus();
      const pos = Math.min(start + emoji.length, 8000);
      el.setSelectionRange(pos, pos);
    });
  }, []);
  const lastTyping = useRef(0);
  const kick = useRef<(() => void) | null>(null);
  const rtLive = useRef(false);
  const [rt, setRt] = useState(false);
  const lastSeq = useRef(0);
  const activeRef = useRef<string | null>(active);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  activeRef.current = active;
  const conv = list.find((c) => c.id === active) ?? null;
  const caller = useCall();
  const [more, setMore] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!more) return;
    const away = (e: PointerEvent) => { if (!moreRef.current?.contains(e.target as Node)) setMore(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMore(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [more]);
  const [tools, setTools] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tools) return;
    const away = (e: PointerEvent) => { if (!toolsRef.current?.contains(e.target as Node)) setTools(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setTools(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [tools]);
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
      if (id) { const st = await api<Status>("chat_status", { p_conv: id }); if (st.data && activeRef.current === id) setStatus(st.data); }
      await refreshList();
      t = setTimeout(tick, document.visibilityState !== "visible" ? 20000 : rtLive.current ? 15000 : 3000); // Realtime báo "có tin mới" thì chỉ cần nhịp dự phòng 15 giây
    };
    t = setTimeout(tick, 3000);
    kick.current = () => { clearTimeout(t); void tick(); };
    const hb = () => { if (document.visibilityState === "visible") void api("chat_heartbeat", { p_conv: null, p_typing: false }); };
    hb(); const hbT = setInterval(hb, 15000);
    const on = () => { setOnline(true); void tick(); }; const off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { stop = true; clearTimeout(t); clearInterval(hbT); window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [refreshList, loadTasks]);

  // Realtime chỉ là GỢI Ý: khi bảng hội thoại đổi (có tin mới) thì kéo ngay theo con trỏ seq; mất Realtime vẫn có thăm dò dự phòng.
  useEffect(() => {
    let ch: ReturnType<ReturnType<typeof getSupabaseBrowserClient>["channel"]> | null = null; let sb: ReturnType<typeof getSupabaseBrowserClient> | null = null;
    try {
      sb = getSupabaseBrowserClient(rtEnv);
      ch = sb.channel("chat-hint").on("postgres_changes", { event: "*", schema: "public", table: "chat_conversations" }, () => kick.current?.())
        .subscribe((st) => { rtLive.current = st === "SUBSCRIBED"; setRt(rtLive.current); (window as unknown as { __chatRt?: string }).__chatRt = st; });
    } catch { rtLive.current = false; }
    return () => { if (sb && ch) void sb.removeChannel(ch); rtLive.current = false; };
  }, [rtEnv]);
  useEffect(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [msgs, pending, thread, threadMsgs]);
  const olderPage = async () => {
    if (!active || !msgs.length) return; const el = scroller.current; const h = el?.scrollHeight ?? 0;
    const r = await api<{ messages: Msg[]; has_more: boolean }>("chat_messages", { p_conv: active, p_before: msgs[0]!.seq, p_limit: 40 });
    if (r.data) { stick.current = false; setMsgs((cur) => [...r.data!.messages, ...cur]); setHasMore(r.data.has_more); requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - h; }); }
  };

  const doSend = async (p: Pending) => {
    if (!active) return;
    const r = await api<{ id: string; seq: number }>("chat_send", { p_conv: active, p_client_id: p.client_id, p_body: p.body, p_reply_to: p.reply_to, p_thread_root: p.thread, p_entity: p.entity ?? null });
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
  const queue = (body: string, entity?: Record<string, unknown>) => {
    const p: Pending = { client_id: uid(), body, reply_to: null, thread: thread?.id ?? null, state: "sending", created_at: new Date().toISOString(), entity };
    setPending((x) => [...x, p]); void doSend(p);
  };
  const uploadBlob = async (blob: Blob, name: string, mime: string, label: string) => {
    if (!active) return;
    if (blob.size > 8 * 1024 * 1024) { setNotice("Tệp tối đa 8 MB"); return; }
    setNotice(`Đang tải lên ${name}…`);
    const b64: string = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1] ?? ""); fr.onerror = () => no(fr.error); fr.readAsDataURL(blob); });
    const r = await api<{ id: string; name: string }>("chat_add_file", { p_conv: active, p_name: name, p_mime: mime, p_b64: b64 });
    if (!r.data) { setNotice(r.error ?? "Tải lên thất bại"); return; }
    setNotice(null); queue(`${label} ${r.data.name}`, { type: "file", id: r.data.id });
  };
  const sendGif = async (gif: BuiltinGif) => {
    if (!active) return;
    try {
      setNotice(`Đang gửi GIF ${gif.title}…`);
      const res = await fetch(`/gifs/${gif.file}`);
      if (!res.ok) throw new Error("Không tải được GIF");
      const blob = await res.blob();
      await uploadBlob(blob, gif.file, "image/gif", "🎞️");
    } catch {
      setNotice("Không thể gửi GIF, vui lòng thử lại");
    }
  };
  const uploadCustomGif = (file: File) => {
    void uploadBlob(file, file.name, file.type || "image/gif", "🎞️");
  };
  const startVoice = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); const type = (rec.mimeType || "audio/webm").split(";")[0]!; void uploadBlob(new Blob(chunks, { type }), `ghi-am-${Date.now()}.${type.includes("mp4") ? "m4a" : "webm"}`, type, "🎤"); setRecording(null); };
      rec.start(); setRecording({ rec, chunks, started: Date.now() });
      setTimeout(() => { if (rec.state === "recording") rec.stop(); }, 120000);
    } catch { setNotice("Không truy cập được micro (cần cấp quyền hoặc trình duyệt không hỗ trợ)"); }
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

  const lastMine = [...msgs].reverse().find((x) => x.sender_id === me.id && !x.deleted)?.id;
  const renderMsg = (m: Msg, prev: Msg | undefined, inThread = false) => {
    const mine = m.sender_id === me.id; const sys = m.kind === "system";
    const grouped = !!prev && prev.sender_id === m.sender_id && !sys && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60000 && !prev.deleted;
    return (
      <div key={m.id} id={`m-${m.seq}`} className={cn("group relative flex gap-3 px-4 py-0.5 hover:bg-muted/50", !grouped && "mt-3", m.mentions_me && "bg-primary-soft/40")}>
        <div className="w-9 shrink-0">{!grouped && <Avatar name={m.sender_name} userId={m.sender_id} avatars={avatars} />}</div>
        <div className="min-w-0 flex-1">
          {!grouped && <div className="flex items-baseline gap-2"><span className="text-sm font-semibold">{m.sender_name ?? "Hệ thống"}</span><span className="text-xs text-muted-foreground">{hhmm(m.created_at)}</span>{m.edited && <span className="text-xs text-muted-foreground">(đã sửa)</span>}</div>}
          {m.reply_to && <div className="mb-0.5 flex items-center gap-1 border-l-2 border-primary/40 pl-2 text-xs text-muted-foreground"><CornerUpLeft className="size-3" />{m.reply_to.sender_name}: {m.reply_to.body ?? "Tin nhắn đã bị xóa"}</div>}
          {m.deleted ? <p className="text-sm italic text-muted-foreground">Tin nhắn đã bị xóa</p> : <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>}
          {m.entity && !m.deleted && <EntityView entity={m.entity} task={m.entity.type === "task" ? tasks[m.entity.id] : undefined} />}
          {m.reactions.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{m.reactions.map((r) => <button key={r.emoji} onClick={() => act("chat_react", { p_msg: m.id, p_emoji: r.emoji })} className={cn("rounded-full border px-2 py-0.5 text-xs", r.mine ? "border-primary bg-primary-soft" : "bg-card")}>{r.emoji} {r.count}</button>)}</div>}
          {!inThread && m.thread_count > 0 && <button onClick={() => openThread(m)} className="mt-1 flex items-center gap-1 text-xs font-medium text-primary hover:underline"><MessageSquareReply className="size-3" />{m.thread_count} trả lời</button>}
          {mine && status && lastMine === m.id && (() => { const seen = status.receipts.filter((r) => r.last_read_seq >= m.seq); return seen.length > 0 ? <p className="mt-0.5 text-xs text-muted-foreground" title={seen.map((r) => r.name).join(", ")}>Đã xem{conv && conv.kind !== "direct" ? ` bởi ${seen.length}` : ""}</p> : null; })()}
          {(m.pinned || m.bookmarked) && <div className="mt-0.5 flex gap-2 text-xs text-muted-foreground">{m.pinned && <span className="flex items-center gap-0.5"><Pin className="size-3" />Đã ghim</span>}{m.bookmarked && <span className="flex items-center gap-0.5"><Bookmark className="size-3" />Đã lưu</span>}</div>}
        </div>
        {!m.deleted && !sys && (
          <div className="absolute -top-3 right-4 hidden max-w-full flex-wrap items-center gap-0.5 rounded-lg border bg-card p-0.5 shadow-sm group-hover:flex group-focus-within:flex" role="toolbar" aria-label="Thao tác tin nhắn">
            {EMOJI.slice(0, 3).map((e) => <button key={e} className="rounded px-1 text-sm hover:bg-muted" aria-label={`Thả ${e}`} onClick={() => act("chat_react", { p_msg: m.id, p_emoji: e })}>{e}</button>)}
            <EmojiPicker onPick={(e) => { void act("chat_react", { p_msg: m.id, p_emoji: e }); }} label="Thả biểu tượng" side="bottom" align="right" size="icon-sm" icon={<SmilePlus className="size-3.5" />} />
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
    <div className="-mx-4 -my-5 flex h-[calc(100dvh-7rem)] overflow-hidden bg-card sm:-mx-6 lg:m-0 lg:h-[calc(100dvh-10.5rem)] lg:rounded-2xl lg:border lg:border-transparent lg:[background:var(--raised-background)] lg:shadow-[var(--shadow-card)]" aria-label="Trung tâm trao đổi HANA Connect">
      {/* Danh sách cuộc trò chuyện */}
      <aside className={cn("relative flex shrink-0 flex-col border-r bg-card max-md:min-w-full", active && "max-md:hidden")} style={{ width: sideW }}>
        <div className="flex items-center gap-2 border-b p-3">
          <h1 className="flex-1 text-xl font-semibold tracking-tight">Trò chuyện{totalUnread > 0 && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground" aria-label={`${totalUnread} chưa đọc`}>{totalUnread}</span>}</h1>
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
                  <Avatar name={c.name} kind={c.kind} userId={c.kind === "direct" ? c.other_id : null} avatars={avatars} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1"><span className={cn("truncate text-sm", c.unread > 0 ? "font-semibold" : "font-medium")}>{c.name}</span>{c.muted && <BellOff className="size-3 shrink-0 text-muted-foreground" />}{c.pinned && <Pin className="size-3 shrink-0 text-muted-foreground" />}<span className="ml-auto shrink-0 text-xs text-muted-foreground">{short(c.last_at)}</span></span>
                    <span className="flex items-center gap-1"><span className="truncate text-xs text-muted-foreground">{c.last_message ? `${c.last_message.sender ? c.last_message.sender + ": " : ""}${c.last_message.body}` : "Chưa có tin nhắn"}</span>
                      {c.unread > 0 && <span className={cn("ml-auto shrink-0 rounded-full px-1.5 text-xs font-medium", c.muted ? "bg-muted" : c.mentions > 0 ? "bg-destructive text-white" : "bg-primary text-primary-foreground")}>{c.unread > 99 ? "99+" : c.unread}</span>}</span>
                  </span>
                </button>))}
            </div>))}
        </nav>
        <div className="absolute right-0 top-0 hidden h-full w-1 cursor-col-resize hover:bg-primary/30 md:block" onPointerDown={dragSide} role="separator" aria-orientation="vertical" aria-label="Đổi độ rộng danh sách" />
      </aside>

      {/* Không gian trò chuyện */}
      <section className={cn("flex min-w-0 flex-1 flex-col", !active && "max-md:hidden")}>
        {!conv ? (
          <div className="grid flex-1 place-items-center bg-muted/40 p-8 text-center text-muted-foreground"><div><MessagesSquare className="mx-auto mb-4 size-16 rounded-2xl bg-primary-soft p-4 text-primary" /><p className="font-medium text-foreground">Chọn một cuộc trò chuyện</p><p className="text-sm">hoặc bấm + để nhắn tin cho đồng nghiệp, tạo nhóm hay kênh.</p></div></div>
        ) : (<>
          <header className="flex items-center gap-2 border-b px-3 py-2.5 sm:gap-3 sm:px-4">
            <button className="md:hidden" aria-label="Quay lại" onClick={() => { setActive(null); history.replaceState(null, "", "/tro-chuyen"); }}><ChevronRight className="size-5 rotate-180" /></button>
            <Avatar name={conv.name} kind={conv.kind} userId={conv.kind === "direct" ? conv.other_id : null} avatars={avatars} />
            <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-semibold">{conv.name}</h2><p className="truncate text-xs text-muted-foreground">{conv.kind === "direct" ? <>{status && status.online.length > 0 && <span className="mr-1 text-primary">● Đang hoạt động ·</span>}{conv.other_title ?? "Tin nhắn trực tiếp"}</> : `${conv.member_count} thành viên${conv.description ? " · " + conv.description : ""}`}{conv.archived ? " · Đã lưu trữ" : ""}</p></div>
            {conv.kind === "direct" && caller && !conv.archived ? <>
              <Button size="icon-sm" variant="ghost" aria-label="Gọi thoại" title="Gọi thoại" disabled={caller.inCall} onClick={() => caller.startCall(conv.id, conv.name ?? "Đồng nghiệp", false)}><Phone /></Button>
              <Button size="icon-sm" variant="ghost" aria-label="Gọi video" title="Gọi video" disabled={caller.inCall} onClick={() => caller.startCall(conv.id, conv.name ?? "Đồng nghiệp", true)}><Video /></Button>
            </> : null}
            {/* Máy tính: hiện đủ nút; điện thoại: gom vào nút ⋯ để tên người không bị cắt */}
            <div className="hidden items-center gap-1 sm:flex">
              <Button size="icon-sm" variant="ghost" aria-label="Tìm trong cuộc trò chuyện" title="Tìm kiếm" onClick={() => setPanel(panel === "search" ? null : "search")}><Search /></Button>
              <Button size="icon-sm" variant="ghost" aria-label="Tin đã ghim" title="Tin đã ghim" onClick={() => setPanel(panel === "pins" ? null : "pins")}><Pin /></Button>
              <Button size="icon-sm" variant="ghost" aria-label="Tin đã lưu" title="Tin đã lưu của tôi" onClick={() => setPanel(panel === "saved" ? null : "saved")}><Bookmark /></Button>
              <Button size="icon-sm" variant="ghost" aria-label={conv.muted ? "Bật thông báo" : "Tắt thông báo"} title={conv.muted ? "Bật thông báo" : "Tắt thông báo"} onClick={async () => { await api("chat_set_pref", { p_conv: conv.id, p_muted: !conv.muted }); refreshList(); }}>{conv.muted ? <BellOff /> : <Bell />}</Button>
              <a className="inline-flex size-8 items-center justify-center rounded-lg hover:bg-muted" aria-label="Xuất cuộc trò chuyện" title="Xuất cuộc trò chuyện (JSON)" href={`/api/chat/export?c=${conv.id}`}><Download className="size-4" /></a>
              {canAdmin && <Link className="inline-flex size-8 items-center justify-center rounded-lg hover:bg-muted" aria-label="Quản trị Trò chuyện" title="Quản trị Trò chuyện" href="/tro-chuyen/quan-tri"><ShieldCheck className="size-4" /></Link>}
              <Button size="icon-sm" variant="ghost" aria-label="Thành viên" title="Thành viên" onClick={() => setPanel(panel === "members" ? null : "members")}><Users /></Button>
            </div>
            <div className="relative sm:hidden" ref={moreRef}>
              <Button size="icon-sm" variant="ghost" aria-label="Thêm tuỳ chọn" aria-haspopup="menu" aria-expanded={more} onClick={() => setMore((v) => !v)}><MoreVertical /></Button>
              {more ? (
                <div role="menu" className="fx-pop absolute right-0 top-[calc(100%+0.4rem)] z-30 w-60 rounded-2xl p-1.5 [background:var(--raised-background)] shadow-[var(--overlay-shadow)]">
                  {[
                    { label: "Tìm trong cuộc trò chuyện", icon: <Search />, run: () => setPanel(panel === "search" ? null : "search") },
                    { label: "Tin đã ghim", icon: <Pin />, run: () => setPanel(panel === "pins" ? null : "pins") },
                    { label: "Tin đã lưu của tôi", icon: <Bookmark />, run: () => setPanel(panel === "saved" ? null : "saved") },
                    { label: "Thành viên", icon: <Users />, run: () => setPanel(panel === "members" ? null : "members") },
                    { label: conv.muted ? "Bật thông báo" : "Tắt thông báo", icon: conv.muted ? <Bell /> : <BellOff />, run: async () => { await api("chat_set_pref", { p_conv: conv.id, p_muted: !conv.muted }); refreshList(); } },
                    { label: "Xuất cuộc trò chuyện", icon: <Download />, run: () => { window.location.href = `/api/chat/export?c=${conv.id}`; } },
                    ...(canAdmin ? [{ label: "Quản trị Trò chuyện", icon: <ShieldCheck />, run: () => { window.location.href = "/tro-chuyen/quan-tri"; } }] : []),
                  ].map((it) => (
                    <button key={it.label} type="button" role="menuitem" onClick={() => { setMore(false); void it.run(); }}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-hover [&_svg]:size-4 [&_svg]:text-primary">{it.icon}{it.label}</button>
                  ))}
                </div>
              ) : null}
            </div>
          </header>
          {rt && <span className="sr-only" data-testid="rt-live">Realtime đang bật</span>}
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
              {status && status.typing.length > 0 && <p className="px-4 pb-1 text-xs text-muted-foreground" role="status">{status.typing.map((t) => t.name).join(", ")} đang gõ…</p>}
              {canPost ? (
                <div className="border-t p-3">
                  {recording && <p className="mb-2 flex items-center gap-2 text-xs text-destructive" role="status"><span className="size-2 animate-pulse rounded-full bg-destructive" />Đang ghi âm… bấm ■ để gửi (tối đa 2 phút)</p>}
                  {(reply || editing) && <div className="mb-2 flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs">{editing ? <><Pencil className="size-3" />Đang sửa tin nhắn</> : <><CornerUpLeft className="size-3" />Trả lời {reply?.sender_name}: <span className="truncate text-muted-foreground">{reply?.body}</span></>}<button className="ml-auto" aria-label="Hủy" onClick={() => { setReply(null); setEditing(null); setText(""); }}><X className="size-3" /></button></div>}
                  <div className="flex items-end gap-2">
                    <textarea ref={composerRef} value={text} onChange={(e) => { setText(e.target.value); if (active && Date.now() - lastTyping.current > 3000) { lastTyping.current = Date.now(); void api("chat_heartbeat", { p_conv: active, p_typing: true }); } }} rows={1} maxLength={8000} aria-label="Soạn tin nhắn" placeholder={thread ? "Trả lời trong chuỗi…" : "Nhập tin nhắn…"} title="Enter để gửi, Shift+Enter xuống dòng"
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } if (e.key === "Escape") { setReply(null); setEditing(null); } }}
                      className="max-h-40 min-h-10 min-w-0 flex-1 resize-none rounded-lg border bg-background px-3 py-2 text-sm" />
                    <EmojiPicker onPick={insertEmoji} label="Chọn biểu tượng" />
                    <GifPicker onPick={(gif) => void sendGif(gif)} onUploadFile={uploadCustomGif} disabled={!active} />
                    <input ref={fileInput} type="file" hidden aria-label="Chọn tệp" accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,text/csv,.docx,.xlsx,.pptx" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadBlob(f, f.name, f.type || "application/octet-stream", "📎"); }} />
                    {/* Điện thoại: gom vào một nút "+" mở menu phía trên; máy tính: hiện đủ các nút */}
                    {recording ? <Button size="icon" variant="destructive" aria-label="Dừng và gửi ghi âm" title="Dừng và gửi" onClick={() => recording.rec.stop()}><Square /></Button> : null}
                    <div className="relative sm:hidden" ref={toolsRef}>
                      <Button size="icon" variant="ghost" aria-label="Thêm" aria-haspopup="menu" aria-expanded={tools} title="Đính kèm, ghi âm, thăm dò…" onClick={() => setTools((v) => !v)}><Plus className={cn("transition-transform", tools && "rotate-45")} /></Button>
                      {tools ? (
                        <div role="menu" className="fx-pop absolute bottom-[calc(100%+0.5rem)] right-0 z-30 w-56 rounded-2xl p-1.5 [background:var(--raised-background)] shadow-[var(--overlay-shadow)]">
                          {[
                            { label: "Đính kèm tệp", icon: <Paperclip />, run: () => fileInput.current?.click() },
                            ...(typeof MediaRecorder !== "undefined" && !recording ? [{ label: "Ghi âm", icon: <Mic />, run: () => void startVoice() }] : []),
                            { label: "Tạo thăm dò", icon: <BarChart3 />, run: () => setPollDlg(true) },
                            { label: "Chia sẻ bản ghi", icon: <Link2 />, run: () => setShareDlg(true) },
                          ].map((it) => (
                            <button key={it.label} type="button" role="menuitem" onClick={() => { setTools(false); it.run(); }}
                              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-hover [&_svg]:size-4 [&_svg]:text-primary">{it.icon}{it.label}</button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="hidden items-end gap-2 sm:flex">
                      <Button size="icon" variant="ghost" aria-label="Đính kèm tệp" title="Đính kèm tệp" onClick={() => fileInput.current?.click()}><Paperclip /></Button>
                      {typeof MediaRecorder !== "undefined" && !recording ? <Button size="icon" variant="ghost" aria-label="Ghi âm" title="Ghi âm tin nhắn thoại" onClick={startVoice}><Mic /></Button> : null}
                      <Button size="icon" variant="ghost" aria-label="Tạo thăm dò" title="Tạo thăm dò ý kiến" onClick={() => setPollDlg(true)}><BarChart3 /></Button>
                      <Button size="icon" variant="ghost" aria-label="Chia sẻ bản ghi" title="Chia sẻ video / khách hàng / cơ hội / báo giá…" onClick={() => setShareDlg(true)}><Link2 /></Button>
                    </div>
                    <Button onClick={submit} disabled={!text.trim()} aria-label="Gửi" className="max-sm:size-10 max-sm:px-0"><Send /><span className="max-sm:sr-only">Gửi</span></Button>
                  </div>
                </div>
              ) : <p className="border-t p-3 text-center text-xs text-muted-foreground">{conv.archived ? "Cuộc trò chuyện đã lưu trữ." : "Bạn chỉ có quyền đọc trong kênh này."}</p>}
            </div>
            {panel && <ContextPanel status={status} kind={panel} conv={conv} me={me} people={people} avatars={avatars} close={() => setPanel(null)} jump={(seq) => { document.getElementById(`m-${seq}`)?.scrollIntoView({ block: "center" }); }} onChanged={refreshList} />}
          </div>
        </>)}
      </section>
      {pollDlg && conv && <PollDialog conv={conv.id} close={() => setPollDlg(false)} done={() => { setPollDlg(false); }} />}
      {shareDlg && conv && <ShareDialog conv={conv.id} close={() => setShareDlg(false)} done={() => setShareDlg(false)} />}
      {newDlg && <NewDialog people={people} avatars={avatars} canCreateChannel={canCreateChannel} canAnnounce={canAnnounce} close={() => setNewDlg(false)} created={async (id) => { setNewDlg(false); await refreshList(); await open(id); }} />}
    </div>
  );
}

function ContextPanel({ kind, conv, me, people, avatars, close, jump, onChanged, status }: { status: Status | null; kind: "members" | "pins" | "saved" | "search"; conv: Conv; me: { id: string }; people: Person[]; avatars: Record<string, string | null>; close: () => void; jump: (seq: number) => void; onChanged: () => void }) {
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
          <div key={m.user_id} className="flex items-center gap-2"><Avatar name={m.name} userId={m.user_id} avatars={avatars} /><div className="min-w-0 flex-1"><p className="truncate font-medium">{status?.online.includes(m.user_id) && <span className="mr-1 text-primary" title="Đang hoạt động">●</span>}{m.name}{m.user_id === me.id && " (bạn)"}</p><p className="truncate text-xs text-muted-foreground">{m.job_title ?? ""} · {({ owner: "Chủ sở hữu", admin: "Quản trị", moderator: "Điều hành", member: "Thành viên", guest: "Khách", readonly: "Chỉ đọc" } as Record<string, string>)[m.role]}</p></div>
            {admin && m.user_id !== me.id && m.role !== "owner" && <button className="rounded p-1 text-destructive hover:bg-muted" aria-label={`Gỡ ${m.name}`} title="Gỡ khỏi kênh" onClick={async () => { if (!confirm(`Gỡ ${m.name} khỏi cuộc trò chuyện?`)) return; const r = await api("chat_member_remove", { p_conv: conv.id, p_user: m.user_id }); if (r.error) setErr(r.error); else { void load(); onChanged(); } }}><X className="size-3.5" /></button>}
          </div>))}
        {kind === "members" && <div className="space-y-1 border-t pt-2 text-xs"><p className="font-medium">Quyền riêng tư của tôi</p>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!status?.me?.hide_online} onChange={async (e) => { await api("chat_set_privacy", { p_hide_online: e.target.checked }); onChanged(); }} />Ẩn trạng thái “đang hoạt động”</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!status?.me?.hide_receipts} onChange={async (e) => { await api("chat_set_privacy", { p_hide_receipts: e.target.checked }); onChanged(); }} />Không hiện “đã xem” của tôi</label></div>}
        {kind === "members" && conv.kind !== "direct" && (admin || conv.kind === "group") && (
          <div className="flex gap-2 border-t pt-3"><select value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Thêm thành viên" className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm"><option value="">Thêm thành viên…</option>{other.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <Button size="sm" disabled={!add} onClick={async () => { const r = await api("chat_member_add", { p_conv: conv.id, p_user: add }); if (r.error) setErr(r.error); else { setAdd(""); setErr(null); void load(); onChanged(); } }}>Thêm</Button></div>)}
        {kind !== "members" && (rows as { id: string; seq: number; body: string; sender_name: string | null; conversation?: string | null }[]).map((r) => (
          <button key={r.id} className="block w-full rounded-lg border p-2 text-left hover:bg-muted" onClick={() => jump(r.seq)}><p className="text-xs text-muted-foreground">{r.sender_name}{r.conversation ? ` · ${r.conversation}` : ""}</p><p className="line-clamp-3 break-words">{r.body}</p></button>))}
      </div>
    </aside>);
}

function NewDialog({ people, avatars, canCreateChannel, canAnnounce, close, created }: { people: Person[]; avatars: Record<string, string | null>; canCreateChannel: boolean; canAnnounce: boolean; close: () => void; created: (id: string) => void }) {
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
            <ul className="max-h-56 overflow-y-auto rounded-lg border">{shown.map((p) => { const on = sel.includes(p.id); return <li key={p.id}><button className={cn("flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted", on && "bg-primary-soft")} onClick={() => setSel(mode === "direct" ? [p.id] : on ? sel.filter((x) => x !== p.id) : [...sel, p.id])} aria-pressed={on}><Avatar name={p.name} userId={p.id} avatars={avatars} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-xs text-muted-foreground">{[p.job_title, p.department].filter(Boolean).join(" · ")}</span></span></button></li>; })}{shown.length === 0 && <li className="p-3 text-muted-foreground">Không có ai.</li>}</ul></>)}
          {err && <p className="text-xs text-destructive" role="alert">{err}</p>}
        </div>
        {mode !== "browse" && <div className="flex justify-end gap-2 border-t p-3"><Button variant="ghost" onClick={close}>Hủy</Button><Button disabled={busy || (mode === "direct" ? sel.length !== 1 : !name.trim())} onClick={go}>{mode === "direct" ? "Mở cuộc trò chuyện" : "Tạo"}</Button></div>}
      </div>
    </div>);
}


function EntityView({ entity, task }: { entity: { type: string; id: string } & Record<string, unknown>; task: Task | null | undefined }) {
  if (entity.type === "task") return (
    <Link href="/cong-viec" className="mt-1 flex max-w-sm items-center gap-2 rounded-lg border bg-card p-2 text-sm hover:bg-muted">
      <SquareCheck className="size-4 text-primary" />{task === undefined ? "Đang tải…" : task ? <span className="min-w-0 flex-1 truncate"><b>{task.title}</b> · {task.status}</span> : <span className="text-muted-foreground">Công việc không còn hoặc bạn không có quyền xem</span>}
    </Link>);
  if (entity.type === "file") return <FileView id={entity.id} name={String(entity.name ?? "tệp")} mime={String(entity.mime ?? "")} size={Number(entity.size ?? 0)} />;
  if (entity.type === "poll") return <PollView id={entity.id} />;
  if (entity.type === "record") return <RecordView kind={String(entity.kind)} id={entity.id} />;
  return null;
}
function FileView({ id, name, mime, size }: { id: string; name: string; mime: string; size: number }) {
  const url = `/api/chat/file/${id}`;
  if (/^image\//.test(mime)) return <a href={url} target="_blank" rel="noopener noreferrer" className="mt-1 block"><img src={url} alt={name} loading="lazy" className="max-h-64 max-w-xs rounded-lg border" /></a>; // eslint-disable-line @next/next/no-img-element
  if (/^audio\//.test(mime)) return <div className="mt-1 max-w-xs"><audio controls preload="none" src={url} className="w-full" aria-label={`Tin nhắn thoại ${name}`} /></div>;
  return <a href={url} className="mt-1 flex max-w-sm items-center gap-2 rounded-lg border bg-card p-2 text-sm hover:bg-muted" download={name}><Paperclip className="size-4 text-primary" /><span className="min-w-0 flex-1 truncate">{name}</span><span className="text-xs text-muted-foreground">{(size / 1024).toFixed(size > 1048576 ? 0 : 1)} KB</span></a>;
}
type Poll = { id: string; question: string; multiple: boolean; closed: boolean; mine_owner: boolean; voters: number; options: { id: string; label: string; votes: number; mine: boolean }[] };
function PollView({ id }: { id: string }) {
  const [p, setP] = useState<Poll | null | undefined>(undefined);
  const load = useCallback(async () => { const r = await api<Poll>("chat_poll_get", { p_poll: id }); setP(r.data ?? null); }, [id]);
  useEffect(() => { void load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  if (p === undefined) return <p className="text-xs text-muted-foreground">Đang tải thăm dò…</p>;
  if (p === null) return <p className="text-xs text-muted-foreground">Không xem được thăm dò</p>;
  const total = p.options.reduce((s, o) => s + o.votes, 0);
  return (
    <div className="mt-1 max-w-sm space-y-1.5 rounded-lg border bg-card p-3" role="group" aria-label={`Thăm dò: ${p.question}`}>
      <p className="text-sm font-semibold">📊 {p.question}</p>
      {p.options.map((o) => (
        <button key={o.id} disabled={p.closed} onClick={async () => { await api("chat_poll_vote", { p_poll: p.id, p_option: o.id }); void load(); }} aria-pressed={o.mine}
          className={cn("relative block w-full overflow-hidden rounded-md border px-2 py-1.5 text-left text-sm", o.mine && "border-primary")}>
          <span className="absolute inset-y-0 left-0 bg-primary-soft" style={{ width: `${total ? (o.votes / total) * 100 : 0}%` }} />
          <span className="relative flex justify-between gap-2"><span>{o.mine ? "✓ " : ""}{o.label}</span><span className="text-xs text-muted-foreground">{o.votes}</span></span>
        </button>))}
      <p className="flex items-center gap-2 text-xs text-muted-foreground">{p.voters} người bình chọn · ẩn danh{p.multiple ? " · chọn nhiều" : ""}{p.closed ? " · đã đóng" : p.mine_owner && <button className="underline" onClick={async () => { await api("chat_poll_close", { p_poll: p.id }); void load(); }}>Đóng thăm dò</button>}</p>
    </div>);
}
const KIND_LABEL: Record<string, string> = { video: "Video", opportunity: "Cơ hội", account: "Khách hàng", quote: "Báo giá", contract: "Hợp đồng", order: "Đơn hàng" };
function RecordView({ kind, id }: { kind: string; id: string }) {
  const [c, setC] = useState<{ title: string; status: string; href: string; approval?: boolean } | null | undefined>(undefined);
  useEffect(() => { void api<NonNullable<typeof c>>("chat_card", { p_kind: kind, p_id: id }).then((r) => setC(r.data ?? null)); }, [kind, id]);
  if (c === undefined) return <p className="text-xs text-muted-foreground">Đang tải…</p>;
  if (c === null) return <p className="mt-1 max-w-sm rounded-lg border border-dashed p-2 text-xs text-muted-foreground">{KIND_LABEL[kind] ?? "Bản ghi"}: bạn không có quyền xem hoặc bản ghi không còn.</p>;
  return (
    <Link href={c.href} className="mt-1 flex max-w-sm items-center gap-2 rounded-lg border bg-card p-2 text-sm hover:bg-muted">
      <Link2 className="size-4 shrink-0 text-primary" /><span className="min-w-0 flex-1"><span className="block text-xs text-muted-foreground">{KIND_LABEL[kind]}</span><span className="block truncate font-medium">{c.title}</span></span>
      <span className={cn("rounded-full px-2 py-0.5 text-xs", c.approval ? "bg-amber-100 text-amber-900" : "bg-muted")}>{c.approval ? "Chờ duyệt" : c.status}</span>
    </Link>);
}

function PollDialog({ conv, close, done }: { conv: string; close: () => void; done: () => void }) {
  const [q, setQ] = useState(""); const [opts, setOpts] = useState(["", ""]); const [multi, setMulti] = useState(false); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); const r = await api("chat_poll_create", { p_conv: conv, p_question: q, p_options: opts, p_multiple: multi, p_client_id: uid() }); setBusy(false); if (r.error) setErr(r.error); else done(); };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Tạo thăm dò" onKeyDown={(e) => e.key === "Escape" && close()}>
      <div className="w-full max-w-md space-y-3 rounded-xl bg-card p-4 text-sm shadow-pop">
        <div className="flex items-center"><h2 className="flex-1 font-semibold">Tạo thăm dò ý kiến</h2><button onClick={close} aria-label="Đóng"><X className="size-4" /></button></div>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Câu hỏi" aria-label="Câu hỏi" maxLength={300} className="h-10 w-full rounded-lg border bg-background px-3" />
        {opts.map((o, i) => <input key={i} value={o} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Lựa chọn ${i + 1}`} aria-label={`Lựa chọn ${i + 1}`} maxLength={120} className="h-9 w-full rounded-lg border bg-background px-3" />)}
        {opts.length < 10 && <Button size="sm" variant="ghost" onClick={() => setOpts([...opts, ""])}><Plus />Thêm lựa chọn</Button>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />Cho phép chọn nhiều</label>
        {err && <p className="text-xs text-destructive" role="alert">{err}</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={close}>Hủy</Button><Button disabled={busy || !q.trim() || opts.filter((o) => o.trim()).length < 2} onClick={go}>Đăng thăm dò</Button></div>
      </div>
    </div>);
}
function ShareDialog({ conv, close, done }: { conv: string; close: () => void; done: () => void }) {
  const [kind, setKind] = useState("video"); const [term, setTerm] = useState(""); const [rows, setRows] = useState<{ id: string; label: string }[]>([]); const [note, setNote] = useState(""); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { const t = setTimeout(async () => { const r = await api<typeof rows>("record_search", { kind, q: term }); setRows(r.data ?? []); }, 250); return () => clearTimeout(t); }, [kind, term]);
  const share = async (id: string) => { const r = await api("chat_share_record", { p_conv: conv, p_kind: kind, p_id: id, p_note: note || null, p_client_id: uid() }); if (r.error) setErr(r.error); else done(); };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Chia sẻ bản ghi" onKeyDown={(e) => e.key === "Escape" && close()}>
      <div className="flex max-h-[85dvh] w-full max-w-md flex-col gap-3 rounded-xl bg-card p-4 text-sm shadow-pop">
        <div className="flex items-center"><h2 className="flex-1 font-semibold">Chia sẻ bản ghi vào cuộc trò chuyện</h2><button onClick={close} aria-label="Đóng"><X className="size-4" /></button></div>
        <div className="flex flex-wrap gap-1">{Object.entries(KIND_LABEL).map(([k, l]) => <button key={k} onClick={() => setKind(k)} className={cn("rounded-full px-3 py-1 text-xs", kind === k ? "bg-primary text-primary-foreground" : "bg-muted")}>{l}</button>)}</div>
        <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Tìm theo mã hoặc tên…" aria-label="Tìm bản ghi" className="h-10 rounded-lg border bg-background px-3" />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú kèm theo (không bắt buộc)" aria-label="Ghi chú" maxLength={500} className="h-9 rounded-lg border bg-background px-3" />
        <ul className="min-h-16 flex-1 overflow-y-auto rounded-lg border">{rows.map((r) => <li key={r.id}><button className="w-full px-3 py-2 text-left hover:bg-muted" onClick={() => share(r.id)}>{r.label}</button></li>)}{rows.length === 0 && <li className="p-3 text-muted-foreground">Không có bản ghi nào bạn được xem.</li>}</ul>
        {err && <p className="text-xs text-destructive" role="alert">{err}</p>}
      </div>
    </div>);
}
