import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { KIND_BY_SLUG, TEMPLATES } from "@/lib/crm-import";
import { buildExcelWorkbook, excelFileResponse } from "@/lib/python-excel";

export const runtime = "nodejs";

// Tệp Excel mẫu cho từng loại dữ liệu (tạo bằng Python + XlsxWriter).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const { kind: slug } = await params;
  const kind = KIND_BY_SLUG[slug];
  if (!kind) return new NextResponse("Không hợp lệ", { status: 404 });
  const supabase = await createSupabaseServerClient();
  const { data: ctx } = await supabase.rpc("get_my_context");
  if (!(ctx as { permissions?: string[] } | null)?.permissions?.includes("crm.manage")) return new NextResponse("Bạn không có quyền", { status: 403 });

  const t = TEMPLATES[kind];
  const buf = await buildExcelWorkbook({
    mode: "template",
    sheet: "Dữ liệu",
    title: `Mẫu nhập ${slug}`,
    columns: t.headers.map((h) => ({
      label: h,
      type: "text",
      // Điện thoại / MST / ngày sinh để dạng văn bản để Excel không làm mất số 0 đầu
      numFmt: /điện thoại|mã số thuế|ngày sinh/i.test(h) ? "@" : undefined,
    })),
    rows: [t.sample],
  });
  return excelFileResponse(buf, `mau-nhap-${slug}.xlsx`);
}
