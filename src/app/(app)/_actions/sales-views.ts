"use server";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/auth";
import { toUserMessage } from "@/lib/errors";
import { UUID_RE } from "@/lib/sales-ui";
import type { ActionResult } from "@/lib/types";

const PREF = /^(quote|contract|order|sales)\.(columns|kpis|default_view|dashboard)$/;
const PATHS: Record<string, string> = { quote: "/bao-gia", contract: "/hop-dong", order: "/don-hang", report: "/bao-cao-ban-hang" };

export async function setSalesPrefAction(key: string, value: unknown): Promise<ActionResult> {
  await requireContext();
  if (!PREF.test(key)) return { ok: false, error: "Cấu hình không hợp lệ." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_pref", { p_key: key, p_value: value ?? null });
  if (error) return { ok: false, error: toUserMessage(error) };
  return { ok: true, message: "Đã lưu cấu hình." };
}
export async function saveSalesViewAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireContext();
  const scope = String(fd.get("scope") ?? "");
  if (!PATHS[scope]) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const params = String(fd.get("params") ?? "").replace(/^\?/, "").replace(/(^|&)(trang|chon|tab)=[^&]*/g, "").replace(/^&/, "");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_sales_view", { p_scope: scope, p_name: String(fd.get("name") ?? "").trim(), p_params: params, p_shared: fd.get("shared") === "on" });
  if (error) return { ok: false, error: toUserMessage(error) };
  revalidatePath(PATHS[scope]!, "layout");
  return { ok: true, message: "Đã lưu góc nhìn." };
}
export async function deleteSalesViewAction(id: string): Promise<ActionResult> {
  await requireContext();
  if (!UUID_RE.test(id)) return { ok: false, error: "Yêu cầu không hợp lệ." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("delete_view", { p_id: id });
  if (error) return { ok: false, error: toUserMessage(error) };
  for (const p of Object.values(PATHS)) revalidatePath(p, "layout");
  return { ok: true, message: "Đã xóa." };
}
