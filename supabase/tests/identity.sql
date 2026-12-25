-- Run only on an isolated disposable Supabase database. All identities are test fixtures.
begin;
insert into auth.users (id) values ('10000000-0000-4000-8000-000000000001'), ('20000000-0000-4000-8000-000000000002');
set local role anon;
do $$
begin
  perform 1 from public.profiles;
  raise exception 'anonymous read permitted';
exception when insufficient_privilege then null;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
insert into public.profiles (username,display_name,interests,symbols)
values ('alpha_1', 'First', array['Energy'], array['BRK.B','AAPL']);
update public.profiles set display_name='Edited' where id=auth.uid();
insert into storage.objects (bucket_id,name) values ('ticker-avatars',auth.uid()::text||'/1234567890123.jpg');
do $$
begin
  if (select count(*) from public.profiles where display_name='Edited') <> 1 then
    raise exception 'missing own profile';
  end if;
  begin
    update public.profiles set username='Invalid Name';
    raise exception 'invalid username permitted';
  exception when check_violation then null;
  end;
  begin
    update public.profiles set interests=array['Unsupported'];
    raise exception 'invalid interests permitted';
  exception when check_violation then null;
  end;
  begin
    update public.profiles set symbols=array_fill('AAPL'::text, array[16]);
    raise exception 'too many stock selections permitted';
  exception when check_violation then null;
  end;
  begin
    update public.profiles set avatar_path='20000000-0000-4000-8000-000000000002/1234567890123.jpg';
    raise exception 'foreign avatar path permitted';
  exception when check_violation then null;
  end;
  begin
    update public.profiles set id='20000000-0000-4000-8000-000000000002';
    raise exception 'owner change permitted';
  exception when insufficient_privilege then null;
  end;
end $$;

set local request.jwt.claim.sub = '20000000-0000-4000-8000-000000000002';
do $$
begin
  if exists (select 1 from public.profiles) or exists (select 1 from storage.objects) then
    raise exception 'cross-account read permitted';
  end if;
  update public.profiles set display_name='Wrong';
  if found then raise exception 'cross-account write permitted'; end if;
  begin
    delete from storage.objects where bucket_id='ticker-avatars'
      and name='10000000-0000-4000-8000-000000000001/1234567890123.jpg';
    if found then raise exception 'cross-account photo deletion permitted'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id,name)
    values ('ticker-avatars','10000000-0000-4000-8000-000000000001/1234567890124.jpg');
    raise exception 'cross-account photo write permitted';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.profiles (username,display_name) values ('alpha_1','Second');
    raise exception 'duplicate username permitted';
  exception when unique_violation then null;
  end;
  insert into public.profiles (username,display_name) values ('beta_2','Second');
  if (select count(*) from public.profiles) <> 1 then raise exception 'incorrect profile count'; end if;
end $$;
rollback;
