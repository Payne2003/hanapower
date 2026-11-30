import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { inlineMime } from "@/lib/voucher-files";

export const runtime = "nodejs";

// Tải / xem tệp liên hệ (ảnh đại diện, danh thiếp, tài liệu). Không có đường dẫn công khai: quyền kiểm tra ở CSDL (RLS + get_crm_file);
// người ngoài phạm vi nhận 404 như tệp không tồn tại. Tài liệu (không phải ảnh đại diện) cần quyền crm.files và mỗi lượt tải được ghi nhật ký.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Không tìm thấy", { status: 404 });
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  if (!ctx) return new NextResponse("Chưa đăng nhập", { status: 401 });
  const { data, error } = await supabase.rpc("get_crm_file", { p_id: id });
  if (error || !data) return new NextResponse("Không tìm thấy", { status: 404 });
  const d = data as { name: string; mime: string; kind: string; content: string };
  const body = Buffer.from(d.content, "base64");
  const view = req.nextUrl.searchParams.get("xem") === "1";
  const inline = view ? inlineMime(d.name) : null;
  if (d.kind !== "avatar") await supabase.rpc("log_crm_file_download", { p_id: id });
  return new NextResponse(body, {
    headers: {
      "Content-Type": inline ?? "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(d.name)}`,
      "Content-Length": String(body.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
    },
  });
}
