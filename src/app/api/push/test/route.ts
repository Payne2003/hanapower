import { NextResponse, type NextRequest } from "next/server";
import webpush from "web-push";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPushSettings, originOf, pushAvailable } from "@/lib/push";
import { isSafePushEndpoint } from "@/lib/push-url";

export const dynamic = "force-dynamic";

const Sub = z.object({
  endpoint: z.string().url().max(1000).refine(isSafePushEndpoint, "Endpoint không hợp lệ."),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(4).max(100) }),
});
const last = new Map<string, number>();

/** Gửi một thông báo thử tới chính thiết bị đang dùng (đi đường thật qua dịch vụ đẩy của trình duyệt). */
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!pushAvailable()) return NextResponse.json({ error: "Máy chủ chưa cấu hình SUPABASE_SERVICE_ROLE_KEY." }, { status: 503 });
  const now = Date.now();
  if (now - (last.get(data.user.id) ?? 0) < 5000) return NextResponse.json({ error: "Thử lại sau vài giây." }, { status: 429 });
  if (last.size > 500) {
    for (const [k, ts] of last) if (now - ts > 60_000) last.delete(k);
  }
  last.set(data.user.id, now);
  const sub = Sub.safeParse(await request.json().catch(() => null));
  if (!sub.success) return NextResponse.json({ error: "Đăng ký không hợp lệ." }, { status: 400 });
  const cfg = await getPushSettings(originOf(request));
  try {
    await webpush.sendNotification(sub.data, JSON.stringify({ title: "HANA Studio", body: "Thông báo thử: thiết bị này đã nhận được thông báo đẩy ✅", link: "/thong-bao", tag: "push-test" }), {
      vapidDetails: { subject: cfg.appUrl?.startsWith("https://") ? cfg.appUrl : "mailto:admin@hanapower.local", publicKey: cfg.publicKey, privateKey: cfg.privateKey }, TTL: 120,
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: `Dịch vụ đẩy từ chối (${(e as { statusCode?: number }).statusCode ?? "lỗi mạng"}).` }, { status: 502 });
  }
}
