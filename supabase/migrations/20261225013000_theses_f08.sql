-- F-08: Accountable structured theses with immutable version history.
-- Resolved theses and historical versions cannot be overwritten or deleted so failed
-- predictions remain reflected in aggregate calibration metrics.

create table ticker_private.theses (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references public.profiles(id) on delete cascade,
  asset_kind text not null check (asset_kind in ('coin', 'USD', 'CAD', 'FX')),
  asset_id text not null check (char_length(asset_id) between 1 and 80),
  symbol text not null check (char_length(symbol) between 1 and 24),
  currency text not null check (currency in ('USD', 'CAD')),
  direction text not null check (direction in ('bullish', 'bearish', 'neutral')),
  horizon text not null check (horizon in ('7d', '30d', '90d', '1y')),
  disclosure text not null default 'undisclosed'
    check (disclosure in ('long', 'short', 'none', 'undisclosed')),
  entry_price numeric not null check (entry_price > 0),
  entry_at timestamptz not null,
  entry_source text not null check (char_length(entry_source) between 1 and 60),
  created_at timestamptz not null default now(),
  resolve_at timestamptz not null,
  hidden boolean not null default false,
  resolved_at timestamptz,
  exit_price numeric check (exit_price is null or exit_price > 0),
  exit_at timestamptz,
  return_pct numeric,
  outcome text check (outcome is null or outcome in ('hit', 'missed', 'invalidated')),
  outcome_reason text check (outcome_reason is null or char_length(outcome_reason) <= 200),
  check (resolve_at > created_at),
  check (
    (resolved_at is null and exit_price is null and outcome is null)
    or (resolved_at is not null and exit_price is not null and outcome is not null)
  )
);

create table ticker_private.thesis_versions (
  thesis_id uuid not null references ticker_private.theses(id) on delete cascade,
  version integer not null check (version between 1 and 10),
  created_at timestamptz not null default now(),
  summary text not null check (char_length(summary) between 10 and 500 and summary ~ '[^[:space:]]'),
  catalysts text not null default '' check (char_length(catalysts) <= 300),
  invalidation text not null check (char_length(invalidation) between 5 and 300 and invalidation ~ '[^[:space:]]'),
  target_price numeric check (target_price is null or target_price > 0),
  note text not null default '' check (char_length(note) <= 200),
  primary key (thesis_id, version)
);

create index theses_by_asset on ticker_private.theses(asset_kind, asset_id, created_at desc);
create index theses_by_author on ticker_private.theses(author, created_at desc);

revoke all on table ticker_private.theses, ticker_private.thesis_versions
  from public, anon, authenticated;
alter table ticker_private.theses enable row level security;
alter table ticker_private.thesis_versions enable row level security;

-- Immutability guard: thesis versions are strictly append-only.
create function ticker_private.forbid_thesis_version_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Thesis versions are immutable';
end
$$;

create trigger thesis_versions_immutable
  before update or delete on ticker_private.thesis_versions
  for each row execute function ticker_private.forbid_thesis_version_mutation();

-- Immutability guard: once resolved, outcome fields cannot be changed.
create function ticker_private.forbid_resolution_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.resolved_at is not null and (
    new.resolved_at is distinct from old.resolved_at
    or new.exit_price is distinct from old.exit_price
    or new.outcome is distinct from old.outcome
    or new.return_pct is distinct from old.return_pct
  ) then
    raise exception 'Resolved thesis outcome is immutable';
  end if;
  return new;
end
$$;

create trigger theses_resolution_immutable
  before update on ticker_private.theses
  for each row execute function ticker_private.forbid_resolution_change();

