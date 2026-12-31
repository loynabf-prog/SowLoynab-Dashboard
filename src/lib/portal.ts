// Kunden-Portal (0102). Oben die Kunden-Seite (ohne Login, alles ueber die Edge
// Function kunden-portal), unten die Team-Seite (Link anlegen, Stand der Freigaben).

import { supabase } from './supabase'
import { funktionsFehler } from './funktion'
import { auftragStand, portalBereich, type PortalBereich, type PortalVideo, type Rueckmeldung } from './portalStand'

export interface KundenVideo {
  id: string
  titel: string
  bereich: PortalBereich
  version: number | null
  dauer: number | null
  datum: string | null
  uhrzeit: string | null
  /** Bis dahin (ISO) kann er freigeben oder aendern lassen; null = kein Termin oder schon beantwortet */
  frist?: string | null
  abspielbar: boolean
  /** Text des Posts, solange er noch antworten kann; er gibt ihn mit dem Video frei */
  caption?: string | null
  /** Kunde kann noch freigeben oder aendern lassen */
  aenderbar: boolean
  /** Wo es rausgeht; link nur, wenn es schon gepostet ist */
  plattformen: { name: 'tiktok' | 'instagram'; link: string | null }[]
}
export interface PortalAnsicht {
  kunde: string
  logo: string | null
  ansprechpartner: string
  hochladen: boolean
  uploads: { id: string; datei: string; groesse: number; created_at: string }[]
  videos: KundenVideo[]
}

export interface PortalZugang {
  laden(): Promise<PortalAnsicht>
  bilder(ids: string[]): Promise<Record<string, string>>
  video(id: string): Promise<string>
  freigeben(v: KundenVideo): Promise<void>
  aendern(v: KundenVideo, text: string, ton: { blob: Blob; endung: string } | null): Promise<void>
  hochladen(datei: File, fortschritt: (anteil: number) => void, stopp: AbortSignal): Promise<void>
  uploadsMelden(): Promise<void>
}

// ---------- Kunde

async function rufe<T>(token: string, aktion: string, mehr: Record<string, unknown> = {}, datei?: Blob): Promise<T> {
  const daten = { token, aktion, ...mehr }
  let body: FormData | Record<string, unknown> = daten
  if (datei) {
    body = new FormData()
    body.set('daten', JSON.stringify(daten))
    body.set('datei', datei, 'datei')
  }
  const { data, error } = await supabase.functions.invoke('kunden-portal', { body })
  if (error) {
    const status = ((error as { context?: Response }).context as Response | undefined)?.status
    throw Object.assign(new Error(status ? await funktionsFehler(error) : 'Keine Verbindung. Prüf kurz dein Internet und versuch es nochmal.'), { status })
  }
  return data as T
}

const warte = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Bei Netzproblemen mehrfach versuchen; klare Absagen (4xx) sofort weitergeben. */
async function hartnaeckig<T>(tu: () => Promise<T>, stopp: AbortSignal, versuche = 6): Promise<T> {
  for (let i = 1; ; i++) {
    if (stopp.aborted) throw new Error('Abgebrochen')
    try { return await tu() } catch (e) {
      const status = (e as { status?: number }).status
      if (stopp.aborted || i >= versuche || (status && status >= 400 && status < 500)) throw e
      await warte(Math.min(1000 * 2 ** i, 15_000))
    }
  }
}

/** Direkt zu Dropbox, mit Fortschritt (fetch kann das beim Senden nicht). */
function sende(url: string, datei: File, fortschritt: (anteil: number) => void, stopp: AbortSignal): Promise<void> {
  return new Promise((ok, nein) => {
    const x = new XMLHttpRequest()
    const ab = () => x.abort()
    x.open('POST', url)
    x.setRequestHeader('Content-Type', 'application/octet-stream')
    x.upload.onprogress = (e) => { if (e.lengthComputable) fortschritt(e.loaded / e.total) }
    x.onload = () => (x.status >= 200 && x.status < 300 ? ok() : nein(new Error('Hochladen unterbrochen')))
    x.onerror = () => nein(new Error('Verbindung unterbrochen'))
    x.onabort = () => nein(new Error('Abgebrochen'))
    x.onloadend = () => stopp.removeEventListener('abort', ab)
    stopp.addEventListener('abort', ab)
    x.send(datei)
  })
}

