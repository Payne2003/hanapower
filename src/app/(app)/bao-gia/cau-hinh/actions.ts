"use server";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/auth";
import { toUserMessage } from "@/lib/errors";
import type { ActionResult } from "@/lib/types";

const PERMS = ["quotes.approve_l1", "quotes.approve_l2", "quotes.approve_finance", "quotes.approve_exec"];
export async function saveSalesSettingsAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const n = (k: string) => { const v = String(fd.get(k) ?? "").replace(/[,\s]/g, ""); return v === "" ? null : Number(v); };
  const levels: Record<string, unknown>[] = [];
  for (let i = 1; i <= 4; i++) {
    if (fd.get(`on_${i}`) !== "on") continue;
    const lv: Record<string, unknown> = { level: i, perm: PERMS[i - 1], label: String(fd.get(`label_${i}`) ?? "").trim() || `Cấp ${i}` };
    if (fd.get(`always_${i}`) === "on") lv.always = true;
    for (const k of ["discount_above", "margin_below", "total_above", "revisions_above"]) { const v = n(`${k}_${i}`); if (v !== null) { if (!Number.isFinite(v)) return { ok: false, error: "Ngưỡng phải là số." }; lv[k] = v; } }
    if (fd.get(`special_payment_${i}`) === "on") lv.special_payment = true;
    levels.push(lv);
  }
  const days = String(fd.get("contract_expiry_days") ?? "").split(/[,\s]+/).filter(Boolean).map(Number);
  if (days.some((d) => !Number.isInteger(d))) return { ok: false, error: "Mốc nhắc hợp đồng phải là số nguyên ngày." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_sales_settings", { p: { quote_approval: levels, free_revisions: n("free_revisions") ?? 2, quote_expiry_warn_days: n("quote_expiry_warn_days") ?? 7, deposit_percent_default: n("deposit_percent_default") ?? 30, contract_expiry_days: days.length ? days : [7, 30, 60, 90] } });
  if (error) return { ok: false, error: toUserMessage(error) };
  revalidatePath("/bao-gia", "layout");
  return { ok: true, message: "Đã lưu cấu hình. Áp dụng cho các lần gửi duyệt tiếp theo." };
}
