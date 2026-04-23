-- supabase/schema.sql
-- Run this in the Supabase SQL Editor (or via `supabase db reset`).
-- Creates the full NoteXchange schema on top of Supabase Auth.
--
-- Design notes
-- ------------
-- * `auth.users` is managed by Supabase Auth (we don't touch it).
--   `public.profiles` extends it 1:1 via a shared UUID.
-- * A trigger on auth.users automatically inserts a matching
--   profiles row on signup, pulling name/campus from raw_user_meta_data.
-- * Ratings use a unique (rated_id, from_id) pair so users can't
--   rate the same person twice; a second call just updates the row.
-- * `profiles.rating` and `profiles.rating_count` are maintained by
--   a trigger on the ratings table — no manual recomputation.
-- * Locations are stored as lat/lng columns. PostGIS would be nicer
--   but adds setup friction; Haversine in Node is fine at this scale.

-- --------------------------------------------------------- extensions
create extension if not exists pgcrypto;

-- ----------------------------------------------------------- enums
do $$ begin
  create type listing_condition as enum ('New', 'Good', 'Used');
exception when duplicate_object then null; end $$;

do $$ begin
  create type listing_status as enum ('available', 'sold', 'removed');
exception when duplicate_object then null; end $$;

-- --------------------------------------------------------- profiles
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  name          text not null default '',
  email         text not null default '',
  campus        text,
  bio           text default '',
  avatar_url    text default '',
  avatar_color  text default '#C1440E',
  latitude      double precision,
  longitude     double precision,
  rating        numeric(3,2) default 0,
  rating_count  integer default 0,
  verified      boolean default false,
  created_at    timestamptz default now()
);

-- Auto-create a profile row when a new auth user is inserted.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, campus)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'campus'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- --------------------------------------------------------- listings
create table if not exists public.listings (
  id           uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  title       text not null,
  description text not null,
  subject     text not null,
  semester    integer not null check (semester between 1 and 10),
  condition   listing_condition not null,
  price       integer not null default 0 check (price >= 0),
  donate      boolean not null default false,
  -- image_url is the FULL public URL the frontend renders. image_path is
  -- the Supabase Storage object path, kept so the owner can delete it later.
  image_url   text default '',
  image_path  text default '',
  campus      text,
  latitude    double precision,
  longitude   double precision,
  status      listing_status not null default 'available',
  views       integer not null default 0,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

create index if not exists idx_listings_owner    on public.listings(owner_id);
create index if not exists idx_listings_subject  on public.listings(subject);
create index if not exists idx_listings_semester on public.listings(semester);
create index if not exists idx_listings_donate   on public.listings(donate);
create index if not exists idx_listings_status   on public.listings(status);
create index if not exists idx_listings_created  on public.listings(created_at desc);
-- Generated tsvector for optional FTS fallback. Our primary search ranking
-- is TF-IDF computed in Node (see server/utils/search.js) but having the
-- index means simple keyword pre-filtering is cheap.
create index if not exists idx_listings_tsv on public.listings
  using gin (to_tsvector('english',
    coalesce(title, '') || ' ' || coalesce(description, '') || ' ' || coalesce(subject, '')));

-- Auto-bump updated_at
create or replace function public.bump_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists listings_bump_updated_at on public.listings;
create trigger listings_bump_updated_at
  before update on public.listings
  for each row execute function public.bump_updated_at();

-- --------------------------------------------------------- messages
create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  from_id     uuid not null references public.profiles(id) on delete cascade,
  to_id       uuid not null references public.profiles(id) on delete cascade,
  listing_id  uuid references public.listings(id) on delete set null,
  text        text not null check (char_length(text) > 0 and char_length(text) <= 2000),
  read        boolean not null default false,
  created_at  timestamptz default now(),
  check (from_id <> to_id)
);
create index if not exists idx_messages_thread on public.messages(from_id, to_id, created_at desc);
create index if not exists idx_messages_unread on public.messages(to_id, read);

-- --------------------------------------------------------- ratings
create table if not exists public.ratings (
  id         uuid primary key default gen_random_uuid(),
  rated_id   uuid not null references public.profiles(id) on delete cascade,
  from_id    uuid not null references public.profiles(id) on delete cascade,
  value      integer not null check (value between 1 and 5),
  comment    text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (rated_id, from_id),
  check (rated_id <> from_id)
);
create index if not exists idx_ratings_rated on public.ratings(rated_id);

-- Recompute rated user's aggregate when a rating is added/updated/removed.
create or replace function public.recompute_user_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := coalesce(new.rated_id, old.rated_id);
  avg_v  numeric;
  cnt    integer;
begin
  select round(avg(value)::numeric, 2), count(*) into avg_v, cnt
    from public.ratings where rated_id = target;
  update public.profiles
     set rating = coalesce(avg_v, 0), rating_count = coalesce(cnt, 0)
   where id = target;
  return null;
end;
$$;

drop trigger if exists on_rating_change on public.ratings;
create trigger on_rating_change
  after insert or update or delete on public.ratings
  for each row execute function public.recompute_user_rating();

drop trigger if exists ratings_bump_updated_at on public.ratings;
create trigger ratings_bump_updated_at
  before update on public.ratings
  for each row execute function public.bump_updated_at();
