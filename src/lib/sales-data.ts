import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { KpiDef, ListCfg, Prefs, ViewItem } from "@/lib/sales-ui";

/** Định nghĩa KPI lấy từ Metric Registry (một nơi): công thức, nguồn, kỳ, quyền — giao diện không tự viết lại công thức. */
export async function getMetricKpis(domain: string, drill: Record<string, string> = {}): Promise<KpiDef[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("metric_definitions").select("code, name, kind, definition, formula, source, period, permission, exclusions, drilldown, sort_order").eq("domain", domain).order("sort_order");
  return ((data ?? []) as { code: string; name: string; kind: KpiDef["kind"]; definition: string; formula: string; source: string; period: string; permission: string | null; exclusions: string; drilldown: string | null }[]).map((m) => ({
    code: m.code, key: m.code.slice(domain.length + 1), label: m.name, kind: m.kind, definition: m.definition, formula: m.formula, source: m.source, period: m.period, permission: m.permission, exclusions: m.exclusions,
    link: m.drilldown ?? undefined, ...(drill[m.code] ? { to: drill[m.code] } : {}),
  }));
}

export async function getSalesPrefs(cfg: ListCfg, kpis: KpiDef[]): Promise<Prefs> {
  const supabase = await createSupabaseServerClient();
  const keys = ["columns", "kpis", "default_view"].map((k) => `${cfg.prefix}.${k}`);
  const { data } = await supabase.from("user_prefs").select("key, value").in("key", keys);
  const m = new Map((data ?? []).map((r) => [r.key as string, r.value as unknown]));
  const cols = m.get(keys[0]!), kp = m.get(keys[1]!), dv = m.get(keys[2]!);
  const all = cfg.cols.map((c) => c.key), kk = kpis.map((k) => k.key);
  const kpiSel = Array.isArray(kp) ? (kp as string[]).filter((k) => kk.includes(k)) : cfg.defaultKpis.filter((k) => kk.includes(k));
  return { columns: Array.isArray(cols) ? (cols as string[]).filter((c) => all.includes(c)) : null, kpis: kpiSel.length ? kpiSel : kk.slice(0, 8), defaultView: typeof dv === "string" ? dv : null };
}

export async function getSalesViews(scope: string, meId: string): Promise<ViewItem[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("saved_views").select("id, name, params, shared, user_id").eq("scope", scope).order("name");
  return ((data ?? []) as { id: string; name: string; params: string; shared: boolean; user_id: string }[]).map((v) => ({ id: v.id, name: v.name, params: v.params, shared: v.shared, mine: v.user_id === meId }));
}
