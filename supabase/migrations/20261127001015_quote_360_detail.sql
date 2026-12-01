-- =====================================================================
-- 1015 · Quotation 360 (chi tiết một báo giá): hàng chuẩn từ app.quote_rows + dòng, lịch thanh toán, phê duyệt, phản hồi, phiên bản, hợp đồng, điều kiện chuyển bước
-- Giá vốn / lợi nhuận chỉ khi có quotes.view_cost; ghi chú nội bộ chỉ khi có quyền giá vốn.
-- =====================================================================
create or replace function public.quote_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.current_org_id(); q public.quotes; v_row jsonb; v_cost boolean := app.has_permission('quotes.view_cost'); v_write boolean := app.can_crm(true); o public.opportunities; a public.accounts; v_cur public.quote_approvals;
  v_status text; v_pending_perm text; v_can_decide boolean := false; v_fp_changed boolean := false;
begin
  if v_org is null or not app.can_crm(false) then raise exception 'Bạn không có quyền xem báo giá' using errcode = '42501'; end if;
  select * into q from public.quotes where id = p_id and org_id = v_org and deleted_at is null;
  if not found or not app.can_see_quote(p_id) then return null; end if;
  select * into o from public.opportunities where id = q.opportunity_id; select * into a from public.accounts where id = o.account_id;
  select to_jsonb(r) into v_row from app.quote_rows(array[p_id]) r;
  v_status := q.status::text;
  select * into v_cur from public.quote_approvals where quote_id = q.id and status = 'pending' order by level limit 1;
  if v_cur.id is not null then v_can_decide := app.has_permission(v_cur.perm) or (v_cur.level = 1 and (app.has_permission('projects.manage_all') or app.has_permission('finance.approve'))); end if;
  v_fp_changed := v_status in ('approved') and exists (select 1 from public.quote_approvals x where x.quote_id = q.id and x.status = 'approved' and x.fingerprint is distinct from app.quote_fingerprint(q.id));
  return jsonb_build_object('row', v_row, 'cost_ok', v_cost,
    'q', jsonb_build_object('scope_of_work', q.scope_of_work, 'acceptance_criteria', q.acceptance_criteria, 'payment_terms', q.payment_terms, 'delivery_days', q.delivery_days, 'revision_limit', q.revision_limit,
      'special_payment', q.special_payment, 'valid_from', q.valid_from, 'expiry_date', q.expiry_date, 'recipient_name', q.recipient_name, 'billing_address', q.billing_address, 'shipping_address', q.shipping_address,
      'note', q.note, 'internal_note', case when v_cost then q.internal_note end, 'terms_snapshot', q.terms_snapshot, 'revoked_reason', q.revoked_reason, 'revoked_at', q.revoked_at, 'video_spec', q.video_spec,
      'parent_id', q.parent_id, 'stamp', q.updated_at, 'customer_response', q.customer_response, 'customer_response_at', q.customer_response_at),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'position', i.position, 'product_id', i.product_id, 'description', i.description, 'unit', i.unit, 'quantity', i.quantity, 'unit_price', i.unit_price,
        'discount_percent', i.discount_percent, 'fee_percent', i.fee_percent, 'tax_percent', i.tax_percent, 'amount', i.amount, 'gross', c.gross, 'discount', c.discount, 'net', c.net, 'tax_amount', c.tax_amount,
        'unit_cost', case when v_cost then i.unit_cost end, 'scope_note', i.scope_note, 'video_spec', i.video_spec) order by i.position)
      from public.quote_items i cross join lateral app.line_calc(i.unit_price, i.quantity, i.discount_percent, i.fee_percent, i.tax_percent) c where i.quote_id = q.id), '[]'::jsonb),
    'payment_lines', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'position', p.position, 'label', p.label, 'percent', p.percent, 'amount', round(q.total * p.percent / 100, 2), 'due_rule', p.due_rule, 'due_days', p.due_days, 'note', p.note) order by p.position)
      from public.quote_payment_lines p where p.quote_id = q.id), '[]'::jsonb),
    'approvals', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'level', x.level, 'label', x.label, 'perm', x.perm, 'status', x.status, 'reasons', x.reasons, 'requested_at', x.requested_at, 'decided_at', x.decided_at,
        'decided_by', pr.full_name, 'comment', x.comment, 'fingerprint_ok', x.fingerprint is not distinct from app.quote_fingerprint(q.id)) order by x.requested_at, x.level)
      from public.quote_approvals x left join public.profiles pr on pr.id = x.decided_by where x.quote_id = q.id), '[]'::jsonb),
    'required_levels', case when v_status in ('draft', 'pending_approval') then app.quote_required_levels(q.id) else '[]'::jsonb end,
    'acceptances', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'response', x.response, 'by', x.responded_by_name, 'on', x.responded_on, 'method', x.method, 'note', x.note, 'file_id', x.evidence_file_id, 'recorded_at', x.recorded_at, 'recorded_by', pr.full_name) order by x.recorded_at desc)
      from public.quote_acceptances x left join public.profiles pr on pr.id = x.recorded_by where x.quote_id = q.id), '[]'::jsonb),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'code', v.code, 'version', v.version, 'status', v.status, 'total', v.total, 'created_at', v.created_at, 'parent_id', v.parent_id, 'is_current', v.id = q.id) order by v.version desc)
      from public.quotes v where v.root_id = q.root_id and v.deleted_at is null and app.can_see_quote(v.id)), '[]'::jsonb),
    'opportunity', jsonb_build_object('id', o.id, 'code', o.code, 'name', o.name, 'stage_name', (select s.name from public.pipeline_stages s where s.id = o.stage_id), 'owner_id', o.owner_id),
    'account', jsonb_build_object('id', a.id, 'name', a.name, 'code', a.code, 'tax_code', a.tax_code, 'representative', a.representative, 'billing_address', a.billing_address),
    'contracts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'status', c.status, 'value', c.current_value)) from public.contracts c where c.quote_id = q.id and c.deleted_at is null), '[]'::jsonb),
    'blockers', jsonb_build_object('submit', to_jsonb(app.quote_blockers(q.id, 'submit')), 'release', to_jsonb(app.quote_blockers(q.id, 'release')), 'contract', to_jsonb(app.quote_blockers(q.id, 'contract'))),
    'warnings', jsonb_build_object('contract', to_jsonb(array_remove(array[case when q.payment_terms is null and not exists (select 1 from public.quote_payment_lines where quote_id = q.id) then 'Chưa có điều khoản / lịch thanh toán — bổ sung ở hợp đồng' end, case when q.scope_of_work is null then 'Chưa có phạm vi công việc' end, case when q.acceptance_criteria is null then 'Chưa có tiêu chí nghiệm thu' end], null::text))),
    'can', jsonb_build_object('write', v_write, 'edit', v_write and v_status = 'draft', 'submit', v_write and v_status = 'draft', 'decide', v_can_decide and v_status = 'pending_approval', 'decide_level', v_cur.level, 'decide_label', v_cur.label,
      'release', v_write and v_status = 'approved', 'respond', v_write and v_status in ('sent', 'negotiating'), 'revise', v_write and v_status in ('approved', 'sent', 'negotiating', 'rejected', 'expired') and app.quote_is_latest(q.id),
      'revoke', app.has_permission('quotes.revoke') and v_status not in ('revoked', 'superseded'), 'withdraw', v_write and v_status in ('pending_approval', 'approved'), 'contract', v_write and v_status = 'accepted' and app.has_permission('crm.manage'),
      'discount', app.has_permission('opportunities.discount'), 'files', app.has_permission('crm.files'), 'audit', app.has_permission('crm.audit')),
    'fingerprint_changed', v_fp_changed);
end $$;

create or replace function public.quote_history(p_id uuid, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_see_quote(p_id) or not app.can_crm(false) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'by', pr.full_name, 'details', l.details) order by l.created_at desc)
    from (select * from public.audit_logs where org_id = app.current_org_id() and entity_type = 'quote' and entity_id in (select id from public.quotes where root_id = (select root_id from public.quotes where id = p_id)) order by created_at desc limit least(greatest(p_limit, 1), 500)) l
    left join public.profiles pr on pr.id = l.actor_id), '[]'::jsonb);
end $$;
do $$ declare r record; begin
  for r in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array['quote_detail', 'quote_history']) loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
