/**
 * Tiện ích thuần (dùng được ở cả máy chủ và trình duyệt) cho chấm công tự động qua Wi-Fi văn phòng.
 */

export type ExistingAttendanceRow = {
  id: string;
  status: string;
  check_in: string | null;
  check_out: string | null;
};

export type WifiAttendancePatch =
  | { kind: "insert"; status: "present"; check_in: string; note: string }
  | { kind: "update"; id: string; patch: { status?: "present"; check_in?: string; check_out?: string } }
  | { kind: "skip" };

export type ScannedArpDevice = {
  ip: string;
  mac: string;
  hostname?: string;
};

/**
 * Chuẩn hóa địa chỉ MAC về dạng `AA:BB:CC:DD:EE:FF`.
 * Hỗ trợ dấu `:`, `-`, `.` (Cisco), 12 ký tự hex liền nhau, và cả dạng macOS `arp -a` bỏ số 0 đầu (`a:b:cc:...`).
 * Loại bỏ địa chỉ không hợp lệ, `00:00:00:00:00:00`, broadcast `FF:FF:FF:FF:FF:FF` và địa chỉ multicast.
 */
export function normalizeMac(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parts: string[];
  if (/^[0-9a-fA-F]{12}$/.test(trimmed)) {
    parts = trimmed.match(/.{2}/g) ?? [];
  } else if (/^[0-9a-fA-F]{4}\.[0-9a-fA-F]{4}\.[0-9a-fA-F]{4}$/.test(trimmed)) {
    const compact = trimmed.replaceAll(".", "");
    parts = compact.match(/.{2}/g) ?? [];
  } else if (/^[0-9a-fA-F]{1,2}([:-][0-9a-fA-F]{1,2}){5}$/.test(trimmed)) {
    parts = trimmed.split(/[:-]/).map((p) => p.padStart(2, "0"));
  } else {
    return null;
  }

  if (parts.length !== 6) return null;
  const normalized = parts.map((p) => p.toUpperCase()).join(":");
  if (normalized === "00:00:00:00:00:00" || normalized === "FF:FF:FF:FF:FF:FF") return null;

  const firstOctet = Number.parseInt(parts[0]!, 16);
  // Bit 0 (LSB) = 1 là địa chỉ multicast/broadcast, không phải thiết bị thật.
  if ((firstOctet & 0x01) !== 0) return null;

  return normalized;
}

/**
 * Phát hiện MAC ngẫu nhiên (Locally Administered Address — bit thứ 2 của byte đầu tiên = 1).
 * iPhone ("Địa chỉ Wi-Fi riêng tư") và Android ("MAC ngẫu nhiên") dùng dải này,
 * có thể tự đổi MAC theo chu kỳ khiến hệ thống mất nhận diện nếu nhân viên chưa tắt cho Wi-Fi công ty.
 */
export function isRandomizedMac(mac: string): boolean {
  const norm = normalizeMac(mac);
  if (!norm) return false;
  const firstOctet = Number.parseInt(norm.slice(0, 2), 16);
  return (firstOctet & 0x02) !== 0;
}

/** Lấy ngày hiện tại (`YYYY-MM-DD`, năm, tháng) theo múi giờ doanh nghiệp. */
export function orgTodayIso(now: Date, timezone: string): { workDate: string; year: number; month: number } {
  const tz = timezone?.trim() || "Asia/Ho_Chi_Minh";
  let formatted: string;
  try {
    formatted = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    formatted = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  }
  const [yStr, mStr] = formatted.split("-");
  return {
    workDate: formatted,
    year: Number(yStr),
    month: Number(mStr),
  };
}

function hhmmToMinutes(hhmm: string): number | null {
  const m = hhmm.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Kiểm tra thời điểm `now` (theo múi giờ doanh nghiệp) có nằm trong khung giờ tự chấm công hay không
 * (ví dụ 06:30–22:00), tránh ghi công nhầm lúc nửa đêm nếu thiết bị bị để quên tại văn phòng.
 */
export function isWithinWorkWindow(now: Date, timezone: string, startHHMM: string, endHHMM: string): boolean {
  const startMin = hhmmToMinutes(startHHMM);
  const endMin = hhmmToMinutes(endHHMM);
  if (startMin === null || endMin === null) return true;
  const tz = timezone?.trim() || "Asia/Ho_Chi_Minh";
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
  }
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const min = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const cur = h * 60 + min;
  if (startMin <= endMin) return cur >= startMin && cur <= endMin;
  return cur >= startMin || cur <= endMin;
}

export const OVERNIGHT_START_HHMM = "01:00";
export const OVERNIGHT_END_HHMM = "05:30";

