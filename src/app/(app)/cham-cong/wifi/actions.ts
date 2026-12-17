"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { can, requireContext } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { normalizeMac } from "@/lib/wifi-attendance";
import { generateSyncToken } from "@/lib/wifi-attendance-server";

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const configSchema = z.object({
  enabled: z.string().optional(),
  block_overnight: z.string().optional(),
  office_ssid: z.string().trim().max(120).optional(),
  min_checkout_minutes: z.coerce.number().int().min(0).max(480),
  active_start_time: z.string().trim().regex(HHMM, "Giờ bắt đầu phải theo định dạng HH:MM (ví dụ 06:30)"),
  active_end_time: z.string().trim().regex(HHMM, "Giờ kết thúc phải theo định dạng HH:MM (ví dụ 22:00)"),
});

const assignSchema = z.object({
  user_id: z.string().uuid("Chọn nhân viên hợp lệ"),
  mac_address: z.string().trim().min(1, "Nhập địa chỉ MAC thiết bị"),
  device_label: z.string().trim().max(80).optional(),
});

function dbErrorMessage(message: string): string {
  if (/does not exist|could not find the table|schema cache|column .* does not exist/i.test(message)) {
    return "Cơ sở dữ liệu chưa chạy bản cập nhật Wi-Fi chấm công mới nhất. Vào GitHub Actions chạy 'Cập nhật cơ sở dữ liệu cloud' rồi thử lại.";
  }
  return message;
}

export async function saveWifiConfigAction(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!can(ctx, "payroll.manage")) {
    return { ok: false, error: "Bạn không có quyền cấu hình chấm công Wi-Fi." };
  }

  const parsed = configSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu cấu hình không hợp lệ." };
  }

  const enabled = parsed.data.enabled === "on" || parsed.data.enabled === "true";
  const blockOvernight = parsed.data.block_overnight === "on" || parsed.data.block_overnight === "true";
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("wifi_attendance_config").upsert(
    {
      org_id: ctx.org_id,
      enabled,
      block_overnight: blockOvernight,
      office_ssid: parsed.data.office_ssid || null,
      min_checkout_minutes: parsed.data.min_checkout_minutes,
      active_start_time: parsed.data.active_start_time,
      active_end_time: parsed.data.active_end_time,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "org_id" },
  );

  if (error) return { ok: false, error: dbErrorMessage(error.message) };
  revalidatePath("/cham-cong/wifi");
  revalidatePath("/cham-cong");
  return { ok: true, message: "Đã lưu cấu hình chấm công tự động qua Wi-Fi." };
}

export async function regenerateWifiTokenAction(): Promise<
  ActionResult<{ token: string; preview: string }>
> {
  const ctx = await requireContext();
  if (!can(ctx, "payroll.manage")) {
    return { ok: false, error: "Bạn không có quyền tạo khóa kết nối Wi-Fi." };
  }

  const generated = generateSyncToken();
  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from("wifi_attendance_config")
    .select("org_id, enabled")
    .eq("org_id", ctx.org_id)
    .maybeSingle();

  const { error } = await admin.from("wifi_attendance_config").upsert(
    {
      org_id: ctx.org_id,
      enabled: existing ? Boolean(existing.enabled) : true,
      sync_token_hash: generated.hash,
      sync_token_preview: generated.preview,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "org_id" },
  );

  if (error) return { ok: false, error: dbErrorMessage(error.message) };
  revalidatePath("/cham-cong/wifi");
  revalidatePath("/cham-cong");
  return {
    ok: true,
    data: { token: generated.token, preview: generated.preview },
    message: "Đã tạo khóa kết nối mới. Lưu hoặc tải tệp chạy ngay vì khóa chỉ hiện 1 lần.",
  };
}

export async function assignWifiDeviceAction(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!can(ctx, "payroll.manage")) {
    return { ok: false, error: "Bạn không có quyền gán thiết bị chấm công." };
  }

  const parsed = assignSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
  }

  const mac = normalizeMac(parsed.data.mac_address);
  if (!mac) {
    return { ok: false, error: "Địa chỉ MAC không hợp lệ (ví dụ đúng: AA:BB:CC:DD:EE:FF)." };
  }

  const admin = createSupabaseAdminClient();
  const [{ data: target }, { data: collab }] = await Promise.all([
    admin.from("profiles").select("id, is_active").eq("org_id", ctx.org_id).eq("id", parsed.data.user_id).maybeSingle(),
    admin.from("user_roles").select("user_id").eq("org_id", ctx.org_id).eq("user_id", parsed.data.user_id).eq("role", "collaborator").maybeSingle(),
  ]);

  if (!target || !target.is_active || collab) {
    return { ok: false, error: "Chỉ gán thiết bị cho nhân viên nội bộ đang hoạt động." };
  }

  const { data: existingMac } = await admin
    .from("staff_wifi_devices")
    .select("id, user_id")
    .eq("org_id", ctx.org_id)
    .eq("mac_address", mac)
    .maybeSingle();

  if (existingMac && existingMac.user_id !== parsed.data.user_id) {
    return { ok: false, error: `Địa chỉ MAC ${mac} đã được gán cho nhân viên khác. Hãy xóa gán cũ trước.` };
  }

  const { error } = await admin.from("staff_wifi_devices").upsert(
    {
      org_id: ctx.org_id,
      user_id: parsed.data.user_id,
      mac_address: mac,
      device_label: parsed.data.device_label || null,
      is_active: true,
    },
    { onConflict: "org_id,mac_address" },
  );

  if (error) return { ok: false, error: dbErrorMessage(error.message) };
  revalidatePath("/cham-cong/wifi");
  revalidatePath("/cham-cong");
  return { ok: true, message: `Đã gán thiết bị ${mac} thành công.` };
}

