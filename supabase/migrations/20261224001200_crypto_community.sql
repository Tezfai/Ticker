-- Keep coin preferences separate from legacy equity symbols. Existing RLS restricts profiles to their owners.
create schema ticker_private;
revoke all on schema ticker_private from public, anon, authenticated;
grant usage on schema ticker_private to authenticated;

create table ticker_private.coins (id text primary key);
insert into ticker_private.coins (id) values
  ('bitcoin'),
  ('ethereum'),
  ('solana'),
  ('ripple'),
  ('binancecoin'),
  ('dogecoin'),
  ('cardano'),
  ('tron'),
  ('chainlink'),
  ('avalanche-2'),
  ('sui'),
  ('stellar'),
  ('litecoin'),
  ('bitcoin-cash'),
  ('hedera-hashgraph'),
  ('the-open-network'),
  ('polkadot'),
  ('uniswap'),
  ('near'),
  ('aptos'),
  ('aave'),
  ('internet-computer'),
  ('cosmos'),
  ('ethereum-classic'),
  ('shiba-inu'),
  ('pepe'),
  ('bonk'),
  ('dogwifcoin'),
  ('monero'),
  ('zcash'),
  ('arbitrum'),
  ('optimism'),
  ('polygon-ecosystem-token'),
  ('render-token'),
  ('bittensor'),
  ('fetch-ai'),
  ('filecoin'),
  ('algorand'),
  ('injective-protocol'),
  ('ondo-finance'),
  ('hyperliquid'),
  ('jupiter-exchange-solana'),
  ('kaspa'),
  ('tezos'),
  ('vechain'),
  ('pax-gold'),
  ('dai'),
  ('tether'),
  ('usd-coin'),
  ('ethena-usde');

alter table public.profiles add column coin_ids text[] not null default array['bitcoin','ethereum','solana']
  check (cardinality(coin_ids) <= 50 and coalesce(array_ndims(coin_ids),1) = 1
    and array_position(coin_ids, null) is null and coin_ids <@ array[
      'bitcoin', 'ethereum', 'solana', 'ripple', 'binancecoin',
      'dogecoin', 'cardano', 'tron', 'chainlink', 'avalanche-2',
      'sui', 'stellar', 'litecoin', 'bitcoin-cash', 'hedera-hashgraph',
      'the-open-network', 'polkadot', 'uniswap', 'near', 'aptos',
      'aave', 'internet-computer', 'cosmos', 'ethereum-classic', 'shiba-inu',
      'pepe', 'bonk', 'dogwifcoin', 'monero', 'zcash',
      'arbitrum', 'optimism', 'polygon-ecosystem-token', 'render-token', 'bittensor',
      'fetch-ai', 'filecoin', 'algorand', 'injective-protocol', 'ondo-finance',
      'hyperliquid', 'jupiter-exchange-solana', 'kaspa', 'tezos', 'vechain',
      'pax-gold', 'dai', 'tether', 'usd-coin', 'ethena-usde'
    ]);
grant insert (coin_ids), update (coin_ids), select (coin_ids) on public.profiles to authenticated;

create table ticker_private.comments (
  id bigint generated always as identity primary key,
  topic text not null check (topic ~ '^(coin:[a-z0-9-]{1,80}|news:[a-f0-9]{64})$'),
  author uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 800 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default now()
);
create index comments_by_topic on ticker_private.comments(topic,id desc);
create index comments_by_author on ticker_private.comments(author,created_at desc);

create table ticker_private.reactions (
  comment_id bigint not null references ticker_private.comments(id) on delete cascade,
  member uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('up','down','star')),
  primary key (comment_id,member)
);
create table ticker_private.reports (
  comment_id bigint not null references ticker_private.comments(id) on delete cascade,
  reporter uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id,reporter)
);
revoke all on all tables in schema ticker_private from public, anon, authenticated;
alter table ticker_private.comments enable row level security;
alter table ticker_private.reactions enable row level security;
alter table ticker_private.reports enable row level security;
alter table ticker_private.coins enable row level security;

-- Private definer routines return only the public handle and aggregate counts.
create function ticker_private.read_thread(p_topic text, p_before bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id desc),'[]'::jsonb) from (
    select c.id, c.body, c.created_at, p.username, c.author = auth.uid() as mine,
      (select count(*) from ticker_private.reactions r where r.comment_id=c.id and r.kind='up') as ups,
      (select count(*) from ticker_private.reactions r where r.comment_id=c.id and r.kind='down') as downs,
      (select count(*) from ticker_private.reactions r where r.comment_id=c.id and r.kind='star') as stars,
      (select kind from ticker_private.reactions r where r.comment_id=c.id and r.member=auth.uid()) as reaction
    from ticker_private.comments c join public.profiles p on p.id=c.author
    where auth.uid() is not null and c.topic=p_topic and (p_before is null or c.id<p_before)
      and not exists (select 1 from ticker_private.reports f where f.comment_id=c.id and f.reporter=auth.uid())
    order by c.id desc limit 21
  ) t
$$;

create function ticker_private.act(p_topic text, p_action text, p_body text, p_comment bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  writer uuid;
begin
  if me is null or not exists (select 1 from public.profiles where id=me) then
    raise insufficient_privilege;
  end if;
  if p_action='post' then
    if p_topic like 'coin:%' and not exists (
      select 1 from ticker_private.coins where id=substr(p_topic,6)
    ) then raise exception 'Unknown coin'; end if;
    perform 1 from public.profiles where id=me for update;
    if exists (select 1 from ticker_private.comments where author=me and created_at>now()-interval '5 seconds') then
      raise exception 'Slow down' using errcode='PT429';
    end if;
    insert into ticker_private.comments(topic,author,body) values(p_topic,me,btrim(p_body));
    return;
  end if;
  select author into writer from ticker_private.comments where id=p_comment and topic=p_topic;
  if writer is null then raise exception 'Comment unavailable'; end if;
  if p_action='delete' and writer=me then
    delete from ticker_private.comments where id=p_comment and author=me;
  elsif p_action='report' and writer<>me then
    insert into ticker_private.reports(comment_id,reporter) values(p_comment,me) on conflict do nothing;
  elsif p_action='clear' then
    delete from ticker_private.reactions where comment_id=p_comment and member=me;
  elsif p_action in ('up','down','star') then
    insert into ticker_private.reactions(comment_id,member,kind) values(p_comment,me,p_action)
      on conflict(comment_id,member) do update set kind=excluded.kind;
  else
    raise insufficient_privilege;
  end if;
end
$$;

create function public.ticker_thread(p_topic text, p_before bigint default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select ticker_private.read_thread(p_topic,p_before)
$$;
create function public.ticker_action(p_topic text, p_action text, p_body text default null, p_comment bigint default null)
returns void language sql security invoker set search_path = '' as $$
  select ticker_private.act(p_topic,p_action,p_body,p_comment)
$$;
revoke all on function ticker_private.read_thread(text,bigint), ticker_private.act(text,text,text,bigint),
  public.ticker_thread(text,bigint), public.ticker_action(text,text,text,bigint) from public, anon, authenticated;
grant execute on function ticker_private.read_thread(text,bigint), ticker_private.act(text,text,text,bigint),
  public.ticker_thread(text,bigint), public.ticker_action(text,text,text,bigint) to authenticated;
