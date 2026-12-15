// Cấu hình đọc lúc chạy (runtime), để CÙNG một bản build dùng được cho cloud và tại văn phòng.
// Không dùng NEXT_PUBLIC_* cho địa chỉ Supabase vì chúng bị "đóng băng" lúc build.

export type PublicEnv = {
  supabaseUrl: string;
  supabaseAnonKey: string;
};

function first(...values: (string | undefined)[]) {
  return values.find((v) => v && v.trim().length > 0)?.trim();
}

/** Địa chỉ Supabase mà TRÌNH DUYỆT dùng. Có thể là "same-origin" (gateway LAN định tuyến /auth, /rest...). */
export function getPublicEnv(): PublicEnv {
  const supabaseUrl = first(process.env.SUPABASE_PUBLIC_URL, process.env.NEXT_PUBLIC_SUPABASE_URL);
  const supabaseAnonKey = first(process.env.SUPABASE_ANON_KEY, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Thiếu SUPABASE_PUBLIC_URL / SUPABASE_ANON_KEY. Xem .env.example.");
  }
  return { supabaseUrl, supabaseAnonKey };
}

/**
 * Máy chủ STUN/TURN cho cuộc gọi trong Trò chuyện. Mặc định chỉ dùng STUN công cộng (đủ cho đa số mạng gia đình / 4G).
 * Mạng công ty chặn kết nối trực tiếp thì cần thêm TURN: TURN_URLS (cách nhau bởi dấu phẩy), TURN_USERNAME, TURN_CREDENTIAL.
 */
export function getIceServers(): { urls: string[]; username?: string; credential?: string }[] {
  const list = (v: string | undefined) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const stun = list(process.env.STUN_URLS);
  const servers: { urls: string[]; username?: string; credential?: string }[] = [{ urls: stun.length ? stun : ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  const turn = list(process.env.TURN_URLS);
  if (turn.length) servers.push({ urls: turn, username: first(process.env.TURN_USERNAME), credential: first(process.env.TURN_CREDENTIAL) });
  return servers;
}

/** Địa chỉ Supabase mà MÁY CHỦ Next.js dùng (có thể là địa chỉ nội bộ Docker). */
export function getServerSupabaseUrl(): string {
  return first(process.env.SUPABASE_INTERNAL_URL) ?? getPublicEnv().supabaseUrl;
}

export function getServiceRoleKey(): string | undefined {
  return first(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/** Tên cookie phiên cố định: không phụ thuộc tên miền Supabase (nội bộ/công khai khác nhau vẫn dùng chung phiên). */
export const AUTH_COOKIE_NAME = "sb-hanapower-auth-token";

/**
 * Cookie phiên có cờ Secure hay không. Secure bắt buộc HTTPS: bật khi địa chỉ Supabase là https
 * (cloud, tại văn phòng sau gateway). Khi chạy trên một máy Windows phục vụ mạng LAN qua http://IP:3000
 * thì phải tắt, nếu không máy nhân viên không lưu được phiên đăng nhập. Ghi đè bằng COOKIE_SECURE=true|false.
 */
export function cookieSecure(): boolean {
  const v = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (v === "true") return true;
  if (v === "false") return false;
  return process.env.NODE_ENV === "production" && getPublicEnv().supabaseUrl.startsWith("https://");
}
