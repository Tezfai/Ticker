-- F-06: Extend community discussions to stocks and market events with 1-level replies,
-- structured position disclosures and member blocking. Clients keep zero direct table access.

create table ticker_private.markets (symbol text primary key);
insert into ticker_private.markets (symbol) values
  ('AAPL'), ('NVDA'), ('MSFT'), ('AMZN'), ('GOOGL'), ('TSLA'),
  ('META'), ('AMD'), ('BRK.B'), ('AVGO'), ('COST'), ('DIS'),
  ('JPM'), ('JNJ'), ('KO'), ('LLY'), ('MA'), ('NEE'),
  ('NFLX'), ('PLD'), ('V'), ('WMT'), ('XOM'), ('CAT'),
  ('SHOP.TRT'), ('RY.TRT'), ('TD.TRT'), ('ENB.TRT'), ('CNQ.TRT'), ('CNR.TRT'),
  ('USDCAD'), ('EURCAD'), ('GBPCAD');

revoke all on table ticker_private.markets from public, anon, authenticated;
alter table ticker_private.markets enable row level security;

alter table ticker_private.comments drop constraint if exists comments_topic_check;
alter table ticker_private.comments
  add constraint comments_topic_check
  check (topic ~ '^(coin:[a-z0-9-]{1,80}|news:[a-f0-9]{64}|stock:[A-Z0-9.-]{1,16}|event:[0-9]{10}-[0-9]{2}-[0-9]{6})$');

alter table ticker_private.comments
  add column parent_id bigint references ticker_private.comments(id) on delete cascade;

alter table ticker_private.comments
  add column disclosure text not null default 'undisclosed'
  check (disclosure in ('long', 'short', 'none', 'undisclosed'));

create index comments_by_parent on ticker_private.comments(parent_id, id asc)
  where parent_id is not null;

create table ticker_private.blocks (
  blocker uuid not null references public.profiles(id) on delete cascade,
  blocked uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
revoke all on table ticker_private.blocks from public, anon, authenticated;
alter table ticker_private.blocks enable row level security;

-- Read top-level comments (newest first, paged by p_before) with chronological 1-level replies,
-- excluding reported comments and comments from authors blocked by the current member.
create or replace function ticker_private.read_thread(p_topic text, p_before bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id desc), '[]'::jsonb) from (
    select
      c.id,
      c.body,
      c.created_at,
      c.disclosure,
      c.parent_id,
      p.username,
      c.author = auth.uid() as mine,
      (select count(*) from ticker_private.reactions r where r.comment_id = c.id and r.kind = 'up') as ups,
      (select count(*) from ticker_private.reactions r where r.comment_id = c.id and r.kind = 'down') as downs,
      (select count(*) from ticker_private.reactions r where r.comment_id = c.id and r.kind = 'star') as stars,
      (select kind from ticker_private.reactions r where r.comment_id = c.id and r.member = auth.uid()) as reaction,
      coalesce((
        select jsonb_agg(to_jsonb(rep) order by rep.id asc) from (
          select
            rc.id,
            rc.body,
            rc.created_at,
            rc.disclosure,
            rc.parent_id,
            rp.username,
            rc.author = auth.uid() as mine,
            (select count(*) from ticker_private.reactions rr where rr.comment_id = rc.id and rr.kind = 'up') as ups,
            (select count(*) from ticker_private.reactions rr where rr.comment_id = rc.id and rr.kind = 'down') as downs,
            (select count(*) from ticker_private.reactions rr where rr.comment_id = rc.id and rr.kind = 'star') as stars,
            (select kind from ticker_private.reactions rr where rr.comment_id = rc.id and rr.member = auth.uid()) as reaction
          from ticker_private.comments rc
          join public.profiles rp on rp.id = rc.author
          where rc.parent_id = c.id
            and not exists (
              select 1 from ticker_private.reports rf
              where rf.comment_id = rc.id and rf.reporter = auth.uid()
            )
            and not exists (
              select 1 from ticker_private.blocks rb
              where rb.blocker = auth.uid() and rb.blocked = rc.author
            )
          order by rc.id asc
          limit 50
        ) rep
      ), '[]'::jsonb) as replies
    from ticker_private.comments c
    join public.profiles p on p.id = c.author
    where auth.uid() is not null
      and c.topic = p_topic
      and c.parent_id is null
      and (p_before is null or c.id < p_before)
      and not exists (
        select 1 from ticker_private.reports f
        where f.comment_id = c.id and f.reporter = auth.uid()
      )
      and not exists (
        select 1 from ticker_private.blocks b
        where b.blocker = auth.uid() and b.blocked = c.author
      )
    order by c.id desc
    limit 21
  ) t
