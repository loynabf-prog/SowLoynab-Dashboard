// Pipeline: EIN Stufenmodell fuer jedes Video (Fassie, 06.12.2026: "ueberall
// einen Ort, der visuell ueberschaubar ist").
// ---------------------------------------------------------------------------
// Bisher steckte der Fortschritt in vier Feldern (status, prep_*,
// produktion_stufe, video_aenderungen.status) und wurde an fuenf Stellen
// unterschiedlich gedeutet. Hier steht die eine Lesart, auf die sich die
// Seite "Produktion" und der Fernseher stuetzen:
//
//   Idee -> Skript -> Gedreht -> Schnitt -> Pruefen -> Bereit -> Eingeplant -> Gepostet
//
// Ein Drehtag ist ein Kalendereintrag mit kind 'dreh' (events), die Videos
// haengen ueber videos.shoot_event_id daran. Das Skript steht in videos.script.

import { supabase } from './supabase'
import { heute, datumPlus, alsDatum } from './datum'
import { rangVon } from './kundenart'

export type Phase = 'idee' | 'skript' | 'gedreht' | 'schnitt' | 'pruefen' | 'bereit' | 'geplant' | 'gepostet'

export const PHASEN: { key: Phase; name: string; satz: string; farbe: string }[] = [
  { key: 'idee', name: 'Idee', satz: 'Steht im Plan, noch kein Skript', farbe: '#8e8e93' },
  { key: 'skript', name: 'Skript', satz: 'Skript fertig, wartet auf den Dreh', farbe: '#af52de' },
  { key: 'gedreht', name: 'Gedreht', satz: 'Material ist da, noch nicht geschnitten', farbe: '#5856d6' },
  { key: 'schnitt', name: 'Schnitt', satz: 'Wird geschnitten', farbe: '#0a84ff' },
  { key: 'pruefen', name: 'Prüfen', satz: 'Vorschau ansehen, korrigieren, freigeben', farbe: '#ff9500' },
  { key: 'bereit', name: 'Bereit', satz: 'Fertig, noch nicht eingeplant', farbe: '#30b0c7' },
  { key: 'geplant', name: 'Eingeplant', satz: 'Geht automatisch raus', farbe: '#34c759' },
  { key: 'gepostet', name: 'Gepostet', satz: 'Diesen Monat veröffentlicht', farbe: '#1d1d1f' },
]
export const OFFENE_PHASEN: Phase[] = ['idee', 'skript', 'gedreht', 'schnitt', 'pruefen', 'bereit', 'geplant']
export const phaseInfo = (p: Phase) => PHASEN.find((x) => x.key === p)!

export interface PKunde {
  id?: string
  name: string
  logo_url?: string | null
  brand_color?: string | null
  client_type?: string | null
  monthly_quota?: number | null
  active?: boolean | null
  deleted_at?: string | null
  pausiert_seit?: string | null
  zustaendig_id?: string | null
}

export interface PVideo {
  id: string
  title: string | null
  client_id: string
  status: string
  scheduled_date: string | null
  scheduled_time?: string | null
  posted_at?: string | null
  prep_shot?: boolean | null
  produktion_stufe?: string | null
  script?: string | null
  notes?: string | null
  shoot_event_id?: string | null
  bearbeiter_id?: string | null
  updated_at?: string | null
  clients?: PKunde | null
}

export interface PTermin {
  id: string
  title: string
  kind: string
  kategorie?: string | null
  client_id?: string | null
  planned_videos?: number | null
  starts_on: string
  ends_on?: string | null
  starts_at?: string | null
  ends_at?: string | null
  member_ids?: string[] | null
  notes?: string | null
  clients?: { name: string; logo_url?: string | null; brand_color?: string | null } | null
}

export type AuftragStand = 'offen' | 'laeuft' | null | undefined

export const hatSkript = (v: Pick<PVideo, 'script'>): boolean => (v.script ?? '').trim().length >= 20

/** Wo steht das Video? Die eine Regel fuer alle Seiten. */
export function phaseVon(v: PVideo, auftrag?: AuftragStand): Phase {
  if (v.status === 'posted') return 'gepostet'
  if (auftrag === 'laeuft' || auftrag === 'offen') return 'schnitt'
  if (v.status === 'planned') return 'geplant'
  // Pruefen vor Bereit: status 'ready' heisst nur "geschnitten" -- freigegeben ist erst 'fertig' (22.12.2026)
  if (v.produktion_stufe === 'pruefung' || v.produktion_stufe === 'feinschliff') return 'pruefen'
  if (v.produktion_stufe === 'fertig' || v.status === 'ready') return 'bereit'
  if (v.produktion_stufe === 'roh') return 'schnitt'
  if (v.prep_shot) return 'gedreht'
  if (hatSkript(v)) return 'skript'
  return 'idee'
}

export interface Karte { video: PVideo; phase: Phase; kunde: string; tage: number | null }

export interface KundenZeile {
  id: string
  kunde: PKunde
  soll: number
  zaehlung: Record<Phase, number>
  /** gepostet + eingeplant + bereit: so viel ist fuer den Monat sicher */
  sicher: number
  offen: number
}

