"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import type { PublicEnv } from "@/lib/env";
import { cn } from "@/lib/utils";

/**
 * Gọi thoại / video 1-1 trong Trò chuyện.
 * Âm thanh, hình ảnh đi thẳng giữa hai trình duyệt (WebRTC). CSDL chỉ chuyển tín hiệu bắt tay và giữ trạng thái cuộc gọi;
 * Realtime chỉ là gợi ý "có thay đổi", lúc nào cũng có thăm dò dự phòng.
 */

type Incoming = { id: string; conversation_id: string; video: boolean; caller_id: string; caller_name: string };
type Poll = { incoming: Incoming[]; call: { id: string; status: string; video: boolean } | null; signals: { id: number; kind: "offer" | "answer" | "ice"; payload: Record<string, unknown> }[] };
type Phase = "outgoing" | "incoming" | "connecting" | "active" | "ended";
type Call = { id: string; conv: string; name: string; video: boolean; role: "caller" | "callee"; phase: Phase; note?: string; startedAt?: number; reconnecting?: boolean };
type Ice = { urls: string | string[]; username?: string; credential?: string };

async function api<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<{ data?: T; error?: string }> {
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fn, args }), cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { data: j.data as T } : { error: (j.error as string) ?? "Có lỗi xảy ra" };
  } catch { return { error: "Mất kết nối mạng" }; }
}

const CallCtx = createContext<{ startCall: (conv: string, name: string, video: boolean) => void; inCall: boolean } | null>(null);
/** Dùng trong Trò chuyện để bắt đầu cuộc gọi. Trả về null nếu không nằm trong CallProvider. */
export const useCall = () => useContext(CallCtx);

/** Tiếng chuông bằng WebAudio (không cần tệp âm thanh). "in": chuông đến, "out": tút chờ người nghe. */
function startTone(kind: "in" | "out") {
  let ctx: AudioContext | null = null;
  try { ctx = new AudioContext(); } catch { return () => {}; }
  const beep = (freq: number, at: number, dur: number) => {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(ctx.destination);
    const t = ctx.currentTime + at;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(kind === "in" ? 0.18 : 0.08, t + 0.02); g.gain.setValueAtTime(kind === "in" ? 0.18 : 0.08, t + dur - 0.03); g.gain.linearRampToValueAtTime(0, t + dur);
    o.start(t); o.stop(t + dur);
  };
  const ring = () => {
    if (kind === "in") { beep(784, 0, 0.18); beep(988, 0.22, 0.18); beep(784, 0.6, 0.18); beep(988, 0.82, 0.18); }
    else { beep(440, 0, 1); }
    if (kind === "in" && "vibrate" in navigator) navigator.vibrate?.([300, 150, 300]);
  };
  void ctx.resume().catch(() => {});
  ring();
  const t = window.setInterval(ring, kind === "in" ? 2500 : 3500);
  return () => { window.clearInterval(t); void ctx?.close().catch(() => {}); if ("vibrate" in navigator) navigator.vibrate?.(0); };
}

const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(-2).map((x) => x[0]).join("").toUpperCase();