export const portalZugang = (token: string): PortalZugang => ({
  laden: () => rufe(token, 'laden'),
  bilder: (ids) => rufe<{ bilder: Record<string, string> }>(token, 'bilder', { ids }).then((r) => r.bilder),
  video: (id) => rufe<{ url: string }>(token, 'video', { id }).then((r) => r.url),
  freigeben: (v) => rufe(token, 'freigeben', { id: v.id, version: v.version ?? 0, caption: v.caption ?? '' }),
  aendern: (v, text, ton) => rufe(token, 'aendern', { id: v.id, version: v.version ?? 0, text, endung: ton?.endung }, ton?.blob),
  async hochladen(datei, fortschritt, stopp) {
    type Start = { id: string; url: string | null; stueck: number | null }
    const start = () => rufe<Start>(token, 'upload_start', { name: datei.name, groesse: datei.size })
    const fertig = (id: string) => hartnaeckig(() => rufe(token, 'upload_fertig', { id }), stopp)
    let s = await hartnaeckig(start, stopp)
    if (s.url) {
      for (let i = 1; ; i++) {
        try { await sende(s.url!, datei, fortschritt, stopp); await fertig(s.id); return } catch (e) {
          if (stopp.aborted || i >= 4) throw e
          await warte(3000 * i)
          s = await hartnaeckig(start, stopp) // ein Direkt-Link gilt nur einmal
        }
      }
    }
    let ab = 0
    while (ab < datei.size) {
      const von = ab
      const r = await hartnaeckig(() => rufe<{ ab: number }>(token, 'upload_stueck', { id: s.id, ab: von }, datei.slice(von, von + s.stueck!)), stopp, 10)
      ab = r.ab
      fortschritt(ab / datei.size)
    }
    await fertig(s.id)
  },
  uploadsMelden: () => rufe(token, 'upload_melden'),
})

// ---------- Team (eingeloggt)

export interface Portal {
  id: string
  client_id: string
  token: string
  ansprechpartner: string
  member_id: string | null
  upload_ordner: string | null
  zuletzt_geoeffnet: string | null
  frist_stunden: number
}
const FELDER = 'id, client_id, token, ansprechpartner, member_id, upload_ordner, zuletzt_geoeffnet, frist_stunden'

export const portalLink = (token: string) => `${window.location.origin}${import.meta.env.BASE_URL}portal/${token}`

export function portalNachricht(p: Pick<Portal, 'ansprechpartner' | 'token' | 'upload_ordner'>): string {
  const hallo = p.ansprechpartner !== 'Kunde' ? `Hallo ${p.ansprechpartner}` : 'Hallo'
  return `${hallo}, hier ist dein eigener Bereich bei uns. Da liegen deine fertigen Videos. Schau sie dir an und gib sie frei, dann planen wir sie fest ein. Soll etwas anders sein, sprich es uns dort einfach ein. Wie lange du Zeit hast, steht beim Video.${p.upload_ordner ? ' Neue Videos kannst du da auch hochladen.' : ''} Leg ihn dir am besten auf den Home-Bildschirm. Der Link ist nur für dich.\n${portalLink(p.token)}`
}

function pruefe<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}
export async function ladePortal(clientId: string): Promise<Portal | null> {
  return pruefe(await supabase.from('kunden_portale').select(FELDER).eq('client_id', clientId).eq('aktiv', true).maybeSingle()) as Portal | null
}
export async function legePortalAn(p: Pick<Portal, 'client_id' | 'ansprechpartner' | 'member_id' | 'upload_ordner'>): Promise<Portal> {
  return pruefe(await supabase.from('kunden_portale').insert(p).select(FELDER).single()) as Portal
}
export async function aenderePortal(id: string, p: Partial<Pick<Portal, 'ansprechpartner' | 'member_id' | 'upload_ordner' | 'frist_stunden'>> & { aktiv?: boolean }): Promise<void> {
  pruefe(await supabase.from('kunden_portale').update(p).eq('id', id))
}

export interface PortalStand { ansehen: string[]; freigegeben: string[]; bearbeitung: string[] }

/** Was sagt der Kunde? Nur zur Anzeige: eingeplant und gepostet wird auch ohne seine Antwort. null = kein Portal. */
export async function portalStand(clientId: string): Promise<PortalStand | null> {
  const p = await ladePortal(clientId)
  if (!p) return null
  const [v, r, a] = await Promise.all([
    supabase.from('videos').select('id, status, produktion_stufe, vorschau_version, vorschau_am, freigegeben_am, scheduled_date, scheduled_time, portal_termin_am').eq('client_id', clientId).is('deleted_at', null).neq('status', 'posted').limit(500),
    supabase.from('portal_rueckmeldungen').select('video_id, art, vorschau_version, created_at').eq('client_id', clientId).order('created_at', { ascending: false }).limit(1000),
    supabase.from('video_aenderungen').select('video_id, status, chat_status').eq('client_id', clientId).is('deleted_at', null).in('status', ['offen', 'laeuft', 'uebergeben']),
  ])
  const rueck = pruefe(r) as Rueckmeldung[]
  const auftraege = pruefe(a) as { video_id: string; status: string; chat_status: string | null }[]
  const out: PortalStand = { ansehen: [], freigegeben: [], bearbeitung: [] }
  for (const x of pruefe(v) as PortalVideo[]) {
    const b = portalBereich({ ...x, frist_stunden: p.frist_stunden }, rueck, auftragStand(auftraege.filter((y) => y.video_id === x.id)))
    if (b === 'ansehen' || b === 'freigegeben' || b === 'bearbeitung') out[b].push(x.id)
  }
  return out
}
