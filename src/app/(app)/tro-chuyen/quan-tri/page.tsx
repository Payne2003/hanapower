import type { Metadata } from "next";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/page-header";
import { ShieldCheck } from "lucide-react";
import { AdminCenter } from "./admin-center";

export const metadata: Metadata = { title: "Quản trị Trò chuyện" };
export const dynamic = "force-dynamic";

export default async function ChatAdminPage() {
  const ctx = await requireContext();
  if (!can(ctx, "chat.admin")) return <EmptyState icon={<ShieldCheck />} title="Chỉ quản trị Trò chuyện" description="Bạn không có quyền xem trang này." />;
  const supabase = await createSupabaseServerClient();
  const [o, ch, st, au] = await Promise.all([supabase.rpc("chat_admin_overview"), supabase.rpc("chat_admin_channels"), supabase.rpc("chat_admin_settings"), supabase.rpc("chat_admin_audit", { p_limit: 30 })]);
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <PageHeader title="Quản trị Trò chuyện" description="Số liệu, kênh, lưu giữ dữ liệu và nhật ký. Quản trị không đọc được tin nhắn riêng tư; tin nhắn trực tiếp không nằm trong danh sách này." />
      <AdminCenter overview={(o.data ?? {}) as never} channels={(ch.data ?? []) as never} settings={(st.data ?? { retention_days: null, allow_export: true }) as never} audit={(au.data ?? []) as never} />
    </div>
  );
}
