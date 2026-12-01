import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Xuất cuộc trò chuyện (phần mình được xem) ra JSON, nếu tổ chức cho phép. */
export async function GET(req: Request) {
  const c = new URL(req.url).searchParams.get("c") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(c)) return new Response("Không hợp lệ", { status: 400 });
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("chat_export", { p_conv: c });
  if (error || !data) return new Response(error?.message ?? "Không xuất được", { status: error?.code === "42501" ? 403 : 404 });
  return new Response(JSON.stringify(data, null, 2), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="tro-chuyen-${c.slice(0, 8)}.json"`, "cache-control": "private, no-store" } });
}
