"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { BellRing, BellOff, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";

type State = "loading" | "unsupported" | "ios-install" | "off" | "on" | "denied";
const HINT_KEY = "push-hint-hidden-until";

function b64ToBytes(s: string) {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

async function sendSubscription(sub: PushSubscription) {
  const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Không lưu được đăng ký.");
}

/**
 * Thông báo đẩy: nhận thông báo kể cả khi đã tắt ứng dụng / trình duyệt.
 * - Đã cho phép trước đó: tự đăng ký lại âm thầm mỗi lần mở ứng dụng.
 * - Chưa hỏi: hiện một lời mời nhỏ (bấm "Bật" mới hỏi quyền — trình duyệt yêu cầu thao tác của người dùng).
 * - Trang Thông báo: bảng điều khiển bật / tắt / gửi thử.
 */
export function PushSetup() {
  const pathname = usePathname();
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [hint, setHint] = useState(false);

  const subscribe = useCallback(async (ask: boolean) => {
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    if (ask) {
      const p = await Notification.requestPermission();
      if (p !== "granted") { setState(p === "denied" ? "denied" : "off"); return false; }
    }
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const r = await fetch("/api/push/subscribe", { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.publicKey) throw new Error(j?.error ?? "Máy chủ chưa sẵn sàng gửi thông báo đẩy.");
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(j.publicKey) });
    }
    await sendSubscription(sub);
    setState("on");
    return true;
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
      return;
    }
    const perm = Notification.permission;
    if (perm === "denied") { setState("denied"); return; }
    if (perm === "granted") {
      subscribe(false).catch(() => setState("off"));
      return;
    }
    setState("off");
    // Không hiện lời mời khi trình duyệt do máy điều khiển (kiểm thử tự động)
    setHint(!navigator.webdriver && Number(localStorage.getItem(HINT_KEY) ?? 0) < Date.now());
  }, [subscribe]);

  async function enable() {
    setBusy(true); setMsg(null);
    try {
      if (await subscribe(true)) { setHint(false); setMsg({ ok: true, text: "Đã bật. Thiết bị này sẽ nhận thông báo kể cả khi đã tắt ứng dụng." }); }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Không bật được thông báo." });
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setState("off");
      setMsg({ ok: true, text: "Đã tắt thông báo đẩy trên thiết bị này." });
    } finally { setBusy(false); }
  }

  async function test() {
    setBusy(true); setMsg(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) throw new Error("Thiết bị chưa đăng ký.");
      const r = await fetch("/api/push/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error ?? "Gửi thử thất bại.");
      setMsg({ ok: true, text: "Đã gửi. Nếu đang ở trong ứng dụng, hãy chuyển sang cửa sổ khác để thấy thông báo hiện ra." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Gửi thử thất bại." });
    } finally { setBusy(false); }
  }

  const later = () => { localStorage.setItem(HINT_KEY, String(Date.now() + 3 * 86_400_000)); setHint(false); };

  // Bảng điều khiển trên trang Thông báo
  if (pathname === "/thong-bao") {
    return (
      <section aria-label="Thông báo đẩy" data-testid="push-panel" className="mx-auto mb-4 flex max-w-3xl flex-col gap-2 rounded-2xl p-4 [background:var(--raised-background)] shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid size-9 place-items-center rounded-full text-primary [background:var(--recessed-background)] shadow-[var(--inset-shadow)]">{state === "on" ? <BellRing className="size-4" /> : <BellOff className="size-4" />}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Thông báo trên thiết bị này {state === "on" ? "· Đang bật" : ""}</p>
            <p className="text-xs text-muted-foreground">
              {state === "on" ? "Bạn sẽ nhận thông báo kể cả khi đã tắt ứng dụng hoặc trình duyệt."
                : state === "denied" ? "Trình duyệt đang chặn thông báo của trang này. Mở biểu tượng ổ khóa cạnh thanh địa chỉ → Thông báo → Cho phép, rồi tải lại trang."
                : state === "ios-install" ? "Trên iPhone/iPad: bấm nút Chia sẻ → “Thêm vào MH chính”, mở ứng dụng từ biểu tượng đó rồi bật thông báo tại đây."
                : state === "unsupported" ? "Trình duyệt này không hỗ trợ thông báo đẩy. Hãy dùng Chrome, Edge, Firefox hoặc Safari mới."
                : "Bật để nhận tin nhắn, việc được giao… ngay cả khi không mở ứng dụng."}
            </p>
          </div>
          {state === "off" ? <Button size="sm" onClick={enable} disabled={busy}><BellRing aria-hidden />Bật thông báo</Button> : null}
          {state === "on" ? <>
            <Button size="sm" variant="outline" onClick={test} disabled={busy}>Gửi thử</Button>
            <Button size="sm" variant="ghost" onClick={disable} disabled={busy}>Tắt</Button>
          </> : null}
        </div>
        {msg ? <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-xs text-success-ink" : "text-xs text-destructive"}>{msg.text}</p> : null}
      </section>
    );
  }

  // Lời mời nhỏ ở các trang khác (chỉ khi chưa từng trả lời)
  if (!hint || state !== "off") return null;
  return (
    <div role="dialog" aria-label="Bật thông báo" data-testid="push-hint" className="fx-pop fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-md items-start gap-3 rounded-2xl p-4 [background:var(--raised-background)] shadow-[var(--overlay-shadow)] sm:bottom-4 sm:left-auto sm:right-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-full text-primary [background:var(--recessed-background)] shadow-[var(--inset-shadow)]"><Smartphone className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Nhận thông báo cả khi tắt ứng dụng?</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Tin nhắn mới, việc được giao, cuộc gọi nhỡ… sẽ hiện trên máy như ứng dụng điện thoại.</p>
        {msg && !msg.ok ? <p role="alert" className="mt-1 text-xs text-destructive">{msg.text}</p> : null}
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={enable} disabled={busy}>Bật thông báo</Button>
          <Button size="sm" variant="ghost" onClick={later}>Để sau</Button>
        </div>
      </div>
      <button type="button" aria-label="Đóng" onClick={later} className="rounded-full p-1 text-muted-foreground hover:bg-hover"><X className="size-4" /></button>
    </div>
  );
}
