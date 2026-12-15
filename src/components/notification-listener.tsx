"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import { Button } from "@/components/ui/button";

type Notice = { id: number; message: string; link?: string | null };

export function NotificationListener({ initialId }: {
  initialId: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [ready, setReady] = useState(false);
  const [soundError, setSoundError] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const soundEnabled = useRef(false);
  const cursor = useRef(initialId);

  async function enableSound() {
    const player = audio.current;
    if (!player) return;
    player.currentTime = 0;
    try {
      await player.play();
      soundEnabled.current = true;
      setReady(true);
      setSoundError(false);
    } catch {
      soundEnabled.current = false;
      setReady(false);
      setSoundError(true);
    }
  }

  useEffect(() => {
    let pending = false;
    let disposed = false;
    async function check() {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const response = await fetch(`/api/notifications?after=${cursor.current}`, { cache: "no-store" });
        if (!response.ok) return;
        const latest: Notice | null = await response.json();
        if (disposed || !latest) return;
        cursor.current = latest.id;
        router.refresh();
        // Đang mở đúng cuộc trò chuyện của tin này thì tin đã hiện ngay trên màn hình: không báo, không kêu chuông.
        if (latest.link?.startsWith("/tro-chuyen?c=") && `${location.pathname}${location.search}`.includes(latest.link.slice("/tro-chuyen".length))) return;
        setNotice(latest);
        const player = audio.current;
        if (player && soundEnabled.current) {
          player.currentTime = 0;
          void player.play().catch(() => {
            soundEnabled.current = false;
            setReady(false);
            setSoundError(true);
          });
        }
      } catch {
        // Thử lại ở lần kiểm tra tiếp theo nếu kết nối tạm gián đoạn.
      } finally {
        pending = false;
      }
    }
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    document.addEventListener("visibilitychange", check);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);

  return (
    <>
      <audio ref={audio} src="/notification-chime.wav" preload="auto" />
      {pathname === "/thong-bao" && <div className="mx-auto mb-4 max-w-3xl">
        <Button size="sm" variant="outline" onClick={enableSound}>
          <Bell aria-hidden />{ready ? "Thử lại tiếng chuông" : "Bật chuông thông báo"}
        </Button>
        {soundError && <p role="alert" className="mt-2 text-sm text-destructive">Không phát được chuông. Kiểm tra âm thanh của trình duyệt rồi thử lại.</p>}
      </div>}
      {notice && <div className="fixed inset-x-4 bottom-4 z-50 ml-auto max-w-sm rounded-xl border bg-card p-4 shadow-[var(--shadow-pop)]">
        <div role="status" className="pr-8 text-sm font-medium">{notice.message}</div>
        <Button className="absolute right-2 top-2" variant="ghost" size="icon-sm" aria-label="Đóng thông báo" onClick={() => setNotice(null)}><X aria-hidden /></Button>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          <Link href="/thong-bao" className="font-medium text-primary hover:underline" onClick={() => setNotice(null)}>Xem thông báo</Link>
          {!ready && <Button size="sm" variant="outline" onClick={enableSound}>{soundError ? "Thử lại tiếng chuông" : "Bật chuông thông báo"}</Button>}
        </div>
      </div>}
    </>
  );
}