$$;

drop function public.ticker_action(text, text, text, bigint);
drop function ticker_private.act(text, text, text, bigint);

create function ticker_private.act(
  p_topic text,
  p_action text,
  p_body text default null,
  p_comment bigint default null,
  p_parent bigint default null,
  p_disclosure text default 'undisclosed'
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  writer uuid;
  root_parent bigint := null;
  parent_root bigint;
  safe_disclosure text := coalesce(p_disclosure, 'undisclosed');
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise insufficient_privilege;
  end if;
  if p_action = 'post' then
    if p_topic like 'coin:%' and not exists (
      select 1 from ticker_private.coins where id = substr(p_topic, 6)
    ) then raise exception 'Unknown coin'; end if;
    if p_topic like 'stock:%' and not exists (
      select 1 from ticker_private.markets where symbol = substr(p_topic, 7)
    ) then raise exception 'Unknown security'; end if;
    if p_parent is not null then
      select coalesce(parent_id, id) into parent_root
      from ticker_private.comments
      where id = p_parent and topic = p_topic;
      if parent_root is null then raise exception 'Parent comment unavailable'; end if;
      root_parent := parent_root;
    end if;
    perform 1 from public.profiles where id = me for update;
    if exists (
      select 1 from ticker_private.comments
      where author = me and created_at > now() - interval '5 seconds'
    ) then
      raise exception 'Slow down' using errcode = 'PT429';
    end if;
    insert into ticker_private.comments(topic, author, body, parent_id, disclosure)
    values (p_topic, me, btrim(p_body), root_parent, safe_disclosure);
    return;
  end if;
  select author into writer from ticker_private.comments where id = p_comment and topic = p_topic;
  if writer is null then raise exception 'Comment unavailable'; end if;
  if p_action = 'delete' and writer = me then
    delete from ticker_private.comments where id = p_comment and author = me;
  elsif p_action = 'report' and writer <> me then
    insert into ticker_private.reports(comment_id, reporter)
    values (p_comment, me) on conflict do nothing;
  elsif p_action = 'block' and writer <> me then
    insert into ticker_private.blocks(blocker, blocked)
    values (me, writer) on conflict do nothing;
  elsif p_action = 'clear' then
    delete from ticker_private.reactions where comment_id = p_comment and member = me;
  elsif p_action in ('up', 'down', 'star') then
    insert into ticker_private.reactions(comment_id, member, kind)
    values (p_comment, me, p_action)
    on conflict (comment_id, member) do update set kind = excluded.kind;
  else
    raise insufficient_privilege;
  end if;
end
$$;

create function ticker_private.list_blocks()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) from (
    select p.username, b.created_at
    from ticker_private.blocks b
    join public.profiles p on p.id = b.blocked
    where auth.uid() is not null and b.blocker = auth.uid()
    order by b.created_at desc
    limit 100
  ) t
$$;

create function ticker_private.remove_block(p_username text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  target uuid;
begin
  if me is null then raise insufficient_privilege; end if;
  select id into target from public.profiles where username = lower(btrim(p_username));
  if target is not null then
    delete from ticker_private.blocks where blocker = me and blocked = target;
  end if;
end
$$;

create function public.ticker_action(
  p_topic text,
  p_action text,
  p_body text default null,
  p_comment bigint default null,
  p_parent bigint default null,
  p_disclosure text default 'undisclosed'
)
returns void language sql security invoker set search_path = '' as $$
  select ticker_private.act(p_topic, p_action, p_body, p_comment, p_parent, p_disclosure)
$$;

create function public.ticker_blocks()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select ticker_private.list_blocks()
$$;

create function public.ticker_unblock(p_username text)
returns void language sql security invoker set search_path = '' as $$
  select ticker_private.remove_block(p_username)
$$;

revoke all on function
  ticker_private.act(text, text, text, bigint, bigint, text),
  ticker_private.list_blocks(),
  ticker_private.remove_block(text),
  public.ticker_action(text, text, text, bigint, bigint, text),
  public.ticker_blocks(),
  public.ticker_unblock(text)
  from public, anon, authenticated;

grant execute on function
  ticker_private.act(text, text, text, bigint, bigint, text),
  ticker_private.list_blocks(),
  ticker_private.remove_block(text),
  public.ticker_action(text, text, text, bigint, bigint, text),
  public.ticker_blocks(),
  public.ticker_unblock(text)
  to authenticated;
