import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Cổng gọi RPC Trò chuyện cho giao diện (JSON). Chỉ các RPC trong danh sách; quyền được CSDL kiểm tra theo người dùng đăng nhập. */
const ALLOWED = new Set([
  "chat_open_direct", "chat_create", "chat_ensure_link_channel", "chat_list", "chat_unread_total", "chat_browse", "chat_join", "chat_leave", "chat_messages", "chat_send", "chat_edit", "chat_delete",
  "chat_react", "chat_mark_read", "chat_mark_unread", "chat_pin", "chat_pins", "chat_bookmark", "chat_bookmarks", "chat_set_pref", "chat_members", "chat_directory", "chat_member_add",
  "chat_member_remove", "chat_set_role", "chat_update", "chat_search", "chat_task_from_message",
]);

export async function POST(req: Request) {
  let body: { fn?: string; args?: Record<string, unknown> };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Yêu cầu không hợp lệ" }, { status: 400 }); }
  const supabase = await createSupabaseServerClient();
  if (body.fn === "task_card") { // thẻ công việc: đọc trực tiếp từ module Công việc theo quyền người xem (không sao chép dữ liệu)
    const id = String(body.args?.id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Mã công việc không hợp lệ" }, { status: 400 });
    const { data } = await supabase.from("tasks").select("id, title, status, priority, scheduled_at").eq("id", id).is("deleted_at", null).maybeSingle();
    return NextResponse.json({ data: data ?? null });
  }
  if (!body.fn || !ALLOWED.has(body.fn)) return NextResponse.json({ error: "RPC không được hỗ trợ" }, { status: 400 });
  const { data, error } = await supabase.rpc(body.fn, body.args ?? {});
  if (error) return NextResponse.json({ error: error.message, code: error.code }, { status: error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 400 });
  return NextResponse.json({ data });
}
