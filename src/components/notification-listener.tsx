"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import { Button } from "@/components/ui/button";

type Notice = { id: number; message: string };

export function NotificationListener({ initialId }: {
  initialId: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [ready, setReady] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const cursor = useRef(initialId);

  async function enableSound() {
    if (!window.AudioContext) return;
    try {
      audio.current ??= new AudioContext();
      await audio.current.resume();
      setReady(audio.current.state === "running");
    } catch {
      setReady(false);
    }
  }

  useEffect(() => () => { void audio.current?.close(); audio.current = null; }, []);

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
        setNotice(latest);
        router.refresh();
        const context = audio.current;
        if (context?.state === "running") {
          const start = context.currentTime;
          for (const [offset, frequency] of [[0, 880], [0.18, 1175], [0.36, 1568]] as const) {
            const tone = context.createOscillator();
            const volume = context.createGain();
            tone.frequency.value = frequency;
            volume.gain.setValueAtTime(0, start + offset);
            volume.gain.linearRampToValueAtTime(0.3, start + offset + 0.025);
            volume.gain.linearRampToValueAtTime(0, start + offset + 0.16);
            tone.connect(volume).connect(context.destination);
            tone.start(start + offset);
            tone.stop(start + offset + 0.17);
          }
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
      {pathname === "/thong-bao" && <div className="mx-auto mb-4 max-w-3xl">
        <Button size="sm" variant="outline" disabled={ready} onClick={enableSound}>
          <Bell aria-hidden />{ready ? "Đã bật chuông" : "Bật chuông thông báo"}
        </Button>
      </div>}
      {notice && <div className="fixed inset-x-4 bottom-4 z-50 ml-auto max-w-sm rounded-xl border bg-card p-4 shadow-[var(--shadow-pop)]">
        <div role="status" className="pr-8 text-sm font-medium">{notice.message}</div>
        <Button className="absolute right-2 top-2" variant="ghost" size="icon-sm" aria-label="Đóng thông báo" onClick={() => setNotice(null)}><X aria-hidden /></Button>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          <Link href="/thong-bao" className="font-medium text-primary hover:underline" onClick={() => setNotice(null)}>Xem thông báo</Link>
          {!ready && <Button size="sm" variant="outline" onClick={enableSound}>Bật chuông thông báo</Button>}
        </div>
      </div>}
    </>
  );
}
