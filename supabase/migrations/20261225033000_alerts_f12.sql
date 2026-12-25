-- F-12: Watchlist price & SEC event alerts with owner-only access and idempotent deliveries.
-- Additive migration; never weakens existing RLS policies or direct-table protections.

create table ticker_private.alert_rules (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles(id) on delete cascade,
  asset_kind text not null check (asset_kind in ('coin', 'USD', 'CAD', 'FX')),
  asset_id text not null check (char_length(asset_id) between 1 and 80),
  symbol text not null check (char_length(symbol) between 1 and 24),
  currency text not null check (currency in ('USD', 'CAD')),
  kind text not null check (kind in ('price_above', 'price_below', 'sec_filing')),
  threshold numeric,
  high_impact_only boolean not null default false,
  enabled boolean not null default true,
  rearmed_count integer not null default 0 check (rearmed_count >= 0),
  created_at timestamptz not null default now(),
  triggered_at timestamptz,
  check (kind <> 'sec_filing' or asset_kind = 'USD'),
  check (
    (kind = 'sec_filing' and threshold is null)
    or (kind in ('price_above', 'price_below') and threshold > 0 and threshold <= 1000000000)
  )
);

create table ticker_private.alert_deliveries (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles(id) on delete cascade,
  rule_id uuid not null references ticker_private.alert_rules(id) on delete cascade,
  delivery_key text not null check (char_length(delivery_key) between 3 and 180),
  asset_kind text not null check (asset_kind in ('coin', 'USD', 'CAD', 'FX')),
  asset_id text not null check (char_length(asset_id) between 1 and 80),
  symbol text not null check (char_length(symbol) between 1 and 24),
  title text not null check (char_length(title) between 1 and 160 and title ~ '[^[:space:]]'),
  detail text not null check (char_length(detail) between 1 and 400 and detail ~ '[^[:space:]]'),
  event_id text check (event_id is null or event_id ~ '^\d{10}-\d\d-\d{6}$'),
  triggered_at timestamptz not null default now(),
  read_at timestamptz,
  unique (owner, delivery_key)
);

create index alert_rules_by_owner on ticker_private.alert_rules(owner, created_at desc);
create index alert_deliveries_by_owner on ticker_private.alert_deliveries(owner, triggered_at desc);

revoke all on table ticker_private.alert_rules, ticker_private.alert_deliveries
  from public, anon, authenticated;
alter table ticker_private.alert_rules enable row level security;
alter table ticker_private.alert_deliveries enable row level security;

create function ticker_private.create_alert_rule(
  p_asset_kind text,
  p_asset_id text,
  p_symbol text,
  p_currency text,
  p_kind text,
  p_threshold numeric default null,
  p_high_impact_only boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  existing_count integer;
  new_id uuid;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise insufficient_privilege;
  end if;
  if p_asset_kind = 'coin' and not exists (
    select 1 from ticker_private.coins where id = p_asset_id
  ) then raise exception 'Unknown coin'; end if;
  if p_asset_kind in ('USD', 'CAD', 'FX') and not exists (
    select 1 from ticker_private.markets where symbol = p_asset_id
  ) then raise exception 'Unknown security'; end if;

  select count(*) into existing_count from ticker_private.alert_rules where owner = me;
  if existing_count >= 40 then
    raise exception 'Maximum alert rules reached';
  end if;

  insert into ticker_private.alert_rules(
    owner, asset_kind, asset_id, symbol, currency, kind, threshold, high_impact_only
  )
  values (
    me,
    p_asset_kind,
    p_asset_id,
    btrim(p_symbol),
    p_currency,
    p_kind,
    case when p_kind = 'sec_filing' then null else p_threshold end,
    case when p_kind = 'sec_filing' then coalesce(p_high_impact_only, false) else false end
  )
  returning id into new_id;

  return new_id;
end
$$;

create function ticker_private.update_alert_rule(
  p_rule_id uuid,
  p_enabled boolean,
  p_rearm boolean default false
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise insufficient_privilege; end if;
  update ticker_private.alert_rules
  set
    enabled = case when p_rearm then true else p_enabled end,
    triggered_at = case when p_rearm and kind <> 'sec_filing' then null else triggered_at end,
    rearmed_count = case when p_rearm and kind <> 'sec_filing' then rearmed_count + 1 else rearmed_count end
  where id = p_rule_id and owner = me;
  if not found then raise insufficient_privilege; end if;
end
$$;

create function ticker_private.delete_alert_rule(p_rule_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise insufficient_privilege; end if;
  delete from ticker_private.alert_rules where id = p_rule_id and owner = me;
  if not found then raise insufficient_privilege; end if;
end
$$;

-- Idempotent delivery writer: duplicate (owner, delivery_key) returns existing delivery id without inserting twice.
create function ticker_private.record_alert_delivery(
  p_rule_id uuid,
  p_delivery_key text,
  p_title text,
  p_detail text,
  p_event_id text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r record;
  delivery_id uuid;
begin
  if me is null then raise insufficient_privilege; end if;
  select id, asset_kind, asset_id, symbol, kind
  into r
  from ticker_private.alert_rules
  where id = p_rule_id and owner = me;
  if not found then raise insufficient_privilege; end if;

  insert into ticker_private.alert_deliveries(
    owner, rule_id, delivery_key, asset_kind, asset_id, symbol, title, detail, event_id
  )
  values (
    me, r.id, btrim(p_delivery_key), r.asset_kind, r.asset_id, r.symbol,
    btrim(p_title), btrim(p_detail), p_event_id
  )
  on conflict (owner, delivery_key) do nothing
  returning id into delivery_id;

  if delivery_id is null then
    select id into delivery_id
    from ticker_private.alert_deliveries
    where owner = me and delivery_key = btrim(p_delivery_key);
    return delivery_id;
  end if;

  update ticker_private.alert_rules
  set
    triggered_at = now(),
    enabled = case when kind = 'sec_filing' then enabled else false end
  where id = r.id and owner = me;

  return delivery_id;
end
$$;

create function ticker_private.mark_alerts_read(p_delivery_id uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  changed integer;
begin
  if me is null then raise insufficient_privilege; end if;
  update ticker_private.alert_deliveries
  set read_at = now()
  where owner = me
    and read_at is null
    and (p_delivery_id is null or id = p_delivery_id);
  get diagnostics changed = row_count;
  return changed;
end
$$;

create function ticker_private.read_alerts()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rules', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from (
        select id, asset_kind, asset_id, symbol, currency, kind, threshold,
               high_impact_only, enabled, rearmed_count, created_at, triggered_at
        from ticker_private.alert_rules
        where auth.uid() is not null and owner = auth.uid()
        order by created_at desc
        limit 40
      ) r
    ), '[]'::jsonb),
    'deliveries', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.triggered_at desc)
      from (
        select id, rule_id, delivery_key, asset_kind, asset_id, symbol, title,
               detail, event_id, triggered_at, read_at is not null as read
        from ticker_private.alert_deliveries
        where auth.uid() is not null and owner = auth.uid()
        order by triggered_at desc
        limit 60
      ) d
    ), '[]'::jsonb)
  )
