"use client";

import { useActionState, useState, useTransition } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  MapPin,
  Monitor,
  Power,
  RefreshCw,
  ShieldCheck,
  ShieldX,
  Smartphone,
  Trash2,
  Wifi,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import {
  buildWindowsBatScript,
  googleMapsUrl,
  guessDeviceKind,
  isRandomizedMac,
  isValidGps,
  normalizeMac,
} from "@/lib/wifi-attendance";
import {
  approveOfficeRouterAction,
  assignWifiDeviceAction,
  clearOvernightFlagAction,
  deleteOfficeRouterAction,
  deleteWifiDeviceAction,
  regenerateWifiTokenAction,
  rejectOfficeRouterAction,
  saveWifiConfigAction,
  toggleWifiDeviceAction,
} from "./actions";

export type WifiConfigDto = {
  enabled: boolean;
  block_overnight: boolean;
  office_ssid: string;
  sync_token_preview: string | null;
  min_checkout_minutes: number;
  active_start_time: string;
  active_end_time: string;
  last_sync_at: string | null;
  last_sync_host: string | null;
  last_sync_count: number;
};

export type StaffWifiDeviceDto = {
  id: string;
  user_id: string;
  user_name: string;
  mac_address: string;
  device_label: string | null;
  is_active: boolean;
  last_seen_at: string | null;
  overnight_seen_date: string | null;
  overnight_seen_at: string | null;
};

export type SeenWifiDeviceDto = {
  mac_address: string;
  ip_address: string | null;
  hostname: string | null;
  office_name: string | null;
  last_seen_at: string;
};

export type OfficeAgentDto = {
  office_name: string;
  host_name: string | null;
  last_sync_at: string;
  last_sync_count: number;
};

export type OfficeRouterDto = {
  gateway_mac: string;
  gateway_ip: string | null;
  office_name: string | null;
  status: "pending" | "approved" | "rejected";
  latitude: number | null;
  longitude: number | null;
  gps_accuracy: number | null;
  last_host_name: string | null;
  last_sync_at: string;
  last_sync_count: number;
};

