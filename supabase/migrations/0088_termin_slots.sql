-- Terminbuchung fuer Erstgespraeche (Fassie, 06.12.2026): eigenes "Calendly" im CRM.
-- Das Team gibt Zeiten frei, die Website zeigt sie ueber die Funktion "termine" an.
-- Niemand ausser dem angemeldeten Team und dem Service-Schluessel der Funktion kommt an die Tabelle.
create table if not exists public.termin_slots (
  id uuid primary key default gen_random_uuid(),
  beginnt_am timestamptz not null unique,
  dauer_min integer not null default 30,
  status text not null default 'frei' check (status in ('frei', 'gebucht')),
  lead_id uuid references public.leads(id) on delete set null,
  event_id uuid references public.events(id) on delete set null,
  gebucht_am timestamptz,
  gebucht_name text,
  gebucht_firma text,
  gebucht_telefon text,
  gebucht_email text,
  gebucht_branche text,
  gebucht_nachricht text,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists termin_slots_beginnt_idx on public.termin_slots (beginnt_am);
alter table public.termin_slots enable row level security;
revoke all on public.termin_slots from anon;
drop policy if exists team_all_termin_slots on public.termin_slots;
create policy team_all_termin_slots on public.termin_slots
  for all to authenticated
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
