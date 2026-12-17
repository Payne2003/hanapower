#!/usr/bin/env node
/**
 * HANA Power — Agent quét Wi-Fi văn phòng (Windows / macOS / Linux / Raspberry Pi)
 * Không cần cài thêm gói npm nào (chỉ dùng thư viện chuẩn của Node.js >= 18).
 *
 * Cách chạy:
 *   HANA_URL="https://hanapower.vercel.app" HANA_WIFI_TOKEN="hpw_..." node scripts/wifi-attendance-agent.mjs
 *
 * Chạy thử 1 lần rồi thoát:
 *   HANA_URL="https://hanapower.vercel.app" HANA_WIFI_TOKEN="hpw_..." node scripts/wifi-attendance-agent.mjs --once
 */

import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const APP_URL = (process.env.HANA_URL || "").trim().replace(/\/+$/, "");
const TOKEN = (process.env.HANA_WIFI_TOKEN || "").trim();
const OFFICE = (process.env.HANA_OFFICE || os.hostname() || "Văn phòng 1").trim();
const INTERVAL_SEC = Math.max(30, Number(process.env.HANA_WIFI_INTERVAL || "60") || 60);
const ONCE = process.argv.includes("--once");

if (!APP_URL || !TOKEN) {
  console.error("Thiếu biến môi trường HANA_URL hoặc HANA_WIFI_TOKEN.");
  console.error('Ví dụ: HANA_URL="https://hanapower.vercel.app" HANA_WIFI_TOKEN="hpw_..." node scripts/wifi-attendance-agent.mjs');
  process.exit(1);
}

function getLocalPrivateSubnets() {
  const subnets = new Set();
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const info of entries || []) {
      if (info.family !== "IPv4" || info.internal) continue;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/.test(info.address)) {
        const parts = info.address.split(".");
        subnets.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
      }
    }
  }
  return Array.from(subnets);
}

async function pingSweep(prefix) {
  const isWin = process.platform === "win32";
  const isMac = process.platform === "darwin";
  const batchSize = 48;
  const ips = Array.from({ length: 254 }, (_, i) => `${prefix}.${i + 1}`);
  for (let i = 0; i < ips.length; i += batchSize) {
    const batch = ips.slice(i, i + batchSize);
    await Promise.all(
      batch.map((ip) => {
        const args = isWin ? ["-n", "1", "-w", "180", ip] : isMac ? ["-c", "1", "-W", "180", ip] : ["-c", "1", "-W", "1", ip];
        return execFileAsync("ping", args, { timeout: 1500 }).catch(() => {});
      }),
    );
  }
}

async function readArpTable() {
  if (process.platform === "linux") {
    try {
      const { stdout } = await execFileAsync("ip", ["neigh", "show"], { timeout: 5000 });
      if (stdout.trim()) return stdout;
    } catch {
      // Fallback sang arp -an
    }
    const { stdout } = await execFileAsync("arp", ["-an"], { timeout: 5000 });
    return stdout;
  }
  const { stdout } = await execFileAsync("arp", ["-a"], { timeout: 5000 });
  return stdout;
}

function normalizeMac(raw) {
  const parts = raw.trim().split(/[:-]/).map((p) => p.padStart(2, "0").toUpperCase());
  if (parts.length !== 6) return null;
  const mac = parts.join(":");
  if (mac === "00:00:00:00:00:00" || mac === "FF:FF:FF:FF:FF:FF") return null;
  if ((Number.parseInt(parts[0], 16) & 1) !== 0) return null;
  return mac;
}

function parseArp(rawOutput) {
  const byMac = new Map();
  for (const line of rawOutput.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /\b(FAILED|INCOMPLETE)\b/i.test(trimmed)) continue;
    const ipMatch = trimmed.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
    const macMatch = trimmed.match(/\b([0-9a-fA-F]{1,2}(?:[:-][0-9a-fA-F]{1,2}){5})\b/);
    if (!ipMatch || !macMatch) continue;
    const ip = ipMatch[1];
    const first = Number(ip.split(".")[0]);
    if (first >= 224 || first === 0 || first === 127) continue;
    const mac = normalizeMac(macMatch[1]);
    if (!mac || byMac.has(mac)) continue;
    const hostMatch = trimmed.match(/^([a-zA-Z0-9._-]+)\s+\(\d{1,3}(?:\.\d{1,3}){3}\)/);
    const hostname = hostMatch && hostMatch[1] !== "?" ? hostMatch[1].replace(/\.local$|\.lan$/i, "") : undefined;
    byMac.set(mac, hostname ? { ip, mac, hostname } : { ip, mac });
  }
  return Array.from(byMac.values());
}

async function getDefaultGatewayIp() {
  try {
    if (process.platform === "linux") {
      const { stdout } = await execFileAsync("ip", ["route", "show", "default"], { timeout: 3000 });
      const m = stdout.match(/default\s+via\s+(\d{1,3}(?:\.\d{1,3}){3})/);
      return m?.[1] || null;
    }
    if (process.platform === "darwin") {
      const { stdout } = await execFileAsync("route", ["-n", "get", "default"], { timeout: 3000 });
      const m = stdout.match(/gateway:\s*(\d{1,3}(?:\.\d{1,3}){3})/);
      return m?.[1] || null;
    }
    const { stdout } = await execFileAsync(
      "powershell",
      ["-NoProfile", "-Command", "(Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object RouteMetric | Select-Object -First 1).NextHop"],
      { timeout: 4000 },
    );
    const m = stdout.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3})$/);
    return m?.[1] || null;
  } catch {
    return null;
  }
}

async function syncOnce() {
  const ts = new Date().toLocaleTimeString("vi-VN", { hour12: false });
  try {
    const gatewayIp = await getDefaultGatewayIp();
    const subnets = getLocalPrivateSubnets();
    for (const subnet of subnets.slice(0, 2)) {
      await pingSweep(subnet);
    }
    const raw = await readArpTable();
    const devices = parseArp(raw);
    const gatewayMac = gatewayIp ? devices.find((d) => d.ip === gatewayIp)?.mac || null : null;
    const res = await fetch(`${APP_URL}/api/attendance/wifi-sync`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        office: process.env.HANA_OFFICE?.trim() || undefined,
        host: os.hostname(),
        gatewayIp,
        gatewayMac,
        devices,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`[${ts}] Lỗi máy chủ (${res.status}):`, data.error || res.statusText);
      return;
    }
    if (data.routerStatus === "pending") {
      console.log(`[${ts}] Router ${gatewayMac ?? ""} đang chờ quản trị duyệt trên /cham-cong/wifi.`);
      return;
    }
    if (data.routerStatus === "rejected") {
      console.log(`[${ts}] Mạng ngoài công ty (đã chặn) — bỏ qua chấm công.`);
      return;
    }
    const label = data.office || OFFICE;
    console.log(
      `[${ts}] [${label}] Đồng bộ OK: quét ${devices.length} thiết bị, khớp ${data.matched ?? 0} nhân viên (+${data.checkedIn ?? 0} vào, ${data.checkedOut ?? 0} ra).`,
    );
  } catch (err) {
    console.error(`[${ts}] Lỗi đồng bộ:`, err instanceof Error ? err.message : String(err));
  }
}

console.log(`HANA Power Wi-Fi Agent đang chạy → ${APP_URL} (chu kỳ ${INTERVAL_SEC}s)`);
await syncOnce();
if (!ONCE) {
  setInterval(syncOnce, INTERVAL_SEC * 1000);
}
