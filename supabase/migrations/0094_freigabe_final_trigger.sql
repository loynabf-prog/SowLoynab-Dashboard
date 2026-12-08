-- 0094: Final-Auftrag kommt aus der Datenbank, nicht mehr aus der App (08.12.2026)
-- ---------------------------------------------------------------------------
-- Problem: Eine lange offene App (alte Version im Speicher) hat bei "Passt – freigeben"
-- nur produktion_stufe = 'fertig' gesetzt und keinen Final-Auftrag angelegt.
-- Jetzt legt ein Trigger den Auftrag an, sobald ein eingeloggter Nutzer das Video
-- auf 'fertig' setzt und der Ordner in "2 In Arbeit" liegt. erstellt_von = auth.uid()
-- (Spalten-Default), damit der Mac-Dienst den Auftrag annimmt.
-- Neu starten (Knopf im Player) = neuer Auftrag, wenn kein offener mehr da ist.
-- Additiv und wiederholbar.

create or replace function public.video_final_auftrag()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  basis constant text := '/Sow & Loynab Media/2 In Arbeit/';
  rest text;
begin
  if new.produktion_stufe is distinct from 'fertig' or old.produktion_stufe is not distinct from 'fertig' then
    return new;
  end if;
  if auth.uid() is null or new.deleted_at is not null then
    return new;
  end if;
  if new.dropbox_pfad is null or left(new.dropbox_pfad, length(basis)) <> basis then
    return new;
  end if;
  rest := rtrim(substr(new.dropbox_pfad, length(basis) + 1), '/');
  if rest = '' or position('/' in rest) > 0 or position('..' in rest) > 0 then
    return new;
  end if;
  -- schon ein offener Final-Auftrag? dann nichts doppelt
  if exists (
    select 1 from video_aenderungen a
    where a.video_id = new.id and a.art = 'final' and a.deleted_at is null
      and coalesce(a.chat_status, '') in ('wartet', 'laeuft', 'gesendet')
  ) then
    return new;
  end if;
  insert into video_aenderungen (video_id, client_id, art, status, ziel, chat_status, wunsch)
  values (new.id, new.client_id, 'final', 'uebergeben', 'schnitt-chat', 'wartet',
          'Freigegeben – Final exportieren (Vorschau v' || coalesce(new.vorschau_version, 1) || ')');
  return new;
end
$$;

drop trigger if exists trg_videos_final_auftrag on public.videos;
create trigger trg_videos_final_auftrag
  after update of produktion_stufe on public.videos
  for each row execute function public.video_final_auftrag();

comment on function public.video_final_auftrag() is
  'Freigabe (produktion_stufe -> fertig, Ordner in 2 In Arbeit) legt den Final-Auftrag an (0094).';

-- Nie zwei offene Final-Auftraege fuer dasselbe Video (alte App-Versionen legen ihn
-- zusaetzlich selbst an, Doppeltipp auf "Final neu starten"): zweiten still verwerfen.
create or replace function public.video_final_einmal()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.art = 'final' and exists (
    select 1 from video_aenderungen a
    where a.video_id = new.video_id and a.art = 'final' and a.deleted_at is null
      and coalesce(a.chat_status, '') in ('wartet', 'laeuft', 'gesendet')
  ) then
    return null;
  end if;
  return new;
end
$$;

drop trigger if exists trg_video_aenderungen_final_einmal on public.video_aenderungen;
create trigger trg_video_aenderungen_final_einmal
  before insert on public.video_aenderungen
  for each row execute function public.video_final_einmal();

-- Wasserdicht auch bei zwei gleichzeitigen Inserts
create unique index if not exists video_aenderungen_ein_offenes_final
  on public.video_aenderungen (video_id)
  where art = 'final' and deleted_at is null and chat_status in ('wartet', 'laeuft', 'gesendet');