/** Kiểm tra thời điểm hiện tại có nằm trong khung đêm khuya (01:00–05:30) để phát hiện thiết bị ở lại văn phòng xuyên đêm. */
export function isOvernightWindow(
  now: Date,
  timezone: string,
  startHHMM = OVERNIGHT_START_HHMM,
  endHHMM = OVERNIGHT_END_HHMM,
): boolean {
  return isWithinWorkWindow(now, timezone, startHHMM, endHHMM);
}

/** Thiết bị bị chặn tự chấm công hôm nay nếu bật `blockOvernight` và vừa bị phát hiện xuyên đêm cùng ngày `workDate`. */
export function isBlockedByOvernight(
  overnightSeenDate: string | null | undefined,
  workDate: string,
  blockOvernight: boolean,
): boolean {
  return Boolean(blockOvernight && overnightSeenDate && overnightSeenDate === workDate);
}

/** Gợi ý nhanh loại thiết bị dựa trên tên máy trong mạng LAN để nhắc HR không gán nhầm máy tính để cố định ở văn phòng. */
export function guessDeviceKind(hostname: string | null | undefined): "phone" | "computer" | "unknown" {
  const h = (hostname ?? "").trim();
  if (!h) return "unknown";
  if (/(iphone|ipad|galaxy|samsung|sm-[a-z0-9]|redmi|xiaomi|poco|oppo|vivo|realme|pixel|huawei|honor|oneplus|nokia|android)/i.test(h)) {
    return "phone";
  }
  if (/(desktop-|laptop-|win-|pc[-_]|macbook|imac|mac-mini|thinkpad|dell|hp-|asus|acer|lenovo|msi-|workstation|server|printer|cam|nvr|dvr)/i.test(h)) {
    return "computer";
  }
  return "unknown";
}

/**
 * Quyết định tạo mới / cập nhật bản ghi chấm công khi phát hiện điện thoại nhân viên đang nối Wi-Fi văn phòng.
 * - Chưa có bản ghi trong ngày → tạo mới (`present`, `check_in = now`).
 * - Đang là `absent` → chuyển về `present`, giữ nguyên `check_in` nếu đã có hoặc ghi `now`.
 * - Không bao giờ ghi đè trạng thái nghỉ phép / nghỉ lễ / nửa ngày do nhân sự đã chỉnh tay.
 * - Khi đã có `check_in` và đã qua ít nhất `minCheckoutMinutes` phút → cập nhật `check_out = now` nếu mới hơn.
 */
export function computeWifiAttendancePatch(
  existing: ExistingAttendanceRow | null,
  nowIso: string,
  minCheckoutMinutes: number,
  officeName?: string | null,
): WifiAttendancePatch {
  const cleanOffice = officeName?.trim();
  if (!existing) {
    return {
      kind: "insert",
      status: "present",
      check_in: nowIso,
      note: cleanOffice ? `Tự động qua Wi-Fi · ${cleanOffice}` : "Tự động qua Wi-Fi",
    };
  }

  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(nowMs)) return { kind: "skip" };

  const patch: { status?: "present"; check_in?: string; check_out?: string } = {};

  if (existing.status === "absent") {
    patch.status = "present";
    if (!existing.check_in) patch.check_in = nowIso;
  } else if (!existing.check_in && (existing.status === "present" || existing.status === "half")) {
    patch.check_in = nowIso;
  }

  const effectiveCheckIn = patch.check_in ?? existing.check_in;
  if (effectiveCheckIn) {
    const checkInMs = Date.parse(effectiveCheckIn);
    const minDeltaMs = Math.max(0, minCheckoutMinutes) * 60_000;
    const prevCheckOutMs = existing.check_out ? Date.parse(existing.check_out) : null;
    if (
      Number.isFinite(checkInMs) &&
      nowMs - checkInMs >= minDeltaMs &&
      (prevCheckOutMs === null || !Number.isFinite(prevCheckOutMs) || nowMs > prevCheckOutMs)
    ) {
      patch.check_out = nowIso;
    }
  }

  if (Object.keys(patch).length === 0) return { kind: "skip" };
  return { kind: "update", id: existing.id, patch };
}

/**
 * Đọc bảng ARP từ Windows (`arp -a`), macOS (`arp -a`) hoặc Linux (`ip neigh` / `arp -an`).
 * Tự lọc trùng lặp theo MAC và loại bỏ broadcast/multicast.
 */
