import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  computeWifiAttendancePatch,
  isBlockedByOvernight,
  isOvernightWindow,
  isValidGps,
  isWithinWorkWindow,
  normalizeMac,
  orgTodayIso,
  resolveRouterDecision,
  type ExistingAttendanceRow,
} from "@/lib/wifi-attendance";
import { hashSyncToken, verifySyncTokenHash } from "@/lib/wifi-attendance-server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const payloadSchema = z.object({
  office: z.string().trim().max(100).optional(),
  host: z.string().trim().max(120).optional(),
  gatewayMac: z.string().trim().max(40).nullable().optional(),
  gatewayIp: z.string().trim().max(45).nullable().optional(),
  gps: z
    .object({
      lat: z.number(),
      lng: z.number(),
      accuracy: z.number().optional(),
    })
    .nullable()
    .optional(),
  devices: z
    .array(
      z.object({
        mac: z.string().trim().min(1).max(40),
        ip: z.string().trim().max(45).optional(),
        hostname: z.string().trim().max(120).optional(),
      }),
    )
    .max(500),
});

function extractBearerToken(request: NextRequest): string | null {
  const auth = request.headers.get("authorization");
  if (auth) {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  const alt = request.headers.get("x-wifi-sync-token")?.trim();
  return alt || null;
}

/**
 * Endpoint nhận danh sách thiết bị đang kết nối Wi-Fi công ty từ Agent văn phòng.
 * Hỗ trợ 1 tệp Agent duy nhất cài nhiều máy / nhiều văn phòng:
 *   - Tự nhận diện văn phòng theo Router Gateway MAC đã được quản trị duyệt.
 *   - Router mới / mạng lạ → lưu chờ quản trị duyệt (kèm tọa độ GPS để mở Google Maps), KHÔNG ghi chấm công.
 */
export async function POST(request: NextRequest) {
  const rawToken = extractBearerToken(request);
  if (!rawToken) {
    return NextResponse.json({ error: "Thiếu khóa xác thực (Authorization: Bearer <token>)." }, { status: 401 });
  }

  let bodyJson: unknown;
  try {
    bodyJson = await request.json();
  } catch {
    return NextResponse.json({ error: "Nội dung JSON không hợp lệ." }, { status: 400 });
  }

  const parsed = payloadSchema.safeParse(bodyJson);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dữ liệu danh sách thiết bị không hợp lệ." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const tokenHash = hashSyncToken(rawToken);
  const { data: cfg, error: cfgErr } = await admin
    .from("wifi_attendance_config")
    .select("org_id, enabled, sync_token_hash, min_checkout_minutes, active_start_time, active_end_time, block_overnight")
    .eq("sync_token_hash", tokenHash)
    .maybeSingle();

  if (cfgErr) {
    return NextResponse.json({ error: "Không đọc được cấu hình Wi-Fi." }, { status: 500 });
  }
  if (!cfg || !verifySyncTokenHash(rawToken, cfg.sync_token_hash as string | null)) {
    return NextResponse.json({ error: "Khóa xác thực không hợp lệ." }, { status: 403 });
  }

  const orgId = cfg.org_id as string;
  const now = new Date();
  const nowIso = now.toISOString();

  // Chuẩn hóa và lọc trùng MAC
  const seenMap = new Map<string, { ip: string | null; hostname: string | null }>();
  for (const item of parsed.data.devices) {
    const mac = normalizeMac(item.mac);
    if (!mac) continue;
    if (!seenMap.has(mac)) {
      seenMap.set(mac, {
        ip: item.ip?.trim() || null,
        hostname: item.hostname?.trim() || null,
      });
    }
  }
  const macList = Array.from(seenMap.keys());

  // Kiểm tra duyệt văn phòng theo Router Gateway MAC (kèm lưu tọa độ GPS để quản trị xem trên Google Maps)
  const gatewayMac = normalizeMac(parsed.data.gatewayMac ?? null);
  const gpsValid = isValidGps(parsed.data.gps?.lat, parsed.data.gps?.lng);
  const gpsLat = gpsValid ? parsed.data.gps!.lat : null;
  const gpsLng = gpsValid ? parsed.data.gps!.lng : null;
  const gpsAcc =
    gpsValid && typeof parsed.data.gps?.accuracy === "number" && Number.isFinite(parsed.data.gps.accuracy)
      ? parsed.data.gps.accuracy
      : null;

  type RouterRow = {
    status: string;
    office_name: string | null;
    latitude: number | null;
    longitude: number | null;
    gps_accuracy: number | null;
  };
  let routerRow: RouterRow | null = null;
  if (gatewayMac) {
    const { data: existingRouter } = await admin
      .from("wifi_office_routers")
      .select("status, office_name, latitude, longitude, gps_accuracy")
      .eq("org_id", orgId)
      .eq("gateway_mac", gatewayMac)
      .maybeSingle();

    const found = (existingRouter as RouterRow | null) ?? null;
    routerRow = found;

    if (!found) {
      await admin.from("wifi_office_routers").insert({
        org_id: orgId,
        gateway_mac: gatewayMac,
        gateway_ip: parsed.data.gatewayIp?.trim() || null,
        office_name: parsed.data.office?.trim() || null,
        status: "pending",
        latitude: gpsLat,
        longitude: gpsLng,
        gps_accuracy: gpsAcc,
        last_host_name: parsed.data.host?.trim() || null,
        last_sync_at: nowIso,
        last_sync_count: macList.length,
      });
    } else {
      await admin
        .from("wifi_office_routers")
        .update({
          gateway_ip: parsed.data.gatewayIp?.trim() || null,
          latitude: gpsLat ?? found.latitude,
          longitude: gpsLng ?? found.longitude,
          gps_accuracy: gpsAcc ?? found.gps_accuracy,
          last_host_name: parsed.data.host?.trim() || null,
          last_sync_at: nowIso,
          last_sync_count: macList.length,
        })
        .eq("org_id", orgId)
        .eq("gateway_mac", gatewayMac);
    }
  }

  const routerDecision = resolveRouterDecision({
    gatewayMac,
    routerRow,
    fallbackOfficeName: parsed.data.office?.trim() || parsed.data.host?.trim() || "Văn phòng",
  });

  if (!routerDecision.allowAttendance) {
    return NextResponse.json({
      ok: true,
      enabled: Boolean(cfg.enabled),
      routerStatus: routerDecision.routerStatus,
      gatewayMac,
      scanned: macList.length,
      matched: 0,
      checkedIn: 0,
      checkedOut: 0,
    });
  }

  const officeName = routerDecision.officeName;

  // Luôn cập nhật trạng thái đồng bộ gần nhất theo doanh nghiệp & từng văn phòng đã duyệt
  await Promise.all([
    admin
      .from("wifi_attendance_config")
      .update({
        last_sync_at: nowIso,
        last_sync_host: officeName,
        last_sync_count: macList.length,
        updated_at: nowIso,
      })
      .eq("org_id", orgId),
    admin.from("wifi_office_agents").upsert(
      {
        org_id: orgId,
        office_name: officeName,
        host_name: parsed.data.host ?? null,
        last_sync_at: nowIso,
        last_sync_count: macList.length,
      },
      { onConflict: "org_id,office_name" },
    ),
  ]);

  if (macList.length > 0) {
    const seenRows = macList.map((mac) => ({
      org_id: orgId,
      mac_address: mac,
      ip_address: seenMap.get(mac)?.ip ?? null,
      hostname: seenMap.get(mac)?.hostname ?? null,
      office_name: officeName,
      last_seen_at: nowIso,
    }));
    await admin.from("wifi_seen_devices").upsert(seenRows, { onConflict: "org_id,mac_address" });
  }

  if (!cfg.enabled) {
    return NextResponse.json({
      ok: true,
      enabled: false,
      routerStatus: routerDecision.routerStatus,
      office: officeName,
      scanned: macList.length,
      matched: 0,
      checkedIn: 0,
      checkedOut: 0,
      note: "Chức năng tự chấm công đang tạm tắt; đã cập nhật danh sách thiết bị Wi-Fi.",
    });
  }

  if (macList.length === 0) {
    return NextResponse.json({
      ok: true,
      enabled: true,
      routerStatus: routerDecision.routerStatus,
      office: officeName,
      scanned: 0,
      matched: 0,
      checkedIn: 0,
      checkedOut: 0,
    });
  }

  // Tìm thiết bị nhân viên khớp MAC
  const { data: matchedDevices, error: devErr } = await admin
    .from("staff_wifi_devices")
    .select("id, user_id, mac_address, overnight_seen_date")
    .eq("org_id", orgId)
    .eq("is_active", true)
    .in("mac_address", macList);

  if (devErr) {
    return NextResponse.json({ error: "Không truy vấn được danh sách thiết bị nhân viên." }, { status: 500 });
  }

  const deviceIds = (matchedDevices ?? []).map((d) => d.id as string);
  if (deviceIds.length > 0) {
    await admin.from("staff_wifi_devices").update({ last_seen_at: nowIso }).in("id", deviceIds);
  }

  const candidateUserIds = Array.from(new Set((matchedDevices ?? []).map((d) => d.user_id as string)));
  if (candidateUserIds.length === 0) {
    return NextResponse.json({ ok: true, enabled: true, scanned: macList.length, matched: 0, checkedIn: 0, checkedOut: 0 });
  }

  // Lọc nhân viên đang hoạt động và không phải cộng tác viên
  const [{ data: activeProfiles }, { data: collabRoles }, { data: orgRow }] = await Promise.all([
    admin.from("profiles").select("id").eq("org_id", orgId).eq("is_active", true).in("id", candidateUserIds),
    admin.from("user_roles").select("user_id").eq("org_id", orgId).eq("role", "collaborator").in("user_id", candidateUserIds),
    admin.from("organizations").select("timezone").eq("id", orgId).maybeSingle(),
  ]);

  const collabSet = new Set((collabRoles ?? []).map((r) => r.user_id as string));
  const activeUserIds = (activeProfiles ?? [])
    .map((p) => p.id as string)
    .filter((uid) => !collabSet.has(uid));

  const timezone = (orgRow?.timezone as string | undefined) ?? "Asia/Ho_Chi_Minh";
  const { workDate, year, month } = orgTodayIso(now, timezone);

  // Phát hiện thiết bị ở lại văn phòng xuyên đêm (01:00–05:30)
  if (isOvernightWindow(now, timezone)) {
    if (deviceIds.length > 0) {
      await admin
        .from("staff_wifi_devices")
        .update({ overnight_seen_date: workDate, overnight_seen_at: nowIso })
        .in("id", deviceIds);
    }
    return NextResponse.json({
      ok: true,
      enabled: true,
      workDate,
      scanned: macList.length,
      matched: activeUserIds.length,
      checkedIn: 0,
      checkedOut: 0,
      overnightFlagged: deviceIds.length,
      outsideWorkWindow: true,
    });
  }

  const startHHMM = (cfg.active_start_time as string | undefined) ?? "06:30";
  const endHHMM = (cfg.active_end_time as string | undefined) ?? "22:00";
  if (!isWithinWorkWindow(now, timezone, startHHMM, endHHMM)) {
    return NextResponse.json({
      ok: true,
      enabled: true,
      workDate,
      scanned: macList.length,
      matched: activeUserIds.length,
      checkedIn: 0,
      checkedOut: 0,
      outsideWorkWindow: true,
    });
  }

  // Bảo vệ kỳ lương đã kiểm tra/duyệt/chi trả
  const { data: lockedPeriod } = await admin
    .from("payroll_periods")
    .select("id, status")
    .eq("org_id", orgId)
    .eq("year", year)
    .eq("month", month)
    .neq("status", "draft")
    .maybeSingle();

  if (lockedPeriod) {
    return NextResponse.json({
      ok: true,
      enabled: true,
      workDate,
      scanned: macList.length,
      matched: activeUserIds.length,
      checkedIn: 0,
      checkedOut: 0,
      skippedLocked: true,
    });
  }

  if (activeUserIds.length === 0) {
    return NextResponse.json({ ok: true, enabled: true, workDate, scanned: macList.length, matched: 0, checkedIn: 0, checkedOut: 0 });
  }

  const blockOvernight = cfg.block_overnight !== false;
  // Nhân viên chỉ bị chặn tự check-in nếu TẤT CẢ các thiết bị khớp hôm nay đều bị đánh dấu ở qua đêm
  const userHasCleanDevice = new Set<string>();
  for (const d of matchedDevices ?? []) {
    const uid = d.user_id as string;
    if (!isBlockedByOvernight(d.overnight_seen_date as string | null, workDate, blockOvernight)) {
      userHasCleanDevice.add(uid);
    }
  }

  const { data: existingRows } = await admin
    .from("attendance_records")
    .select("id, user_id, status, check_in, check_out")
    .eq("org_id", orgId)
    .eq("work_date", workDate)
    .in("user_id", activeUserIds);

  const byUser = new Map<string, ExistingAttendanceRow>(
    (existingRows ?? []).map((r) => [
      r.user_id as string,
      {
        id: r.id as string,
        status: r.status as string,
        check_in: (r.check_in as string | null) ?? null,
        check_out: (r.check_out as string | null) ?? null,
      },
    ]),
  );

  const minCheckoutMinutes = Number(cfg.min_checkout_minutes ?? 10);
  let checkedIn = 0;
  let checkedOut = 0;
  let blockedOvernight = 0;

  for (const userId of activeUserIds) {
    const existing = byUser.get(userId) ?? null;
    // Nếu thiết bị ở lại qua đêm: chặn tự check-in buổi sáng, nhưng nếu nhân viên đã tự bấm Chấm công vào rồi thì vẫn tự ghi giờ ra khi về.
    if (!userHasCleanDevice.has(userId) && (!existing || !existing.check_in)) {
      blockedOvernight++;
      continue;
    }

    const decision = computeWifiAttendancePatch(existing, nowIso, minCheckoutMinutes, officeName);
    if (decision.kind === "insert") {
      const { error: insErr } = await admin.from("attendance_records").insert({
        org_id: orgId,
        user_id: userId,
        work_date: workDate,
        status: decision.status,
        check_in: decision.check_in,
        note: decision.note,
      });
      if (!insErr) checkedIn++;
    } else if (decision.kind === "update") {
      const { error: updErr } = await admin
        .from("attendance_records")
        .update(decision.patch)
        .eq("id", decision.id);
      if (!updErr) {
        if (decision.patch.check_in) checkedIn++;
        if (decision.patch.check_out) checkedOut++;
      }
    }
  }

  return NextResponse.json({
    ok: true,
    enabled: true,
    routerStatus: routerDecision.routerStatus,
    office: officeName,
    workDate,
    scanned: macList.length,
    matched: activeUserIds.length,
    checkedIn,
    checkedOut,
    blockedOvernight,
    skippedLocked: false,
  });
}