export function CallProvider({ children, rtEnv, iceServers }: { children: React.ReactNode; rtEnv: PublicEnv; iceServers: Ice[] }) {
  const [call, setCallState] = useState<Call | null>(null);
  const callRef = useRef<Call | null>(null);
  const setCall = useCallback((c: Call | null) => { callRef.current = c; setCallState(c); }, []);
  const patch = useCallback((p: Partial<Call>) => { if (callRef.current) setCall({ ...callRef.current, ...p }); }, [setCall]);

  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [localView, setLocalView] = useState<MediaStream | null>(null);
  const cursor = useRef(0);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const outIce = useRef<RTCIceCandidateInit[]>([]);
  const outIceTimer = useRef<number | null>(null);
  const tone = useRef<(() => void) | null>(null);
  const kick = useRef<() => void>(() => {});
  const rtLive = useRef(false);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const ignored = useRef(new Set<string>());

  const stopTone = () => { tone.current?.(); tone.current = null; };

  /** Dọn sạch kết nối; hiện dòng kết thúc vài giây rồi đóng khung. */
  const cleanup = useCallback((note?: string) => {
    stopTone();
    if (outIceTimer.current) { window.clearTimeout(outIceTimer.current); outIceTimer.current = null; }
    outIce.current = []; pendingIce.current = []; cursor.current = 0;
    pc.current?.getSenders().forEach((s) => s.track?.stop());
    pc.current?.close(); pc.current = null;
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null;
    setRemote(null); setLocalView(null); setMuted(false); setCamOff(false);
    const c = callRef.current;
    if (!c) return;
    if (c.role === "callee" && c.phase === "incoming") ignored.current.add(c.id);
    setCall({ ...c, phase: "ended", note: note ?? "Cuộc gọi đã kết thúc" });
    const id = c.id;
    window.setTimeout(() => { if (callRef.current?.id === id && callRef.current.phase === "ended") setCall(null); }, 2500);
  }, [setCall]);

  const sendIceSoon = useCallback((cand: RTCIceCandidateInit) => {
    outIce.current.push(cand);
    if (outIceTimer.current) return;
    outIceTimer.current = window.setTimeout(() => {
      outIceTimer.current = null;
      const c = callRef.current; const batch = outIce.current.splice(0);
      if (c && batch.length) void api("chat_call_signal", { p_call: c.id, p_kind: "ice", p_payload: { candidates: batch } });
    }, 250);
  }, []);

  const makePeer = useCallback((stream: MediaStream) => {
    const p = new RTCPeerConnection({ iceServers });
    stream.getTracks().forEach((t) => p.addTrack(t, stream));
    p.onicecandidate = (e) => { if (e.candidate) sendIceSoon(e.candidate.toJSON()); };
    p.ontrack = (e) => { setRemote(e.streams[0] ?? new MediaStream([e.track])); };
    p.onconnectionstatechange = () => {
      const st = p.connectionState;
      if (st === "connected") { stopTone(); const c = callRef.current; if (c && c.phase !== "active") patch({ phase: "active", startedAt: c.startedAt ?? Date.now(), reconnecting: false }); else patch({ reconnecting: false }); }
      else if (st === "disconnected") patch({ reconnecting: true });
      else if (st === "failed") {
        const c = callRef.current;
        if (c) void api("chat_call_end", { p_call: c.id });
        cleanup("Không kết nối được. Mạng có thể đang chặn cuộc gọi trực tiếp.");
      }
    };
    pc.current = p;
    return p;
  }, [iceServers, sendIceSoon, patch, cleanup]);

  const getMedia = async (video: boolean) => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Trình duyệt không hỗ trợ gọi (cần HTTPS).");
    try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false }); }
    catch (e) {
      if (video) { try { return await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { /* báo lỗi bên dưới */ } }
      const name = (e as DOMException)?.name;
      throw new Error(name === "NotAllowedError" ? "Bạn chưa cho phép dùng micro/camera. Bấm biểu tượng ổ khoá trên thanh địa chỉ để cấp quyền." : name === "NotFoundError" ? "Không tìm thấy micro trên máy." : "Không mở được micro/camera.");
    }
  };

  const handleSignals = useCallback(async (signals: Poll["signals"]) => {
    const p = pc.current; if (!p) return;
    for (const s of signals) {
      cursor.current = Math.max(cursor.current, s.id);
      try {
        if (s.kind === "offer" && callRef.current?.role === "callee") {
          await p.setRemoteDescription(s.payload as unknown as RTCSessionDescriptionInit);
          const ans = await p.createAnswer(); await p.setLocalDescription(ans);
          await api("chat_call_signal", { p_call: callRef.current.id, p_kind: "answer", p_payload: { type: ans.type, sdp: ans.sdp } });
        } else if (s.kind === "answer" && callRef.current?.role === "caller" && !p.currentRemoteDescription) {
          await p.setRemoteDescription(s.payload as unknown as RTCSessionDescriptionInit);
        } else if (s.kind === "ice") {
          for (const c of (s.payload.candidates as RTCIceCandidateInit[] | undefined) ?? []) pendingIce.current.push(c);
        }
        if (p.remoteDescription) { for (const c of pendingIce.current.splice(0)) await p.addIceCandidate(c).catch(() => {}); }
      } catch { /* tín hiệu hỏng: bỏ qua, kết nối sẽ báo thất bại nếu không thành */ }
    }
  }, []);

  // Vòng thăm dò: cuộc gọi đến + trạng thái + tín hiệu của cuộc gọi đang diễn ra.
  useEffect(() => {
    let stop = false; let t = 0; let busy = false;
    const tick = async () => {
      if (stop || busy) return; busy = true;
      try {
        const c = callRef.current;
        const watching = c && c.phase !== "ended" && c.phase !== "incoming" ? c.id : null;
        const r = await api<Poll>("chat_call_poll", { p_call: watching, p_after: cursor.current });
        const d = r.data; const cur = callRef.current;
        if (d && !stop) {
          if (watching && cur?.id === watching && d.call) {
            if (["ended", "declined", "missed", "cancelled"].includes(d.call.status)) {
              cleanup(d.call.status === "declined" ? "Người nhận đã từ chối" : d.call.status === "missed" ? "Không có người nghe máy" : "Cuộc gọi đã kết thúc");
            } else {
              if (d.call.status === "active" && cur.phase === "outgoing") { stopTone(); patch({ phase: "connecting" }); }
              if (d.signals.length) await handleSignals(d.signals);
            }
          }
          const ring = d.incoming.find((x) => !ignored.current.has(x.id));
          const now2 = callRef.current;
          if (!now2 && ring) {
            setCall({ id: ring.id, conv: ring.conversation_id, name: ring.caller_name, video: ring.video, role: "callee", phase: "incoming" });
            tone.current = startTone("in");
          } else if (now2?.phase === "incoming" && !d.incoming.some((x) => x.id === now2.id)) {
            cleanup("Cuộc gọi nhỡ");
          }
        }
      } finally { busy = false; }
      if (stop) return;
      const c = callRef.current;
      const wait = !c ? (rtLive.current ? 12000 : 4000) : c.phase === "outgoing" || c.phase === "connecting" ? 800 : c.phase === "incoming" ? 2000 : 3000;
      t = window.setTimeout(() => void tick(), wait);
    };
    kick.current = () => { window.clearTimeout(t); void tick(); };
    t = window.setTimeout(() => void tick(), 1500);
    return () => { stop = true; window.clearTimeout(t); };
  }, [cleanup, handleSignals, patch, setCall]);

  // Realtime chỉ báo "có thay đổi" (theo RLS: chỉ cuộc gọi / tín hiệu của mình) để kéo ngay.
  useEffect(() => {
    let sb: ReturnType<typeof getSupabaseBrowserClient> | null = null; let ch: ReturnType<ReturnType<typeof getSupabaseBrowserClient>["channel"]> | null = null;
    try {
      sb = getSupabaseBrowserClient(rtEnv);
      ch = sb.channel("call-hint")
        .on("postgres_changes", { event: "*", schema: "public", table: "chat_calls" }, () => kick.current())
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_call_signals" }, () => kick.current())
        .subscribe((st) => { rtLive.current = st === "SUBSCRIBED"; });
    } catch { rtLive.current = false; }
    return () => { if (sb && ch) void sb.removeChannel(ch); rtLive.current = false; };
  }, [rtEnv]);

  // Đóng tab khi đang gọi: báo kết thúc để bên kia không chờ.
  useEffect(() => {
    const bye = () => {
      const c = callRef.current; if (!c || c.phase === "ended") return;
      try { void fetch("/api/chat", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ fn: "chat_call_end", args: { p_call: c.id } }) }); } catch { /* bỏ qua */ }
    };
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, []);

  useEffect(() => { if (call?.phase !== "active") return; const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, [call?.phase]);

  const startCall = useCallback(async (conv: string, name: string, video: boolean) => {
    if (callRef.current && callRef.current.phase !== "ended") return;
    setCall({ id: "", conv, name, video, role: "caller", phase: "outgoing", note: "Đang mở micro…" });
    let stream: MediaStream;
    try { stream = await getMedia(video); } catch (e) { setCall({ id: "", conv, name, video, role: "caller", phase: "ended", note: (e as Error).message }); window.setTimeout(() => { if (callRef.current?.phase === "ended" && !callRef.current.id) setCall(null); }, 5000); return; }
    const r = await api<{ id: string }>("chat_call_start", { p_conv: conv, p_video: video });
    if (!r.data) { stream.getTracks().forEach((t) => t.stop()); setCall({ id: "", conv, name, video, role: "caller", phase: "ended", note: r.error ?? "Không gọi được" }); window.setTimeout(() => { if (callRef.current?.phase === "ended" && !callRef.current.id) setCall(null); }, 4000); return; }
    local.current = stream; setLocalView(stream); cursor.current = 0;
    const hasVideo = stream.getVideoTracks().length > 0;
    setCall({ id: r.data.id, conv, name, video: hasVideo, role: "caller", phase: "outgoing" });
    tone.current = startTone("out");
    const p = makePeer(stream);
    const offer = await p.createOffer(); await p.setLocalDescription(offer);
    await api("chat_call_signal", { p_call: r.data.id, p_kind: "offer", p_payload: { type: offer.type, sdp: offer.sdp } });
    kick.current();
  }, [makePeer, setCall]);

  const accept = async () => {
    const c = callRef.current; if (!c || c.phase !== "incoming") return;
    stopTone(); patch({ phase: "connecting", note: undefined });
    let stream: MediaStream;
    try { stream = await getMedia(c.video); } catch (e) { void api("chat_call_end", { p_call: c.id }); cleanup((e as Error).message); return; }
    const r = await api("chat_call_answer", { p_call: c.id });
    if (r.error) { stream.getTracks().forEach((t) => t.stop()); cleanup(r.error); return; }
    local.current = stream; setLocalView(stream); cursor.current = 0;
    makePeer(stream);
    kick.current();
  };
  const hangup = () => {
    const c = callRef.current; if (!c) return;
    if (c.id && c.phase !== "ended") void api("chat_call_end", { p_call: c.id });
    if (c.phase === "ended") { setCall(null); return; }
    cleanup(c.phase === "incoming" ? "Đã từ chối cuộc gọi" : c.phase === "outgoing" ? "Đã huỷ cuộc gọi" : "Cuộc gọi đã kết thúc");
  };
  const toggleMic = () => { const tr = local.current?.getAudioTracks() ?? []; const next = !muted; tr.forEach((t) => (t.enabled = !next)); setMuted(next); };
  const toggleCam = () => { const tr = local.current?.getVideoTracks() ?? []; const next = !camOff; tr.forEach((t) => (t.enabled = !next)); setCamOff(next); };

  const showVideo = !!call?.video && (call.phase === "active" || call.phase === "connecting" || call.phase === "outgoing");
  const status = !call ? "" : call.phase === "incoming" ? (call.video ? "Cuộc gọi video đến…" : "Cuộc gọi thoại đến…")
    : call.phase === "outgoing" ? (call.note ?? "Đang gọi…") : call.phase === "connecting" ? "Đang kết nối…"
    : call.phase === "active" ? (call.reconnecting ? "Đang kết nối lại…" : mmss(now - (call.startedAt ?? now))) : (call.note ?? "Cuộc gọi đã kết thúc");

  return (
    <CallCtx.Provider value={{ startCall: (a, b, c) => void startCall(a, b, c), inCall: !!call && call.phase !== "ended" }}>
      {children}
      {call ? (
        <div role="dialog" aria-label={`Cuộc gọi với ${call.name}`} data-testid="call-panel"
          className={cn("fx-pop fixed bottom-4 right-4 z-[60] overflow-hidden rounded-[1.6rem] text-foreground [background:var(--raised-background)] shadow-[var(--overlay-shadow)]",
            showVideo ? "w-[min(40rem,calc(100vw-2rem))]" : "w-[min(22rem,calc(100vw-2rem))]")}>
          {showVideo ? (
            <div className="relative aspect-video bg-black">
              <MediaView stream={remote} className="size-full object-cover" />
              {!remote ? <div className="absolute inset-0 grid place-items-center text-white/80"><Avatar name={call.name} big /></div> : null}
              <MediaView stream={localView} muted mirror className={cn("absolute bottom-3 right-3 aspect-video w-[28%] rounded-xl border border-white/30 object-cover shadow-lg", camOff && "opacity-30")} />
            </div>
          ) : remote ? <MediaView stream={remote} audioOnly /> : null}
          <div className="flex items-center gap-3 p-4">
            {!showVideo ? <Avatar name={call.name} /> : null}
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{call.name}</p>
              <p className={cn("truncate text-sm text-muted-foreground", call.phase === "active" && !call.reconnecting && "tabular-nums")} role="status">{status}</p>
            </div>
            {call.phase === "incoming" ? (
              <>
                <RoundBtn label="Từ chối" tone="danger" onClick={hangup}><PhoneOff /></RoundBtn>
                <RoundBtn label="Nghe máy" tone="ok" onClick={() => void accept()}>{call.video ? <Video /> : <Phone />}</RoundBtn>
              </>
            ) : call.phase === "ended" ? (
              <RoundBtn label="Đóng" onClick={hangup}><PhoneOff /></RoundBtn>
            ) : (
              <>
                <RoundBtn label={muted ? "Bật micro" : "Tắt micro"} active={muted} onClick={toggleMic}>{muted ? <MicOff /> : <Mic />}</RoundBtn>
                {call.video ? <RoundBtn label={camOff ? "Bật camera" : "Tắt camera"} active={camOff} onClick={toggleCam}>{camOff ? <VideoOff /> : <Video />}</RoundBtn> : null}
                <RoundBtn label="Kết thúc cuộc gọi" tone="danger" onClick={hangup}><PhoneOff /></RoundBtn>
              </>
            )}
          </div>
        </div>
      ) : null}
    </CallCtx.Provider>
  );
}