export async function toggleWifiDeviceAction(deviceId: string, isActive: boolean): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!can(ctx, "payroll.manage")) {
    return { ok: false, error: "Bạn không có quyền thay đổi thiết bị chấm công." };
  }
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("staff_wifi_devices")
    .update({ is_active: isActive })
    .eq("id", deviceId)
    .eq("org_id", ctx.org_id);
  if (error) return { ok: false, error: dbErrorMessage(error.message) };
  revalidatePath("/cham-cong/wifi");
  return { ok: true };
}

export async function clearOvernightFlagAction(deviceId: string): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!can(ctx, "payroll.manage")) {
    return { ok: false, error: "Bạn không có quyền bỏ chặn thiết bị." };
  }
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("staff_wifi_devices")
    .update({ overnight_seen_date: null, overnight_seen_at: null })
    .eq("id", deviceId)
    .eq("org_id", ctx.org_id);
  if (error) return { ok: false, error: dbErrorMessage(error.message) };
  revalidatePath("/cham-cong/wifi");
  revalidatePath("/cham-cong");
  return { ok: true, message: "Đã bỏ chặn qua đêm cho thiết bị hôm nay." };
}

export async function deleteWifiDeviceAction(deviceId: string): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!can(ctx, "payroll.manage")) {
    return { ok: false, error: "Bạn không có quyền xóa thiết bị chấm công." };
  }
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("staff_wifi_devices")
    .delete()
    .eq("id", deviceId)
    .eq("org_id", ctx.org_id);
  if (error) return { ok: false, error: dbErrorMessage(error.message) };
  revalidatePath("/cham-cong/wifi");
  revalidatePath("/cham-cong");
  return { ok: true };
}

export async function approveOfficeRouterAction(gatewayMac: string, officeName: string): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!can(ctx, "payroll.manage")) {
    return { ok: false, error: "Bạn không có quyền duyệt văn phòng Wi-Fi." };
  }
  const mac = normalizeMac(gatewayMac);
  const name = officeName.trim();
  if (!mac) return { ok: false, error: "Địa chỉ Router MAC không hợp lệ." };
  if (!name || name.length > 100) return { ok: false, error: "Nhập tên văn phòng (tối đa 100 ký tự)." };

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("wifi_office_routers")
    .update({
      status: "approved",
      office_name: name,
      decided_by: ctx.user_id,
      decided_at: new Date().toISOString(),
    })
    .eq("org_id", ctx.org_id)
    .eq("gateway_mac", mac);

  if (error) return { ok: false, error: dbErrorMessage(error.message) };
  revalidatePath("/cham-cong/wifi");
  revalidatePath("/cham-cong");
  return { ok: true, message: `Đã duyệt ${name} (${mac}). Các máy ở văn phòng này sẽ tự chấm công ngay.` };
}

export async function rejectOfficeRouterAction(gatewayMac: string): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!can(ctx, "payroll.manage")) {
    return { ok: false, error: "Bạn không có quyền từ chối Router Wi-Fi." };
  }
  const mac = normalizeMac(gatewayMac);
  if (!mac) return { ok: false, error: "Địa chỉ Router MAC không hợp lệ." };

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("wifi_office_routers")
    .update({
      status: "rejected",
      decided_by: ctx.user_id,
      decided_at: new Date().toISOString(),
    })
    .eq("org_id", ctx.org_id)
    .eq("gateway_mac", mac);

  if (error) return { ok: false, error: dbErrorMessage(error.message) };
  revalidatePath("/cham-cong/wifi");
  revalidatePath("/cham-cong");
  return { ok: true, message: `Đã chặn mạng ngoài (${mac}). Máy chạy từ mạng này sẽ không ghi chấm công.` };
}

export async function deleteOfficeRouterAction(gatewayMac: string): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!can(ctx, "payroll.manage")) {
    return { ok: false, error: "Bạn không có quyền xóa Router Wi-Fi." };
  }
  const mac = normalizeMac(gatewayMac);
  if (!mac) return { ok: false, error: "Địa chỉ Router MAC không hợp lệ." };

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("wifi_office_routers")
    .delete()
    .eq("org_id", ctx.org_id)
    .eq("gateway_mac", mac);

  if (error) return { ok: false, error: dbErrorMessage(error.message) };
  revalidatePath("/cham-cong/wifi");
  revalidatePath("/cham-cong");
  return { ok: true, message: `Đã xóa Router ${mac}.` };
}
