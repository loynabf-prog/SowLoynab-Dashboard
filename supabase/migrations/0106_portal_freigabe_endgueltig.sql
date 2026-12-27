-- 0106: Freigeben ist endgueltig, Frist je Kunde (27.12.2026)
-- Fassie: Hat der Kunde freigegeben, ist das Video weg und darf sofort in Metricool. Ohne
-- Antwort geht es dorthin, sobald seine Zeit um ist (je Kunde 24, 48 oder 72 Stunden vor dem Post).
-- Nach einem Aenderungswunsch entscheiden wir: nochmal zum Kunden oder direkt einplanen (art 'direkt').
-- Dazu die drei Luecken aus der Pruefung: alter Einzel-Link, ueberholtes Final, Doppelpost.
-- Additiv und wiederholbar.

alter table public.kunden_portale add column if not exists frist_stunden int not null default 24;
alter table public.kunden_portale drop constraint if exists kunden_portale_frist_check;
alter table public.kunden_portale add constraint kunden_portale_frist_check check (frist_stunden between 6 and 336);
comment on column public.kunden_portale.frist_stunden is 'So lange vor dem Post endet die Zeit zum Freigeben oder Aendern (0106).';

alter table public.portal_rueckmeldungen drop constraint if exists portal_rueckmeldungen_art_check;
alter table public.portal_rueckmeldungen add constraint portal_rueckmeldungen_art_check check (art in ('freigabe', 'aenderung', 'direkt'));

alter table public.portal_einplanung add column if not exists datum date, add column if not exists uhrzeit time;

-- Seit wann steht der Termin? Wer kurzfristig dran ist, soll trotzdem Zeit zum Ansehen haben.
alter table public.videos add column if not exists portal_termin_am timestamptz;
create or replace function public.portal_termin_merken() returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  if new.status = 'planned' and new.scheduled_date is not null
     and (tg_op = 'INSERT' or old.status is distinct from 'planned' or old.scheduled_date is distinct from new.scheduled_date or old.scheduled_time is distinct from new.scheduled_time)
  then new.portal_termin_am := now(); end if;
  return new;
end $$;
drop trigger if exists trg_videos_portal_termin on public.videos;
create trigger trg_videos_portal_termin before insert or update of status, scheduled_date, scheduled_time on public.videos
  for each row execute function public.portal_termin_merken();

-- Bis wann kann der Kunde antworten? Gleiche Rechnung wie fristMs in portalStand.ts:
-- normal frist_stunden vor dem Post; kommt das Video spaeter bei ihm an, 24 Stunden ab dann, hoechstens bis 6 Stunden vorher.
create or replace function public.portal_frist(p_video uuid) returns timestamptz
language sql stable security definer set search_path = public, pg_temp
as $$
  select greatest(z.post - make_interval(hours => coalesce(p.frist_stunden, 24)),
                  least(coalesce(greatest(v.freigegeben_am, v.portal_termin_am), '-infinity') + interval '24 hours', z.post - interval '6 hours'))
    from public.videos v
    cross join lateral (select public.portal_postzeit(v.scheduled_date, v.scheduled_time) as post) z
    left join public.kunden_portale p on p.client_id = v.client_id and p.aktiv
   where v.id = p_video;
$$;

