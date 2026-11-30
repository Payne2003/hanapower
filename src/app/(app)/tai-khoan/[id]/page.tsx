import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { UUID_RE } from "@/lib/account-ui";
import { NoAccess } from "@/components/data-table";
import { Customer360 } from "@/components/accounts/customer360";

export const metadata: Metadata = { title: "Khách hàng" };

/** Trang Customer 360 đầy đủ (mở thành toàn màn hình từ thanh bên phải hoặc bằng liên kết trực tiếp). */
export default async function AccountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ id }, sp, ctx] = await Promise.all([params, searchParams, requireContext()]);
  if (!UUID_RE.test(id)) notFound();
  if (!can(ctx, "crm.view")) return <NoAccess what="Tài khoản khách hàng" />;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-2">
      <Link href="/tai-khoan" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Tài khoản khách hàng</Link>
      <div className="rounded-xl border bg-background">
        <Customer360 id={id} tab={sp.tab ?? "tong-quan"} variant="page" ctx={ctx} tabHref={(k) => `/tai-khoan/${id}${k === "tong-quan" ? "" : `?tab=${k}`}`} />
      </div>
    </div>
  );
}