function fmtDateTime(iso: string | null, tz: string): string {
  if (!iso) return "Chưa thấy";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: tz,
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

export function WifiConfigPanel({
  config,
  devices,
  unassignedSeen,
  officeAgents,
  routers,
  people,
  today,
  timezone,
  canManage,
}: {
  config: WifiConfigDto;
  devices: StaffWifiDeviceDto[];
  unassignedSeen: SeenWifiDeviceDto[];
  officeAgents: OfficeAgentDto[];
  routers: OfficeRouterDto[];
  people: [string, string][];
  today: string;
  timezone: string;
  canManage: boolean;
}) {
  const [cfgState, cfgAction, cfgPending] = useActionState(saveWifiConfigAction, null);
  const [assignState, assignAction, assignPending] = useActionState(assignWifiDeviceAction, null);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [routerNameDraft, setRouterNameDraft] = useState<Record<string, string>>({});
  const [manualMacInput, setManualMacInput] = useState("");
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [quickAssignUser, setQuickAssignUser] = useState<Record<string, string>>({});
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const origin = typeof window !== "undefined" ? window.location.origin : "https://hanapower.vercel.app";

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn clipboard
    }
  };

  const handleRegenerateToken = () => {
    if (
      config.sync_token_preview &&
      !window.confirm("Tạo khóa mới sẽ làm khóa cũ ngừng hoạt động ngay. Bạn cần tải lại tệp chạy trên các máy tính văn phòng. Tiếp tục?")
    ) {
      return;
    }
    setTokenError(null);
    startTransition(async () => {
      const res = await regenerateWifiTokenAction();
      if (!res.ok) {
        setTokenError(res.error);
        return;
      }
      setFreshToken(res.data?.token ?? null);
    });
  };

  const handleDownloadWindowsBat = () => {
    if (!freshToken) return;
    const content = buildWindowsBatScript(origin, freshToken, 60);
    const blob = new Blob([content], { type: "application/bat;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "cai-dat-cham-cong-wifi.bat";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleQuickAssign = (seen: SeenWifiDeviceDto) => {
    const userId = quickAssignUser[seen.mac_address];
    if (!userId) {
      setActionMsg({ ok: false, text: "Chọn nhân viên trước khi bấm Gán." });
      return;
    }
    const fd = new FormData();
    fd.set("user_id", userId);
    fd.set("mac_address", seen.mac_address);
    fd.set("device_label", seen.hostname || "Điện thoại cá nhân");
    setActionMsg(null);
    startTransition(async () => {
      const res = await assignWifiDeviceAction(null, fd);
      setActionMsg({ ok: res.ok, text: res.ok ? (res.message ?? "Đã gán thiết bị.") : res.error });
    });
  };

  const handleToggleDevice = (device: StaffWifiDeviceDto) => {
    setActionMsg(null);
    startTransition(async () => {
      const res = await toggleWifiDeviceAction(device.id, !device.is_active);
      if (!res.ok) setActionMsg({ ok: false, text: res.error });
    });
  };

  const handleClearOvernight = (device: StaffWifiDeviceDto) => {
    setActionMsg(null);
    startTransition(async () => {
      const res = await clearOvernightFlagAction(device.id);
      setActionMsg({ ok: res.ok, text: res.ok ? (res.message ?? "Đã bỏ chặn hôm nay.") : res.error });
    });
  };

  const handleDeleteDevice = (device: StaffWifiDeviceDto) => {
    if (!window.confirm(`Xóa thiết bị ${device.mac_address} của ${device.user_name}?`)) return;
    setActionMsg(null);
    startTransition(async () => {
      const res = await deleteWifiDeviceAction(device.id);
      if (!res.ok) setActionMsg({ ok: false, text: res.error });
    });
  };

  const handleApproveRouter = (router: OfficeRouterDto, fallbackIndex: number) => {
    const name = (routerNameDraft[router.gateway_mac] ?? router.office_name ?? `Văn phòng ${fallbackIndex}`).trim();
    if (!name) {
      setActionMsg({ ok: false, text: "Nhập tên văn phòng trước khi duyệt." });
      return;
    }
    setActionMsg(null);
    startTransition(async () => {
      const res = await approveOfficeRouterAction(router.gateway_mac, name);
      setActionMsg({ ok: res.ok, text: res.ok ? (res.message ?? "Đã duyệt văn phòng.") : res.error });
    });
  };

  const handleRejectRouter = (router: OfficeRouterDto) => {
    if (!window.confirm(`Chặn mạng ${router.gateway_mac}? Các máy nối mạng này sẽ không ghi chấm công.`)) return;
    setActionMsg(null);
    startTransition(async () => {
      const res = await rejectOfficeRouterAction(router.gateway_mac);
      setActionMsg({ ok: res.ok, text: res.ok ? (res.message ?? "Đã chặn mạng ngoài.") : res.error });
    });
  };

  const handleDeleteRouter = (router: OfficeRouterDto) => {
    if (!window.confirm(`Xóa Router ${router.gateway_mac}?`)) return;
    setActionMsg(null);
    startTransition(async () => {
      const res = await deleteOfficeRouterAction(router.gateway_mac);
      setActionMsg({ ok: res.ok, text: res.ok ? (res.message ?? "Đã xóa Router.") : res.error });
    });
  };

  const nodeCommand = freshToken
    ? `HANA_URL="${origin}" HANA_WIFI_TOKEN="${freshToken}" node scripts/wifi-attendance-agent.mjs`
    : `HANA_URL="${origin}" HANA_WIFI_TOKEN="<DÁN_KHÓA_CỦA_BẠN>" node scripts/wifi-attendance-agent.mjs`;

  const pendingRouters = routers.filter((r) => r.status === "pending");
  const approvedRouters = routers.filter((r) => r.status === "approved");
  const rejectedRouters = routers.filter((r) => r.status === "rejected");

  return (
    <div className="flex flex-col gap-5">
      {/* Bước 1: Cấu hình chung & khóa kết nối */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wifi className="size-4 text-primary" aria-hidden />
              1. Cấu hình chấm công Wi-Fi
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <form action={cfgAction} className="flex flex-col gap-4">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={config.enabled}
                  disabled={!canManage}
                  className="size-4 accent-primary"
                />
                Bật tự động chấm công khi điện thoại nhân viên nối Wi-Fi công ty
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  name="block_overnight"
                  defaultChecked={config.block_overnight}
                  disabled={!canManage}
                  className="mt-0.5 size-4 accent-primary"
                />
                <span>
                  <span className="font-medium">Chặn tự ghi giờ vào nếu điện thoại ở lại qua đêm (01:00–05:30)</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Phát hiện máy bị bỏ quên hoặc ở lại văn phòng xuyên đêm: hiện cảnh báo vàng, buộc bấm Chấm công vào tay (nếu hôm sau làm việc; giờ ra vẫn tự ghi).
                  </span>
                </span>
              </label>

              <Field
                label="Tên Wi-Fi công ty (SSID)"
                htmlFor="office_ssid"
                hint="Hiển thị để nhắc nhân viên chọn đúng mạng Wi-Fi văn phòng."
              >
                <Input
                  id="office_ssid"
                  name="office_ssid"
                  defaultValue={config.office_ssid}
                  placeholder="Ví dụ: HANA_MEDIA_OFFICE"
                  disabled={!canManage}
                />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Khung giờ bắt đầu" htmlFor="active_start_time" hint="Chặn ghi nhầm nửa đêm">
                  <Input
                    id="active_start_time"
                    name="active_start_time"
                    type="time"
                    defaultValue={config.active_start_time}
                    disabled={!canManage}
                    required
                  />
                </Field>
                <Field label="Khung giờ kết thúc" htmlFor="active_end_time" hint="Mặc định 22:00">
                  <Input
                    id="active_end_time"
                    name="active_end_time"
                    type="time"
                    defaultValue={config.active_end_time}
                    disabled={!canManage}
                    required
                  />
                </Field>
              </div>

              <Field
                label="Tối thiểu sau giờ vào mới ghi giờ ra (phút)"
                htmlFor="min_checkout_minutes"
                hint="Mặc định 10 phút: điện thoại rời Wi-Fi văn phòng thì giờ ra chốt ở phút cuối cùng còn kết nối."
              >
                <Input
                  id="min_checkout_minutes"
                  name="min_checkout_minutes"
                  type="number"
                  min={0}
                  max={480}
                  defaultValue={config.min_checkout_minutes}
                  disabled={!canManage}
                  required
                />
              </Field>

              {cfgState ? (
                <Alert tone={cfgState.ok ? "success" : "error"}>
                  {cfgState.ok ? cfgState.message : cfgState.error}
                </Alert>
              ) : null}

              {canManage ? (
                <div>
                  <Button type="submit" disabled={cfgPending}>
                    {cfgPending ? "Đang lưu…" : "Lưu cấu hình"}
                  </Button>
                </div>
              ) : null}
            </form>
          </CardContent>
        </Card>

        {/* Bước 2: Khóa kết nối & tải 1 tệp chạy duy nhất cho mọi máy / mọi văn phòng */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" aria-hidden />
              2. Tải 1 tệp chạy duy nhất cho mọi văn phòng
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p className="text-muted-foreground">
              Cài <strong>cùng 1 tệp này</strong> lên 2–3 máy tính bất kỳ ở <strong>mỗi văn phòng</strong> để dự phòng chéo. Máy tự quét <strong>tọa độ GPS + mã Router</strong> gửi về mục <em>Duyệt văn phòng</em> bên dưới — xách máy ra ngoài công ty sẽ tự động bị chặn, không bao giờ chấm công nhầm.
            </p>

            <div className="rounded-xl p-3 [background:var(--recessed-background)] shadow-[var(--inset-shadow)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-muted-foreground">Khóa kết nối hiện tại</p>
                  <p className="font-mono text-xs font-medium">
                    {config.sync_token_preview ?? "Chưa tạo khóa"}
                  </p>
                </div>
                {canManage ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={config.sync_token_preview ? "outline" : "default"}
                    onClick={handleRegenerateToken}
                    disabled={isPending}
                  >
                    <RefreshCw className="size-3.5" aria-hidden />
                    {config.sync_token_preview ? "Tạo khóa mới" : "Tạo khóa kết nối"}
                  </Button>
                ) : null}
              </div>
            </div>

            {tokenError ? <Alert tone="error">{tokenError}</Alert> : null}

            {freshToken ? (
              <div className="flex flex-col gap-2.5 rounded-xl border border-emerald-300/60 bg-emerald-50/70 p-3 dark:border-emerald-800 dark:bg-emerald-950/30">
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Khóa mới (chỉ hiện 1 lần — tải tệp chạy dùng chung cho cả 2 văn phòng ngay):
                </p>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded bg-background/80 px-2 py-1 font-mono text-xs">
                    {freshToken}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyText("token", freshToken)}
                  >
                    {copiedKey === "token" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    {copiedKey === "token" ? "Đã chép" : "Chép"}
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={handleDownloadWindowsBat}>
                    <Download className="size-3.5" aria-hidden />
                    Tải bộ cài Windows (.bat — bấm 1 lần tự chạy ngầm)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyText("cmd", nodeCommand)}
                  >
                    {copiedKey === "cmd" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    {copiedKey === "cmd" ? "Đã chép lệnh" : "Chép lệnh Mac/Linux"}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Chỉ cần <strong>bấm đúp đúng 1 lần duy nhất</strong> trên 2–3 máy tính ở mỗi văn phòng: tệp tự đăng ký khởi động cùng Windows và chạy ngầm hoàn toàn (không hiện cửa sổ đen, không cần mở <code>shell:startup</code>).
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Bấm <strong>{config.sync_token_preview ? "Tạo khóa mới" : "Tạo khóa kết nối"}</strong> để tải bộ cài 1-bấm <code>cai-dat-cham-cong-wifi.bat</code> (tự chạy ngầm cùng Windows, không cần cài Node/Python).
              </p>
            )}

            <div className="rounded-xl border bg-muted/30 p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">Trạng thái đồng bộ các văn phòng đã duyệt:</p>
              {officeAgents.length > 0 ? (
                <ul className="mt-1.5 flex flex-col gap-1">
                  {officeAgents.map((a) => (
                    <li key={a.office_name} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {a.office_name}
                        {a.host_name && a.host_name !== a.office_name ? ` (${a.host_name})` : ""}
                      </span>
                      <span className="tabular-nums">
                        {fmtDateTime(a.last_sync_at, timezone)} · {a.last_sync_count} thiết bị
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1">
                  Chưa có văn phòng nào đồng bộ. Chạy tệp <code>.bat</code> rồi duyệt Router ở mục bên dưới.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Duyệt văn phòng theo GPS + Router Gateway MAC */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MapPin className="size-4 text-primary" aria-hidden />
            Duyệt văn phòng theo GPS &amp; Router Wi-Fi ({approvedRouters.length} đã duyệt
            {pendingRouters.length > 0 ? ` · ${pendingRouters.length} chờ duyệt` : ""})
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          {pendingRouters.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                Văn phòng / Router mới đang chờ quản trị duyệt ({pendingRouters.length})
              </p>
              {pendingRouters.map((r, idx) => {
                const hasGps = isValidGps(r.latitude, r.longitude);
                const suggestedName =
                  routerNameDraft[r.gateway_mac] ??
                  r.office_name ??
                  `Văn phòng ${approvedRouters.length + idx + 1}`;
                return (
                  <div
                    key={r.gateway_mac}
                    className="flex flex-col gap-3 rounded-xl border border-amber-300/70 bg-amber-50/50 p-3.5 dark:border-amber-800 dark:bg-amber-950/20 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold">{r.gateway_mac}</span>
                        {r.gateway_ip ? <span className="font-mono text-xs text-muted-foreground">({r.gateway_ip})</span> : null}
                        {r.last_host_name ? (
                          <span className="text-xs text-muted-foreground">· Máy gửi: <strong>{r.last_host_name}</strong></span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>Thấy lúc {fmtDateTime(r.last_sync_at, timezone)} · {r.last_sync_count} thiết bị</span>
                        {hasGps ? (
                          <a
                            href={googleMapsUrl(r.latitude!, r.longitude!)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                          >
                            <MapPin className="size-3.5" aria-hidden />
                            Xem vị trí GPS trên Google Maps
                            {r.gps_accuracy ? ` (±${Math.round(r.gps_accuracy)}m)` : ""}
                            <ExternalLink className="size-3" aria-hidden />
                          </a>
                        ) : (
                          <span>· Máy gửi chưa bật Vị trí (Windows Location)</span>
                        )}
                      </div>
                    </div>
                    {canManage ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          aria-label={`Tên văn phòng cho Router ${r.gateway_mac}`}
                          value={suggestedName}
                          onChange={(e) =>
                            setRouterNameDraft((prev) => ({ ...prev, [r.gateway_mac]: e.target.value }))
                          }
                          placeholder="Ví dụ: Văn phòng 1"
                          className="h-9 w-44 bg-background text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={isPending}
                          onClick={() => handleApproveRouter(r, approvedRouters.length + idx + 1)}
                        >
                          <ShieldCheck className="size-3.5" aria-hidden />
                          Duyệt văn phòng
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => handleRejectRouter(r)}
                        >
                          <ShieldX className="size-3.5" aria-hidden />
                          Từ chối (Chặn)
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {approvedRouters.length === 0 && pendingRouters.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Chưa có Router văn phòng nào. Hãy tải tệp <code>cai-dat-cham-cong-wifi.bat</code> và bấm đúp 1 lần trên máy tính ở Văn phòng 1 và Văn phòng 2 — hệ thống sẽ tự gửi mã Router + tọa độ GPS về đây để bạn xem trên Google Maps và bấm Duyệt.
            </p>
          ) : null}

          {approvedRouters.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Văn phòng đã duyệt</th>
                    <th className="py-2 pr-3">Router Gateway MAC</th>
                    <th className="py-2 pr-3">Vị trí GPS</th>
                    <th className="py-2 pr-3">Đồng bộ gần nhất</th>
                    {canManage ? <th className="py-2 text-right">Thao tác</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {approvedRouters.map((r) => {
                    const hasGps = isValidGps(r.latitude, r.longitude);
                    return (
                      <tr key={r.gateway_mac} className="border-b last:border-0">
                        <td className="py-2.5 pr-3 font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            <ShieldCheck className="size-4 text-emerald-600" aria-hidden />
                            {r.office_name || "Văn phòng"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                          {r.gateway_mac}
                          {r.last_host_name ? <div className="font-sans">Máy: {r.last_host_name}</div> : null}
                        </td>
                        <td className="py-2.5 pr-3 text-xs">
                          {hasGps ? (
                            <a
                              href={googleMapsUrl(r.latitude!, r.longitude!)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              <MapPin className="size-3.5" aria-hidden />
                              Google Maps
                              <ExternalLink className="size-3" aria-hidden />
                            </a>
                          ) : (
                            <span className="text-muted-foreground">Không có GPS</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-xs tabular-nums text-muted-foreground">
                          {fmtDateTime(r.last_sync_at, timezone)} · {r.last_sync_count} thiết bị
                        </td>
                        {canManage ? (
                          <td className="py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isPending}
                                onClick={() => handleRejectRouter(r)}
                              >
                                Chặn
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                disabled={isPending}
                                onClick={() => handleDeleteRouter(r)}
                              >
                                Xóa
                              </Button>
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {rejectedRouters.length > 0 ? (
            <details className="rounded-xl border bg-muted/20 px-3.5 py-2.5 text-xs">
              <summary className="cursor-pointer font-medium text-muted-foreground">
                Mạng ngoài công ty đã chặn ({rejectedRouters.length}) — tự bỏ qua, không ghi chấm công
              </summary>
              <ul className="mt-2.5 flex flex-col gap-2">
                {rejectedRouters.map((r) => (
                  <li key={r.gateway_mac} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                    <div>
                      <span className="font-mono font-semibold">{r.gateway_mac}</span>
                      {r.last_host_name ? <span className="text-muted-foreground"> · Máy: {r.last_host_name}</span> : null}
                      {isValidGps(r.latitude, r.longitude) ? (
                        <>
                          {" · "}
                          <a
                            href={googleMapsUrl(r.latitude!, r.longitude!)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            Xem Google Maps
                          </a>
                        </>
                      ) : null}
                    </div>
                    {canManage ? (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() => handleApproveRouter(r, approvedRouters.length + 1)}
                        >
                          Duyệt lại
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          disabled={isPending}
                          onClick={() => handleDeleteRouter(r)}
                        >
                          Xóa
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </CardContent>
      </Card>

      {/* Nhắc quan trọng: chỉ gán điện thoại, không gán PC để ở công ty */}
      <Alert tone="warning">
        <strong>Lưu ý quan trọng:</strong> Chỉ gán <strong>điện thoại cá nhân</strong> đi theo người (đến bất kỳ văn phòng nào → tự ghi giờ vào; ra khỏi văn phòng → tự chốt giờ ra).{" "}
        <strong>Không gán máy tính để cố định ở văn phòng</strong> vì máy tính nối mạng 24/7 sẽ làm sai giờ công. Mỗi nhân viên chỉ cần tắt <em>&ldquo;Địa chỉ Wi-Fi riêng tư / MAC ngẫu nhiên&rdquo;</em> 1 lần duy nhất cho Wi-Fi ở các văn phòng
        {config.office_ssid ? ` (${config.office_ssid})` : ""}.
      </Alert>

      {actionMsg ? (
        <Alert tone={actionMsg.ok ? "success" : "error"}>{actionMsg.text}</Alert>
      ) : null}

      {/* Bước 3: Thiết bị đang kết nối Wi-Fi công ty (chưa gán) */}
      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Smartphone className="size-4 text-primary" aria-hidden />
              3. Thiết bị đang nối Wi-Fi công ty (chưa gán nhân viên) — {unassignedSeen.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {unassignedSeen.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Chưa thấy thiết bị mới. Hãy chạy tệp <code>.bat</code> trên máy tính ở các văn phòng rồi tải lại trang — mọi điện thoại đang nối Wi-Fi sẽ tự hiện ở đây để bạn gán chỉ bằng 1 bấm.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Thiết bị / Địa chỉ MAC</th>
                      <th className="py-2 pr-3">Văn phòng / IP</th>
                      <th className="py-2 pr-3">Thấy gần nhất</th>
                      <th className="py-2 pr-3">Gán cho nhân viên</th>
                      <th className="py-2 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unassignedSeen.map((s) => {
                      const kind = guessDeviceKind(s.hostname);
                      const randomMac = isRandomizedMac(s.mac_address);
                      return (
                        <tr key={s.mac_address} className="border-b last:border-0">
                          <td className="py-2.5 pr-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {kind === "computer" ? (
                                <Monitor className="size-4 text-amber-600" aria-hidden />
                              ) : (
                                <Smartphone className="size-4 text-muted-foreground" aria-hidden />
                              )}
                              <span className="font-mono text-xs font-semibold">{s.mac_address}</span>
                              {s.hostname ? <span className="text-xs text-muted-foreground">({s.hostname})</span> : null}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              {kind === "computer" ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-300">
                                  <AlertTriangle className="size-3" aria-hidden />
                                  Có vẻ là máy tính — không nên gán
                                </span>
                              ) : null}
                              {randomMac ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-300">
                                  MAC ngẫu nhiên (nhắc tắt Địa chỉ riêng tư)
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                            {s.office_name ? <div className="font-medium text-foreground">{s.office_name}</div> : null}
                            <div className="font-mono">{s.ip_address ?? "—"}</div>
                          </td>
                          <td className="py-2.5 pr-3 text-xs tabular-nums text-muted-foreground">
                            {fmtDateTime(s.last_seen_at, timezone)}
                          </td>
                          <td className="py-2.5 pr-3">
                            <Select
                              aria-label={`Chọn nhân viên cho ${s.mac_address}`}
                              value={quickAssignUser[s.mac_address] ?? ""}
                              onChange={(e) =>
                                setQuickAssignUser((prev) => ({ ...prev, [s.mac_address]: e.target.value }))
                              }
                              className="h-9 min-w-44 text-xs"
                            >
                              <option value="">-- Chọn nhân viên --</option>
                              {people.map(([id, name]) => (
                                <option key={id} value={id}>
                                  {name}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className="py-2.5 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="soft"
                              disabled={isPending || !quickAssignUser[s.mac_address]}
                              onClick={() => handleQuickAssign(s)}
                            >
                              Gán điện thoại
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Bước 4: Danh sách điện thoại nhân viên đã gán + form thêm tay */}
      <Card>
        <CardHeader>
          <CardTitle>Điện thoại nhân viên đã đăng ký ({devices.length})</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {devices.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có điện thoại nào được gán cho nhân viên.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Nhân viên</th>
                    <th className="py-2 pr-3">Thiết bị &amp; MAC</th>
                    <th className="py-2 pr-3">Thấy gần nhất</th>
                    <th className="py-2 pr-3">Trạng thái</th>
                    {canManage ? <th className="py-2 text-right">Thao tác</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {devices.map((d) => {
                    const randomMac = isRandomizedMac(d.mac_address);
                    const overnightToday = d.overnight_seen_date === today;
                    return (
                      <tr key={d.id} className="border-b last:border-0">
                        <td className="py-2.5 pr-3 font-medium">{d.user_name}</td>
                        <td className="py-2.5 pr-3">
                          <div className="font-mono text-xs font-semibold">{d.mac_address}</div>
                          {d.device_label ? (
                            <div className="text-xs text-muted-foreground">{d.device_label}</div>
                          ) : null}
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {overnightToday ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-300">
                                <AlertTriangle className="size-3" aria-hidden />
                                Qua đêm tại văn phòng ({fmtDateTime(d.overnight_seen_at, timezone)})
                                {config.block_overnight ? " · Đã chặn tự vào hôm nay" : ""}
                              </span>
                            ) : null}
                            {randomMac ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-300">
                                <AlertTriangle className="size-3" aria-hidden />
                                MAC ngẫu nhiên — có thể tự đổi sau vài ngày
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-xs tabular-nums text-muted-foreground">
                          {fmtDateTime(d.last_seen_at, timezone)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={
                              d.is_active
                                ? "rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-300"
                                : "rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border"
                            }
                          >
                            {d.is_active ? "Đang theo dõi" : "Tạm tắt"}
                          </span>
                        </td>
                        {canManage ? (
                          <td className="py-2.5 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {overnightToday ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="soft"
                                  disabled={isPending}
                                  onClick={() => handleClearOvernight(d)}
                                >
                                  Bỏ chặn hôm nay
                                </Button>
                              ) : null}
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isPending}
                                onClick={() => handleToggleDevice(d)}
                                title={d.is_active ? "Tạm tắt" : "Bật lại"}
                              >
                                <Power className="size-3.5" aria-hidden />
                                {d.is_active ? "Tắt" : "Bật"}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                disabled={isPending}
                                onClick={() => handleDeleteDevice(d)}
                              >
                                <Trash2 className="size-3.5" aria-hidden />
                                Xóa
                              </Button>
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {canManage ? (
            <form action={assignAction} className="grid gap-3 border-t pt-4 md:grid-cols-4 md:items-end">
              <Field label="Nhân viên" htmlFor="manual_user_id">
                <Select id="manual_user_id" name="user_id" required>
                  <option value="">-- Chọn nhân viên --</option>
                  {people.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Địa chỉ MAC điện thoại"
                htmlFor="manual_mac"
                hint={
                  manualMacInput.trim()
                    ? (() => {
                        const norm = normalizeMac(manualMacInput);
                        if (!norm) return "Chưa đủ 12 ký tự hex (vd AA:BB:CC:DD:EE:FF).";
                        return isRandomizedMac(norm)
                          ? `Chuẩn hóa: ${norm} · ⚠️ MAC ngẫu nhiên (nhắc tắt Địa chỉ Wi-Fi riêng tư)`
                          : `Chuẩn hóa: ${norm}`;
                      })()
                    : "Tự sửa lỗi gõ Unikey (đ→dd, â→aa, ê→ee)."
                }
              >
                <Input
                  id="manual_mac"
                  name="mac_address"
                  value={manualMacInput}
                  onChange={(e) => setManualMacInput(e.target.value)}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  required
                />
              </Field>
              <Field label="Tên gợi nhớ" htmlFor="manual_label">
                <Input id="manual_label" name="device_label" placeholder="Ví dụ: iPhone 15 - Minh" />
              </Field>
              <div>
                <Button type="submit" disabled={assignPending} className="w-full">
                  {assignPending ? "Đang lưu…" : "Thêm điện thoại"}
                </Button>
              </div>
              {assignState ? (
                <div className="md:col-span-4">
                  <Alert tone={assignState.ok ? "success" : "error"}>
                    {assignState.ok ? assignState.message : assignState.error}
                  </Alert>
                </div>
              ) : null}
            </form>
          ) : null}
        </CardContent>
      </Card>

      {/* Hướng dẫn nhanh 1 lần cho nhân viên */}
      <Card>
        <CardHeader>
          <CardTitle>Hướng dẫn tắt MAC ngẫu nhiên cho nhân viên (chỉ làm 1 lần duy nhất)</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm text-muted-foreground md:grid-cols-2">
          <div className="rounded-xl p-3.5 [background:var(--recessed-background)] shadow-[var(--inset-shadow)]">
            <p className="font-semibold text-foreground">Trên iPhone (iOS)</p>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              <li>Mở <strong>Cài đặt → Wi-Fi</strong>, bấm chữ <strong>(i)</strong> cạnh Wi-Fi công ty.</li>
              <li>Mục <strong>Địa chỉ Wi-Fi riêng tư</strong> chọn <strong>Tắt (Off)</strong> (hoặc Cố định).</li>
              <li>Xem dòng <strong>Địa chỉ Wi-Fi</strong> bên dưới (dạng <code>AA:BB:CC:...</code>) để đối chiếu với nhân sự.</li>
            </ol>
          </div>
          <div className="rounded-xl p-3.5 [background:var(--recessed-background)] shadow-[var(--inset-shadow)]">
            <p className="font-semibold text-foreground">Trên Android (Samsung / Xiaomi / OPPO…)</p>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              <li>Mở <strong>Cài đặt → Wi-Fi</strong>, bấm bánh răng cạnh Wi-Fi công ty.</li>
              <li>Chọn <strong>Quyền riêng tư / Loại địa chỉ MAC → Dùng MAC của điện thoại</strong>.</li>
              <li>Ngắt rồi kết nối lại Wi-Fi công ty là xong — từ hôm sau cứ đến công ty là tự chấm công.</li>
            </ol>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
