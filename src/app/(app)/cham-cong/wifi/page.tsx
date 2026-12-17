import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { can, requireContext } from "@/lib/auth";
import { loadLookups, nameOf } from "@/lib/entities";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/page-header";
import {
  WifiConfigPanel,
  type SeenWifiDeviceDto,
  type StaffWifiDeviceDto,
  type WifiConfigDto,
} from "./wifi-config-panel";

export const metadata: Metadata = { title: "Chấm công tự động qua Wi-Fi" };

export default async function WifiAttendancePage() {
  const ctx = await requireContext();
  const canView = can(ctx, "payroll.view");
  const canManage = can(ctx, "payroll.manage");

  if (!canView) {
    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <Link href="/cham-cong" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />
          Quay lại Chấm công
        </Link>
        <Alert tone="warning">Bạn không có quyền truy cập cấu hình chấm công tự động qua Wi-Fi.</Alert>
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [cfgRes, devRes, seenRes, officesRes, routersRes, lookups, collabRes] = await Promise.all([
    supabase.from("wifi_attendance_config").select("*").eq("org_id", ctx.org_id).maybeSingle(),
    supabase.from("staff_wifi_devices").select("*").eq("org_id", ctx.org_id).order("created_at", { ascending: false }),
    canManage
      ? supabase.from("wifi_seen_devices").select("*").eq("org_id", ctx.org_id).order("last_seen_at", { ascending: false }).limit(80)
      : Promise.resolve({ data: [], error: null }),
    supabase.from("wifi_office_agents").select("*").eq("org_id", ctx.org_id).order("last_sync_at", { ascending: false }),
    supabase.from("wifi_office_routers").select("*").eq("org_id", ctx.org_id).order("last_sync_at", { ascending: false }),
    loadLookups(["people"]),
    supabase.from("user_roles").select("user_id").eq("role", "collaborator"),
  ]);

  const missingMigration =
    Boolean(cfgRes.error && /does not exist|could not find the table|schema cache/i.test(cfgRes.error.message)) ||
    Boolean(devRes.error && /does not exist|could not find the table|schema cache/i.test(devRes.error.message));

  const collabSet = new Set((collabRes.data ?? []).map((r) => r.user_id as string));
  const staffPeople = (lookups.people ?? []).filter(([id]) => !collabSet.has(id));

  const rawCfg = cfgRes.data as Record<string, unknown> | null;
  const config: WifiConfigDto = {
    enabled: Boolean(rawCfg?.enabled ?? false),
    block_overnight: rawCfg?.block_overnight !== false,
    office_ssid: String(rawCfg?.office_ssid ?? ""),
    sync_token_preview: (rawCfg?.sync_token_preview as string | null) ?? null,
    min_checkout_minutes: Number(rawCfg?.min_checkout_minutes ?? 10),
    active_start_time: String(rawCfg?.active_start_time ?? "06:30"),
    active_end_time: String(rawCfg?.active_end_time ?? "22:00"),
    last_sync_at: (rawCfg?.last_sync_at as string | null) ?? null,
    last_sync_host: (rawCfg?.last_sync_host as string | null) ?? null,
    last_sync_count: Number(rawCfg?.last_sync_count ?? 0),
  };

  const devices: StaffWifiDeviceDto[] = ((devRes.data ?? []) as Record<string, unknown>[]).map((d) => ({
    id: String(d.id),
    user_id: String(d.user_id),
    user_name: nameOf(lookups, "people", d.user_id),
    mac_address: String(d.mac_address),
    device_label: (d.device_label as string | null) ?? null,
    is_active: Boolean(d.is_active),
    last_seen_at: (d.last_seen_at as string | null) ?? null,
    overnight_seen_date: (d.overnight_seen_date as string | null) ?? null,
    overnight_seen_at: (d.overnight_seen_at as string | null) ?? null,
  }));

  const assignedMacs = new Set(devices.map((d) => d.mac_address));
  const unassignedSeen: SeenWifiDeviceDto[] = ((seenRes.data ?? []) as Record<string, unknown>[])
    .filter((s) => !assignedMacs.has(String(s.mac_address)))
    .map((s) => ({
      mac_address: String(s.mac_address),
      ip_address: (s.ip_address as string | null) ?? null,
      hostname: (s.hostname as string | null) ?? null,
      office_name: (s.office_name as string | null) ?? null,
      last_seen_at: String(s.last_seen_at),
    }));

  const officeAgents = ((officesRes.data ?? []) as Record<string, unknown>[]).map((o) => ({
    office_name: String(o.office_name),
    host_name: (o.host_name as string | null) ?? null,
    last_sync_at: String(o.last_sync_at),
    last_sync_count: Number(o.last_sync_count ?? 0),
  }));

  const routers = routersRes.error
    ? []
    : ((routersRes.data ?? []) as Record<string, unknown>[]).map((r) => ({
        gateway_mac: String(r.gateway_mac),
        gateway_ip: (r.gateway_ip as string | null) ?? null,
        office_name: (r.office_name as string | null) ?? null,
        status: String(r.status) as "pending" | "approved" | "rejected",
        latitude: typeof r.latitude === "number" ? r.latitude : null,
        longitude: typeof r.longitude === "number" ? r.longitude : null,
        gps_accuracy: typeof r.gps_accuracy === "number" ? r.gps_accuracy : null,
        last_host_name: (r.last_host_name as string | null) ?? null,
        last_sync_at: String(r.last_sync_at),
        last_sync_count: Number(r.last_sync_count ?? 0),
      }));

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <Link href="/cham-cong" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        Quay lại Chấm công
      </Link>
      <PageHeader
        title="Chấm công tự động qua Wi-Fi"
        description="Dùng 1 tệp chạy duy nhất cho mọi văn phòng. Máy tính tự gửi GPS + mã Router để quản trị xem bản đồ và duyệt văn phòng; mang máy ra ngoài công ty tự động bị chặn."
      />
      {missingMigration ? (
        <Alert tone="warning">
          Cơ sở dữ liệu chưa được cập nhật bảng chấm công Wi-Fi. Vào GitHub → tab <strong>Actions</strong> → chạy <strong>&ldquo;Cập nhật cơ sở dữ liệu cloud&rdquo;</strong> rồi tải lại trang này.
        </Alert>
      ) : (
        <WifiConfigPanel
          config={config}
          devices={devices}
          unassignedSeen={unassignedSeen}
          officeAgents={officeAgents}
          routers={routers}
          people={staffPeople}
          today={ctx.today}
          timezone={ctx.timezone}
          canManage={canManage}
        />
      )}
    </div>
  );
}
