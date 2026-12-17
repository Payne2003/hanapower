import { after, NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchPush, getPushSettings, originOf, pushAvailable } from "@/lib/push";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const noStore = { "Cache-Control": "private, no-store" };

/** Tự chẩn đoán thông báo đẩy: máy chủ, CSDL, thiết bị này, lần gửi gần nhất. */
export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const serviceKey = pushAvailable();
  if (serviceKey) await getPushSettings(originOf(request)).catch(() => undefined);
  const endpoint = request.nextUrl.searchParams.get("endpoint");
  const { data, error } = await supabase.rpc("push_status", { p_endpoint: endpoint });
  return NextResponse.json({ serviceKey, dbReady: !error, ...(data ?? {}) }, { headers: noStore });
}

const lastSelfTest = new Map<string, number>();

/** Gửi thử đường thật: sau 15 giây tạo một thông báo cho chính mình rồi gửi — đóng tab để kiểm tra. */
export async function POST() {
  const supabase = await createSupabaseServerClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!pushAvailable()) return NextResponse.json({ error: "Máy chủ thiếu SUPABASE_SERVICE_ROLE_KEY." }, { status: 503 });
  const now = Date.now();
  if (now - (lastSelfTest.get(u.user.id) ?? 0) < 15_000) return NextResponse.json({ error: "Vui lòng đợi 15 giây trước khi gửi thử lại." }, { status: 429 });
  if (lastSelfTest.size > 500) {
    for (const [k, ts] of lastSelfTest) if (now - ts > 60_000) lastSelfTest.delete(k);
  }
  lastSelfTest.set(u.user.id, now);
  const userId = u.user.id;
  after(async () => {
    await new Promise((r) => setTimeout(r, 15_000));
    const admin = createSupabaseAdminClient();
    const { data: id } = await admin.rpc("push_admin_self_test", { p_user: userId });
    if (id) await dispatchPush([Number(id)]).catch(() => undefined);
  });
  return NextResponse.json({ ok: true });
}
