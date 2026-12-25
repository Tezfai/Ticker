-- Isolated test databases only. All test rows are rolled back.
begin;
insert into auth.users (id) values
  ('10000000-0000-4000-8000-000000000011'),
  ('20000000-0000-4000-8000-000000000022');

set local role anon;
do $$
begin
  begin
    perform public.ticker_blocks();
    raise exception 'anonymous blocks read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ticker_unblock('alpha_f06');
    raise exception 'anonymous unblock';
  exception when insufficient_privilege then null; end;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000011';
insert into public.profiles(username, display_name) values ('alpha_f06', 'Alpha Private');

do $$
declare
  stock_topic text := 'stock:AAPL';
  event_topic text := 'event:0000320193-26-000004';
  row_data jsonb;
begin
  -- Reject unknown stock symbol, malformed event id and invalid disclosure.
  begin
    perform public.ticker_action('stock:FAKE', 'post', 'nope');
    raise exception 'unknown stock accepted';
  exception when others then null; end;
  begin
    perform public.ticker_action('event:not-an-accession', 'post', 'nope');
    raise exception 'invalid event topic accepted';
  exception when check_violation then null; end;
  begin
    perform public.ticker_action(stock_topic, 'post', 'bad disclosure', null, null, 'insider');
    raise exception 'invalid disclosure accepted';
  exception when check_violation then null; end;

  -- Post on a stock topic with explicit position disclosure.
  perform public.ticker_action(stock_topic, 'post', 'Watching gross margin trend', null, null, 'long');
  row_data := public.ticker_thread(stock_topic)->0;
  if row_data->>'disclosure' <> 'long' or row_data->>'username' <> 'alpha_f06' then
    raise exception 'missing stock comment or disclosure';
  end if;

  -- Cannot self-block.
  begin
    perform public.ticker_action(stock_topic, 'block', null, (row_data->>'id')::bigint);
    raise exception 'self-block succeeded';
  exception when insufficient_privilege then null; end;
end $$;

-- Second account posts on an event, replies to alpha_f06, and tests blocking.
set local request.jwt.claim.sub = '20000000-0000-4000-8000-000000000022';
insert into public.profiles(username, display_name) values ('beta_f06', 'Beta Private');

do $$
declare
  stock_topic text := 'stock:AAPL';
  event_topic text := 'event:0000320193-26-000004';
  parent_id bigint := (public.ticker_thread(stock_topic)->0->>'id')::bigint;
  thread jsonb;
  blocks jsonb;
begin
  -- Cross-topic reply must fail.
  begin
    perform public.ticker_action(event_topic, 'post', 'wrong topic', null, parent_id, 'none');
    raise exception 'cross-topic reply accepted';
  exception when others then null; end;

  -- Valid reply with disclosure attaches inside parent.replies.
  perform public.ticker_action(stock_topic, 'post', 'Comparing to 10-K figures', null, parent_id, 'none');
  thread := public.ticker_thread(stock_topic);
  if jsonb_array_length(thread) <> 1 or jsonb_array_length(thread->0->'replies') <> 1 then
    raise exception 'reply not nested under parent';
  end if;
  if thread->0->'replies'->0->>'disclosure' <> 'none' or thread->0->'replies'->0->>'username' <> 'beta_f06' then
    raise exception 'reply metadata mismatch';
  end if;

  -- Blocking alpha_f06 hides alpha_f06 comments and exposes only handle/timestamp in ticker_blocks().
  perform public.ticker_action(stock_topic, 'block', null, parent_id);
  if jsonb_array_length(public.ticker_thread(stock_topic)) <> 0 then
    raise exception 'blocked author still visible';
  end if;
  blocks := public.ticker_blocks();
  if jsonb_array_length(blocks) <> 1 or blocks->0->>'username' <> 'alpha_f06'
    or blocks->0 ?| array['blocked', 'blocker', 'id', 'display_name'] then
    raise exception 'wrong block projection';
  end if;

  -- Direct table read on blocks remains forbidden.
  begin
    perform 1 from ticker_private.blocks;
    raise exception 'direct read on blocks';
  exception when insufficient_privilege then null; end;

  -- Unblocking restores visibility cleanly.
  perform public.ticker_unblock('alpha_f06');
  if jsonb_array_length(public.ticker_blocks()) <> 0
    or jsonb_array_length(public.ticker_thread(stock_topic)) <> 1 then
    raise exception 'unblock did not restore thread';
  end if;
end $$;

rollback;
