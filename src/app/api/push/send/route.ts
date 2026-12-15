import { NextResponse, type NextRequest } from "next/server";
import { dispatchPush, getPushSettings, pushAvailable, secretMatches } from "@/lib/push";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * CSDL gọi vào đây (pg_net) mỗi khi có thông báo mới, kèm mã bí mật trong header x-push-secret.
 * Cũng dùng được cho lịch chạy định kỳ: POST không có body = gửi mọi thông báo còn chờ.
 */
export async function POST(request: NextRequest) {
  if (!pushAvailable()) return NextResponse.json({ error: "push disabled" }, { status: 503 });
  const cfg = await getPushSettings().catch(() => null);
  if (!cfg || !secretMatches(request.headers.get("x-push-secret"), cfg.secret)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is number => Number.isSafeInteger(x)).slice(0, 500) : undefined;
  const r = await dispatchPush(ids);
  return NextResponse.json(r);
}
