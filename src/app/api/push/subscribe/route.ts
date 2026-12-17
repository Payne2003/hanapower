import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPushSettings, originOf, pushAvailable } from "@/lib/push";
import { isSafePushEndpoint } from "@/lib/push-url";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };

async function signedIn() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? supabase : null;
}

/** Khóa công khai VAPID để trình duyệt đăng ký nhận thông báo. */
export async function GET(request: NextRequest) {
  if (!(await signedIn())) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!pushAvailable()) return NextResponse.json({ error: "Máy chủ chưa cấu hình SUPABASE_SERVICE_ROLE_KEY nên chưa gửi được thông báo đẩy." }, { status: 503 });
  try {
    const cfg = await getPushSettings(originOf(request));
    return NextResponse.json({ publicKey: cfg.publicKey }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "Cơ sở dữ liệu chưa được cập nhật cho thông báo đẩy." }, { status: 503 });
  }
}

const Sub = z.object({
  endpoint: z.string().url().max(1000).refine(isSafePushEndpoint, "Endpoint không hợp lệ."),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(4).max(100) }),
});

export async function POST(request: NextRequest) {
  const supabase = await signedIn();
  if (!supabase) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const parsed = Sub.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Đăng ký không hợp lệ." }, { status: 400 });
  const { error } = await supabase.rpc("push_subscribe", {
    p_endpoint: parsed.data.endpoint, p_p256dh: parsed.data.keys.p256dh, p_auth: parsed.data.keys.auth,
    p_user_agent: request.headers.get("user-agent")?.slice(0, 400) ?? null,
  });
  if (error) return NextResponse.json({ error: "Không lưu được đăng ký." }, { status: 500 });
  return NextResponse.json({ ok: true }, { headers: noStore });
}

export async function DELETE(request: NextRequest) {
  const supabase = await signedIn();
  if (!supabase) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string") return NextResponse.json({ error: "Thiếu endpoint." }, { status: 400 });
  await supabase.rpc("push_unsubscribe", { p_endpoint: body.endpoint });
  return NextResponse.json({ ok: true }, { headers: noStore });
}
