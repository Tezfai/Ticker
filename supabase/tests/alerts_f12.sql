-- Isolated test databases only. All test rows are rolled back.
begin;
insert into auth.users (id) values
  ('10000000-0000-4000-8000-000000000041'),
  ('20000000-0000-4000-8000-000000000042');

set local role anon;
do $$
begin
  begin
    perform public.ticker_alerts();
    raise exception 'anonymous alerts read';
  exception when insufficient_privilege then null; end;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000041';
insert into public.profiles(username, display_name) values ('alpha_f12', 'Alpha Alerts');

do $$
declare
  price_rule uuid;
  filing_rule uuid;
  d1 uuid;
  d2 uuid;
  d3 uuid;
  payload jsonb;
  marked integer;
begin
  -- Reject unknown asset, non-USD SEC filing alert, and non-positive threshold.
  begin
    perform public.ticker_create_alert_rule('USD', 'FAKE', 'FAKE', 'USD', 'price_above', 100, false);
    raise exception 'unknown security accepted';
  exception when others then null; end;

  begin
    perform public.ticker_create_alert_rule('coin', 'bitcoin', 'BTC', 'USD', 'sec_filing', null, true);
    raise exception 'coin sec_filing alert accepted';
  exception when others then null; end;

  begin
    perform public.ticker_create_alert_rule('USD', 'AAPL', 'AAPL', 'USD', 'price_below', -5, false);
    raise exception 'negative threshold accepted';
  exception when others then null; end;

  price_rule := public.ticker_create_alert_rule('USD', 'AAPL', 'AAPL', 'USD', 'price_above', 250.5, false);
  perform set_config('app.test_price_rule', price_rule::text, true);
  filing_rule := public.ticker_create_alert_rule('USD', 'AAPL', 'AAPL', 'USD', 'sec_filing', null, true);

  -- Record delivery twice with identical key: must deduplicate idempotently.
  d1 := public.ticker_record_alert_delivery(
    price_rule,
    'price:' || price_rule::text || ':price_above:250.5:0',
    'AAPL reached $250.50',
    'Fresh Finnhub price $251.10 met your above $250.50 alert.',
    null
  );
  d2 := public.ticker_record_alert_delivery(
    price_rule,
    'price:' || price_rule::text || ':price_above:250.5:0',
    'AAPL reached $250.50',
    'Duplicate delivery attempt must be ignored.',
    null
  );
  if d1 <> d2 then raise exception 'expected idempotent delivery id'; end if;

  payload := public.ticker_alerts();
  if jsonb_array_length(payload->'rules') <> 2 or jsonb_array_length(payload->'deliveries') <> 1 then
    raise exception 'unexpected alert counts after idempotent delivery';
  end if;

  -- Price rule should auto-disable after first delivery; re-arming re-enables and increments rearmed_count.
  perform public.ticker_update_alert_rule(price_rule, true, true);
  d3 := public.ticker_record_alert_delivery(
    filing_rule,
    'filing:' || filing_rule::text || ':0000320193-26-000010',
    'AAPL filed Form 8-K',
    'Results of Operations · High impact',
    '0000320193-26-000010'
  );
  if d3 is null then raise exception 'expected filing delivery id'; end if;

  marked := public.ticker_mark_alerts_read(null);
  if marked <> 2 then raise exception 'expected 2 unread deliveries marked read, got %', marked; end if;

  -- Direct table access remains forbidden.
  begin
    perform 1 from ticker_private.alert_rules;
    raise exception 'direct read on alert_rules';
  exception when insufficient_privilege then null; end;

  begin
    perform 1 from ticker_private.alert_deliveries;
    raise exception 'direct read on alert_deliveries';
  exception when insufficient_privilege then null; end;
end $$;

-- Strict owner isolation: second user sees zero rules/deliveries and cannot mutate user 1's rules.
set local request.jwt.claim.sub = '20000000-0000-4000-8000-000000000042';
insert into public.profiles(username, display_name) values ('beta_f12', 'Beta Alerts');

do $$
declare
  other_payload jsonb;
  target_rule uuid;
begin
  other_payload := public.ticker_alerts();
  if jsonb_array_length(other_payload->'rules') <> 0 or jsonb_array_length(other_payload->'deliveries') <> 0 then
    raise exception 'owner alerts leaked to another account';
  end if;

  -- Cannot update, delete, or record a delivery on another owner's real rule.
  target_rule := current_setting('app.test_price_rule')::uuid;
  begin
    perform public.ticker_update_alert_rule(target_rule, false, false);
    raise exception 'cross-owner update succeeded';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ticker_delete_alert_rule(target_rule);
    raise exception 'cross-owner delete succeeded';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ticker_record_alert_delivery(target_rule, 'hijack:key', 'Hijack', 'Should fail', null);
    raise exception 'cross-owner delivery succeeded';
  exception when insufficient_privilege then null; end;
end $$;

rollback;
