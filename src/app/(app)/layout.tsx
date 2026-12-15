import { NotificationListener } from "@/components/notification-listener";
import { TAM_AN_KINH_DOANH } from "@/lib/feature-flags";
import { PushSetup } from "@/components/push-setup";
import { CallProvider } from "@/components/call/call-provider";
import { getIceServers, getPublicEnv } from "@/lib/env";
import { AppNav, type NavGroup, type NavItem } from "@/components/app-nav";
import { requireContext, can, hasRole } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/labels";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { signOut } from "../dang-nhap/actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createSupabaseServerClient();
  // Chạy song song: ngữ cảnh người dùng và số thông báo chưa đọc
  const [ctx, { count: unread }, { data: chatUnread }, { data: newestNotification }] = await Promise.all([
    requireContext(),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    supabase.rpc("chat_unread_total"),
    supabase.from("notifications").select("id").order("id", { ascending: false }).limit(1).maybeSingle(),
  ]);

  // Tạm ẩn khỏi menu: Bán hàng (CRM), Sản phẩm, Tài chính, Cộng tác viên. Đổi thành false để hiện lại.
  const crm = can(ctx, "crm.view") && !TAM_AN_KINH_DOANH;
  const staff = !hasRole(ctx, "collaborator");
  const groups: NavGroup[] = [];
  if (!staff) {
    groups.push({ items: [
      { href: "/", label: "Việc của tôi", icon: "work" },
      { href: "/thong-bao", label: "Thông báo", icon: "bell", badge: unread ?? undefined },
    ] });
  } else {
    groups.push({ items: [{ href: "/", label: "Tổng quan", icon: "dashboard" }, { href: "/cong-viec", label: "Công việc", icon: "task" }] });
    groups.push({ label: "Sản xuất video", icon: "videos", items: [
      { href: "/video", label: "Video", icon: "videos" }, { href: "/bao-cao", label: "Báo cáo", icon: "reports" },
      { href: "/du-an", label: "Dự án", icon: "project" },
      ...(!TAM_AN_KINH_DOANH && (can(ctx, "freelancers.manage") || can(ctx, "projects.create")) ? [{ href: "/cong-tac-vien", label: "Cộng tác viên", icon: "freelancer" as const }] : []),
    ] });
    if (crm) {
      groups.push({ label: "Bán hàng (CRM)", icon: "opportunity", items: [
        { href: "/lead", label: "Lead", icon: "lead" }, { href: "/tai-khoan", label: "Tài khoản", icon: "account" }, { href: "/lien-he", label: "Liên hệ", icon: "contact" },
        { href: "/co-hoi", label: "Cơ hội", icon: "opportunity" }, { href: "/bao-gia", label: "Báo giá", icon: "quote" },
        { href: "/hop-dong", label: "Hợp đồng", icon: "contract" }, { href: "/don-hang", label: "Đơn hàng", icon: "order" },
        { href: "/bao-cao-ban-hang", label: "Báo cáo bán hàng", icon: "chart" },
      ] });
      groups.push({ label: "Sản phẩm", icon: "product", items: [
        { href: "/san-pham", label: "Sản phẩm / dịch vụ", icon: "product" }, ...(can(ctx, "crm.manage") ? [{ href: "/san-pham/dieu-hanh", label: "Điều hành giá", icon: "chart" as const }] : []), { href: "/danh-muc", label: "Danh mục", icon: "category" },
        { href: "/don-vi", label: "Đơn vị tính", icon: "unit" }, { href: "/bang-gia", label: "Bảng giá", icon: "pricebook" }, { href: "/bang-gia/de-nghi", label: "Đề nghị đổi giá", icon: "pricebook" },
        { href: "/nguon-lead", label: "Nguồn lead", icon: "source" }, { href: "/nganh-nghe", label: "Ngành nghề", icon: "industry" },
      ] });
    }
    if (!TAM_AN_KINH_DOANH) groups.push({ label: "Tài chính", icon: "finance", items: [{ href: "/thu-chi", label: "Thu chi & công nợ", icon: "finance" }] });
    const hr: NavItem[] = [{ href: "/cham-cong", label: "Chấm công", icon: "attendance" }, { href: "/luong", label: "Bảng lương", icon: "payroll" }];
    hr.unshift({ href: "/nhan-su", label: "Nhân viên", icon: "people" });
    hr.push({ href: "/phong-ban", label: "Phòng ban", icon: "department" }, { href: "/chuc-vu", label: "Chức vụ", icon: "position" });
    groups.push({ label: "Nhân sự", icon: "people", items: hr });
    groups.push({ label: "Hệ thống", icon: "settings", items: [
      { href: "/thong-bao", label: "Thông báo", icon: "bell", badge: unread ?? undefined }, { href: "/tro-chuyen", label: "Trò chuyện", icon: "chat", badge: chatUnread ? Number(chatUnread) : undefined },
      { href: "/cai-dat", label: "Cài đặt", icon: "settings" },
    ] });
  }

  const roleLabel = ctx.roles.map((r) => ROLE_LABEL[r]).join(", ");

  return (
    <AppNav searchable={staff} groups={groups} orgName={ctx.org_name} userName={ctx.full_name} userId={ctx.user_id} avatarVersion={ctx.avatar_updated_at ?? null} roleLabel={roleLabel} logoutAction={signOut}>
      <main id="noi-dung" className="min-w-0 px-4 py-5 sm:px-6 lg:px-1 lg:pt-1 lg:pb-6">
        <PushSetup key={`push-${ctx.user_id}`} />
        <NotificationListener key={ctx.user_id} initialId={newestNotification?.id ?? 0} />
        {can(ctx, "chat.use") ? <CallProvider key={ctx.user_id} rtEnv={getPublicEnv()} iceServers={getIceServers()}>{children}</CallProvider> : children}
      </main>
    </AppNav>
  );
}