function MediaView({ stream, muted, mirror, audioOnly, className }: { stream: MediaStream | null; muted?: boolean; mirror?: boolean; audioOnly?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) { ref.current.srcObject = stream; if (stream) void ref.current.play().catch(() => {}); } }, [stream]);
  if (audioOnly) return <audio ref={ref} autoPlay />;
  if (!stream) return null;
  return <video ref={ref} autoPlay playsInline muted={muted} className={cn(className, mirror && "-scale-x-100")} />;
}

function Avatar({ name, big }: { name: string; big?: boolean }) {
  return <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full font-semibold text-primary-foreground [background:var(--action-face)]", big ? "size-24 text-3xl" : "size-12 text-base")}>{initials(name) || "?"}</span>;
}

function RoundBtn({ children, label, onClick, tone, active }: { children: React.ReactNode; label: string; onClick: () => void; tone?: "ok" | "danger"; active?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={cn("grid size-11 shrink-0 place-items-center rounded-full shadow-[var(--button-shadow)] transition-transform active:scale-95 [&_svg]:size-5",
        tone === "ok" ? "bg-emerald-600 text-white hover:bg-emerald-700" : tone === "danger" ? "bg-red-600 text-white hover:bg-red-700"
          : active ? "[background:var(--recessed-background)] shadow-[var(--inset-shadow)]" : "[background:var(--raised-background)] hover:bg-hover")}>
      {children}
    </button>
  );
}
