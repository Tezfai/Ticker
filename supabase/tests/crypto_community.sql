-- Isolated test databases only. All test rows are rolled back.
begin;
insert into auth.users (id) values ('10000000-0000-4000-8000-000000000001'), ('20000000-0000-4000-8000-000000000002');
set local role anon;
do $$
begin
  begin
    perform public.ticker_thread('coin:bitcoin');
    raise exception 'anonymous thread read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ticker_action('coin:bitcoin','post','hi');
    raise exception 'anonymous write';
  exception when insufficient_privilege then null; end;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
insert into public.profiles(username, display_name, symbols) values ('alpha_1','Private Name',array['NVDA']);
update public.profiles set coin_ids=array['dogecoin','ethereum'];
do $$
begin
  if not exists (select 1 from public.profiles where coin_ids=array['dogecoin','ethereum'] and symbols=array['NVDA']) then
    raise exception 'failed to preserve private choices';
  end if;
  update public.profiles set symbols=array['NVDA','SHOP.TRT','USDCAD','BRK.B'];
  if not exists (select 1 from public.profiles where coin_ids=array['dogecoin','ethereum']
    and symbols=array['NVDA','SHOP.TRT','USDCAD','BRK.B']) then
    raise exception 'market edits changed coin pins or lost the market selection order';
  end if;
  begin
    update public.profiles set symbols=array_fill('NVDA'::text, array[16]);
    raise exception 'market pin limit exceeded';
  exception when check_violation then null; end;
  begin
    update public.profiles set coin_ids=array['invalid'];
    raise exception 'invalid asset accepted';
  exception when check_violation then null; end;
  begin
    perform public.ticker_action('coin:bitcoin','post','   ');
    raise exception 'blank comment';
  exception when check_violation then null; end;
  perform public.ticker_action('coin:bitcoin','post','hello');
  begin
    perform public.ticker_action('coin:bitcoin','post','spam');
    raise exception 'no rate limit';
  exception when sqlstate 'PT429' then null; end;
end $$;

set local request.jwt.claim.sub = '20000000-0000-4000-8000-000000000002';
insert into public.profiles(username,display_name) values ('beta_2','Second');
do $$
declare
  topic text := 'coin:bitcoin';
  news text := 'news:'||repeat('a',64);
  row_data jsonb := public.ticker_thread(topic)->0;
  target bigint := (row_data->>'id')::bigint;
begin
  if exists(select 1 from public.profiles where username='alpha_1') then raise exception 'profile leaked'; end if;
  if target is null or row_data->>'username'<>'alpha_1' or row_data->>'body'<>'hello'
    or row_data->>'mine'<>'false' or row_data ?| array['author','display_name','coin_ids','symbols','email'] then
    raise exception 'wrong public projection';
  end if;
  begin
    perform 1 from ticker_private.comments;
    raise exception 'direct read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ticker_action(topic,'delete',null,target);
    raise exception 'foreign delete';
  exception when insufficient_privilege then null; end;
  perform public.ticker_action(topic,'up',null,target);
  perform public.ticker_action(topic,'up',null,target);
  if public.ticker_thread(topic)->0->>'ups'<>'1' then raise exception 'duplicate vote'; end if;
  perform public.ticker_action(topic,'down',null,target);
  if public.ticker_thread(topic)->0->>'ups'<>'0' or public.ticker_thread(topic)->0->>'downs'<>'1' then raise exception 'vote swap'; end if;
  perform public.ticker_action(topic,'clear',null,target);
  if public.ticker_thread(topic)->0->>'downs'<>'0' then raise exception 'undo failed'; end if;
  perform public.ticker_action(topic,'star',null,target);
  perform public.ticker_action(news,'post','story');
  if public.ticker_thread(news)->0->>'body'<>'story' or public.ticker_thread(topic)->0->>'body'<>'hello' then raise exception 'thread crossed'; end if;
  perform public.ticker_action(topic,'report',null,target);
  if jsonb_array_length(public.ticker_thread(topic))<>0 then raise exception 'report did not hide'; end if;
end $$;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
do $$
declare
  data jsonb := public.ticker_thread('coin:bitcoin')->0;
begin
  if data is null or data->>'stars'<>'1' or data->>'reaction' is not null then raise exception 'reaction privacy'; end if;
  perform public.ticker_action('coin:bitcoin','delete',null,(data->>'id')::bigint);
  if jsonb_array_length(public.ticker_thread('coin:bitcoin'))<>0 then raise exception 'owner delete'; end if;
end $$;
rollback;
