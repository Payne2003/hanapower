"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

type Overview = { conversations?: Record<string, number>; archived?: number; messages?: number; messages_24h?: number; files?: number; file_bytes?: number; online_now?: number };
type Channel = { id: string; name: string; kind: string; visibility: string; archived: boolean; members: number; owner: string | null; last_at: string | null };
type Settings = { retention_days: number | null; allow_export: boolean };
type Audit = { at: string; action: string; actor: string | null; details: Record<string, unknown> };
const KIND: Record<string, string> = { channel: "Kênh", announcement: "Thông báo", group: "Nhóm", direct: "Trực tiếp" };

async function rpc(fn: string, args: Record<string, unknown> = {}): Promise<{ data?: unknown; error?: string }> {
  const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fn, args }) });
  const j = await r.json().catch(() => ({})); return r.ok ? { data: j.data } : { error: j.error ?? "Có lỗi xảy ra" };
}

export function AdminCenter({ overview, channels, settings, audit }: { overview: Overview; channels: Channel[]; settings: Settings; audit: Audit[] }) {
  const router = useRouter(); const [days, setDays] = useState(settings.retention_days ? String(settings.retention_days) : ""); const [exp, setExp] = useState(settings.allow_export); const [msg, setMsg] = useState<string | null>(null);
  const stat = (label: string, v: number | string | undefined) => <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold">{v ?? 0}</p></div>;
  const save = async () => { const n = days.trim() ? Number(days) : null; const r = await rpc("chat_admin_save_settings", { p_retention_days: n, p_allow_export: exp }); setMsg(r.error ?? "Đã lưu chính sách"); router.refresh(); };
  const purge = async () => {
    if (!confirm("Xóa nội dung tin nhắn và tệp quá hạn theo chính sách lưu giữ? Không thể hoàn tác.")) return;
    const r = await rpc("chat_admin_purge"); const d = r.data as { messages: number; files: number } | undefined; setMsg(r.error ?? `Đã dọn ${d?.messages ?? 0} tin nhắn và ${d?.files ?? 0} tệp`); router.refresh();
  };
  return (
    <div className="space-y-6">
      {msg && <p className="rounded-lg bg-muted px-3 py-2 text-sm" role="status">{msg}</p>}
      <section aria-label="Số liệu" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stat("Kênh", overview.conversations?.channel)}{stat("Nhóm", overview.conversations?.group)}{stat("Kênh thông báo", overview.conversations?.announcement)}{stat("Tin nhắn trực tiếp", overview.conversations?.direct)}
        {stat("Tin nhắn (24 giờ)", overview.messages_24h)}{stat("Tổng tin nhắn", overview.messages)}{stat("Tệp", `${overview.files ?? 0} (${((overview.file_bytes ?? 0) / 1048576).toFixed(1)} MB)`)}{stat("Đang hoạt động", overview.online_now)}
      </section>
      <section aria-label="Lưu giữ và xuất dữ liệu" className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Lưu giữ & xuất dữ liệu</h2>
        <label className="flex flex-wrap items-center gap-2 text-sm">Giữ tin nhắn và tệp tối đa<input value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="không giới hạn" aria-label="Số ngày lưu giữ" className="h-9 w-32 rounded-lg border bg-background px-2" />ngày (30–3650; để trống = giữ mãi)</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={exp} onChange={(e) => setExp(e.target.checked)} />Cho phép thành viên xuất cuộc trò chuyện của mình (JSON)</label>
        <div className="flex flex-wrap gap-2"><Button onClick={save}>Lưu chính sách</Button><Button variant="outline" onClick={purge} disabled={!settings.retention_days}>Dọn dữ liệu quá hạn ngay</Button></div>
        <p className="text-xs text-muted-foreground">Việc dọn dữ liệu chạy khi bạn bấm nút; hệ thống chưa có tác vụ tự động theo lịch. Nhật ký chỉ ghi số lượng, không chép nội dung.</p>
      </section>
      <section aria-label="Kênh" className="rounded-xl border bg-card">
        <h2 className="border-b p-4 font-semibold">Kênh, nhóm & kênh thông báo ({channels.length})</h2>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="p-3">Tên</th><th className="p-3">Loại</th><th className="p-3">Thành viên</th><th className="p-3">Chủ sở hữu</th><th className="p-3">Hoạt động cuối</th><th className="p-3" /></tr></thead><tbody>
          {channels.map((c) => <tr key={c.id} className="border-t"><td className="p-3 font-medium">{c.name}{c.archived && <span className="ml-2 rounded bg-muted px-1.5 text-xs">Đã lưu trữ</span>}</td><td className="p-3">{KIND[c.kind]} · {c.visibility === "public" ? "công khai" : "riêng tư"}</td><td className="p-3">{c.members}</td><td className="p-3">{c.owner ?? "—"}</td><td className="p-3">{c.last_at ? new Date(c.last_at).toLocaleString("vi-VN") : "—"}</td>
            <td className="p-3"><Button size="sm" variant="outline" onClick={async () => { const r = await rpc("chat_admin_archive", { p_conv: c.id, p_archived: !c.archived }); setMsg(r.error ?? (c.archived ? "Đã khôi phục" : "Đã lưu trữ")); router.refresh(); }}>{c.archived ? "Khôi phục" : "Lưu trữ"}</Button></td></tr>)}
          {channels.length === 0 && <tr><td className="p-4 text-muted-foreground" colSpan={6}>Chưa có kênh nào.</td></tr>}</tbody></table></div>
      </section>
      <section aria-label="Nhật ký" className="rounded-xl border bg-card">
        <h2 className="border-b p-4 font-semibold">Nhật ký quản trị gần đây</h2>
        <ul className="divide-y text-sm">{audit.map((a, i) => <li key={i} className="flex flex-wrap gap-x-3 p-3"><span className="text-muted-foreground">{new Date(a.at).toLocaleString("vi-VN")}</span><span className="font-medium">{a.action}</span><span>{a.actor ?? "Hệ thống"}</span><span className="text-xs text-muted-foreground">{Object.entries(a.details ?? {}).map(([k, v]) => `${k}: ${String(v)}`).join(" · ")}</span></li>)}{audit.length === 0 && <li className="p-4 text-muted-foreground">Chưa có hoạt động.</li>}</ul>
      </section>
    </div>
  );
}
