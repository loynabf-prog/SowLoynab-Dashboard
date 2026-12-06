-- 0091: Verlauf der Sprach-Zentrale im CRM lesbar (Seite /zentrale) – nur eingeloggt, nur lesen.
-- Schreiben macht weiterhin nur die Funktion "zentrale" (Dienst-Schlüssel).
revoke all on table public.zentrale_auftraege from anon, authenticated;
grant select on table public.zentrale_auftraege to authenticated;
drop policy if exists zentrale_auftraege_lesen on public.zentrale_auftraege;
create policy zentrale_auftraege_lesen on public.zentrale_auftraege
  for select to authenticated using (true);
