-- 0095: Gemerkte Korrekturen / Serien-Vorgaben im Korrektur-Player (08.12.2026)
-- ---------------------------------------------------------------------------
-- Fassie sagt etwas einmal ("Klavier-Grundsound zu langsam, Sound wie in Video X")
-- und merkt es fuer eine Serie (Titel-Praefix, z. B. "MHZ S1") oder den ganzen Kunden.
--  * automatisch = true: geht mit der NAECHSTEN Korrekturrunde jedes passenden Videos
--    an den Schnitt-Chat mit (nicht sofort, kein Neuschnitt). Pro Video einmal,
--    festgehalten in schnitt_vorgabe_videos.
--  * Alle gemerkten sind ausserdem Schnellauswahl in den Eingabefeldern.
-- Additiv und wiederholbar.

create table if not exists public.schnitt_vorgaben (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id),
  serie text,                                  -- Titel-Praefix; null = alle Videos des Kunden
  text text not null check (length(trim(text)) > 0),
  referenz_video_id uuid references public.videos(id),
  referenz_sekunde numeric,
  automatisch boolean not null default true,
  erstellt_von uuid default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists schnitt_vorgaben_client on public.schnitt_vorgaben (client_id) where deleted_at is null;

create table if not exists public.schnitt_vorgabe_videos (
  vorgabe_id uuid not null references public.schnitt_vorgaben(id),
  video_id uuid not null references public.videos(id),
  status text not null default 'mitgegeben' check (status in ('mitgegeben', 'uebersprungen')),
  aenderung_id uuid references public.video_aenderungen(id),
  created_at timestamptz not null default now(),
  primary key (vorgabe_id, video_id)
);

alter table public.schnitt_vorgaben enable row level security;
alter table public.schnitt_vorgabe_videos enable row level security;
drop policy if exists team_vorgaben on public.schnitt_vorgaben;
create policy team_vorgaben on public.schnitt_vorgaben for all to authenticated using (true) with check (true);
drop policy if exists team_vorgabe_videos on public.schnitt_vorgabe_videos;
create policy team_vorgabe_videos on public.schnitt_vorgabe_videos for all to authenticated using (true) with check (true);

comment on table public.schnitt_vorgaben is
  'Gemerkte Korrekturen fuer eine Serie (Titel-Praefix) oder einen Kunden; automatisch = in die naechste Korrekturrunde jedes passenden Videos mitgeben (0095).';
comment on table public.schnitt_vorgabe_videos is
  'Welche Serien-Vorgabe an welches Video schon mitgegeben (oder fuer dieses Video uebersprungen) wurde (0095).';
