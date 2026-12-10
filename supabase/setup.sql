-- =====================================================================
-- Sole Selling Form — Supabase setup
-- Run this ONCE in a new Supabase project: SQL Editor → paste → Run.
-- Recreates the `projects` table, its security rules, and the data
-- restored from the old project's backup.
-- =====================================================================

-- 1. Table --------------------------------------------------------------
create table if not exists public.projects (
  id           bigint generated always as identity primary key,
  slug         text not null unique,
  name         text not null,
  tagline      text,
  property_for text not null default 'Buy',
  property     text not null default 'Flat',
  location     text,
  city         text,
  state        text,
  lead_source  text not null default 'Walk In',
  chips        jsonb default '[]'::jsonb,
  active       boolean not null default true,
  created_at   timestamptz default now()
);

-- 2. Security: the public website may only READ active projects ----------
alter table public.projects enable row level security;

drop policy if exists "Public can read active projects" on public.projects;
create policy "Public can read active projects"
  on public.projects for select
  to anon
  using (active = true);

revoke all on table public.projects from anon;
grant select on table public.projects to anon;

-- 3. Data (from the old project's backup) --------------------------------
insert into public.projects
  (slug, name, tagline, property_for, property, location, city, state, lead_source, chips, active, created_at)
values
  ('amrut-orchid', 'Amrut Orchid',
   'Premium 3 BHK Flats · Chandkheda (TP-44), Ahmedabad',
   'Buy', 'Flat', 'Chandkheda', 'Ahmedabad', 'Gujarat', 'Walk In',
   '["3 BHK", "Flat", "Chandkheda"]', true, '2026-06-13 12:06:22.432012+00'),
  ('nandanvan', 'Nandanvan',
   'Premium 3 & 5 BHK Residences · Motera, Ahmedabad',
   'Buy', 'Flat', 'Motera', 'Ahmedabad', 'Gujarat', 'Walk In',
   '["3 BHK", "5 BHK", "Flat", "Motera"]', true, '2026-10-09 10:09:05.693836+00')
on conflict (slug) do nothing;

-- 4. Check: should list both projects -----------------------------------
select slug, name, active from public.projects order by id;

-- ---------------------------------------------------------------------
-- Adding a new project later — copy, edit, run:
--
-- insert into public.projects (slug, name, tagline, location, city, state, chips)
-- values ('my-new-project', 'My New Project', 'Premium 2 & 3 BHK · Area, City',
--         'Area', 'Ahmedabad', 'Gujarat', '["2 BHK", "3 BHK", "Flat"]');
--
-- Form link:  https://<your-site>/?project=my-new-project
-- To hide a project:  update public.projects set active = false where slug = '...';
-- ---------------------------------------------------------------------
