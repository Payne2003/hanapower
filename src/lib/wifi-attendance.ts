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

const TELEX_HEX_MAP: Record<string, string> = {
  đ: "dd",
  Đ: "DD",
  â: "aa",
  Â: "AA",
  ê: "ee",
  Ê: "EE",
  à: "af",
  À: "AF",
  è: "ef",
  È: "EF",
  ầ: "aaf",
  Ầ: "AAF",
  ề: "eef",
  Ề: "EEF",
};

function undoVietnameseTelexHex(raw: string): string {
  return raw.replace(/[đĐâÂêÊàÀèÈầẦềỀ]/g, (ch) => TELEX_HEX_MAP[ch] ?? ch);
}

/**
 * Chuẩn hóa địa chỉ MAC về dạng `AA:BB:CC:DD:EE:FF`.
 * Hỗ trợ dấu `:`, `-`, `.` (Cisco), 12 ký tự hex liền nhau, dạng macOS `arp -a` bỏ số 0 đầu (`a:b:cc:...`),
 * và tự khôi phục ký tự bị Unikey/EVKey Telex gõ nhầm (`dd → đ`, `aa → â`, `ee → ê`, `af → à`, `ef → è`).
 * Loại bỏ địa chỉ không hợp lệ, `00:00:00:00:00:00`, broadcast `FF:FF:FF:FF:FF:FF` và địa chỉ multicast.
 */
export function normalizeMac(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = undoVietnameseTelexHex(raw.trim());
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
    // Trường hợp Telex ăn mất một vài dấu `:` (vd `52đ28:ceđ0f` -> `52dd28:cedd0f`): bỏ dấu ngăn cách nếu đủ đúng 12 ký tự hex.
    const compact = trimmed.replace(/[:.\-\s]/g, "");
    if (/^[0-9a-fA-F]{12}$/.test(compact)) {
      parts = compact.match(/.{2}/g) ?? [];
    } else {
      return null;
    }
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

export type RouterApprovalDecision =
  | { allowAttendance: true; routerStatus: "approved" | "legacy"; officeName: string }
  | { allowAttendance: false; routerStatus: "pending" | "rejected"; officeName: null };

/** Kiểm tra cặp tọa độ GPS hợp lệ (loại NaN, vượt biên và tọa độ 0,0). */
export function isValidGps(lat: number | null | undefined, lng: number | null | undefined): boolean {
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

/** Đường dẫn mở trực tiếp tọa độ trên Google Maps để quản trị xác minh đúng vị trí văn phòng. */
export function googleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat.toFixed(6)},${lng.toFixed(6)}`)}`;
}

/**
 * Quyết định có cho phép ghi chấm công từ lượt đồng bộ dựa trên Router Gateway MAC đã được duyệt hay chưa.
 * - Có `gatewayMac` nhưng chưa có trong DB hoặc đang `pending` → chặn chấm công, chờ quản trị duyệt.
 * - `rejected` (ví dụ Wi-Fi nhà riêng/quán cafe) → chặn hoàn toàn.
 * - `approved` → cho phép ghi chấm công với đúng tên văn phòng đã duyệt.
 */
export function resolveRouterDecision(input: {
  gatewayMac: string | null;
  routerRow: { status: string; office_name: string | null } | null;
  fallbackOfficeName: string;
}): RouterApprovalDecision {
  const { gatewayMac, routerRow, fallbackOfficeName } = input;
  if (!gatewayMac) {
    return {
      allowAttendance: true,
      routerStatus: "legacy",
      officeName: fallbackOfficeName.trim() || "Văn phòng",
    };
  }
  if (!routerRow || routerRow.status === "pending") {
    return { allowAttendance: false, routerStatus: "pending", officeName: null };
  }
  if (routerRow.status === "rejected") {
    return { allowAttendance: false, routerStatus: "rejected", officeName: null };
  }
  return {
    allowAttendance: true,
    routerStatus: "approved",
    officeName: routerRow.office_name?.trim() || fallbackOfficeName.trim() || "Văn phòng",
  };
}

/**
 * Tạo 1 tệp cài đặt DUY NHẤT (`cai-dat-cham-cong-wifi.bat`) dùng chung cho MỌI văn phòng (Windows 10/11).
 * Chỉ cần bấm đúp 1 LẦN DUY NHẤT (không cần quyền Admin, không cần Node/Python, không phải mở shell:startup):
 *   1. Tự cài script vào `%LOCALAPPDATA%\HanaPower\wifi-agent.ps1` & tự thay thế bản cũ nếu đang chạy.
 *   2. Tự đăng ký khởi động cùng Windows (`HKCU\...\Run`) qua launcher ẩn (`run-hidden.vbs`, không hiện cửa sổ đen).
 *   3. Tự chạy ngầm ngay lập tức + kiểm tra đồng bộ thử 1 lần để báo kết quả trực tiếp.
 *   4. Tự tạo sẵn tệp `go-bo-cham-cong-wifi.bat` để gỡ sạch khi không dùng nữa.
 */