create function ticker_private.create_thesis(
  p_asset_kind text,
  p_asset_id text,
  p_symbol text,
  p_currency text,
  p_direction text,
  p_horizon text,
  p_disclosure text,
  p_entry_price numeric,
  p_entry_at timestamptz,
  p_entry_source text,
  p_summary text,
  p_invalidation text,
  p_catalysts text default '',
  p_target_price numeric default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  days integer;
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
  days := case p_horizon
    when '7d' then 7
    when '30d' then 30
    when '90d' then 90
    when '1y' then 365
    else null
  end;
  if days is null then raise exception 'Invalid horizon'; end if;
  insert into ticker_private.theses(
    author, asset_kind, asset_id, symbol, currency, direction, horizon,
    disclosure, entry_price, entry_at, entry_source, resolve_at
  )
  values (
    me, p_asset_kind, p_asset_id, btrim(p_symbol), p_currency, p_direction, p_horizon,
    coalesce(p_disclosure, 'undisclosed'), p_entry_price, p_entry_at, btrim(p_entry_source),
    now() + make_interval(days => days)
  )
  returning id into new_id;

  insert into ticker_private.thesis_versions(
    thesis_id, version, summary, catalysts, invalidation, target_price, note
  )
  values (
    new_id, 1, btrim(p_summary), btrim(coalesce(p_catalysts, '')),
    btrim(p_invalidation), p_target_price, ''
  );
  return new_id;
end
$$;

create function ticker_private.revise_thesis(
  p_thesis_id uuid,
  p_summary text,
  p_invalidation text,
  p_note text,
  p_catalysts text default '',
  p_target_price numeric default null
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  next_ver integer;
begin
  if me is null then raise insufficient_privilege; end if;
  if not exists (
    select 1 from ticker_private.theses
    where id = p_thesis_id and author = me and resolved_at is null
  ) then raise insufficient_privilege; end if;
  select coalesce(max(version), 0) + 1 into next_ver
  from ticker_private.thesis_versions where thesis_id = p_thesis_id;
  insert into ticker_private.thesis_versions(
    thesis_id, version, summary, catalysts, invalidation, target_price, note
  )
  values (
    p_thesis_id, next_ver, btrim(p_summary), btrim(coalesce(p_catalysts, '')),
    btrim(p_invalidation), p_target_price, btrim(p_note)
  );
  return next_ver;
end
$$;

create function ticker_private.set_thesis_hidden(p_thesis_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise insufficient_privilege; end if;
  update ticker_private.theses set hidden = p_hidden where id = p_thesis_id and author = me;
  if not found then raise insufficient_privilege; end if;
end
$$;

create function ticker_private.read_theses(p_asset_kind text default null, p_asset_id text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) from (
    select
      th.id, th.asset_kind, th.asset_id, th.symbol, th.currency, th.direction, th.horizon,
      th.disclosure, th.entry_price, th.entry_at, th.entry_source, th.created_at, th.resolve_at,
      th.hidden, th.resolved_at, th.exit_price, th.exit_at, th.return_pct, th.outcome, th.outcome_reason,
      p.username, th.author = auth.uid() as mine,
      coalesce((
        select jsonb_agg(to_jsonb(v) order by v.version asc)
        from (
          select tv.version, tv.created_at, tv.summary, tv.catalysts, tv.invalidation, tv.target_price, tv.note
          from ticker_private.thesis_versions tv
          where tv.thesis_id = th.id
        ) v
      ), '[]'::jsonb) as versions
    from ticker_private.theses th
    join public.profiles p on p.id = th.author
    where auth.uid() is not null
      and (not th.hidden or th.author = auth.uid())
      and (p_asset_kind is null or th.asset_kind = p_asset_kind)
      and (p_asset_id is null or th.asset_id = p_asset_id)
      and not exists (
        select 1 from ticker_private.blocks b
        where b.blocker = auth.uid() and b.blocked = th.author
      )
    order by th.created_at desc
    limit 50
  ) t
$$;

-- Public calibration summary always includes hidden theses so losers never disappear.
create function ticker_private.member_calibration(p_username text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total', count(*),
    'active', count(*) filter (where th.resolved_at is null),
    'resolved', count(*) filter (where th.resolved_at is not null),
    'hits', count(*) filter (where th.outcome = 'hit'),
    'misses', count(*) filter (where th.outcome = 'missed'),
    'invalidated', count(*) filter (where th.outcome = 'invalidated')
  )
  from ticker_private.theses th
  join public.profiles p on p.id = th.author
  where auth.uid() is not null and p.username = lower(btrim(p_username))
$$;

create function public.ticker_create_thesis(
  p_asset_kind text, p_asset_id text, p_symbol text, p_currency text,
  p_direction text, p_horizon text, p_disclosure text,
  p_entry_price numeric, p_entry_at timestamptz, p_entry_source text,
  p_summary text, p_invalidation text, p_catalysts text default '', p_target_price numeric default null
)
returns uuid language sql security invoker set search_path = '' as $$
  select ticker_private.create_thesis(
    p_asset_kind, p_asset_id, p_symbol, p_currency, p_direction, p_horizon,
    p_disclosure, p_entry_price, p_entry_at, p_entry_source,
    p_summary, p_invalidation, p_catalysts, p_target_price
  )
$$;

create function public.ticker_revise_thesis(
  p_thesis_id uuid, p_summary text, p_invalidation text, p_note text,
  p_catalysts text default '', p_target_price numeric default null
)
returns integer language sql security invoker set search_path = '' as $$
  select ticker_private.revise_thesis(p_thesis_id, p_summary, p_invalidation, p_note, p_catalysts, p_target_price)
$$;

create function public.ticker_set_thesis_hidden(p_thesis_id uuid, p_hidden boolean)
returns void language sql security invoker set search_path = '' as $$
  select ticker_private.set_thesis_hidden(p_thesis_id, p_hidden)
$$;

create function public.ticker_theses(p_asset_kind text default null, p_asset_id text default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select ticker_private.read_theses(p_asset_kind, p_asset_id)
$$;

create function public.ticker_calibration(p_username text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select ticker_private.member_calibration(p_username)
$$;

revoke all on function
  ticker_private.create_thesis(text, text, text, text, text, text, text, numeric, timestamptz, text, text, text, text, numeric),
  ticker_private.revise_thesis(uuid, text, text, text, text, numeric),
  ticker_private.set_thesis_hidden(uuid, boolean),
  ticker_private.read_theses(text, text),
  ticker_private.member_calibration(text),
  public.ticker_create_thesis(text, text, text, text, text, text, text, numeric, timestamptz, text, text, text, text, numeric),
  public.ticker_revise_thesis(uuid, text, text, text, text, numeric),
  public.ticker_set_thesis_hidden(uuid, boolean),
  public.ticker_theses(text, text),
  public.ticker_calibration(text)
  from public, anon, authenticated;

grant execute on function
  ticker_private.create_thesis(text, text, text, text, text, text, text, numeric, timestamptz, text, text, text, text, numeric),
  ticker_private.revise_thesis(uuid, text, text, text, text, numeric),
  ticker_private.set_thesis_hidden(uuid, boolean),
  ticker_private.read_theses(text, text),
  ticker_private.member_calibration(text),
  public.ticker_create_thesis(text, text, text, text, text, text, text, numeric, timestamptz, text, text, text, text, numeric),
  public.ticker_revise_thesis(uuid, text, text, text, text, numeric),
  public.ticker_set_thesis_hidden(uuid, boolean),
  public.ticker_theses(text, text),
  public.ticker_calibration(text)
  to authenticated;
