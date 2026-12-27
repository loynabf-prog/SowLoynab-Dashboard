// Plan: geht alles raus? Ein Monat auf einen Blick, daneben der gewaehlte Tag
// und die naechsten. Seit 22.12.2026 eine Seite -- der fruehere Upload-Kalender
// (/upload) steckt hier drin.
//
// Gruen heisst: gepostet oder in Metricool wirklich geplant (lib/postKalender.ts).
// Oben stehen nur Dinge, die jemand anfassen muss: ueberfaellig, fertig ohne
// Tag (ein Tipp verteilt sie), Links, die fehlen.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarClock, ChevronDown, ChevronLeft, ChevronRight, Flame, Link2, type LucideIcon } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { monatPlus, monatName } from '../lib/monate'
import { celebrate } from '../lib/confetti'
import { useToast } from '../context/ToastContext'
import { type TagVideo } from '../components/PostSchritt'
import PostZeile from '../components/PostZeile'
import LogoFrame from '../components/LogoFrame'
import { heute, datumPlus } from '../lib/datum'
import { proKundeSatz } from '../lib/tageslage'
import { fristInfo, jetztUhrzeit } from '../lib/fristen'
import { fehlendeLinks, KUNDE_SELECT, mitPlattformen, postPhase } from '../lib/postschritte'
import { alsGepostet, linkSetzen, postenPatch, terminSetzen, vorarbeitSetzen, type LinkFeld, type VorarbeitKey } from '../lib/videoAktionen'
import { einplanen } from '../lib/pilotAktionen'
import { kurzDatum } from '../lib/pilot'
import { phaseVon, type PVideo } from '../lib/pipeline'
import { monatsRaster, postTage, tagFarbe, ungesichert, type Eintrag, type KKunde, type KUpload, type KVideo } from '../lib/postKalender'
import '../styles/upload.css'

/** Wie weit zurueck verpasste oder unvollstaendige Posts noch auftauchen. */
const RUECKBLICK_TAGE = 60
const VORSCHAU_TAGE = 3

export interface PlanDaten { videos: TagVideo[]; ohneTag: TagVideo[]; uploads: KUpload[]; kunden: KKunde[]; stand: string | null }
const leer: PlanDaten = { videos: [], ohneTag: [], uploads: [], kunden: [], stand: null }

const langerTag = (t: string, heuteIso: string) => t === heuteIso ? 'Heute' : t === datumPlus(heuteIso, 1) ? 'Morgen'
  : new Date(t + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })

