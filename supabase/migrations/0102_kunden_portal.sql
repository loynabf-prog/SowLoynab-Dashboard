-- 0102: Kunden-Portal (27.12.2026)
-- ---------------------------------------------------------------------------
-- Fassie: Jeder Kunde bekommt EINE dauerhafte Seite (als App auf dem Handy).
-- Fertige, noch nicht eingeplante Videos landen dort von selbst. Der Kunde gibt
-- frei oder spricht einen Aenderungswunsch ein, sieht was in Bearbeitung und was
-- eingeplant ist, und kann (wenn eingeschaltet) eigene Videos hochladen.
--
-- Wo ein Video im Portal steht, wird gerechnet (src/lib/portalStand.ts) und nicht
-- gespeichert. Hier liegen nur Zugang, Antworten des Kunden und Uploads.
-- Ein Aenderungswunsch landet im Korrektur-Player bei Fassie, NIE direkt beim
-- Schnitt-Chat. Zugriff von aussen nur ueber die Edge Function kunden-portal.
-- Additiv und wiederholbar.

create table if not exists kunden_portale (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  ansprechpartner text not null default 'Kunde' check (length(trim(ansprechpartner)) between 1 and 80),
  member_id uuid references team_members(id) on delete set null,  -- wer die Meldungen bekommt
  -- Ordnername unter "1 Briefkasten"; leer = Hochladen ist aus
  upload_ordner text check (upload_ordner is null or (length(upload_ordner) between 1 and 120 and upload_ordner !~ '[/\\]' and upload_ordner !~ '^\.')),
  aktiv boolean not null default true,
  erstellt_von uuid default auth.uid(),
  created_at timestamptz not null default now(),
  zuletzt_geoeffnet timestamptz
);
-- pro Kunde hoechstens ein gueltiger Link
create unique index if not exists kunden_portale_ein_aktives on kunden_portale (client_id) where aktiv;

create table if not exists portal_rueckmeldungen (
  id uuid primary key default gen_random_uuid(),
  portal_id uuid not null references kunden_portale(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  video_id uuid not null references videos(id) on delete cascade,
  art text not null check (art in ('freigabe', 'aenderung')),
  vorschau_version int,
  kommentar_id uuid references video_kommentare(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists portal_rueckmeldungen_video on portal_rueckmeldungen (video_id, created_at desc);
create index if not exists portal_rueckmeldungen_kunde on portal_rueckmeldungen (client_id, created_at desc);
create index if not exists portal_rueckmeldungen_portal on portal_rueckmeldungen (portal_id, created_at desc);
create index if not exists portal_rueckmeldungen_kommentar on portal_rueckmeldungen (kommentar_id) where kommentar_id is not null;

create table if not exists portal_uploads (
  id uuid primary key default gen_random_uuid(),
  portal_id uuid not null references kunden_portale(id) on delete cascade,
  datei text not null,
  groesse bigint not null check (groesse > 0),
  pfad text not null,
  sitzung text,                 -- Dropbox-Upload-Sitzung (nur grosse Dateien)
  status text not null default 'laeuft' check (status in ('laeuft', 'da')),
  gemeldet boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists portal_uploads_portal on portal_uploads (portal_id, created_at desc);

-- Rechte: Team (eingeloggt), anon nichts. Antworten und Uploads schreibt nur die Edge Function.
alter table kunden_portale enable row level security;
alter table portal_rueckmeldungen enable row level security;
alter table portal_uploads enable row level security;
revoke all on table kunden_portale, portal_rueckmeldungen, portal_uploads from anon;
revoke all on table portal_rueckmeldungen, portal_uploads from authenticated;
grant select on table portal_rueckmeldungen, portal_uploads to authenticated;
revoke all on table kunden_portale from authenticated;
grant select, insert, update on table kunden_portale to authenticated;

drop policy if exists team_kunden_portale on kunden_portale;
create policy team_kunden_portale on kunden_portale for all to authenticated using (true) with check (true);
drop policy if exists team_portal_rueckmeldungen on portal_rueckmeldungen;
create policy team_portal_rueckmeldungen on portal_rueckmeldungen for select to authenticated using (true);
drop policy if exists team_portal_uploads on portal_uploads;
create policy team_portal_uploads on portal_uploads for select to authenticated using (true);

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'portal_rueckmeldungen') then
    alter publication supabase_realtime add table portal_rueckmeldungen;
  end if;
end $$;

comment on table kunden_portale is 'Dauerhafter Portal-Link je Kunde ohne Login (0102).';
comment on table portal_rueckmeldungen is 'Freigaben und Aenderungswuensche aus dem Kunden-Portal (0102). Der Wunsch selbst liegt in video_kommentare.';
comment on table portal_uploads is 'Vom Kunden im Portal hochgeladene Dateien, Ziel 1 Briefkasten/<Ordner> (0102).';
