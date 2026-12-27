// Posting-Kalender: geht an diesem Tag alles wirklich raus?
// ---------------------------------------------------------------------------
// Ein Tag ist gruen, wenn jeder Post gepostet ist oder von selbst rausgeht.
// "Von selbst" heisst: liegt als GEPLANT in Metricool. Ein Entwurf oder ein
// gescheiterter Upload zaehlt nicht -- der sah bisher faelschlich gruen aus.
// Kunden ohne Metricool: dort gilt das Haekchen "eingeplant" im CRM.
// Reine Rechenlogik, ohne Datenbank.

import { gleicheCaption } from './nurDu'
import { automatikHatZeit, postHindernis } from './portalStand'

export interface KVideo { id: string; title: string | null; client_id: string; status: string; scheduled_date: string | null; scheduled_time?: string | null; prep_scheduled?: boolean | null; caption?: string | null; dropbox_pfad?: string | null }
export interface KUpload { metricool_id: string; client_id: string; video_id: string | null; datum: string; uhrzeit: string | null; status: string; titel: string | null }
export interface KKunde { id: string; name: string; client_type: string | null; brand_color: string | null; metricool_brand_id: string | null; logo_url?: string | null; /** Hat ein Kunden-Portal: kommt nach der Freigabe oder nach Ablauf der Frist von selbst in Metricool */ portal?: boolean }

export type Zustand = 'gepostet' | 'eingeplant' | 'offen'
export interface Eintrag {
  key: string
  kunde: KKunde
  titel: string
  uhrzeit: string | null
  zustand: Zustand
  /** Was genau los ist -- steht unter dem Titel */
  grund: string
  /** null = steht nur in Metricool, nicht im CRM */
  videoId: string | null
}
export type TagFarbe = 'gruen' | 'gelb' | 'rot' | 'leer'

const RANG = ['entwurf', 'geplant', 'veroeffentlicht', 'fehler']

export function postTage(videos: KVideo[], uploads: KUpload[], kunden: Map<string, KKunde>, jetzt = Date.now()): Map<string, Eintrag[]> {
  const aus = new Map<string, Eintrag[]>()
  const dazu = (tag: string, e: Eintrag) => aus.set(tag, [...(aus.get(tag) ?? []), e])
  const uVon = new Map<string, KUpload>()
  for (const u of uploads) {
    if (!u.video_id) continue
    const alt = uVon.get(u.video_id)
    if (!alt || RANG.indexOf(u.status) > RANG.indexOf(alt.status)) uVon.set(u.video_id, u)
  }
  const bekannt = new Set(videos.map((v) => v.id))
  for (const v of videos) {
    const kunde = kunden.get(v.client_id)
    if (!kunde || !v.scheduled_date) continue
    const u = uVon.get(v.id)
    let zustand: Zustand = 'offen', grund = 'Noch nicht eingeplant'
    if (v.status === 'posted') { zustand = 'gepostet'; grund = 'Gepostet' }
    else if (u?.status === 'fehler') grund = 'Metricool meldet einen Fehler'
    else if (u?.status === 'veroeffentlicht') {
      // Die Verknuepfung entsteht oft nur ueber den Tag -- erst die Caption beweist es
      if (gleicheCaption(u.titel, v.caption)) { zustand = 'gepostet'; grund = 'Gepostet, wird gleich eingetragen' }
      else grund = 'An dem Tag ging ein Post raus. War es dieser?'
    } else if (u?.status === 'geplant') { zustand = 'eingeplant'; grund = 'Geht über Metricool raus' }
    else if (u?.status === 'entwurf') grund = 'Liegt in Metricool nur als Entwurf'
    else if (kunde.portal && kunde.metricool_brand_id && v.status === 'planned' && automatikHatZeit(v.scheduled_date, v.scheduled_time, jetzt)) {
      const fehlt = postHindernis(v)
      if (fehlt) grund = fehlt
      else { zustand = 'eingeplant'; grund = 'Kommt nach der Freigabe von selbst in Metricool' }
    } else if (kunde.metricool_brand_id) grund = v.status === 'planned' ? 'Fehlt in Metricool' : 'Noch nicht fertig'
    else if (v.prep_scheduled || v.status === 'planned') { zustand = 'eingeplant'; grund = 'Eingeplant, ohne Metricool' }
    dazu(v.scheduled_date, { key: v.id, kunde, titel: v.title || 'Video', uhrzeit: u?.uhrzeit ?? v.scheduled_time ?? null, zustand, grund, videoId: v.id })
  }
  for (const u of uploads) {
    // Verknuepft, aber das Video liegt gerade nicht vor (anderer Zeitraum): trotzdem zeigen
    if (u.video_id && bekannt.has(u.video_id)) continue
    const kunde = kunden.get(u.client_id)
    if (!kunde || !['geplant', 'veroeffentlicht', 'fehler'].includes(u.status)) continue
    dazu(u.datum, {
      key: u.metricool_id, kunde, titel: u.titel || 'Post', uhrzeit: u.uhrzeit, videoId: null,
      zustand: u.status === 'veroeffentlicht' ? 'gepostet' : u.status === 'geplant' ? 'eingeplant' : 'offen',
      grund: u.status === 'fehler' ? 'Metricool meldet einen Fehler' : 'Steht nur in Metricool',
    })
  }
  for (const l of aus.values()) l.sort((a, b) => (a.uhrzeit ?? '99').localeCompare(b.uhrzeit ?? '99') || a.kunde.name.localeCompare(b.kunde.name))
  return aus
}

/** Farbe eines Tages. Kunden ohne Vertrag machen einen Tag hoechstens gelb. */
export function tagFarbe(l: Eintrag[] | undefined): TagFarbe {
  if (!l?.length) return 'leer'
  const offen = l.filter((e) => e.zustand === 'offen')
  if (!offen.length) return 'gruen'
  return offen.some((e) => e.kunde.client_type === 'zahlend') ? 'rot' : 'gelb'
}

/** Kommende Posts, die nicht von selbst rausgehen. */
export function ungesichert(tage: Map<string, Eintrag[]>, von: string, bis: string): Eintrag[] {
  return [...tage].filter(([t]) => t >= von && t <= bis).sort(([a], [b]) => a.localeCompare(b)).flatMap(([, l]) => l.filter((e) => e.zustand === 'offen'))
}

/** Mo-So-Raster eines Monats. */
export function monatsRaster(key: string): string[] {
  const [j, m] = key.split('-').map(Number)
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  const d = new Date(Date.UTC(j, m - 1, 1, 12))
  d.setUTCDate(1 - ((d.getUTCDay() + 6) % 7))
  const aus: string[] = []
  do { for (let i = 0; i < 7; i++) { aus.push(iso(d)); d.setUTCDate(d.getUTCDate() + 1) } } while (iso(d).slice(0, 7) === key)
  return aus
}
