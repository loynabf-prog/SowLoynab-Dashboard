-- 0099 Metricool ist die Wahrheit (22.12.2026, 2. Fassung nach der Pruefung)
-- ---------------------------------------------------------------------------
--   1. upload_melden: meldet Metricool "veroeffentlicht", wird unser Video
--      "gepostet" -- aber nur, wenn die Caption passt. Nie auf Verdacht nach Tag.
--   2. Doppelte (posts-abgleich legte ein zweites Video an): nur eine
--      Vorschlagsliste. Zusammengelegt wird einzeln von Hand, nie automatisch,
--      und jedes Zusammenlegen laesst sich zuruecknehmen.
--   3. Was noch auf Fassies Pruefung wartet, gilt nicht mehr als fertig.

create or replace function public.text_kern(p text) returns text
language sql immutable parallel safe set search_path = ''
as $$ select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9äöüß]', '', 'g') $$;

create table if not exists public.video_zusammenlegungen (
  id uuid primary key default gen_random_uuid(),
  bleibt uuid not null,
  entfernt uuid not null,
  vorher_bleibt jsonb not null,
  vorher_entfernt jsonb not null,
  stats_ids uuid[] not null default '{}',
  upload_ids text[] not null default '{}',
  zurueck_am timestamptz,
  am timestamptz not null default now()
);
create index if not exists video_zusammenlegungen_bleibt on public.video_zusammenlegungen (bleibt);
create index if not exists video_zusammenlegungen_entfernt on public.video_zusammenlegungen (entfernt);
alter table public.video_zusammenlegungen enable row level security;
revoke all on public.video_zusammenlegungen from anon, authenticated;
grant select on public.video_zusammenlegungen to authenticated;
drop policy if exists team_liest_zusammenlegungen on public.video_zusammenlegungen;
create policy team_liest_zusammenlegungen on public.video_zusammenlegungen for select to authenticated using (true);