$$;

create function public.ticker_create_alert_rule(
  p_asset_kind text, p_asset_id text, p_symbol text, p_currency text,
  p_kind text, p_threshold numeric default null, p_high_impact_only boolean default false
)
returns uuid language sql security invoker set search_path = '' as $$
  select ticker_private.create_alert_rule(
    p_asset_kind, p_asset_id, p_symbol, p_currency, p_kind, p_threshold, p_high_impact_only
  )
$$;

create function public.ticker_update_alert_rule(
  p_rule_id uuid, p_enabled boolean, p_rearm boolean default false
)
returns void language sql security invoker set search_path = '' as $$
  select ticker_private.update_alert_rule(p_rule_id, p_enabled, p_rearm)
$$;

create function public.ticker_delete_alert_rule(p_rule_id uuid)
returns void language sql security invoker set search_path = '' as $$
  select ticker_private.delete_alert_rule(p_rule_id)
$$;

create function public.ticker_record_alert_delivery(
  p_rule_id uuid, p_delivery_key text, p_title text, p_detail text, p_event_id text default null
)
returns uuid language sql security invoker set search_path = '' as $$
  select ticker_private.record_alert_delivery(p_rule_id, p_delivery_key, p_title, p_detail, p_event_id)
$$;

create function public.ticker_mark_alerts_read(p_delivery_id uuid default null)
returns integer language sql security invoker set search_path = '' as $$
  select ticker_private.mark_alerts_read(p_delivery_id)
$$;

create function public.ticker_alerts()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select ticker_private.read_alerts()
$$;

revoke all on function
  ticker_private.create_alert_rule(text, text, text, text, text, numeric, boolean),
  ticker_private.update_alert_rule(uuid, boolean, boolean),
  ticker_private.delete_alert_rule(uuid),
  ticker_private.record_alert_delivery(uuid, text, text, text, text),
  ticker_private.mark_alerts_read(uuid),
  ticker_private.read_alerts(),
  public.ticker_create_alert_rule(text, text, text, text, text, numeric, boolean),
  public.ticker_update_alert_rule(uuid, boolean, boolean),
  public.ticker_delete_alert_rule(uuid),
  public.ticker_record_alert_delivery(uuid, text, text, text, text),
  public.ticker_mark_alerts_read(uuid),
  public.ticker_alerts()
  from public, anon, authenticated;

grant execute on function
  ticker_private.create_alert_rule(text, text, text, text, text, numeric, boolean),
  ticker_private.update_alert_rule(uuid, boolean, boolean),
  ticker_private.delete_alert_rule(uuid),
  ticker_private.record_alert_delivery(uuid, text, text, text, text),
  ticker_private.mark_alerts_read(uuid),
  ticker_private.read_alerts(),
  public.ticker_create_alert_rule(text, text, text, text, text, numeric, boolean),
  public.ticker_update_alert_rule(uuid, boolean, boolean),
  public.ticker_delete_alert_rule(uuid),
  public.ticker_record_alert_delivery(uuid, text, text, text, text),
  public.ticker_mark_alerts_read(uuid),
  public.ticker_alerts()
  to authenticated;
