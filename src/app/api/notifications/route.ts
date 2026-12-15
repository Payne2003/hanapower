import { after as afterResponse, NextResponse, type NextRequest } from "next/server";
import { dispatchPush, pushAvailable } from "@/lib/push";

// Dự phòng khi CSDL không gọi được máy chủ (không có pg_net): mỗi lần có người đang mở ứng dụng hỏi thông báo,
// máy chủ gửi luôn những thông báo đẩy còn chờ (tối đa mỗi 20 giây một lần).
let lastSweep = 0;
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const after = Number(request.nextUrl.searchParams.get("after") ?? "0");
  if (!Number.isSafeInteger(after) || after < 0) {
    return NextResponse.json({ error: "Mốc thông báo không hợp lệ." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  // RLS giới hạn kết quả theo phiên đăng nhập và đơn vị của người dùng.
  const { data, error } = await supabase.from("notifications").select("id,message,link")
    .gt("id", after).is("read_at", null).order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) return NextResponse.json({ error: "Không tải được thông báo." }, { status: 503 });
  if (pushAvailable() && Date.now() - lastSweep > 20_000) {
    lastSweep = Date.now();
    afterResponse(() => dispatchPush().catch(() => undefined));
  }
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
