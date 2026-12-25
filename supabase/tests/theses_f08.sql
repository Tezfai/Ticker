-- Isolated test databases only. All test rows are rolled back.
begin;
insert into auth.users (id) values
  ('10000000-0000-4000-8000-000000000031'),
  ('20000000-0000-4000-8000-000000000032');

set local role anon;
do $$
begin
  begin
    perform public.ticker_theses('USD', 'AAPL');
    raise exception 'anonymous theses read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ticker_calibration('alpha_f08');
    raise exception 'anonymous calibration read';
  exception when insufficient_privilege then null; end;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000031';
insert into public.profiles(username, display_name) values ('alpha_f08', 'Alpha Private');

do $$
declare
  tid uuid;
  ver integer;
  rows jsonb;
begin
  -- Reject unknown asset and invalid horizon.
  begin
    perform public.ticker_create_thesis(
      'USD', 'FAKE', 'FAKE', 'USD', 'bullish', '30d', 'long',
      100, now(), 'Finnhub', 'Valid length summary', 'Price drops 20%'
    );
    raise exception 'unknown security accepted';
  exception when others then null; end;

  tid := public.ticker_create_thesis(
    'USD', 'AAPL', 'AAPL', 'USD', 'bullish', '30d', 'long',
    210.50, now(), 'Finnhub', 'Services margin expansion drives earnings beat',
    'Gross margin falls below 44%', 'Upcoming quarterly filing', 235
  );

  ver := public.ticker_revise_thesis(
    tid, 'Services margin expansion still intact after supply update',
    'Gross margin falls below 44% or services growth slows under 8%',
    'Added services growth floor', 'Q1 filing', 240
  );
  if ver <> 2 then raise exception 'expected version 2'; end if;

  rows := public.ticker_theses('USD', 'AAPL');
  if jsonb_array_length(rows) <> 1 or jsonb_array_length(rows->0->'versions') <> 2 then
    raise exception 'missing immutable versions';
  end if;

  -- Direct table access remains forbidden.
  begin
    perform 1 from ticker_private.theses;
    raise exception 'direct read on theses';
  exception when insufficient_privilege then null; end;

  -- Hide thesis from public view.
  perform public.ticker_set_thesis_hidden(tid, true);
end $$;

-- Second account cannot see hidden thesis, cannot revise it,
-- and STILL sees it counted in aggregate calibration.
set local request.jwt.claim.sub = '20000000-0000-4000-8000-000000000032';
insert into public.profiles(username, display_name) values ('beta_f08', 'Beta Private');

do $$
declare
  cal jsonb;
begin
  if jsonb_array_length(public.ticker_theses('USD', 'AAPL')) <> 0 then
    raise exception 'hidden thesis leaked to other member';
  end if;
  cal := public.ticker_calibration('alpha_f08');
  if cal->>'total' <> '1' or cal->>'active' <> '1' then
    raise exception 'hidden thesis excluded from calibration';
  end if;
end $$;

-- Privileged trigger check: historical versions cannot be mutated or deleted.
reset role;
do $$
begin
  begin
    update ticker_private.thesis_versions set summary = 'rewritten history' where version = 1;
    raise exception 'version update allowed';
  exception when raise_exception then null; end;
  begin
    delete from ticker_private.thesis_versions where version = 1;
    raise exception 'version delete allowed';
  exception when raise_exception then null; end;
end $$;

rollback;
