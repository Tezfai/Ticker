-- F-01. Profiles remain private until community visibility has its own policy.
create table public.profiles (
  id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z][a-z0-9_]{2,23}$'),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 50),
  avatar_path text check (
    avatar_path ~ ('^' || id::text || '/[0-9]{13}[.]jpg$')
  ),
  experience text check (experience in ('new', 'regular', 'experienced')),
  interests text[] not null default '{}' check (
    cardinality(interests) <= 8 and array_position(interests, null) is null
    and interests <@ array['Technology','Healthcare','Energy','Finance','Industrials','Consumer','Real estate','Utilities']
  ),
  symbols text[] not null default '{}' check (
    cardinality(symbols) <= 15 and array_position(symbols, null) is null
    and (cardinality(symbols) = 0 or array_to_string(symbols, ',') ~ '^[A-Z][A-Z0-9.]{0,9}(,[A-Z][A-Z0-9.]{0,9})*$')
  ),
  issuer_relationship boolean,
  paid_promotion boolean,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (username, display_name, avatar_path, experience, interests, symbols, issuer_relationship, paid_promotion),
      update (username, display_name, avatar_path, experience, interests, symbols, issuer_relationship, paid_promotion)
  on public.profiles to authenticated;

create policy "Read own profile" on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy "Create own profile" on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);
create policy "Edit own profile" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- A new object name per edit avoids serving stale photos. Never use a public URL.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ticker-avatars', 'ticker-avatars', false, 524288, array['image/jpeg']);

create policy "Read own Ticker photos" on storage.objects for select to authenticated
  using (bucket_id = 'ticker-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Add own Ticker photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'ticker-avatars' and name ~ ('^' || (select auth.uid())::text || '/[0-9]{13}[.]jpg$'));
create policy "Remove own Ticker photos" on storage.objects for delete to authenticated
  using (bucket_id = 'ticker-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
