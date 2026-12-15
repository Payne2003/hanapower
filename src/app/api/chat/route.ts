import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { kickPush } from "@/lib/push";

// Các thao tác có thể tạo thông báo cho người khác → gửi thông báo đẩy ngay
const NOTIFYING = new Set(["chat_send", "chat_add_file", "chat_poll_create", "chat_share_record", "chat_card", "chat_member_add", "chat_create", "chat_task_from_message", "chat_call_start", "chat_call_end", "chat_call_poll"]);

export const dynamic = "force-dynamic";

/** Cổng gọi RPC Trò chuyện cho giao diện (JSON). Chỉ các RPC trong danh sách; quyền được CSDL kiểm tra theo người dùng đăng nhập. */
const ALLOWED = new Set([
  "chat_open_direct", "chat_create", "chat_ensure_link_channel", "chat_list", "chat_unread_total", "chat_browse", "chat_join", "chat_leave", "chat_messages", "chat_send", "chat_edit", "chat_delete",
  "chat_react", "chat_mark_read", "chat_mark_unread", "chat_pin", "chat_pins", "chat_bookmark", "chat_bookmarks", "chat_set_pref", "chat_members", "chat_directory", "chat_member_add",
  "chat_member_remove", "chat_set_role", "chat_update", "chat_search", "chat_task_from_message",
  "chat_add_file", "chat_poll_create", "chat_poll_get", "chat_poll_vote", "chat_poll_close", "chat_card", "chat_share_record", "chat_heartbeat", "chat_set_privacy", "chat_status",
  "chat_call_start", "chat_call_answer", "chat_call_end", "chat_call_signal", "chat_call_poll",
  "chat_admin_overview", "chat_admin_channels", "chat_admin_archive", "chat_admin_settings", "chat_admin_save_settings", "chat_admin_purge", "chat_admin_audit",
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
  if (body.fn === "record_search") { // chọn bản ghi để chia sẻ: tìm theo mã/tên, RLS của người dùng quyết định ai thấy gì
    const kind = String(body.args?.kind ?? ""); const term = String(body.args?.q ?? "").trim().replace(/[%,()]/g, " ").slice(0, 60);
    const map: Record<string, { table: string; cols: string; label: string[] }> = {
      video: { table: "videos", cols: "id, code, title", label: ["code", "title"] }, opportunity: { table: "opportunities", cols: "id, code, name", label: ["code", "name"] },
      account: { table: "accounts", cols: "id, code, name", label: ["code", "name"] }, quote: { table: "quotes", cols: "id, code", label: ["code"] },
      contract: { table: "contracts", cols: "id, code", label: ["code"] }, order: { table: "orders", cols: "id, code", label: ["code"] },
    };
    const m = map[kind]; if (!m) return NextResponse.json({ error: "Loại bản ghi không hợp lệ" }, { status: 400 });
    let qb = supabase.from(m.table).select(m.cols).order("code", { ascending: false }).limit(8);
    if (kind !== "video") qb = qb.is("deleted_at", null);
    if (term) qb = qb.or(m.label.map((c) => `${c}.ilike.%${term}%`).join(","));
    const { data } = await qb;
    const rows = ((data ?? []) as unknown as Record<string, string>[]).map((r) => ({ id: r.id, label: m.label.map((c) => r[c]).join(" — ") }));
    return NextResponse.json({ data: rows });
  }
  if (!body.fn || !ALLOWED.has(body.fn)) return NextResponse.json({ error: "RPC không được hỗ trợ" }, { status: 400 });
  const { data, error } = await supabase.rpc(body.fn, body.args ?? {});
  if (error) return NextResponse.json({ error: error.message, code: error.code }, { status: error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 400 });
  if (NOTIFYING.has(body.fn) && (body.fn !== "chat_call_poll" || Math.random() < 0.1)) kickPush();
  return NextResponse.json({ data });
}
