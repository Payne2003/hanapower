import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { UUID_RE } from "@/lib/sales-ui";
import { NoAccess } from "@/components/data-table";
import { Contract360 } from "@/components/contracts/contract360";

export const metadata: Metadata = { title: "Hợp đồng" };

/** Trang Contract 360 đầy đủ (mở toàn màn hình từ thanh bên phải hoặc bằng liên kết trực tiếp). */
export default async function ContractPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, sp, ctx] = await Promise.all([params, searchParams, requireContext()]);
  if (!UUID_RE.test(id)) notFound();
  if (!can(ctx, "crm.view")) return <NoAccess what="Hợp đồng" />;
  const keep = (k: string) => (k === "tong-quan" ? `/hop-dong/${id}` : `/hop-dong/${id}?tab=${k}`);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-2">
      <nav aria-label="Đường dẫn" className="text-xs text-muted-foreground"><Link href="/" className="hover:text-foreground">Trang chủ</Link> / <Link href="/hop-dong" className="inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="size-3" aria-hidden />Hợp đồng</Link></nav>
      <div className="rounded-xl border bg-background"><Contract360 id={id} tab={sp.tab ?? "tong-quan"} variant="page" ctx={ctx} tabHref={keep} /></div>
    </div>
  );
}
