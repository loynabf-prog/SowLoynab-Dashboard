-- 0097: Kunden-Freigabe per Link (10.12.2026)
-- ---------------------------------------------------------------------------
-- Fassie: Video ist aus unserer Sicht fertig -> im Korrektur-Player "An Kunden
-- schicken" -> Link (z. B. an Bilal per WhatsApp). Der Kunde braucht keinen Login,
-- sieht nur dieses eine Video, haelt an und schreibt Korrekturen (Moment, Bereich
-- oder allgemein) und schickt sie ab – oder gibt frei.
--
-- Ablauf:
--   beim_kunden  -> Kunde schickt Korrekturen -> korrektur
--                   (landen als "neu" im Korrektur-Player, Fassie prueft/aendert
--                    und schickt sie wie gewohnt an den Schnitt-Chat)
--   korrektur    -> neue Vorschau, Fassie: "Wieder an Kunden" -> beim_kunden (runde + 1)
--   beim_kunden  -> Kunde gibt frei -> freigegeben = wie "Passt – freigeben"
--                   (Video fertig, Final-Auftrag im Namen dessen, der den Link erstellt hat)
-- Kunden-Text geht NIE ungeprueft an den Schnitt-Chat (der laeuft mit vollen
-- Rechten auf dem Mac) – immer erst ueber den Player.
-- Zugriff von aussen nur ueber die Edge Function kunden-freigabe (Token-Pruefung).
-- Additiv und wiederholbar.

create table if not exists kunden_freigaben (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references videos(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  empfaenger text not null default 'Kunde',
  status text not null default 'beim_kunden'
    check (status in ('beim_kunden', 'korrektur', 'freigegeben', 'zurueckgezogen')),
  runde int not null default 1,
  vorschau_pfad text,          -- die Version, die der Kunde sieht (fest bis "Wieder an Kunden")
  vorschau_version int,
  erstellt_von uuid default auth.uid(),
  member_id uuid,              -- team_members.id fuer Push
  created_at timestamptz not null default now(),
  geschickt_am timestamptz not null default now(),
  eingereicht_am timestamptz,
  freigegeben_am timestamptz,
  zuletzt_geoeffnet timestamptz,
  deleted_at timestamptz
);
create index if not exists kunden_freigaben_video on kunden_freigaben (video_id) where deleted_at is null;
-- pro Video hoechstens ein aktiver Link
create unique index if not exists kunden_freigaben_ein_aktiver on kunden_freigaben (video_id)
  where deleted_at is null and status <> 'zurueckgezogen';

create table if not exists kunden_kommentare (
  id uuid primary key default gen_random_uuid(),
  freigabe_id uuid not null references kunden_freigaben(id) on delete cascade,
  runde int not null,
  sekunde numeric(8,2) not null default 0,
  bis_sekunde numeric(8,2),
  allgemein boolean not null default false,
  text text not null check (length(trim(text)) > 0 and length(text) <= 2000),
  standbild text check (standbild is null or ((standbild like 'data:image/jpeg;base64,%' or standbild like 'data:image/png;base64,%') and length(standbild) < 60000)),
  eingereicht boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists kunden_kommentare_freigabe on kunden_kommentare (freigabe_id, runde);

-- Herkunft im Korrektur-Player sichtbar machen ("von Bilal")
alter table video_kommentare add column if not exists kunde_name text;
alter table video_kommentare add column if not exists kunden_freigabe_id uuid references kunden_freigaben(id) on delete set null;

-- Rechte: Team (eingeloggt) alles, anon nichts (Kunde geht nur ueber die Edge Function)
alter table kunden_freigaben enable row level security;
alter table kunden_kommentare enable row level security;
revoke all on table kunden_freigaben from anon;
revoke all on table kunden_kommentare from anon;
drop policy if exists team_kunden_freigaben on kunden_freigaben;
create policy team_kunden_freigaben on kunden_freigaben for all to authenticated using (true) with check (true);
drop policy if exists team_kunden_kommentare on kunden_kommentare;
create policy team_kunden_kommentare on kunden_kommentare for all to authenticated using (true) with check (true);

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'kunden_freigaben') then
    alter publication supabase_realtime add table kunden_freigaben;
  end if;
end $$;

comment on table kunden_freigaben is 'Kunden-Freigabe per Link ohne Login (0097): ein aktiver Link pro Video, Kunde korrigiert oder gibt frei.';
comment on table kunden_kommentare is 'Korrekturen des Kunden auf der Freigabe-Seite (0097); beim Abschicken als video_kommentare (kunde_name) in den Player kopiert.';
