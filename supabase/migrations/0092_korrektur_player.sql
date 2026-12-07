-- 0092: Korrektur-Player (07.12.2026)
-- ---------------------------------------------------------------------------
-- Fassie: Vorschau am Handy abspielen, anhalten, Korrektur einsprechen oder
-- tippen (mit Zeitstempel + Mini-Standbild), allgemeine Korrektur am Ende,
-- "Korrektur abschicken" -> landet beim Schnitt-Chat, der das Video geschnitten hat.
--
-- Der Dienst auf dem Mac Studio (zentrale/schnitt-dienst.py) ueberwacht
-- Dropbox "2 In Arbeit/", komprimiert neue Vorschau*.mp4 auf 720p und legt sie
-- in den Bucket schnitt-vorschau. Er schreibt NUR ueber die Funktion
-- "schnitt-dienst" (eigener Schluessel, wie die Sprach-Zentrale).
-- Additiv und wiederholbar.

-- ---------- videos: Stand aus Dropbox + aktuelle Vorschau
alter table videos add column if not exists vorschau_pfad text;          -- Pfad im Bucket schnitt-vorschau
alter table videos add column if not exists vorschau_version int;        -- 1 = "Vorschau.mp4", 2 = "Vorschau v2.mp4" ...
alter table videos add column if not exists vorschau_datei text;         -- Originalname in Dropbox
alter table videos add column if not exists vorschau_am timestamptz;     -- wann die Vorschau ins CRM kam
alter table videos add column if not exists vorschau_dauer numeric(8,2);
alter table videos add column if not exists schnitt_in_arbeit boolean not null default false; -- NOTIZEN.md: "Status: in Arbeit"
alter table videos add column if not exists chat_session text;           -- NOTIZEN.md: "Chat-Session: local_..."
comment on column videos.vorschau_pfad is 'Aktuelle Handy-Vorschau (720p) im Bucket schnitt-vorschau, vom Mac-Dienst hochgeladen (0092)';
comment on column videos.schnitt_in_arbeit is 'Schnitt-Chat arbeitet gerade (NOTIZEN.md "Status: in Arbeit"), vom Mac-Dienst gesetzt (0092)';
comment on column videos.chat_session is 'Desktop-Session des Schnitt-Chats (NOTIZEN.md "Chat-Session:"), Ziel fuer Korrekturen (0092)';

-- ---------- video_kommentare: Sprache, Standbild, allgemein
alter table video_kommentare add column if not exists allgemein boolean not null default false;
alter table video_kommentare add column if not exists standbild text;          -- kleines JPEG als data:-URL (~5 KB)
alter table video_kommentare add column if not exists audio_pfad text;         -- Aufnahme im Bucket schnitt-sprache
alter table video_kommentare add column if not exists transkript_status text
  check (transkript_status is null or transkript_status in ('wartet', 'laeuft', 'fertig', 'fehler'));
alter table video_kommentare add column if not exists vorschau_version int;
alter table video_kommentare alter column text set default '';
alter table video_kommentare drop constraint if exists video_kommentare_text_check;
alter table video_kommentare add constraint video_kommentare_text_check
  check (length(trim(text)) > 0 or audio_pfad is not null);
create index if not exists video_kommentare_sprache on video_kommentare (created_at) where transkript_status = 'wartet';

-- Kommentare: nur noch eingeloggt (vorher using(true) mit anon-Rechten)
revoke all on table video_kommentare from anon;
drop policy if exists team_alles on video_kommentare;
drop policy if exists team_kommentare on video_kommentare;
create policy team_kommentare on video_kommentare for all to authenticated using (true) with check (true);

-- ---------- video_aenderungen: Auftrag an den Schnitt-Chat
-- status bleibt 'uebergeben' (die alte PC-Automatik ignoriert das), bis die neue
-- Vorschau da ist -> 'erledigt'. Den Weg zum Chat beschreibt chat_status.
alter table video_aenderungen add column if not exists ziel text;
alter table video_aenderungen add column if not exists chat_status text
  check (chat_status is null or chat_status in ('wartet', 'laeuft', 'gesendet', 'fertig', 'fehler', 'trocken'));
alter table video_aenderungen add column if not exists chat_weg text;   -- z. B. "resume 55d5e336 (Fork)" oder "neuer Chat"
comment on column video_aenderungen.chat_status is 'Korrektur-Player (0092): wartet -> laeuft (Mac hat abgeholt) -> fertig (Claude-Lauf beendet) | fehler | trocken (Test, nicht gesendet)';
create index if not exists idx_video_aenderungen_chat on video_aenderungen (created_at) where chat_status = 'wartet';

-- Realtime fuer die Live-Ansicht unter /schnitt
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'videos') then
    alter publication supabase_realtime add table videos;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'video_aenderungen') then
    alter publication supabase_realtime add table video_aenderungen;
  end if;
end $$;

-- ---------- Speicher
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('schnitt-vorschau', 'schnitt-vorschau', false, 209715200, array['video/mp4'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit)
values ('schnitt-sprache', 'schnitt-sprache', false, 26214400)
on conflict (id) do nothing;

-- Vorschauen: Team liest (signierte Links), schreiben nur der Dienst (service_role)
drop policy if exists "schnitt_vorschau_lesen" on storage.objects;
create policy "schnitt_vorschau_lesen" on storage.objects for select to authenticated
  using (bucket_id = 'schnitt-vorschau');

-- Sprachaufnahmen: Team laedt hoch und liest, der Dienst holt sie ab
drop policy if exists "schnitt_sprache_hochladen" on storage.objects;
create policy "schnitt_sprache_hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'schnitt-sprache');
drop policy if exists "schnitt_sprache_lesen" on storage.objects;
create policy "schnitt_sprache_lesen" on storage.objects for select to authenticated
  using (bucket_id = 'schnitt-sprache');
drop policy if exists "schnitt_sprache_loeschen" on storage.objects;
create policy "schnitt_sprache_loeschen" on storage.objects for delete to authenticated
  using (bucket_id = 'schnitt-sprache');

-- ---------- Absicherung (Sicherheitspruefer 07.12.2026)
-- Wer hat die Korrektur abgeschickt? Der Mac-Dienst nimmt nur Auftraege mit bekanntem Login an.
alter table video_aenderungen add column if not exists erstellt_von uuid default auth.uid();
-- Ordnerpfade ohne ".." (der Mac-Dienst prueft zusaetzlich selbst)
alter table videos drop constraint if exists videos_dropbox_pfad_sicher;
alter table videos add constraint videos_dropbox_pfad_sicher check (dropbox_pfad is null or position('..' in dropbox_pfad) = 0) not valid;
-- Standbild nur als eingebettetes JPEG/PNG, keine fremden Adressen
alter table video_kommentare drop constraint if exists video_kommentare_standbild_check;
alter table video_kommentare add constraint video_kommentare_standbild_check
  check (standbild is null or (standbild like 'data:image/jpeg;base64,%' or standbild like 'data:image/png;base64,%') and length(standbild) < 60000);
-- Sprachaufnahmen: nur Audio
update storage.buckets set allowed_mime_types = array['audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav']
  where id = 'schnitt-sprache';
