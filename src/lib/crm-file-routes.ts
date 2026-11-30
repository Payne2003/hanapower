import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { checkFile } from "@/lib/files";
import { toUserMessage } from "@/lib/errors";
import { inlineMime } from "@/lib/voucher-files";
import { UUID_RE } from "@/lib/sales-ui";

const DOC_EXT = ["pdf", "png", "jpg", "jpeg", "webp", "docx", "xlsx", "pptx", "zip"]; // tệp lớn / video: dùng kho video của hệ thống (giới hạn tệp CRM: 10 MB)
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", pdf: "application/pdf", zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };

/** Tải / xem tệp CRM (báo giá, hợp đồng, đơn hàng, cơ hội). Không có đường dẫn công khai: quyền kiểm tra ở CSDL (RLS + get_crm_file), người ngoài phạm vi nhận 404; mỗi lượt tải được ghi nhật ký. */
export async function serveCrmFile(req: NextRequest, id: string, entityType: string): Promise<NextResponse> {
  if (!UUID_RE.test(id)) return new NextResponse("Không tìm thấy", { status: 404 });
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  if (!ctx) return new NextResponse("Chưa đăng nhập", { status: 401 });
  const { data: meta } = await supabase.from("crm_files").select("entity_type").eq("id", id).maybeSingle();
  if (!meta || meta.entity_type !== entityType) return new NextResponse("Không tìm thấy", { status: 404 });
  const { data, error } = await supabase.rpc("get_crm_file", { p_id: id });
  if (error || !data) return new NextResponse("Không tìm thấy", { status: 404 });
  const d = data as { name: string; mime: string; kind: string; content: string };
  const body = Buffer.from(d.content, "base64");
  const inline = req.nextUrl.searchParams.get("xem") === "1" ? inlineMime(d.name) : null;
  if (d.kind !== "avatar") await supabase.rpc("log_crm_file_download", { p_id: id });
  return new NextResponse(body, { headers: {
    "Content-Type": inline ?? "application/octet-stream", "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(d.name)}`, "Content-Length": String(body.length),
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" } });
}

/** Tải tệp lên (một tệp mỗi lượt). Kiểm tra ở máy chủ: Origin (chống CSRF), phần mở rộng, chữ ký tệp (magic bytes), kích thước; quyền và phạm vi kiểm tra tiếp ở CSDL (add_crm_file). */
export async function handleCrmUpload(req: NextRequest, entityType: string, kinds: Record<string, string>, revalidate: string): Promise<NextResponse> {
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  if (!ctx) return NextResponse.json({ ok: false, error: "Chưa đăng nhập" }, { status: 401 });
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ ok: false, error: "Yêu cầu không hợp lệ" }, { status: 403 });
  let fd: FormData;
  try { fd = await req.formData(); } catch { return NextResponse.json({ ok: false, error: "Dữ liệu tải lên không hợp lệ" }, { status: 400 }); }
  const entity = String(fd.get("entity") ?? ""), type = String(fd.get("type") ?? entityType), kind = String(fd.get("kind") ?? "other");
  const file = fd.get("file");
  if (!UUID_RE.test(entity) || !(file instanceof File) || type !== entityType || !(kind in kinds)) return NextResponse.json({ ok: false, error: "Yêu cầu không hợp lệ" }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const err = checkFile(file.name, bytes, DOC_EXT, 10);
  if (err) return NextResponse.json({ ok: false, error: err }, { status: 422 });
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const { data, error } = await supabase.rpc("add_crm_file", { p_type: type, p_entity: entity, p_kind: kind, p_name: file.name, p_mime: MIME[ext] ?? "application/octet-stream", p_content_base64: bytes.toString("base64") });
  if (error) return NextResponse.json({ ok: false, error: toUserMessage(error) }, { status: 403 });
  revalidatePath(revalidate, "layout");
  return NextResponse.json({ ok: true, id: data });
}
