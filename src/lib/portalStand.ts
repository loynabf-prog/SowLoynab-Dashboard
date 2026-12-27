// Kunden-Portal (0102): in welchem Bereich sieht der Kunde ein Video?
// Reine Rechenlogik ohne Datenbank -- benutzt von der Edge Function kunden-portal
// UND vom CRM (Einplanen), damit beide immer dasselbe sagen.
//
// Fassie, 27.12.2026: Es wird NICHT auf die Freigabe gewartet. Eingeplantes geht raus,
// wenn der Kunde nichts sagt. Bis 24 Stunden vorher kann er noch etwas aendern lassen,
// erst danach kommt der Post in Metricool (0104, Cloud-Aufgabe) und ist fest.
//
//   ansehen      fertig oder eingeplant, noch nicht gepostet, Kunde hat noch nichts dazu gesagt
//   bearbeitung  Kunde wollte etwas geaendert haben, wir sind dran
//   freigegeben  Kunde fand genau diese Fassung gut, Termin fehlt noch
//   eingeplant   im Kalender und vom Kunden abgenickt (oder Frist vorbei, zu spaet fuer Aenderungen)
//   gepostet     ist raus
//   null         geht den Kunden (noch) nichts an

import { phaseVon, type AuftragStand, type PhaseVideo } from './phase.ts'

export type PortalBereich = 'ansehen' | 'bearbeitung' | 'freigegeben' | 'eingeplant' | 'gepostet'

export interface PortalVideo extends PhaseVideo {
  id: string
  vorschau_version?: number | null
  freigegeben_am?: string | null
  scheduled_date?: string | null
  scheduled_time?: string | null
  vorschau_am?: string | null
  /** Liegt schon in Metricool oder wird gerade dort eingeplant: dann ist nichts mehr zu aendern. */
  in_metricool?: boolean
}
export interface Rueckmeldung { video_id: string; art: string; vorschau_version: number | null; created_at: string }

/** Offener Schnitt-Auftrag? Gescheiterte zaehlen nicht als laufend. */
export function auftragStand(a: { status: string; chat_status: string | null }[]): AuftragStand {
  return a.some((x) => ['offen', 'laeuft', 'uebergeben'].includes(x.status) && x.chat_status !== 'fehler') ? 'laeuft' : null
}

/** So lange vor dem Posten ist Schluss mit Aenderungen; dann geht der Post in Metricool. Gleicher Wert in 0104. */
export const SPERRE_STUNDEN = 24
const STUNDE = 3600_000

/** Zeitpunkt des Posts. Zeiten sind deutsche Ortszeit; ohne Uhrzeit gilt 8 Uhr. */
export function postMs(datum: string, uhrzeit?: string | null): number {
  const roh = Date.parse(`${datum}T${(uhrzeit ?? '08:00').slice(0, 5)}:00Z`)
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'longOffset' }).formatToParts(new Date(roh)).find((x) => x.type === 'timeZoneName')?.value ?? ''
  return roh - Number(/GMT([+-]\d+)/.exec(name)?.[1] ?? 1) * STUNDE
}
/** Bis dahin kann der Kunde noch etwas aendern lassen. */
export const fristMs = (datum: string, uhrzeit?: string | null): number => postMs(datum, uhrzeit) - SPERRE_STUNDEN * STUNDE

/** Laeuft das automatische Einplanen noch normal? Erst 12 Stunden vor dem Post ist "fehlt in Metricool" ein Problem. */
export const automatikHatZeit = (datum: string, uhrzeit: string | null | undefined, jetzt = Date.now()): boolean =>
  postMs(datum, uhrzeit) - 12 * STUNDE > jetzt

/** Was fehlt, damit das Video von selbst in Metricool kann? Gleiche Regeln wie portal_einplanen_faellig (0104). */
export function postHindernis(v: { caption?: string | null; scheduled_time?: string | null; dropbox_pfad?: string | null }): string | null {
  if (!v.scheduled_time) return 'Uhrzeit fehlt'
  if (!v.caption?.trim()) return 'Caption fehlt'
  if (!/^\/Sow & Loynab Media\/3 Zum Posten\/[^/]+\.mp4$/i.test(v.dropbox_pfad ?? '')) return 'Fertige Datei fehlt'
  return null
}

/** Frist vorbei oder schon in Metricool: nichts mehr zu aendern. */
export function zuSpaet(v: PortalVideo, jetzt = Date.now()): boolean {
  if (v.in_metricool) return true
  return v.status === 'planned' && !!v.scheduled_date && fristMs(v.scheduled_date, v.scheduled_time) <= jetzt
}

/** Diese Fassung haben WIR noch nicht freigegeben (auch: neue Vorschau nach unserer Freigabe). */
export const ungeprueft = (v: Pick<PortalVideo, 'produktion_stufe' | 'vorschau_am' | 'freigegeben_am'>): boolean => v.produktion_stufe === 'pruefung' || v.produktion_stufe === 'feinschliff'
  || (!!v.vorschau_am && !!v.freigegeben_am && Date.parse(v.vorschau_am) > Date.parse(v.freigegeben_am))
const juengste = (v: PortalVideo, r: Rueckmeldung[]) => r.filter((x) => x.video_id === v.id)
  .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]

/** Wunsch offen, bis WIR das Video danach wieder freigegeben haben. */
export function wunschOffen(v: PortalVideo, rueckmeldungen: Rueckmeldung[]): boolean {
  const letzte = juengste(v, rueckmeldungen)
  return letzte?.art === 'aenderung' && !(v.freigegeben_am && Date.parse(v.freigegeben_am) > Date.parse(letzte.created_at))
}

export function portalBereich(v: PortalVideo, rueckmeldungen: Rueckmeldung[], auftrag?: AuftragStand, jetzt = Date.now()): PortalBereich | null {
  const phase = phaseVon(v, auftrag)
  if (phase === 'gepostet') return 'gepostet'
  if (wunschOffen(v, rueckmeldungen)) return 'bearbeitung'
  const letzte = juengste(v, rueckmeldungen)
  // Was der Kunde noch nie gesehen hat und bei uns nicht fertig ist, bleibt unsichtbar.
  if (phase !== 'bereit' && phase !== 'geplant') return letzte ? 'bearbeitung' : null
  const geplant = phase === 'geplant' || !!v.in_metricool
  // Ohne Vorschau gibt es nichts anzusehen, nur den Termin
  if (!v.vorschau_version) return geplant ? 'eingeplant' : null
  if (!geplant && ungeprueft(v)) return letzte ? 'bearbeitung' : null
  if (geplant && (ungeprueft(v) || zuSpaet(v, jetzt))) return 'eingeplant'
  // Eine Freigabe gilt nur fuer die Fassung, die er gesehen hat.
  if (letzte?.art === 'freigabe' && (letzte.vorschau_version ?? 0) === v.vorschau_version) return geplant ? 'eingeplant' : 'freigegeben'
  return 'ansehen'
}

/** Darf der Kunde jetzt noch etwas aendern lassen? */
export const aenderbar = (v: PortalVideo, bereich: PortalBereich, jetzt = Date.now()): boolean =>
  !!v.vorschau_version && !ungeprueft(v) && ['ansehen', 'freigegeben', 'eingeplant'].includes(bereich) && !zuSpaet(v, jetzt)
