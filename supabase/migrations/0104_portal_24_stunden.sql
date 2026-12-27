-- 0104: 24-Stunden-Regel (27.12.2026)
-- In Metricool kommt ein Video von Portal-Kunden erst, wenn sich nichts mehr aendern kann:
-- 24 Stunden vor dem Termin. Bis dahin kann der Kunde freigeben oder aendern lassen.
-- Die Cloud-Aufgabe "Portal: in Metricool einplanen" holt sich die Arbeit mit
-- portal_einplanen_lauf() und _start(), traegt das Ergebnis mit portal_einplanen_fertig/_fehler ein.
-- Ein Auftrag je Video: bricht ein Lauf mittendrin ab, wird NIE automatisch wiederholt
-- (sonst Doppelpost), sondern auf "Heute" gemeldet. Additiv und wiederholbar.

create table if not exists public.portal_einplanung (
  video_id uuid primary key references public.videos(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  status text not null check (status in ('laeuft', 'fertig', 'fehler')),
  vorschau_version int,
  metricool_id text,
  grund text,
  gestartet_am timestamptz not null default now(),
  beendet_am timestamptz
);
create index if not exists idx_portal_einplanung_client on public.portal_einplanung (client_id);
alter table public.portal_einplanung enable row level security;
drop policy if exists team_portal_einplanung on public.portal_einplanung;
create policy team_portal_einplanung on public.portal_einplanung for select to authenticated using (true);
revoke all on public.portal_einplanung from anon, authenticated;
grant select on public.portal_einplanung to authenticated;

-- Hat der Kunde etwas gewuenscht, das wir seitdem nicht freigegeben haben?
create or replace function public.portal_wunsch_offen(p_video uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((select r.art = 'aenderung' and not coalesce(v.freigegeben_am > r.created_at, false)
    from public.portal_rueckmeldungen r join public.videos v on v.id = r.video_id
   where r.video_id = p_video order by r.created_at desc limit 1), false);
$$;

-- Wann geht das Video raus (deutsche Zeit)? Ohne Uhrzeit gilt 8 Uhr, wie in portalStand.ts.
create or replace function public.portal_postzeit(p_datum date, p_uhrzeit time) returns timestamptz
language sql stable set search_path = public, pg_temp
as $$ select (p_datum + coalesce(p_uhrzeit, time '08:00')) at time zone 'Europe/Berlin' $$;

-- Alles, was jetzt dran ist: Frist vorbei, noch nicht vorbei, noch nirgends in Metricool.
-- hindernis = null heisst: kann eingeplant werden.
create or replace function public.portal_einplanen_faellig()
returns table (video_id uuid, client_id uuid, kunde text, titel text, datum date, uhrzeit time, hindernis text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select v.id, c.id, c.name, v.title, v.scheduled_date, v.scheduled_time,
    case
      when v.channel_id is not null then 'Kunde hat mehrere Kanaele, bitte von Hand einplanen'
      when coalesce(c.metricool_brand_id, '') = '' then 'Kunde ist nicht mit Metricool verbunden'
      when coalesce(c.handle_ig, '') = '' and coalesce(c.handle_tiktok, '') = '' then 'Kein Instagram- oder TikTok-Name beim Kunden'
      when v.scheduled_time is null then 'Uhrzeit fehlt'
      when coalesce(btrim(v.caption), '') = '' then 'Caption fehlt'
      when coalesce(v.dropbox_pfad, '') !~* '^/Sow & Loynab Media/3 Zum Posten/[^/]+\.mp4$' then 'Fertige Datei liegt nicht in 3 Zum Posten'
    end
  from public.videos v
  join public.clients c on c.id = v.client_id and c.deleted_at is null
  where v.deleted_at is null and v.status = 'planned' and v.scheduled_date is not null
    and exists (select 1 from public.kunden_portale p where p.client_id = c.id and p.aktiv)
    and c.pausiert_seit is null
    and coalesce(v.produktion_stufe, 'fertig') = 'fertig'
    and not (v.vorschau_am is not null and v.freigegeben_am is not null and v.vorschau_am > v.freigegeben_am)
    and not public.portal_wunsch_offen(v.id)
    and public.portal_postzeit(v.scheduled_date, v.scheduled_time) <= now() + interval '24 hours'
    and public.portal_postzeit(v.scheduled_date, v.scheduled_time) > now() + interval '20 minutes'
    and not exists (select 1 from public.video_aenderungen a where a.video_id = v.id and a.deleted_at is null and a.status in ('offen', 'laeuft', 'uebergeben', 'fehler'))
    and not exists (select 1 from public.uploads u where u.video_id = v.id and u.deleted_at is null)
    -- auch 'fertig' sperrt: laeuft der Abgleich gleichzeitig, fehlt der Upload kurz -- sonst Doppelpost
    and not exists (select 1 from public.portal_einplanung e where e.video_id = v.id);
$$;

-- Einstieg der Cloud-Aufgabe: Lebenszeichen fuer /automatik und die Liste.
create or replace function public.portal_einplanen_lauf() returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare l jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(f) order by f.datum, f.uhrzeit), '[]') into l from public.portal_einplanen_faellig() f;
  insert into public.system_status (job, last_ok, detail, updated_at) values ('portal-einplanen', now(), jsonb_array_length(l) || ' dran', now())
  on conflict (job) do update set last_ok = now(), detail = excluded.detail, updated_at = now();
  return l;
end $$;

-- Ein Video reservieren. Sperrt die Zeile und prueft danach alles nochmal, damit ein
-- Kundenwunsch in derselben Sekunde nicht untergeht. Leer = nicht (mehr) dran.
create or replace function public.portal_einplanen_start(p_video uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v public.videos; c public.clients;
begin
  select * into v from public.videos where id = p_video for update;
  if v.id is null or not exists (select 1 from public.portal_einplanen_faellig() f where f.video_id = p_video and f.hindernis is null) then return null; end if;
  select * into c from public.clients where id = v.client_id;
  insert into public.portal_einplanung (video_id, client_id, status, vorschau_version) values (v.id, v.client_id, 'laeuft', v.vorschau_version);
  return jsonb_build_object('video_id', v.id, 'kunde', c.name, 'titel', v.title, 'brand', c.metricool_brand_id, 'handle_ig', c.handle_ig, 'handle_tiktok', c.handle_tiktok,
    'caption', v.caption, 'datum', v.scheduled_date, 'uhrzeit', to_char(v.scheduled_time, 'HH24:MI'), 'datei', v.dropbox_pfad);
end $$;

create or replace function public.portal_einplanen_fertig(p_video uuid, p_metricool_id text, p_plattformen text[]) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v public.videos;
begin
  select * into v from public.videos where id = p_video for update;
  if coalesce(p_metricool_id, '') = '' then return 'id fehlt'; end if;
  update public.portal_einplanung set status = 'fertig', metricool_id = p_metricool_id, grund = null, beendet_am = now() where video_id = p_video and status = 'laeuft';
  if not found then return 'kein laufender Auftrag'; end if;
  insert into public.uploads (metricool_id, client_id, video_id, datum, uhrzeit, plattformen, status, hat_caption, titel, synced_at)
  values (p_metricool_id, v.client_id, v.id, v.scheduled_date, v.scheduled_time, p_plattformen, 'geplant', true, left(regexp_replace(v.caption, '\s*\n\s*', ' ', 'g'), 60), now())
  on conflict (metricool_id) do update set video_id = excluded.video_id, client_id = excluded.client_id, status = 'geplant', deleted_at = null, synced_at = now();
  insert into public.team_log (client_id, video_id, was) values (v.client_id, v.id, 'Automatisch in Metricool eingeplant: ' || coalesce(v.title, 'Video') || ' (' || to_char(v.scheduled_date, 'DD.MM.') || ')');
  return 'ok';
end $$;

-- p_nichts_angelegt = true: in Metricool ist sicher nichts entstanden, der naechste Lauf versucht es nochmal.
create or replace function public.portal_einplanen_fehler(p_video uuid, p_grund text, p_nichts_angelegt boolean) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if p_nichts_angelegt then delete from public.portal_einplanung where video_id = p_video and status = 'laeuft';
  else update public.portal_einplanung set status = 'fehler', grund = left(p_grund, 300), beendet_am = now() where video_id = p_video and status = 'laeuft'; end if;
  if not found then return 'kein laufender Auftrag'; end if;
  insert into public.team_log (client_id, video_id, was) select client_id, id, 'Automatisches Einplanen ging nicht: ' || coalesce(title, 'Video') || ' – ' || left(coalesce(p_grund, ''), 300) from public.videos where id = p_video;
  return 'ok';
end $$;

-- Team, nach dem Nachsehen in Metricool: Weg frei fuer einen neuen Versuch.
create or replace function public.portal_einplanen_nochmal(p_video uuid) returns void
language sql security definer set search_path = public, pg_temp
as $$ delete from public.portal_einplanung where video_id = p_video and (status = 'fehler' or gestartet_am < now() - interval '1 hour')
  and not exists (select 1 from public.uploads u where u.video_id = p_video and u.deleted_at is null) $$;

revoke all on function public.portal_wunsch_offen(uuid), public.portal_einplanen_faellig(), public.portal_einplanen_lauf(), public.portal_einplanen_start(uuid),
  public.portal_einplanen_fertig(uuid, text, text[]), public.portal_einplanen_fehler(uuid, text, boolean), public.portal_einplanen_nochmal(uuid) from public, anon, authenticated;
grant execute on function public.portal_wunsch_offen(uuid), public.portal_einplanen_faellig(), public.portal_einplanen_lauf(), public.portal_einplanen_start(uuid),
  public.portal_einplanen_fertig(uuid, text, text[]), public.portal_einplanen_fehler(uuid, text, boolean), public.portal_einplanen_nochmal(uuid) to service_role;
grant execute on function public.portal_einplanen_nochmal(uuid) to authenticated;
