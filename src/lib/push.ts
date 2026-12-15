import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import webpush from "web-push";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { getServiceRoleKey } from "@/lib/env";

/**
 * Thông báo đẩy (Web Push). Khóa VAPID và mã bí mật được máy chủ tự sinh lần đầu rồi lưu trong CSDL
 * (app.push_settings), nên không cần cấu hình thêm biến môi trường. Có thể ghi đè bằng
 * VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / PUSH_SECRET / APP_URL nếu muốn.
 */
export type PushSettings = { appUrl: string | null; secret: string; publicKey: string; privateKey: string };

let cached: PushSettings | null = null;

export function pushAvailable() {
  return !!getServiceRoleKey();
}

/** Đọc (và nếu cần thì tạo) cấu hình. `origin` = địa chỉ ứng dụng thấy từ yêu cầu của người dùng. */
export async function getPushSettings(origin?: string): Promise<PushSettings> {
  const envUrl = process.env.APP_URL?.trim() || null;
  const wantUrl = envUrl ?? origin ?? null;
  if (cached && (!wantUrl || cached.appUrl === wantUrl)) return cached;

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("push_admin_settings");
  if (error) throw new Error(error.message);
  const s = (data ?? {}) as { app_url?: string; secret?: string; vapid_public?: string; vapid_private?: string };

  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  const envSecret = process.env.PUSH_SECRET?.trim();
  const missingKeys = !(s.vapid_public && s.vapid_private) && !(envPub && envPriv);
  const needUrl = !!wantUrl && s.app_url !== wantUrl;
  if (missingKeys || !s.secret || needUrl) {
    const keys = missingKeys ? webpush.generateVAPIDKeys() : null;
    const { error: e2 } = await admin.rpc("push_admin_configure", {
      p_app_url: wantUrl,
      p_secret: s.secret ? null : envSecret ?? randomBytes(32).toString("base64url"),
      p_vapid_public: keys?.publicKey ?? null,
      p_vapid_private: keys?.privateKey ?? null,
    });
    if (e2) throw new Error(e2.message);
    const { data: again } = await admin.rpc("push_admin_settings");
    Object.assign(s, again ?? {});
  }
  cached = {
    appUrl: s.app_url ?? null,
    secret: envSecret ?? s.secret!,
    publicKey: envPub ?? s.vapid_public!,
    privateKey: envPriv ?? s.vapid_private!,
  };
  return cached;
}

export function secretMatches(given: string | null, expected: string) {
  if (!given) return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Pending = { id: number; message: string; link: string | null; kind: string; endpoint: string; p256dh: string; auth: string };

/** Gửi các thông báo đang chờ (hoặc chỉ các id cho trước). Mỗi thông báo chỉ được một lời gọi nhận gửi. */
export async function dispatchPush(ids?: number[]): Promise<{ sent: number; failed: number }> {
  const cfg = await getPushSettings();
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("push_admin_claim", { p_ids: ids && ids.length ? ids : null });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Pending[];
  if (rows.length === 0) return { sent: 0, failed: 0 };

  const subject = cfg.appUrl?.startsWith("https://") ? cfg.appUrl : "mailto:admin@hanapower.local";
  const ok = new Set<string>(), gone = new Set<string>(), delivered = new Set<number>(), retry = new Set<number>();
  let lastErr: string | null = null;
  await Promise.all(rows.map(async (r) => {
    const payload = JSON.stringify({ title: "HANA Studio", body: r.message.slice(0, 300), link: r.link || "/thong-bao", tag: r.link || `n-${r.id}`, kind: r.kind, id: r.id });
    try {
      await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload, {
        vapidDetails: { subject, publicKey: cfg.publicKey, privateKey: cfg.privateKey }, TTL: 60 * 60, urgency: "high",
      });
      ok.add(r.endpoint);
      delivered.add(r.id);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) gone.add(r.endpoint); // thiết bị đã hủy đăng ký
      else retry.add(r.id);
      const host = (() => { try { return new URL(r.endpoint).host; } catch { return "?"; } })();
      lastErr = `${host}: ${code ?? ""} ${(e as { body?: string; message?: string }).body || (e as Error).message || ""}`.trim();
    }
  }));
  // Chỉ thử lại thông báo chưa tới được thiết bị nào của người nhận
  const again = [...retry].filter((id) => !delivered.has(id));
  await admin.rpc("push_admin_finish", { p_retry: again, p_ok: [...ok], p_gone: [...gone] });
  await admin.rpc("push_admin_report", { p_sent: ok.size, p_error: lastErr }).then(() => undefined, () => undefined);
  return { sent: ok.size, failed: again.length };
}

/**
 * Gọi sau một thao tác có thể tạo thông báo (gửi tin, giao việc…): gửi thông báo đẩy ngay sau khi trả lời
 * người dùng, không phụ thuộc CSDL gọi lại máy chủ.
 */
export function kickPush() {
  if (!pushAvailable()) return;
  try { after(() => dispatchPush().catch(() => undefined)); } catch { /* ngoài phạm vi yêu cầu: bỏ qua */ }
}

/** Địa chỉ ứng dụng nhìn từ một yêu cầu (sau proxy của Vercel / gateway). */
export function originOf(req: Request) {
  const h = req.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") || host?.startsWith("127.") ? "http" : "https");
  return host ? `${proto.split(",")[0]}://${host.split(",")[0]}` : undefined;
}