export default function Posting({ demo }: { demo?: PlanDaten } = {}) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const [d, setD] = useState<PlanDaten>(demo ?? leer)
  const [loading, setLoading] = useState(!demo)
  const [fehler, setFehler] = useState<string | null>(null)
  // Datum und Uhrzeit laufen mit: wer die Seite ueber Mitternacht offen hat, sieht trotzdem den richtigen Stand.
  const [jetzt, setJetzt] = useState(() => ({ tag: heute(), zeit: jetztUhrzeit() }))
  const heuteIso = jetzt.tag
  const [monat, setMonat] = useState(() => heuteIso.slice(0, 7))
  const [wahl, setWahl] = useState<string | null>(null)
  const [band, setBand] = useState<string | null>(null)
  const [verteilt, setVerteilt] = useState<string | null>(null)
  const raster = useMemo(() => monatsRaster(monat), [monat])

  const lauf = useRef(0)
  const laden = useCallback(async () => {
    if (demo) return
    const nr = ++lauf.current
    const tag = heute()
    const von = [raster[0], datumPlus(tag, -RUECKBLICK_TAGE)].sort()[0]
    const bis = [raster[raster.length - 1], datumPlus(tag, 21)].sort()[1]
    const [v, o, u, k, s, a] = await Promise.all([
      supabase.from('videos').select(`*, ${KUNDE_SELECT}`).is('deleted_at', null).gte('scheduled_date', von).lte('scheduled_date', bis)
        .order('scheduled_date').order('scheduled_time', { nullsFirst: false }).limit(2000),
      supabase.from('videos').select(`*, ${KUNDE_SELECT}`).is('deleted_at', null).is('scheduled_date', null).in('status', ['todo', 'ready']).limit(1000),
      supabase.from('uploads').select('metricool_id, client_id, video_id, datum, uhrzeit, status, titel').is('deleted_at', null).gte('datum', von).lte('datum', bis).limit(2000),
      supabase.from('clients').select('id, name, client_type, brand_color, metricool_brand_id, logo_url').is('deleted_at', null),
      supabase.from('system_status').select('last_ok').eq('job', 'metricool-sync').maybeSingle(),
      supabase.from('video_aenderungen').select('video_id').is('deleted_at', null).in('status', ['offen', 'laeuft', 'uebergeben', 'fehler']),
    ])
    if (nr !== lauf.current) return
    const f = [v, o, u, k, s, a].find((x) => x.error)?.error
    if (f) { setFehler(f.message); setLoading(false); return }
    const imSchnitt = new Set(((a.data ?? []) as { video_id: string }[]).map((x) => x.video_id))
    const laufend = (l: TagVideo[]) => l.filter((x) => !(x.clients as { pausiert_seit?: string | null } | null)?.pausiert_seit)
    setD({
      videos: laufend(mitPlattformen((v.data ?? []) as unknown as TagVideo[]) as TagVideo[]),
      ohneTag: laufend((o.data ?? []) as unknown as TagVideo[]).filter((x) => phaseVon(x as unknown as PVideo) === 'bereit' && !imSchnitt.has(x.id)),
      uploads: (u.data ?? []) as KUpload[], kunden: (k.data ?? []) as KKunde[],
      stand: (s.data as { last_ok: string | null } | null)?.last_ok ?? null,
    })
    setFehler(null)
    setLoading(false)
  }, [demo, raster])

  useEffect(() => {
    if (demo) return
    laden()
    let timer: ReturnType<typeof setTimeout> | undefined
    const neu = () => { clearTimeout(timer); timer = setTimeout(laden, 600) }
    const ch = supabase.channel('plan-seite')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'videos' }, neu)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'uploads' }, neu)
      .subscribe()
    const sichtbar = () => { if (document.visibilityState === 'visible') { setJetzt({ tag: heute(), zeit: jetztUhrzeit() }); laden() } }
    document.addEventListener('visibilitychange', sichtbar)
    const uhr = setInterval(() => setJetzt({ tag: heute(), zeit: jetztUhrzeit() }), 60_000)
    return () => { supabase.removeChannel(ch); document.removeEventListener('visibilitychange', sichtbar); clearInterval(uhr); clearTimeout(timer) }
  }, [demo, laden])

  // ---- Rechnen -------------------------------------------------------------
  const kunden = useMemo(() => new Map(d.kunden.map((k) => [k.id, k])), [d.kunden])
  const tage = useMemo(() => postTage(d.videos as unknown as KVideo[], d.uploads, kunden), [d.videos, d.uploads, kunden])
  const video = useMemo(() => new Map(d.videos.map((v) => [v.id, v])), [d.videos])
  const verpasst = d.videos.filter((v) => (v.scheduled_date ?? '9') < heuteIso && v.status !== 'posted')
  const linksFehlen = d.videos.filter((v) => (v.scheduled_date ?? '9') < heuteIso && postPhase(v) === 'gepostet')
    .sort((a, b) => (b.scheduled_date ?? '').localeCompare(a.scheduled_date ?? '')).slice(0, 15)
  const jeKunde = useMemo(() => {
    const m = new Map<string, { name: string; logo: string | null; ids: string[] }>()
    for (const v of d.ohneTag) {
      const e = m.get(v.client_id) ?? { name: v.clients?.name ?? 'Kunde', logo: v.clients?.logo_url ?? null, ids: [] }
      e.ids.push(v.id); m.set(v.client_id, e)
    }
    return [...m].sort((a, b) => b[1].ids.length - a[1].ids.length)
  }, [d.ohneTag])
  const luecken = ungesichert(tage, heuteIso, datumPlus(heuteIso, 14))
  const unbekannt = !!fehler && !d.kunden.length // nie etwas geladen: dann auch nichts behaupten
  const gewaehlt = wahl ?? heuteIso
  const zeigeTage = wahl && wahl !== heuteIso ? [wahl] : Array.from({ length: VORSCHAU_TAGE }, (_, i) => datumPlus(heuteIso, i))

  // ---- Aktionen ------------------------------------------------------------
  const aendere = (id: string, patch: Partial<TagVideo>) => setD((x) => ({ ...x, videos: x.videos.map((v) => (v.id === id ? { ...v, ...patch } : v)) }))
  async function posten(v: TagVideo) {
    const zeit = new Date()
    aendere(v.id, postenPatch({ ...v, posted_at: null }, zeit) as Partial<TagVideo>)
    const f = await alsGepostet(v, zeit)
    if (f) { toast('Konnte nicht speichern: ' + f); laden(); return }
    celebrate()
    toast('Gepostet')
  }
  async function link(v: TagVideo, feld: LinkFeld, url: string) {
    aendere(v.id, { [feld]: url })
    const f = await linkSetzen(v.id, feld, url)
    if (f) { toast('Konnte nicht speichern: ' + f); laden(); return }
    toast(fehlendeLinks({ ...v, [feld]: url }).length === 0 ? 'Alle Links drin' : 'Gespeichert')
  }
  async function vorarbeit(v: TagVideo, key: VorarbeitKey, wert: boolean) {
    const { patch, fehler: f } = await vorarbeitSetzen(v, key, wert)
    if (f) { toast('Konnte nicht speichern: ' + f); laden(); return }
    aendere(v.id, patch as Partial<TagVideo>)
  }
  async function verschieben(v: TagVideo, datum: string) {
    const f = await terminSetzen(v.id, datum)
    if (f) { toast('Konnte nicht verschieben: ' + f); return }
    aendere(v.id, { scheduled_date: datum })
    // Metricool weiss davon nichts -- ehrlich sagen
    toast(d.uploads.some((u) => u.video_id === v.id && u.status === 'geplant') ? `Im CRM am ${kurzDatum(datum)}. In Metricool bitte auch verschieben.` : `Verschoben auf ${kurzDatum(datum)}`)
  }
  async function verteilen(kundeId: string, ids: string[]) {
    if (verteilt) return
    setVerteilt(kundeId)
    let r: Awaited<ReturnType<typeof einplanen>>
    try {
      r = await einplanen(kundeId, ids)
      if (!r.fehler && !r.anzahl && r.warten && confirm(`${kunden.get(kundeId)?.name ?? 'Der Kunde'} hat ${r.warten === 1 ? 'das Video' : `die ${r.warten} Videos`} im Portal noch nicht freigegeben. Trotzdem Tage verteilen?`)) r = await einplanen(kundeId, ids, true)
    }
    catch (e) { toast('Konnte nicht verteilen: ' + ((e as Error)?.message || 'keine Verbindung')); laden(); return }
    finally { setVerteilt(null) }
    if (r.fehler) toast('Konnte nicht verteilen: ' + r.fehler)
    else toast(r.anzahl ? `Verteilt auf ${r.tage.map(kurzDatum).join(', ')}${kunden.get(kundeId)?.metricool_brand_id ? ' – jetzt noch in Metricool eintragen' : ''}` : r.warten ? 'Wartet auf die Freigabe des Kunden' : 'Nichts zu verteilen')
    laden()
  }

  // ---- Anzeige -------------------------------------------------------------
  function zeile(v: TagVideo, e?: Eintrag, zeigeDatum = false) {
    return (
      <PostZeile key={v.id} video={v} frist={fristInfo(v, heuteIso, jetzt.zeit)} heuteIso={heuteIso} zeigeDatum={zeigeDatum}
        stand={e ? { text: e.grund, ok: e.zustand !== 'offen' } : undefined}
        onOeffnen={() => navigate(`/client/${v.client_id}`)} onKunde={() => navigate(`/client/${v.client_id}`)}
        onVideo={() => navigate(`/client/${v.client_id}?video=${v.id}&open=1`)}
        onPosten={() => posten(v)} onLink={(feld, url) => link(v, feld, url)} onVorarbeit={(key, wert) => vorarbeit(v, key, wert)} onTermin={(t) => verschieben(v, t)} />
    )
  }
  // Bewusst eine Funktion, keine Komponente: sonst baut jedes Neuzeichnen (Uhr, Realtime)
  // den Inhalt neu auf und ein halb eingetippter Link waere weg.
  const gruppe = (k: string, I: LucideIcon, farbe: string, titel: string, satz: string, children: React.ReactNode) => (
    <>
      <button className="p-band" onClick={() => setBand(band === k ? null : k)} aria-expanded={band === k}>
        <span className={`n-ic ${farbe}`}><I strokeWidth={2.2} /></span>
        <span className="n-text"><strong>{titel}</strong><span>{satz}</span></span>
        <ChevronDown className="n-chevron" style={{ transform: band === k ? 'rotate(180deg)' : undefined }} />
      </button>
      {band === k && <div className="n-gruppe" style={{ marginBottom: 12 }}>{children}</div>}
    </>
  )
  const mal = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`

  return (
    <div className="up">
      <h1 className="up-lage">{loading ? 'Plan' : unbekannt ? 'Stand unbekannt.' : luecken.length === 0 ? 'Die nächsten zwei Wochen gehen von selbst raus.' : `${mal(luecken.length, 'Post ist', 'Posts sind')} noch nicht gesichert.`}</h1>
      {!loading && luecken.length > 0 && <p className="up-satz">Der nächste: {luecken[0].titel}, {luecken[0].kunde.name}. {luecken[0].grund}.</p>}
      {fehler && <div className="error-box" style={{ marginBottom: 14 }}>Konnte nicht laden: {fehler}</div>}

      {d.ohneTag.length > 0 && gruppe('ohne', CalendarClock, 'glut', mal(d.ohneTag.length, 'fertiges Video ohne Tag', 'fertige Videos ohne Tag'), proKundeSatz(d.ohneTag.map((v) => v.clients?.name)),
          <>
          {jeKunde.map(([id, k]) => (
            <div key={id} className="n-zeile" role="group">
              <LogoFrame name={k.name} logoUrl={k.logo} className="a-logo" />
              <span className="n-text"><span className="n-titel">{k.name}</span><span className="n-unter">{mal(k.ids.length, 'Video', 'Videos')} auf freie Tage legen</span></span>
              <button className="n-tun stark" disabled={!!verteilt} onClick={() => verteilen(id, k.ids)}>{verteilt === id ? 'Moment …' : 'Verteilen'}</button>
            </div>
          ))}
          </>)}
      {verpasst.length > 0 && gruppe('brennt', Flame, 'rot', mal(verpasst.length, 'Post ist überfällig', 'Posts sind überfällig'), proKundeSatz(verpasst.map((v) => v.clients?.name)),
          <>
          {verpasst.map((v) => zeile(v, undefined, true))}
          </>)}
      {linksFehlen.length > 0 && gruppe('links', Link2, 'gelb', mal(linksFehlen.length, 'Post ohne Link', 'Posts ohne Link'), 'Ohne Link kommen keine Zahlen',
          <>
          {linksFehlen.map((v) => zeile(v, undefined, true))}
          </>)}

      <div className="up-zwei">
        <section className="up-monat" aria-label="Monat">
          <div className="up-kopf">
            <button className="up-pfeil" onClick={() => setMonat(monatPlus(monat, -1))} aria-label="Vorheriger Monat"><ChevronLeft /></button>
            <strong>{monatName(monat)}</strong>
            <button className="up-pfeil" onClick={() => setMonat(monatPlus(monat, 1))} aria-label="Nächster Monat"><ChevronRight /></button>
          </div>
          <div className="up-kal">
            {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => <span key={w} className="up-wt">{w}</span>)}
            {raster.map((t) => {
              const l = tage.get(t) ?? []
              const f = tagFarbe(l)
              const text = { gruen: 'alles gesichert', gelb: 'offen, ohne Vertrag', rot: 'nicht gesichert', leer: 'nichts geplant' }[f]
              return (
                <button key={t} onClick={() => setWahl(t)} aria-pressed={t === gewaehlt} aria-label={`${langerTag(t, heuteIso)}: ${l.length} Posts, ${text}`}
                  className={`up-tag ${f} ${t.startsWith(monat) ? '' : 'aussen'} ${t === heuteIso ? 'heute' : ''} ${t === gewaehlt ? 'gewaehlt' : ''} ${t < heuteIso ? 'vorbei' : ''}`}>
                  <span className="up-zahl">{Number(t.slice(8))}</span>
                  <span className="up-punkte">
                    {l.slice(0, 4).map((e) => <i key={e.key} className={e.zustand} style={{ background: e.zustand === 'offen' ? undefined : e.kunde.brand_color ?? undefined }} />)}
                    {l.length > 4 && <em>+{l.length - 4}</em>}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="up-fuss">
            <span><i className="gruen" />gepostet oder in Metricool geplant</span><span><i className="rot" />nicht gesichert</span><span><i className="gelb" />offen, ohne Vertrag</span>
          </p>
          {d.stand && <p className="up-stand">Stand von Metricool: {new Date(d.stand).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} Uhr</p>}
        </section>

        <section className="up-tage" aria-label="Posts">
          {wahl && wahl !== heuteIso && <button className="up-zurueck" onClick={() => { setWahl(null); setMonat(heuteIso.slice(0, 7)) }}><ChevronLeft size={17} />Zurück zu heute</button>}
          {zeigeTage.map((t) => {
            const l = tage.get(t) ?? []
            return (
              <div key={t} className="up-block">
                <h2>{langerTag(t, heuteIso)}</h2>
                {l.length === 0 ? <p className="up-leer">{loading ? 'Lade …' : unbekannt ? 'Nicht geladen' : 'Nichts geplant'}</p> : (
                  <div className="n-gruppe">
                    {l.map((e) => {
                      const v = e.videoId ? video.get(e.videoId) : undefined
                      return v ? zeile(v, e) : (
                        <div key={e.key} className="n-zeile" role="group">
                          <LogoFrame name={e.kunde.name} logoUrl={e.kunde.logo_url ?? null} className="a-logo" />
                          <span className="n-text"><span className="n-titel">{e.titel}</span><span className="n-unter">{e.kunde.name}</span><span className={`n-grund ${e.zustand === 'offen' ? 'rot' : ''}`}>{e.grund}</span></span>
                          {e.uhrzeit && <span className="n-zeit">{e.uhrzeit.slice(0, 5)}</span>}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </section>
      </div>
    </div>
  )
}
