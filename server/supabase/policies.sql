-- supabase/policies.sql
-- Row-Level Security for NoteXchange.
--
-- With RLS on, the client SDK (using the anon key + a user's JWT) can only
-- do what these policies allow. The server-side Express layer uses the
-- service_role key, which bypasses RLS entirely — so these policies exist
-- to protect any direct-from-client calls (e.g. the frontend uploading
-- an image or listening to realtime changes).
--
-- Rule of thumb here:
--   * Anything on a user's own profile/listing/rating → only that user
--   * Messages → only the two participants
--   * Reads of listings & profiles → anyone (the app is a marketplace)

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.messages enable row level security;
alter table public.ratings  enable row level security;

-- ---------------------------------------------------------- profiles
drop policy if exists "profiles: read (public)"       on public.profiles;
drop policy if exists "profiles: update (self)"       on public.profiles;
drop policy if exists "profiles: insert (self)"       on public.profiles;

create policy "profiles: read (public)"
  on public.profiles for select using (true);

create policy "profiles: insert (self)"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "profiles: update (self)"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ---------------------------------------------------------- listings
drop policy if exists "listings: read (public)"       on public.listings;
drop policy if exists "listings: insert (authed)"     on public.listings;
drop policy if exists "listings: update (owner)"      on public.listings;
drop policy if exists "listings: delete (owner)"      on public.listings;

create policy "listings: read (public)"
  on public.listings for select using (true);

create policy "listings: insert (authed)"
  on public.listings for insert
  with check (auth.uid() = owner_id);

create policy "listings: update (owner)"
  on public.listings for update
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

create policy "listings: delete (owner)"
  on public.listings for delete
  using (auth.uid() = owner_id);

-- ---------------------------------------------------------- messages
drop policy if exists "messages: read (participants)" on public.messages;
drop policy if exists "messages: insert (sender)"     on public.messages;
drop policy if exists "messages: update (recipient)"  on public.messages;

create policy "messages: read (participants)"
  on public.messages for select
  using (auth.uid() = from_id or auth.uid() = to_id);

create policy "messages: insert (sender)"
  on public.messages for insert
  with check (auth.uid() = from_id);

-- Recipient is allowed to update (to flip `read` true). They can't change
-- text/from_id/to_id — the app-side layer enforces that, and you can tighten
-- further by restricting to specific columns using a column-level grant.
create policy "messages: update (recipient)"
  on public.messages for update
  using (auth.uid() = to_id)
  with check (auth.uid() = to_id);

-- ---------------------------------------------------------- ratings
drop policy if exists "ratings: read (public)"        on public.ratings;
drop policy if exists "ratings: insert (self)"        on public.ratings;
drop policy if exists "ratings: update (self)"        on public.ratings;
drop policy if exists "ratings: delete (self)"        on public.ratings;

create policy "ratings: read (public)"
  on public.ratings for select using (true);

create policy "ratings: insert (self)"
  on public.ratings for insert
  with check (auth.uid() = from_id and auth.uid() <> rated_id);

create policy "ratings: update (self)"
  on public.ratings for update
  using (auth.uid() = from_id)
  with check (auth.uid() = from_id);

create policy "ratings: delete (self)"
  on public.ratings for delete
  using (auth.uid() = from_id);