-- Unser Video (mit Rohmaterial) uebernimmt Zahlen, Link und Titelbild des
-- automatisch eingetragenen; das wandert in den Papierkorb.
create or replace function public.video_zusammenlegen(p_bleibt uuid, p_entfernt uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  u public.videos; d public.videos;
  ig_ok boolean; tt_ok boolean; sid uuid[]; uid text[];
begin
  select * into u from public.videos where id = p_bleibt and deleted_at is null for update;
  select * into d from public.videos where id = p_entfernt and deleted_at is null for update;
  if u.id is null or d.id is null or u.client_id <> d.client_id then return; end if;
  -- Nur, was auch auf der Vorschlagsliste steht
  if not exists (select 1 from public.doppelte_posts_vorschlaege() x where x.bleibt = p_bleibt and x.entfernt = p_entfernt) then
    raise exception 'Dieses Paar steht nicht auf der Vorschlagsliste';
  end if;

  ig_ok := coalesce(d.instagram_url, '') <> '' and (coalesce(u.instagram_url, '') = ''
           or substring(u.instagram_url from '/(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)') = substring(d.instagram_url from '/(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)'));
  -- TikTok nur, wenn es nachweislich dasselbe Video ist: der Abgleich hat bei
  -- Kunden, die selbst posten, TikTok und Instagram vertauscht gepaart.
  tt_ok := coalesce(d.tiktok_url, '') <> '' and (
           substring(u.tiktok_url from '/video/([0-9]+)') = substring(d.tiktok_url from '/video/([0-9]+)')
           or (coalesce(u.tiktok_url, '') = '' and length(public.text_kern(d.tiktok_caption)) >= 20
               and left(public.text_kern(d.tiktok_caption), 120) = left(public.text_kern(u.caption), 120)));
  ig_ok := coalesce(ig_ok, false); tt_ok := coalesce(tt_ok, false);
  if not ig_ok and not tt_ok then raise exception 'Nicht dasselbe Posting: Links passen nicht zusammen'; end if;

  select coalesce(array_agg(s.id), '{}') into sid from public.video_stats s
   where s.video_id = d.id and not exists (select 1 from public.video_stats x where x.video_id = u.id and x.captured_on = s.captured_on);

  if not (ig_ok and (tt_ok or coalesce(d.tiktok_url, '') = '')) then sid := '{}'; end if;
  select coalesce(array_agg(x.metricool_id), '{}') into uid from public.uploads x where x.video_id = d.id;
  insert into public.video_zusammenlegungen (bleibt, entfernt, vorher_bleibt, vorher_entfernt, stats_ids, upload_ids)
  values (u.id, d.id, to_jsonb(u), to_jsonb(d), sid, uid);

  update public.videos set
    status = 'posted', prep_shot = true, prep_edited = true, prep_scheduled = true,
    posted_at = coalesce(case when u.status = 'posted' then u.posted_at end, d.posted_at, u.posted_at),
    link_fetch_state = 'fertig', link_fetch_at = null, link_fetch_note = null,
    instagram_url   = case when ig_ok then coalesce(nullif(u.instagram_url, ''), d.instagram_url) else u.instagram_url end,
    ig_caption      = case when ig_ok then coalesce(u.ig_caption, d.ig_caption) else u.ig_caption end,
    ig_hashtags     = case when ig_ok then coalesce(u.ig_hashtags, d.ig_hashtags) else u.ig_hashtags end,
    ig_mentions     = case when ig_ok then coalesce(u.ig_mentions, d.ig_mentions) else u.ig_mentions end,
    ig_sound        = case when ig_ok then coalesce(u.ig_sound, d.ig_sound) else u.ig_sound end,
    ig_type         = case when ig_ok then coalesce(u.ig_type, d.ig_type) else u.ig_type end,
    ig_cover        = case when ig_ok then coalesce(u.ig_cover, d.ig_cover) else u.ig_cover end,
    ig_published_at = case when ig_ok then coalesce(u.ig_published_at, d.ig_published_at) else u.ig_published_at end,
    views_ig    = case when ig_ok then greatest(u.views_ig, d.views_ig) else u.views_ig end,
    likes_ig    = case when ig_ok then greatest(u.likes_ig, d.likes_ig) else u.likes_ig end,
    comments_ig = case when ig_ok then greatest(u.comments_ig, d.comments_ig) else u.comments_ig end,
    shares_ig   = case when ig_ok then greatest(u.shares_ig, d.shares_ig) else u.shares_ig end,
    saves_ig    = case when ig_ok then greatest(u.saves_ig, d.saves_ig) else u.saves_ig end,
    tiktok_url          = case when tt_ok then coalesce(nullif(u.tiktok_url, ''), d.tiktok_url) else u.tiktok_url end,
    tiktok_caption      = case when tt_ok then coalesce(u.tiktok_caption, d.tiktok_caption) else u.tiktok_caption end,
    tiktok_hashtags     = case when tt_ok then coalesce(u.tiktok_hashtags, d.tiktok_hashtags) else u.tiktok_hashtags end,
    tiktok_mentions     = case when tt_ok then coalesce(u.tiktok_mentions, d.tiktok_mentions) else u.tiktok_mentions end,
    tiktok_sound        = case when tt_ok then coalesce(u.tiktok_sound, d.tiktok_sound) else u.tiktok_sound end,
    tiktok_cover        = case when tt_ok then coalesce(u.tiktok_cover, d.tiktok_cover) else u.tiktok_cover end,
    tiktok_published_at = case when tt_ok then coalesce(u.tiktok_published_at, d.tiktok_published_at) else u.tiktok_published_at end,
    views_tiktok    = case when tt_ok then greatest(u.views_tiktok, d.views_tiktok) else u.views_tiktok end,
    likes_tiktok    = case when tt_ok then greatest(u.likes_tiktok, d.likes_tiktok) else u.likes_tiktok end,
    comments_tiktok = case when tt_ok then greatest(u.comments_tiktok, d.comments_tiktok) else u.comments_tiktok end,
    shares_tiktok   = case when tt_ok then greatest(u.shares_tiktok, d.shares_tiktok) else u.shares_tiktok end,
    saves_tiktok    = case when tt_ok then greatest(u.saves_tiktok, d.saves_tiktok) else u.saves_tiktok end,
    stats_updated_at = greatest(u.stats_updated_at, d.stats_updated_at)
  where id = u.id;

  update public.videos v set
    views    = case when v.views_ig is null and v.views_tiktok is null then v.views else coalesce(v.views_ig, 0) + coalesce(v.views_tiktok, 0) end,
    reach    = case when v.views_ig is null and v.views_tiktok is null then v.reach else coalesce(v.views_ig, 0) + coalesce(v.views_tiktok, 0) end,
    likes    = case when v.likes_ig is null and v.likes_tiktok is null then v.likes else coalesce(v.likes_ig, 0) + coalesce(v.likes_tiktok, 0) end,
    comments = case when v.comments_ig is null and v.comments_tiktok is null then v.comments else coalesce(v.comments_ig, 0) + coalesce(v.comments_tiktok, 0) end,
    shares   = case when v.shares_ig is null and v.shares_tiktok is null then v.shares else coalesce(v.shares_ig, 0) + coalesce(v.shares_tiktok, 0) end,
    saves    = case when v.saves_ig is null and v.saves_tiktok is null then v.saves else coalesce(v.saves_ig, 0) + coalesce(v.saves_tiktok, 0) end
  where v.id = u.id;

  -- Tagesverlauf mitnehmen (sid ist leer, wenn nicht beide Plattformen sicher stimmen)
  update public.video_stats set video_id = u.id where id = any (sid);
  update public.uploads set video_id = u.id where video_id = d.id;
  update public.videos set deleted_at = now() where id = d.id;
end $$;

-- Zuruecknehmen: beide Videos wieder wie vorher.
create or replace function public.zusammenlegung_zurueck(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare z public.video_zusammenlegungen; a public.videos;
begin
  select * into z from public.video_zusammenlegungen where id = p_id and zurueck_am is null for update;
  if z.id is null then raise exception 'Nicht gefunden oder schon zurueckgenommen'; end if;
  a := jsonb_populate_record(null::public.videos, z.vorher_bleibt);
  update public.videos set
    status = a.status,
    prep_shot = a.prep_shot,
    prep_edited = a.prep_edited,
    prep_scheduled = a.prep_scheduled,
    posted_at = a.posted_at,
    link_fetch_state = a.link_fetch_state,
    link_fetch_at = a.link_fetch_at,
    link_fetch_note = a.link_fetch_note,
    instagram_url = a.instagram_url,
    ig_caption = a.ig_caption,
    ig_hashtags = a.ig_hashtags,
    ig_mentions = a.ig_mentions,
    ig_sound = a.ig_sound,
    ig_type = a.ig_type,
    ig_cover = a.ig_cover,
    ig_published_at = a.ig_published_at,
    views_ig = a.views_ig,
    likes_ig = a.likes_ig,
    comments_ig = a.comments_ig,
    shares_ig = a.shares_ig,
    saves_ig = a.saves_ig,
    tiktok_url = a.tiktok_url,
    tiktok_caption = a.tiktok_caption,
    tiktok_hashtags = a.tiktok_hashtags,
    tiktok_mentions = a.tiktok_mentions,
    tiktok_sound = a.tiktok_sound,
    tiktok_cover = a.tiktok_cover,
    tiktok_published_at = a.tiktok_published_at,
    views_tiktok = a.views_tiktok,
    likes_tiktok = a.likes_tiktok,
    comments_tiktok = a.comments_tiktok,
    shares_tiktok = a.shares_tiktok,
    saves_tiktok = a.saves_tiktok,
    stats_updated_at = a.stats_updated_at,
    views = a.views,
    reach = a.reach,
    likes = a.likes,
    comments = a.comments,
    shares = a.shares,
    saves = a.saves
  where id = z.bleibt;
  update public.videos set deleted_at = null where id = z.entfernt;
  update public.video_stats set video_id = z.entfernt where id = any (z.stats_ids);
  update public.uploads set video_id = z.entfernt where metricool_id = any (z.upload_ids);
  update public.video_zusammenlegungen set zurueck_am = now() where id = z.id;
end $$;

-- Nur eine Liste. Gleiche Instagram-Kennung oder wortgleiche lange Caption,
-- unser Termin liegt am selben Tag oder einen davor (nie danach), keine
-- widersprechenden Links, auf beiden Seiten genau ein Partner.
create or replace function public.doppelte_posts_vorschlaege()
returns table (bleibt uuid, entfernt uuid, kunde text, titel text, tag_unser date, tag_post date, grund text)
language sql stable security definer set search_path = public, pg_temp
as $$
  with alle as (
    select v.id, v.client_id, v.title, v.dropbox_pfad,
           (v.status = 'posted' and v.dropbox_pfad is null and v.notes like 'Automatisch eingetragen (Abgleich%') as auto,
           coalesce((v.posted_at at time zone 'Europe/Berlin')::date, v.scheduled_date) as tag,
           substring(v.instagram_url from '/(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)') as igc,
           substring(v.tiktok_url from '/video/([0-9]+)') as ttc,
           public.text_kern(v.ig_caption) as igcap, public.text_kern(v.caption) as cap
      from public.videos v
     where v.deleted_at is null
       and coalesce((v.posted_at at time zone 'Europe/Berlin')::date, v.scheduled_date) between current_date - 45 and current_date
  ), paare as (
    select u.id as b, d.id as e, u.client_id, u.title, u.tag as ut, d.tag as dt,
           case when u.igc = d.igc then 'gleicher Instagram-Link' else 'wortgleiche Caption' end as g
      from alle d join alle u on u.client_id = d.client_id and u.dropbox_pfad is not null and not u.auto
     where d.auto and d.tag - u.tag between 0 and 1
       and (u.igc is null or d.igc is null or u.igc = d.igc)
       and (u.ttc is null or d.ttc is null or u.ttc = d.ttc or u.igc = d.igc)
       and (u.igc = d.igc or (d.igc is not null and length(d.igcap) >= 40 and d.igcap = u.cap))
  ), gezaehlt as (
    select p.*, count(*) over (partition by p.b) nb, count(*) over (partition by p.e) ne from paare p
  )
  select g.b, g.e, c.name, g.title, g.ut, g.dt, g.g from gezaehlt g join public.clients c on c.id = g.client_id
   where g.nb = 1 and g.ne = 1 order by c.name, g.ut
$$;

-- Gleiche Signatur wie bisher: der geplante Abgleich ruft sie unveraendert auf.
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
       and not exists (select 1 from public.uploads y where y.video_id = x.id and y.metricool_id <> p_metricool_id and y.deleted_at is null);
    if n <> 1 then v := null; end if;
    select exists (select 1 from public.videos x where x.client_id = k and x.deleted_at is null
                     and left(public.text_kern(x.caption), length(kern)) = kern) into bekannt;
  end if;
  -- 2. Sonst ueber den Tag, wie bisher -- das verknuepft nur, verbucht nichts als
  --    gepostet. Kennt das CRM die Caption von einem anderen Tag: Wiederholung.
  if v is null and not bekannt then
    select id into v from public.videos
     where client_id = k and deleted_at is null and scheduled_date = p_datum
       and id not in (select video_id from public.uploads where video_id is not null and metricool_id <> p_metricool_id)
     order by (status = 'posted') desc, prep_edited desc, scheduled_time nulls last limit 1;
  end if;

  insert into public.uploads (metricool_id, client_id, video_id, datum, uhrzeit, plattformen, status, hat_caption, titel, synced_at, deleted_at)
  values (p_metricool_id, k, v, p_datum, p_uhrzeit, p_plattformen, p_status, p_hat_caption, p_titel, now(), null)
  on conflict (metricool_id) do update set client_id = excluded.client_id, video_id = coalesce(public.uploads.video_id, excluded.video_id),
    datum = excluded.datum, uhrzeit = excluded.uhrzeit, plattformen = excluded.plattformen, status = excluded.status,
    hat_caption = excluded.hat_caption, titel = excluded.titel, synced_at = now(), deleted_at = null;

  if v is not null and p_status = 'veroeffentlicht' then
    -- Auch bei alten Verknuepfungen die Caption gegenpruefen. Passt sie nicht
    -- (oder fehlt sie), bleibt das Video, wie es ist, und "Heute" fragt nach.
    select length(kern) >= 20 and left(public.text_kern(x.caption), length(kern)) = kern
           and coalesce(x.produktion_stufe, '') not in ('pruefung', 'feinschliff')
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
     where id = v;
  end if;
  return v;
end $$;

revoke all on function public.video_zusammenlegen(uuid, uuid) from public, anon, authenticated;
revoke all on function public.zusammenlegung_zurueck(uuid) from public, anon, authenticated;
revoke all on function public.doppelte_posts_vorschlaege() from public, anon, authenticated;
grant execute on function public.video_zusammenlegen(uuid, uuid), public.zusammenlegung_zurueck(uuid), public.doppelte_posts_vorschlaege() to service_role;

-- Pilot: wartet ein Video noch auf die Pruefung, ist es nicht fertig.
do $$
declare def text := pg_get_viewdef('public.pilot_kunden'::regclass, true); neu text;
begin
  neu := replace(def, 'vid.status = ANY (ARRAY[''ready''::video_status, ''planned''::video_status])',
    'vid.status = ''planned''::video_status OR vid.status = ''ready''::video_status AND (COALESCE(vid.produktion_stufe, ''''::text) <> ALL (ARRAY[''pruefung''::text, ''feinschliff''::text]))');
  if neu = def then raise exception 'pilot_kunden: Stelle nicht gefunden'; end if;
  execute 'create or replace view public.pilot_kunden with (security_invoker = true) as ' || neu;
end $$;
revoke all on public.pilot_kunden from anon;
revoke insert, update, delete, truncate, references, trigger on public.pilot_kunden from authenticated;
