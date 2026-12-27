-- 0105: 24-Stunden-Regel, Teil 2: bestehende Funktionen an 0104 anpassen (27.12.2026).
-- Aendert portal_wunsch, video_fertig und upload_melden. Wiederholbar.

-- Wie 0103, dazu die Frist. Wunsch in einem Rutsch und mit Sperre auf dem Video: entweder alles oder nichts.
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
  -- 24-Stunden-Regel (0104)
  if (v.status = 'planned' and v.scheduled_date is not null and public.portal_postzeit(v.scheduled_date, v.scheduled_time) <= now() + interval '24 hours')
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

-- video_fertig meldet auch das automatische Final. Neu:
--  * Ist das Video schon freigegeben, bleibt unser Freigabe-Zeitpunkt stehen. Sonst gaelte eine
--    Vorschau, die nach der Freigabe kam, ungeprueft als freigegeben.
--  * Nach einem Kundenwunsch geht es mit dem alten Termin von selbst wieder auf eingeplant.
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
    and (select r.art from portal_rueckmeldungen r where r.video_id = p_video order by r.created_at desc limit 1) = 'aenderung';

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

-- Wie 0103, aber die Sperre gilt nur noch bei offenem Kundenwunsch (0103 traf alle Kunden).
create or replace function public.upload_melden(p_metricool_id text, p_brand text, p_datum date, p_uhrzeit time without time zone,
  p_plattformen text[], p_status text, p_hat_caption boolean, p_titel text) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare k uuid; v uuid; n int; kern text := public.text_kern(p_titel); sicher boolean := false; bekannt boolean := false;
begin
  select id into k from public.clients where metricool_brand_id = p_brand and deleted_at is null limit 1;
  if k is null then return null; end if;
  select video_id into v from public.uploads where metricool_id = p_metricool_id;

  -- 1. Ueber die Caption: der ganze gemeldete Anfang muss passen, und es darf
  --    nur EIN Video in Frage kommen (Serien fangen oft gleich an).
  if v is null and length(kern) >= 20 then
    select count(*), (array_agg(x.id))[1] into n, v from public.videos x
     where x.client_id = k and x.deleted_at is null and left(public.text_kern(x.caption), length(kern)) = kern
       and x.scheduled_date = p_datum
       and not exists (select 1 from public.uploads y where y.video_id = x.id and y.metricool_id <> p_metricool_id and y.deleted_at is null and y.ueberholt_am is null);
    if n <> 1 then v := null; end if;
    select exists (select 1 from public.videos x where x.client_id = k and x.deleted_at is null
                     and left(public.text_kern(x.caption), length(kern)) = kern) into bekannt;
  end if;
  -- 2. Sonst ueber den Tag, wie bisher -- das verknuepft nur, verbucht nichts als
  --    gepostet. Kennt das CRM die Caption von einem anderen Tag: Wiederholung.
  if v is null and not bekannt then
    select id into v from public.videos
     where client_id = k and deleted_at is null and scheduled_date = p_datum
       and id not in (select video_id from public.uploads where video_id is not null and metricool_id <> p_metricool_id and ueberholt_am is null)
     order by (status = 'posted') desc, prep_edited desc, scheduled_time nulls last limit 1;
  end if;

  insert into public.uploads (metricool_id, client_id, video_id, datum, uhrzeit, plattformen, status, hat_caption, titel, synced_at, deleted_at)
  values (p_metricool_id, k, v, p_datum, p_uhrzeit, p_plattformen, p_status, p_hat_caption, p_titel, now(), null)
  on conflict (metricool_id) do update set client_id = excluded.client_id, video_id = coalesce(public.uploads.video_id, excluded.video_id),
    datum = excluded.datum, uhrzeit = excluded.uhrzeit, plattformen = excluded.plattformen, status = excluded.status,
    hat_caption = excluded.hat_caption, titel = excluded.titel, synced_at = now(), deleted_at = null;

  -- Neu (0103): Kunde will an diesem Video etwas aendern -> der Post zeigt die alte Fassung.
  if v is not null and p_status in ('geplant', 'entwurf')
     and exists (select 1 from public.videos x where x.id = v and x.produktion_stufe in ('pruefung', 'feinschliff'))
     and (select r.art from public.portal_rueckmeldungen r where r.video_id = v order by r.created_at desc limit 1) = 'aenderung' then
    update public.uploads set ueberholt_am = now() where metricool_id = p_metricool_id and ueberholt_am is null;
  end if;
  -- Ein ueberholter Post aendert am Video nichts mehr, bis ein Mensch ihn geklaert hat.
  if exists (select 1 from public.uploads where metricool_id = p_metricool_id and ueberholt_am is not null) then return v; end if;

  if v is not null and p_status = 'veroeffentlicht' then
    -- Auch bei alten Verknuepfungen die Caption gegenpruefen. Passt sie nicht
    -- (oder fehlt sie), bleibt das Video, wie es ist, und "Heute" fragt nach.
    select length(kern) >= 20 and left(public.text_kern(x.caption), length(kern)) = kern
           and not public.portal_wunsch_offen(x.id)
           -- Metricool-Titel sind bei 60 Zeichen gekuerzt: passt der Anfang auf mehrere Videos, nichts verbuchen
           and (select count(*) from public.videos y where y.client_id = k and y.deleted_at is null
                  and left(public.text_kern(y.caption), length(kern)) = kern) = 1
      into sicher from public.videos x where x.id = v;
    if sicher then
      update public.videos set
        status = 'posted', prep_shot = true, prep_edited = true, prep_scheduled = true,
        posted_at = (p_datum + coalesce(p_uhrzeit, time '12:00')) at time zone 'Europe/Berlin',
        scheduled_time = coalesce(scheduled_time, p_uhrzeit),
        -- aelter als ein halber Tag: "neuestes Posting = unseres" stimmt dann nicht mehr
        link_fetch_state = case when (p_datum + coalesce(p_uhrzeit, time '12:00')) at time zone 'Europe/Berlin' < now() - interval '12 hours'
                                then 'fertig' else link_fetch_state end
      where id = v and status <> 'posted' and deleted_at is null;
    end if;
  elsif v is not null and p_status = 'geplant' then -- Entwurf/Fehler heisst: geht NICHT raus
    update public.videos set prep_shot = true, prep_edited = true, prep_scheduled = true,
           status = case when status = 'posted' then status else 'planned' end,
           scheduled_time = coalesce(scheduled_time, p_uhrzeit)
     where id = v and not public.portal_wunsch_offen(v);
  end if;
  return v;
end $$;