export function parseArpDevices(rawOutput: string): ScannedArpDevice[] {
  const byMac = new Map<string, ScannedArpDevice>();
  for (const line of rawOutput.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Bỏ qua các dòng Linux FAILED/INCOMPLETE không còn thiết bị
    if (/\b(FAILED|INCOMPLETE)\b/i.test(trimmed)) continue;

    const ipMatch = trimmed.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
    const macMatch = trimmed.match(/\b([0-9a-fA-F]{1,2}(?:[:-][0-9a-fA-F]{1,2}){5})\b/);
    if (!ipMatch || !macMatch) continue;

    const ip = ipMatch[1]!;
    // Bỏ qua địa chỉ multicast/broadcast IPv4 (224.x–255.x)
    const firstOctet = Number(ip.split(".")[0]);
    if (firstOctet >= 224 || firstOctet === 0 || firstOctet === 127) continue;

    const mac = normalizeMac(macMatch[1]);
    if (!mac) continue;

    // macOS `arp -a` có thể hiện tên máy trước `(IP)`: `iPhone-cua-Minh.lan (192.168.1.25) at ...`
    let hostname: string | undefined;
    const hostMatch = trimmed.match(/^([a-zA-Z0-9._-]+)\s+\(\d{1,3}(?:\.\d{1,3}){3}\)/);
    if (hostMatch && hostMatch[1] && hostMatch[1] !== "?") {
      hostname = hostMatch[1].replace(/\.local$|\.lan$/i, "");
    }

    if (!byMac.has(mac)) {
      byMac.set(mac, hostname ? { ip, mac, hostname } : { ip, mac });
    }
  }
  return Array.from(byMac.values());
}

/**
 * Tạo tệp `.bat` chạy trực tiếp trên Windows 10/11 (dùng PowerShell có sẵn, không cần cài Node hay Python).
 * Tự quét nhanh dải IP nội bộ /24, đọc bảng ARP và đẩy danh sách MAC lên HANA Power mỗi `intervalSeconds` giây.
 */
export function buildWindowsBatScript(
  appUrl: string,
  token: string,
  intervalSeconds = 60,
  officeName = "Văn phòng 1",
): string {
  const cleanUrl = appUrl.replace(/\/+$/, "");
  const safeToken = token.replaceAll("'", "''");
  const safeUrl = cleanUrl.replaceAll("'", "''");
  const safeOffice = (officeName.trim() || "Văn phòng 1").replaceAll("'", "''");
  const interval = Math.max(30, Math.min(600, Math.round(intervalSeconds)));

  return [
    "@echo off",
    "chcp 65001 >nul",
    `title HANA Power - Cham Cong Wi-Fi (${safeOffice})`,
    "echo =====================================================",
    `echo   HANA Power - Agent Cham Cong Wi-Fi: ${safeOffice}`,
    "echo   Giu cua so nay chay (hoac dua vao Startup Windows)",
    "echo   Nhan Ctrl+C de dung.",
    "echo =====================================================",
    "powershell -NoProfile -ExecutionPolicy Bypass -Command ^",
    `  "$url='${safeUrl}/api/attendance/wifi-sync'; $token='${safeToken}'; $office='${safeOffice}'; $interval=${interval}; $hostName=$env:COMPUTERNAME; ` +
      "while ($true) { " +
      "try { " +
      "$ipCfg = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -match '^(10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[0-1])\\.)' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1; " +
      "if ($ipCfg) { " +
      "$parts = $ipCfg.IPAddress.Split('.'); $prefix = $parts[0]+'.'+$parts[1]+'.'+$parts[2]+'.'; " +
      "$tasks = 1..254 | ForEach-Object { $p = New-Object System.Net.NetworkInformation.Ping; $p.SendPingAsync($prefix+$_, 180) }; " +
      "[void][System.Threading.Tasks.Task]::WhenAll($tasks).Wait(2500); " +
      "}; " +
      "$devs = @(); $seen = @{}; " +
      "foreach ($line in (arp -a)) { " +
      "if ($line -match '(\\d+\\.\\d+\\.\\d+\\.\\d+)\\s+([0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){5})') { " +
      "$ip = $matches[1]; $mac = $matches[2].Replace('-',':').ToUpper(); " +
      "$first = [int]$ip.Split('.')[0]; " +
      "if ($first -lt 224 -and $mac -ne 'FF:FF:FF:FF:FF:FF' -and -not $seen.ContainsKey($mac)) { $seen[$mac]=$true; $devs += @{ ip=$ip; mac=$mac }; } " +
      "} " +
      "}; " +
      "$body = @{ office=$office; host=$hostName; devices=$devs } | ConvertTo-Json -Depth 4 -Compress; " +
      "$headers = @{ Authorization=('Bearer ' + $token); 'Content-Type'='application/json' }; " +
      "$res = Invoke-RestMethod -Uri $url -Method Post -Headers $headers -Body ([System.Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 20; " +
      "Write-Host ('[' + (Get-Date -Format 'HH:mm:ss') + '] [' + $office + '] Dong bo OK: quet ' + $devs.Count + ' thiet bi, khop ' + $res.matched + ' nhan vien.'); " +
      "} catch { " +
      "Write-Host ('[' + (Get-Date -Format 'HH:mm:ss') + '] Loi dong bo: ' + $_.Exception.Message) -ForegroundColor Yellow; " +
      "}; " +
      "Start-Sleep -Seconds $interval; " +
      "}\"",
    "pause",
    "",
  ].join("\r\n");
}
