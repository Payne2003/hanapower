import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const INLINE = /^(image\/(png|jpeg|gif|webp)|audio\/|application\/pdf$)/;

/** Tải tệp đính kèm: quyền do CSDL kiểm tra (thành viên còn được xem tin chứa tệp). Không bao giờ phục vụ HTML/script. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Không hợp lệ", { status: 400 });
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("chat_get_file", { p_id: id });
  if (error || !data) return new Response("Không tìm thấy tệp", { status: error?.code === "42501" ? 403 : 404 });
  const f = data as { name: string; mime: string; b64: string };
  const bytes = Buffer.from(f.b64, "base64");
  return new Response(bytes, { headers: {
    "content-type": f.mime, "content-length": String(bytes.length), "x-content-type-options": "nosniff", "cache-control": "private, no-store",
    "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; img-src 'self' data:",
    "content-disposition": `${INLINE.test(f.mime) ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
  } });
}