export interface Drehtag {
  termin: PTermin
  istDreh: boolean
  videos: number
  mitSkript: number
  geplant: number
  inTagen: number
}

export interface Pipeline {
  monat: string
  karten: Karte[]
  spalten: Record<Phase, Karte[]>
  kunden: KundenZeile[]
  drehtage: Drehtag[]
  /** Offene Phase mit den meisten Videos */
  engpass: { phase: Phase; anzahl: number } | null
  offen: number
  dieseWoche: number
}

const leer = (): Record<Phase, number> => Object.fromEntries(PHASEN.map((p) => [p.key, 0])) as Record<Phase, number>
const tageZwischen = (a: string, b: string): number => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400_000)

export const istDreh = (t: Pick<PTermin, 'kind' | 'kategorie'>): boolean => t.kind === 'dreh' || t.kategorie === 'dreh'

/** Alles sortieren und zaehlen -- ohne Datenbank, damit testbar. */
export function bauePipeline(opts: {
  videos: PVideo[]
  auftraege?: { video_id: string; status: string }[]
  termine?: PTermin[]
  plaene?: Map<string, number>
  /** Aktive Kunden -- damit auch ein Kunde OHNE ein einziges Video seine Zeile bekommt (der schlimmste Fall) */
  kunden?: PKunde[]
  tag: string
}): Pipeline {
  const { tag } = opts
  const monat = tag.slice(0, 7)
  const auftrag = new Map<string, AuftragStand>()
  for (const a of opts.auftraege ?? []) {
    if (a.status === 'laeuft') auftrag.set(a.video_id, 'laeuft')
    else if (a.status === 'offen' && !auftrag.has(a.video_id)) auftrag.set(a.video_id, 'offen')
  }

  const lebend = opts.videos.filter((v) => v.clients && !v.clients.deleted_at && v.clients.active !== false)
  const karten: Karte[] = []
  for (const v of lebend) {
    const phase = phaseVon(v, auftrag.get(v.id))
    // Gepostetes zaehlt nur im laufenden Monat
    if (phase === 'gepostet' && !(v.posted_at ? alsDatum(v.posted_at) : v.scheduled_date ?? '').startsWith(monat)) continue
    karten.push({ video: v, phase, kunde: v.clients?.name ?? '', tage: v.scheduled_date ? tageZwischen(tag, v.scheduled_date) : null })
  }
  const nachDatum = (a: Karte, b: Karte) => (a.video.scheduled_date ?? '9999').localeCompare(b.video.scheduled_date ?? '9999') || a.kunde.localeCompare(b.kunde)
  const spalten = Object.fromEntries(PHASEN.map((p) => [p.key, [] as Karte[]])) as Record<Phase, Karte[]>
  for (const k of karten) spalten[k.phase].push(k)
  for (const p of PHASEN) spalten[p.key].sort(nachDatum)

  // Je Kunde: Soll des Monats und wo die Videos stehen
  // Zaehlregel (bewusst anders als /monate): hier zaehlt der VORRAT. Ein offenes Video zaehlt zu
  // diesem Monat, wenn es kein Datum hat, ueberfaellig ist oder in diesem Monat rausgeht -- nur
  // was erst in einem spaeteren Monat geplant ist, bleibt draussen. Gepostetes: nur dieser Monat.
  const zeilen = new Map<string, KundenZeile>()
  for (const c of opts.kunden ?? []) {
    if (!c.id || c.deleted_at || c.active === false || c.pausiert_seit) continue
    const soll = opts.plaene?.get(c.id) ?? c.monthly_quota ?? 0
    if (soll > 0) zeilen.set(c.id, { id: c.id, kunde: c, soll, zaehlung: leer(), sicher: 0, offen: 0 })
  }
  for (const k of karten) {
    const id = k.video.client_id
    let z = zeilen.get(id)
    if (!z) {
      z = { id, kunde: { ...k.video.clients!, id }, soll: opts.plaene?.get(id) ?? k.video.clients?.monthly_quota ?? 0, zaehlung: leer(), sicher: 0, offen: 0 }
      zeilen.set(id, z)
    }
    // Offene Videos mit Datum in einem spaeteren Monat gehoeren nicht in diesen Monat
    if (k.phase !== 'gepostet' && k.video.scheduled_date && k.video.scheduled_date.slice(0, 7) > monat) continue
    z.zaehlung[k.phase]++
  }
  const kunden = [...zeilen.values()].filter((z) => !z.kunde.pausiert_seit && (z.soll > 0 || OFFENE_PHASEN.some((p) => z.zaehlung[p] > 0)))
  for (const z of kunden) {
    z.sicher = z.zaehlung.gepostet + z.zaehlung.geplant + z.zaehlung.bereit
    z.offen = OFFENE_PHASEN.reduce((s, p) => s + z.zaehlung[p], 0)
  }
  kunden.sort((a, b) => rangVon(a.kunde.client_type) - rangVon(b.kunde.client_type) || b.soll - a.soll || a.kunde.name.localeCompare(b.kunde.name))

  // Drehtage und Kundentermine ab heute
  const jeTermin = new Map<string, PVideo[]>()
  for (const v of lebend) if (v.shoot_event_id) jeTermin.set(v.shoot_event_id, [...(jeTermin.get(v.shoot_event_id) ?? []), v])
  const drehtage: Drehtag[] = (opts.termine ?? [])
    .filter((t) => (t.ends_on ?? t.starts_on) >= tag && (istDreh(t) || t.client_id))
    .map((t) => {
      const vids = jeTermin.get(t.id) ?? []
      return { termin: t, istDreh: istDreh(t), videos: vids.length, mitSkript: vids.filter(hatSkript).length, geplant: t.planned_videos ?? 0, inTagen: Math.max(0, tageZwischen(tag, t.starts_on)) }
    })
    .sort((a, b) => a.termin.starts_on.localeCompare(b.termin.starts_on) || (a.termin.starts_at ?? '').localeCompare(b.termin.starts_at ?? ''))

  let engpass: Pipeline['engpass'] = null
  for (const p of OFFENE_PHASEN) {
    if (p === 'idee' || p === 'geplant') continue // Ideen und Eingeplantes stauen nichts
    const n = spalten[p].length
    if (n > 0 && (!engpass || n > engpass.anzahl)) engpass = { phase: p, anzahl: n }
  }
  const in7 = datumPlus(tag, 7)
  const dieseWoche = karten.filter((k) => k.phase !== 'gepostet' && k.video.scheduled_date && k.video.scheduled_date >= tag && k.video.scheduled_date < in7).length
  return { monat, karten, spalten, kunden, drehtage, engpass, offen: karten.filter((k) => k.phase !== 'gepostet').length, dieseWoche }
}

