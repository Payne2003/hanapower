/** Kiểm tra URL endpoint thông báo đẩy: chỉ chấp nhận HTTPS công khai, chặn IP nội bộ / localhost để tránh SSRF. */
export function isSafePushEndpoint(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || !host.includes(".")) return false;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home") ||
    host.endsWith(".arpa")
  ) {
    return false;
  }
  // Chặn IPv6 literal ([::1], [fe80::...], ...) và IPv4 dạng số (127.0.0.1, 10.x, 169.254.x, 192.168.x, ...)
  if (host.startsWith("[") || host.includes(":")) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^0x[0-9a-f]+$/i.test(host) || /^\d+$/.test(host)) return false;
  return true;
}
