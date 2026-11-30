import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { UUID_RE } from "@/lib/contact-ui";
import { NoAccess } from "@/components/data-table";
import { Contact360 } from "@/components/contacts/contact360";

export const metadata: Metadata = { title: "Liên hệ" };

/** Trang Contact 360 đầy đủ (mở toàn màn hình từ thanh bên phải hoặc bằng liên kết trực tiếp). */
export default async function ContactPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, sp, ctx] = await Promise.all([params, searchParams, requireContext()]);
  if (!UUID_RE.test(id)) notFound();
  if (!can(ctx, "crm.view")) return <NoAccess what="Liên hệ" />;
  const keep = (k: string) => { const q = new URLSearchParams(); for (const x of ["loai", "tim"]) if (sp[x]) q.set(x, sp[x]!); if (k !== "tong-quan") q.set("tab", k); const s = q.toString(); return `/lien-he/${id}${s ? `?${s}` : ""}`; };
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-2">
      <nav aria-label="Đường dẫn" className="text-xs text-muted-foreground"><Link href="/" className="hover:text-foreground">Trang chủ</Link> / <Link href="/lien-he" className="inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="size-3" aria-hidden />Liên hệ</Link></nav>
      <div className="rounded-xl border bg-background">
        <Contact360 id={id} tab={sp.tab ?? "tong-quan"} variant="page" ctx={ctx} sp={sp} tabHref={(k) => keep(k)} />
      </div>
    </div>
  );
}