export function buildWindowsBatScript(appUrl: string, token: string, intervalSeconds = 60): string {
  const cleanUrl = appUrl.replace(/\/+$/, "");
  const safeToken = token.replaceAll("'", "''");
  const safeUrl = cleanUrl.replaceAll("'", "''");
  const interval = Math.max(30, Math.min(600, Math.round(intervalSeconds)));

  return [
    "@echo off",
    "chcp 65001 >nul",
    "title Cai dat HANA Power - Cham cong Wi-Fi tu dong",
    "powershell -NoProfile -ExecutionPolicy Bypass -Command \"$c = Get-Content -LiteralPath '%~f0' -Raw -Encoding UTF8; $m = '###' + 'PS_START###'; $ps = ($c -split $m, 2)[1]; $t = Join-Path $env:TEMP 'hana-wifi-setup.ps1'; Set-Content -LiteralPath $t -Value $ps -Encoding UTF8; & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $t; Remove-Item -LiteralPath $t -Force -ErrorAction SilentlyContinue\"",
    "echo.",
    "pause",
    "exit /b",
    "###PS_START###",
    "$ErrorActionPreference = 'Stop'",
    "$dir = Join-Path $env:LOCALAPPDATA 'HanaPower'",
    "New-Item -ItemType Directory -Force -Path $dir | Out-Null",
    "$agentPath = Join-Path $dir 'wifi-agent.ps1'",
    "$vbsPath = Join-Path $dir 'run-hidden.vbs'",
    "$uninstallPsPath = Join-Path $dir 'uninstall.ps1'",
    "$uninstallPath = Join-Path $dir 'go-bo-cham-cong-wifi.bat'",
    "",
    "# Dung tien trinh agent cu neu dang chay",
    "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*HanaPower*wifi-agent.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
    "",
    "$agentCode = @'",
    `$url = '${safeUrl}/api/attendance/wifi-sync'`,
    `$token = '${safeToken}'`,
    `$interval = ${interval}`,
    "$hostName = $env:COMPUTERNAME",
    "$logFile = Join-Path $env:LOCALAPPDATA 'HanaPower\\wifi-agent.log'",
    "function Write-AgentLog($msg) {",
    "  $line = '[' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '] ' + $msg",
    "  try {",
    "    if ((Test-Path $logFile) -and (Get-Item $logFile).Length -gt 524288) { Remove-Item $logFile -Force -ErrorAction SilentlyContinue }",
    "    Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8",
    "  } catch {}",
    "}",
    "function Get-WinGps {",
    "  try {",
    "    Add-Type -AssemblyName System.Device -ErrorAction Stop",
    "    $w = New-Object System.Device.Location.GeoCoordinateWatcher('Default')",
    "    $w.Start()",
    "    for ($i = 0; $i -lt 25; $i++) {",
    "      if (-not $w.Position.Location.IsUnknown) { break }",
    "      Start-Sleep -Milliseconds 100",
    "    }",
    "    $loc = $w.Position.Location",
    "    $w.Stop(); $w.Dispose()",
    "    if (-not $loc.IsUnknown) {",
    "      return @{ lat = [math]::Round($loc.Latitude, 6); lng = [math]::Round($loc.Longitude, 6); accuracy = [math]::Round($loc.HorizontalAccuracy, 1) }",
    "    }",
    "  } catch {}",
    "  return $null",
    "}",
    "function Invoke-HanaWifiSync {",
    "  $gwRoute = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1",
    "  $gwIp = if ($gwRoute) { $gwRoute.NextHop } else { $null }",
    "  $ipCfg = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -match '^(10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[0-1])\\.)' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1",
    "  if ($ipCfg) {",
    "    $parts = $ipCfg.IPAddress.Split('.')",
    "    $prefix = $parts[0] + '.' + $parts[1] + '.' + $parts[2] + '.'",
    "    $tasks = 1..254 | ForEach-Object { $p = New-Object System.Net.NetworkInformation.Ping; $p.SendPingAsync($prefix + $_, 180) }",
    "    [void][System.Threading.Tasks.Task]::WhenAll($tasks).Wait(2500)",
    "  }",
    "  $devs = @(); $seen = @{}; $gwMac = $null",
    "  foreach ($line in (arp -a)) {",
    "    if ($line -match '(\\d+\\.\\d+\\.\\d+\\.\\d+)\\s+([0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){5})') {",
    "      $ip = $matches[1]; $mac = $matches[2].Replace('-', ':').ToUpper()",
    "      if ($gwIp -and $ip -eq $gwIp) { $gwMac = $mac }",
    "      $first = [int]$ip.Split('.')[0]",
    "      if ($first -lt 224 -and $mac -ne 'FF:FF:FF:FF:FF:FF' -and -not $seen.ContainsKey($mac)) { $seen[$mac] = $true; $devs += @{ ip = $ip; mac = $mac } }",
    "    }",
    "  }",
    "  $gps = Get-WinGps",
    "  $payload = @{ host = $hostName; gatewayIp = $gwIp; gatewayMac = $gwMac; gps = $gps; devices = $devs }",
    "  $body = $payload | ConvertTo-Json -Depth 5 -Compress",
    "  $headers = @{ Authorization = ('Bearer ' + $token); 'Content-Type' = 'application/json' }",
    "  $res = Invoke-RestMethod -Uri $url -Method Post -Headers $headers -Body ([System.Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 20",
    "  if ($res.routerStatus -eq 'pending') { Write-AgentLog ('Cho duyet van phong (Router ' + $gwMac + ')') }",
    "  elseif ($res.routerStatus -eq 'rejected') { Write-AgentLog 'Mang ngoai cong ty (da chan)' }",
    "  else { Write-AgentLog ('[' + $res.office + '] OK: quet ' + $devs.Count + ' thiet bi, khop ' + $res.matched + ' NV') }",
    "  return @{ res = $res; count = $devs.Count; gwMac = $gwMac; hasGps = ($null -ne $gps) }",
    "}",
    "if ($args -contains '-Once') {",
    "  $r = Invoke-HanaWifiSync",
    "  $gpsText = if ($r.hasGps) { 'CO' } else { 'CHUA BAT VI TRI' }",
    "  if ($r.res.routerStatus -eq 'pending') { Write-Host ('  -> Router ' + $r.gwMac + ' da gui len HANA Power (GPS: ' + $gpsText + '). Vao /cham-cong/wifi bam Duyet!') -ForegroundColor Cyan }",
    "  elseif ($r.res.routerStatus -eq 'rejected') { Write-Host '  -> Mang nay da bi chan (mang ngoai cong ty).' -ForegroundColor DarkGray }",
    "  else { Write-Host ('  -> [' + $r.res.office + '] Dong bo OK: quet ' + $r.count + ' thiet bi, khop ' + $r.res.matched + ' nhan vien.') -ForegroundColor Green }",
    "  exit 0",
    "}",
    "while ($true) {",
    "  try { [void](Invoke-HanaWifiSync) } catch { Write-AgentLog ('Loi: ' + $_.Exception.Message) }",
    "  Start-Sleep -Seconds $interval",
    "}",
    "'@",
    "Set-Content -LiteralPath $agentPath -Value $agentCode -Encoding UTF8",
    "",
    "$vbsCode = 'CreateObject(\"WScript.Shell\").Run \"powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"\"' + $agentPath + '\"\"\", 0, False'",
    "Set-Content -LiteralPath $vbsPath -Value $vbsCode -Encoding ASCII",
    "",
    "# Dang ky tu dong chay ngam moi khi bat Windows (khong can quyen Admin)",
    "$runKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'",
    "New-ItemProperty -Path $runKey -Name 'HanaPowerWifiAttendance' -Value ('wscript.exe \"' + $vbsPath + '\"') -PropertyType String -Force | Out-Null",
    "",
    "# Tao san tep go bo sach se",
    "$uninstallPsCode = @'",
    "Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'HanaPowerWifiAttendance' -ErrorAction SilentlyContinue",
    "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*HanaPower*wifi-agent.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
    "Write-Host 'Da tat va go bo tu dong cham cong Wi-Fi HANA Power.' -ForegroundColor Green",
    "'@",
    "Set-Content -LiteralPath $uninstallPsPath -Value $uninstallPsCode -Encoding UTF8",
    "$uninstallBatCode = \"@echo off`r`nchcp 65001 >nul`r`npowershell -NoProfile -ExecutionPolicy Bypass -File `\"$uninstallPsPath`\"`r`npause`r`n\"",
    "Set-Content -LiteralPath $uninstallPath -Value $uninstallBatCode -Encoding ASCII",
    "",
    "Write-Host '=========================================================' -ForegroundColor Cyan",
    "Write-Host '  CAI DAT THANH CONG - HANA POWER CHAM CONG WI-FI TU DONG' -ForegroundColor Green",
    "Write-Host '=========================================================' -ForegroundColor Cyan",
    "Write-Host '  1. Da dang ky TU DONG CHAY NGAM moi khi bat may Windows.'",
    "Write-Host '  2. Khong hien cua so den, khong can mo lai tep nay nua.'",
    "Write-Host ('  3. Thu muc cai dat va go bo: ' + $dir)",
    "Write-Host '  4. Dang kiem tra ket noi lan dau...'",
    "try {",
    "  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $agentPath -Once",
    "} catch {",
    "  Write-Host ('  -> Loi ket noi thu: ' + $_.Exception.Message) -ForegroundColor Yellow",
    "}",
    "Start-Process -FilePath 'wscript.exe' -ArgumentList ('\"' + $vbsPath + '\"')",
    "Write-Host ''",
    "Write-Host 'He thong dang chay ngam. Ban co the DONG cua so nay ngay bay gio!' -ForegroundColor Green",
    "",
  ].join("\r\n");
}