const KUNDE = 'clients(name, logo_url, brand_color, client_type, monthly_quota, active, deleted_at, pausiert_seit, zustaendig_id)'
export const VIDEO_FELDER = `id, title, client_id, status, scheduled_date, scheduled_time, posted_at, prep_shot, produktion_stufe, script, notes, shoot_event_id, bearbeiter_id, updated_at, ${KUNDE}`

export async function ladePipeline(): Promise<Pipeline> {
  const tag = heute()
  const monat = tag.slice(0, 7)
  const [v, a, m, e, c] = await Promise.all([
    supabase.from('videos').select(VIDEO_FELDER).is('deleted_at', null)
      .or(`status.neq.posted,posted_at.gte.${monat}-01,scheduled_date.gte.${monat}-01`)
      .order('scheduled_date', { ascending: true, nullsFirst: false }).limit(1500),
    supabase.from('video_aenderungen').select('video_id, status').is('deleted_at', null).in('status', ['offen', 'laeuft']),
    supabase.from('client_month_plans').select('client_id, quota, dabei').eq('month_key', monat),
    supabase.from('events')
      .select('id, title, kind, kategorie, client_id, planned_videos, starts_on, ends_on, starts_at, ends_at, member_ids, notes, clients(name, logo_url, brand_color)')
      .is('deleted_at', null).gte('starts_on', datumPlus(tag, -14)).lte('starts_on', datumPlus(tag, 45))
      .or('kind.eq.dreh,client_id.not.is.null').order('starts_on').order('starts_at', { nullsFirst: true }),
    supabase.from('clients').select('id, name, logo_url, brand_color, client_type, monthly_quota, active, deleted_at, pausiert_seit, zustaendig_id')
      .is('deleted_at', null).eq('client_type', 'zahlend'),
  ])
  // Lieber gar nichts Neues zeigen als falsche Nullen
  for (const r of [v, a, m, e, c]) if (r.error) throw r.error
  // "dabei = false" heisst: diesen Monat kein Soll
  const plaene = new Map(((m.data ?? []) as { client_id: string; quota: number | null; dabei: boolean | null }[])
    .filter((r) => r.dabei === false || r.quota != null).map((r) => [r.client_id, r.dabei === false ? 0 : r.quota!]))
  return bauePipeline({
    videos: (v.data ?? []) as unknown as PVideo[],
    auftraege: (a.data ?? []) as { video_id: string; status: string }[],
    termine: (e.data ?? []) as unknown as PTermin[],
    plaene, kunden: (c.data ?? []) as PKunde[], tag,
  })
}

/** Skript eines Videos speichern. */
export async function skriptSpeichern(videoId: string, text: string): Promise<void> {
  const { data, error } = await supabase.from('videos').update({ script: text.trim() || null }).eq('id', videoId).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Nicht gespeichert – keine Berechtigung für dieses Video.')
}

/** Video an einen Drehtag haengen (oder loesen). */
export async function drehtagSetzen(videoId: string, eventId: string | null): Promise<void> {
  const { data, error } = await supabase.from('videos').update({ shoot_event_id: eventId }).eq('id', videoId).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Nicht gespeichert – keine Berechtigung für dieses Video.')
}