-- Ist genau diese Fassung durch? Vom Kunden freigegeben oder von uns nach einer Aenderung direkt.
-- Die Nummer allein reicht nicht: eine ersetzte Datei kann unter derselben Nummer neu hochkommen.
create or replace function public.portal_frei(p_video uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((select r.art in ('freigabe', 'direkt') and coalesce(r.vorschau_version, 0) = coalesce(v.vorschau_version, 0)
                   and (v.vorschau_am is null or r.created_at > v.vorschau_am)
    from public.portal_rueckmeldungen r join public.videos v on v.id = r.video_id
   where r.video_id = p_video order by r.created_at desc limit 1), false);
$$;

-- Team: Aenderung ist klein, der Kunde muss sie nicht nochmal ansehen.
create or replace function public.portal_direkt(p_video uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v public.videos; p uuid;
begin
  select * into v from public.videos where id = p_video and deleted_at is null for update;
  select id into p from public.kunden_portale where client_id = v.client_id and aktiv;
  if v.id is null or p is null then raise exception 'Kein Portal zu diesem Video'; end if;
  if v.produktion_stufe is distinct from 'fertig' then raise exception 'Erst mit Passt freigeben'; end if;
  insert into public.portal_rueckmeldungen (portal_id, client_id, video_id, art, vorschau_version) values (p, v.client_id, v.id, 'direkt', v.vorschau_version);
  insert into public.team_log (client_id, video_id, was) values (v.client_id, v.id, 'Nach Änderung direkt freigegeben, ohne den Kunden nochmal zu fragen: ' || coalesce(v.title, 'Video'));
end $$;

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
    -- vom Kunden freigegeben (oder von uns "direkt"): sofort. Sonst erst, wenn seine Zeit um ist.
    and (public.portal_frei(v.id) or public.portal_frist(v.id) <= now())
    -- ab 3 Stunden vorher meldet "Heute" es einem Menschen; dann haelt sich die Automatik raus (kein Doppelpost)
    and public.portal_postzeit(v.scheduled_date, v.scheduled_time) > now() + interval '3 hours'
    -- Korrektur ueber den alten Einzel-Link, seitdem nicht neu von uns freigegeben
    and not exists (select 1 from public.kunden_freigaben f where f.video_id = v.id and f.deleted_at is null and f.status = 'korrektur'
                      and not coalesce(v.freigegeben_am > f.eingereicht_am, false))
    and not exists (select 1 from public.video_aenderungen a where a.video_id = v.id and a.deleted_at is null and a.status in ('offen', 'laeuft', 'uebergeben', 'fehler'))
    and not exists (select 1 from public.uploads u where u.video_id = v.id and u.deleted_at is null)
    -- auch 'fertig' sperrt: laeuft der Abgleich gleichzeitig, fehlt der Upload kurz -- sonst Doppelpost
    and not exists (select 1 from public.portal_einplanung e where e.video_id = v.id);
$$;

create or replace function public.portal_einplanen_start(p_video uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v public.videos; c public.clients;
begin
  select * into v from public.videos where id = p_video for update;
  if v.id is null or not exists (select 1 from public.portal_einplanen_faellig() f where f.video_id = p_video and f.hindernis is null) then return null; end if;
  select * into c from public.clients where id = v.client_id;
  insert into public.portal_einplanung (video_id, client_id, status, vorschau_version, datum, uhrzeit) values (v.id, v.client_id, 'laeuft', v.vorschau_version, v.scheduled_date, v.scheduled_time);
  return jsonb_build_object('video_id', v.id, 'kunde', c.name, 'titel', v.title, 'brand', c.metricool_brand_id, 'handle_ig', c.handle_ig, 'handle_tiktok', c.handle_tiktok,
    'caption', v.caption, 'datum', v.scheduled_date, 'uhrzeit', to_char(v.scheduled_time, 'HH24:MI'), 'datei', v.dropbox_pfad);
end $$;

create or replace function public.portal_einplanen_fertig(p_video uuid, p_metricool_id text, p_plattformen text[]) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v public.videos; d date; u time;
begin
  select * into v from public.videos where id = p_video for update;
  if coalesce(p_metricool_id, '') = '' then return 'id fehlt'; end if;
  update public.portal_einplanung set status = 'fertig', metricool_id = p_metricool_id, grund = null, beendet_am = now() where video_id = p_video and status = 'laeuft'
    returning coalesce(datum, v.scheduled_date), coalesce(uhrzeit, v.scheduled_time) into d, u; -- der Termin, der wirklich in Metricool steht
  if not found then return 'kein laufender Auftrag'; end if;
  insert into public.uploads (metricool_id, client_id, video_id, datum, uhrzeit, plattformen, status, hat_caption, titel, synced_at)
  values (p_metricool_id, v.client_id, v.id, d, u, p_plattformen, 'geplant', true, left(regexp_replace(v.caption, '\s*\n\s*', ' ', 'g'), 60), now())
  on conflict (metricool_id) do update set video_id = excluded.video_id, client_id = excluded.client_id, status = 'geplant', deleted_at = null, synced_at = now();
  insert into public.team_log (client_id, video_id, was) values (v.client_id, v.id, 'Automatisch in Metricool eingeplant: ' || coalesce(v.title, 'Video') || ' (' || to_char(d, 'DD.MM.') || ')');
  return 'ok';
end $$;

create or replace function public.portal_wunsch(p_portal uuid, p_video uuid, p_version int, p_text text, p_audio text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.kunden_portale; v public.videos; k uuid; d date; u time;
begin
  select * into p from public.kunden_portale where id = p_portal and aktiv;
  select * into v from public.videos where id = p_video and client_id = p.client_id and deleted_at is null for update;
  if v.id is null then return jsonb_build_object('grund', 'weg'); end if;
  if v.status = 'posted' then return jsonb_build_object('grund', 'gepostet'); end if;
  if coalesce(v.produktion_stufe, '') in ('pruefung', 'feinschliff') then return jsonb_build_object('grund', 'schon'); end if;
  if v.vorschau_version is distinct from p_version then return jsonb_build_object('grund', 'fassung'); end if;
  -- Freigegeben ist freigegeben: ab da nur noch ueber uns
  if public.portal_frei(v.id) then return jsonb_build_object('grund', 'frei'); end if;
  if (v.status = 'planned' and v.scheduled_date is not null and public.portal_frist(v.id) <= now())
     or exists (select 1 from public.portal_einplanung e where e.video_id = v.id)
     or exists (select 1 from public.uploads x where x.video_id = v.id and x.deleted_at is null and x.status = 'geplant' and x.ueberholt_am is null)
  then return jsonb_build_object('grund', 'zuspaet'); end if;

  insert into public.video_kommentare (video_id, sekunde, allgemein, text, audio_pfad, transkript_status, vorschau_version, kunde_name)
  values (v.id, 0, true, coalesce(p_text, ''), p_audio, case when p_audio is not null then 'wartet' end, v.vorschau_version, p.ansprechpartner)
  returning id into k;
  insert into public.portal_rueckmeldungen (portal_id, client_id, video_id, art, vorschau_version, kommentar_id)
  values (p.id, p.client_id, v.id, 'aenderung', v.vorschau_version, k);

  select x.datum, x.uhrzeit into d, u from public.uploads x
   where x.video_id = v.id and x.status = 'geplant' and x.deleted_at is null and x.datum >= (now() at time zone 'Europe/Berlin')::date
   order by x.datum, x.uhrzeit limit 1;
  if d is null and v.status = 'planned' then d := v.scheduled_date; u := v.scheduled_time; end if;
  update public.uploads set ueberholt_am = now()
   where video_id = v.id and status in ('geplant', 'entwurf') and deleted_at is null and ueberholt_am is null;

  -- Der Tag bleibt stehen, damit es nach der Aenderung wieder dorthin kann.
  update public.videos set produktion_stufe = 'pruefung', status = case when status = 'planned' then 'ready' else status end where id = v.id;
  return jsonb_build_object('ok', true, 'datum', d, 'uhrzeit', u);
end $$;

create or replace function public.portal_freigabe(p_portal uuid, p_video uuid, p_version int)
returns text language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.kunden_portale; v public.videos;
begin
  select * into p from public.kunden_portale where id = p_portal and aktiv;
  select * into v from public.videos where id = p_video and client_id = p.client_id and deleted_at is null for update;
  if v.id is null then return 'weg'; end if;
  if coalesce(v.produktion_stufe, '') in ('pruefung', 'feinschliff') then return 'schon'; end if;
  if v.vorschau_version is distinct from p_version then return 'fassung'; end if;
  if public.portal_frei(v.id) then return 'ok'; end if;
  insert into public.portal_rueckmeldungen (portal_id, client_id, video_id, art, vorschau_version)
  values (p.id, p.client_id, v.id, 'freigabe', v.vorschau_version);
  return 'ok';
end $$;

create or replace function public.video_fertig(p_video uuid, p_neuer_pfad text, p_von uuid)
returns void language plpgsql set search_path to 'public'
as $$
declare
  v     videos%rowtype;
  kunde text;
  kanal uuid;
  zurueck boolean;
begin
  select * into v from videos where id = p_video and deleted_at is null for update;
  if not found then raise exception 'Video nicht gefunden'; end if;

  select name into kunde from clients where id = v.client_id;
  select id into kanal from chat_channels where kind = 'team' and deleted_at is null order by created_at limit 1;
  zurueck := v.scheduled_date is not null and v.scheduled_time is not null
    and (v.scheduled_date + v.scheduled_time) at time zone 'Europe/Berlin' > now() + interval '20 minutes'
    and (select r.art from portal_rueckmeldungen r where r.video_id = p_video order by r.created_at desc limit 1) in ('aenderung', 'direkt');

  update videos
     set produktion_stufe = 'fertig',
         dropbox_pfad     = coalesce(p_neuer_pfad, dropbox_pfad),
         status           = case when status in ('planned', 'posted') then status when zurueck then 'planned' else 'ready' end,
         prep_shot = true, prep_edited = true,
         prep_scheduled = prep_scheduled or zurueck,
         freigegeben_am = case when produktion_stufe = 'fertig' then coalesce(freigegeben_am, now()) else now() end, freigegeben_von = p_von,
         bearbeiter_id = null
   where id = p_video;

  if kanal is not null then
    insert into chat_messages (channel_id, author_kind, body)
    values (kanal, 'system', '✅ Fertig: ' || v.title || ' (' || coalesce(kunde, 'Kunde') || ') – ' || case when zurueck then 'geht zum alten Termin raus.' else 'bereit zum Posten.' end);
  end if;
end$$;

-- Final gemeldet: unter der Zeilensperre pruefen, ob es noch die freigegebene Fassung ist.
--   ok | ueberholt (wird gerade geaendert oder neue Fassung ungeprueft) | neu (neue Fassung schon freigegeben -> neues Final noetig)
-- p_nur_pruefen: vor dem Verschieben in Dropbox fragen, ohne etwas zu aendern.
create or replace function public.video_final_fertig(p_auftrag uuid, p_neuer_pfad text, p_nur_pruefen boolean) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare a public.video_aenderungen; v public.videos;
begin
  select * into a from public.video_aenderungen where id = p_auftrag and art = 'final';
  select * into v from public.videos where id = a.video_id and deleted_at is null for update;
  if v.id is null then raise exception 'Video nicht gefunden'; end if;
  if coalesce(v.produktion_stufe, '') in ('pruefung', 'feinschliff') then return 'ueberholt'; end if;
  if v.vorschau_am > a.created_at then return case when v.freigegeben_am > v.vorschau_am then 'neu' else 'ueberholt' end; end if;
  if not p_nur_pruefen then perform public.video_fertig(v.id, p_neuer_pfad, v.freigegeben_von); end if;
  return 'ok';
end $$;

revoke all on function public.portal_frist(uuid), public.portal_frei(uuid), public.portal_direkt(uuid), public.video_final_fertig(uuid, text, boolean), public.portal_termin_merken() from public, anon, authenticated;
grant execute on function public.portal_frist(uuid), public.portal_frei(uuid), public.portal_direkt(uuid), public.video_final_fertig(uuid, text, boolean) to service_role;
grant execute on function public.portal_direkt(uuid) to authenticated;
