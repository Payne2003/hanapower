import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { checkFile } from "@/lib/files";
import { toUserMessage } from "@/lib/errors";
import { OPP_FILE_KIND as FILE_KIND, UUID_RE } from "@/lib/opp-ui";

export const runtime = "nodejs";

const DOC_EXT = ["pdf", "png", "jpg", "jpeg", "webp", "docx", "xlsx", "pptx", "zip"]; // video dung lượng lớn: dùng kho video của hệ thống (giới hạn tệp cơ hội: 10 MB)
const IMG_EXT = ["png", "jpg", "jpeg", "webp"];
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", pdf: "application/pdf", zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };

// Tải tệp lên (một tệp mỗi lượt; trình duyệt gửi lần lượt để hiện tiến độ). Kiểm tra ở máy chủ: phần mở rộng, chữ ký tệp (magic bytes), kích thước, không nhận tệp thực thi.
// Quyền và phạm vi liên hệ kiểm tra tiếp ở CSDL (add_crm_file).
export async function POST(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  if (!ctx) return NextResponse.json({ ok: false, error: "Chưa đăng nhập" }, { status: 401 });
  // Chống CSRF: chỉ nhận yêu cầu cùng nguồn
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ ok: false, error: "Yêu cầu không hợp lệ" }, { status: 403 });
  let fd: FormData;
  try { fd = await req.formData(); } catch { return NextResponse.json({ ok: false, error: "Dữ liệu tải lên không hợp lệ" }, { status: 400 }); }
  const entity = String(fd.get("entity") ?? ""), type = String(fd.get("type") ?? "opportunity"), kind = String(fd.get("kind") ?? "other");
  const file = fd.get("file");
  if (!UUID_RE.test(entity) || !(file instanceof File) || type !== "opportunity" || !(kind in FILE_KIND)) return NextResponse.json({ ok: false, error: "Yêu cầu không hợp lệ" }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const isImg = false;
  const err = checkFile(file.name, bytes, isImg ? IMG_EXT : DOC_EXT, isImg ? 2 : 10);
  if (err) return NextResponse.json({ ok: false, error: err }, { status: 422 });
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const { data, error } = await supabase.rpc("add_crm_file", { p_type: type, p_entity: entity, p_kind: kind, p_name: file.name, p_mime: MIME[ext] ?? "application/octet-stream", p_content_base64: bytes.toString("base64") });
  if (error) return NextResponse.json({ ok: false, error: toUserMessage(error) }, { status: 403 });
  revalidatePath("/co-hoi", "layout");
  return NextResponse.json({ ok: true, id: data });
}
