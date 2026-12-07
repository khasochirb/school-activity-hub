-- Official school identity (202611300001).
--
-- Each school that signs an agreement gets a page that looks like its own:
-- its full official name, crest/logo, colour, motto, contact details and a
-- cover photo, shown on the public school site, the sign-in page and the app.
--
-- School admins edit the identity fields through the app (service role, after
-- a role check). `partnered_at` marks an official agreement and is set only by
-- platform admins; it drives the "Official school page" badge.
--
-- Also closes a column hole: the old table-wide UPDATE grant let a school
-- admin rewrite any column of their own row (status, slug, is_demo) because
-- RLS gates rows, not columns. Signed-in users keep UPDATE on name and
-- province only (the settings form); everything else goes through the server.

alter table public.schools
  add column if not exists official_name text,
  add column if not exists short_name text,
  add column if not exists motto text,
  add column if not exists founded_year integer,
  add column if not exists principal_name text,
  add column if not exists address text,
  add column if not exists phone text,
  add column if not exists email text,
  add column if not exists website_url text,
  add column if not exists facebook_url text,
  add column if not exists brand_color text,
  add column if not exists logo_path text,
  add column if not exists hero_path text,
  add column if not exists partnered_at timestamptz;

alter table public.schools drop constraint if exists schools_identity_lengths;
alter table public.schools
  add constraint schools_identity_lengths check (
    (official_name is null or length(official_name) <= 200)
    and (short_name is null or length(short_name) <= 60)
    and (motto is null or length(motto) <= 160)
    and (principal_name is null or length(principal_name) <= 120)
    and (address is null or length(address) <= 300)
    and (phone is null or length(phone) <= 40)
    and (email is null or length(email) <= 120)
    and (website_url is null or length(website_url) <= 200)
    and (facebook_url is null or length(facebook_url) <= 200)
    and (logo_path is null or length(logo_path) <= 300)
    and (hero_path is null or length(hero_path) <= 300)
  );

alter table public.schools drop constraint if exists schools_founded_year_range;
alter table public.schools
  add constraint schools_founded_year_range check (founded_year is null or founded_year between 1800 and 2100);

alter table public.schools drop constraint if exists schools_brand_color_format;
alter table public.schools
  add constraint schools_brand_color_format check (brand_color is null or brand_color ~ '^#[0-9a-f]{6}$');

alter table public.schools drop constraint if exists schools_links_https;
alter table public.schools
  add constraint schools_links_https check (
    (website_url is null or website_url ~ '^https?://')
    and (facebook_url is null or facebook_url ~ '^https://')
  );

-- Column-level lockdown. Writes to everything else happen server-side.
revoke insert, update, delete, truncate on public.schools from anon, authenticated;
grant update (name, province) on public.schools to authenticated;
