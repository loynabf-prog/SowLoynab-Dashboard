// Kunden-Portal (0102): in welchem Bereich sieht der Kunde ein Video?
// Reine Rechenlogik ohne Datenbank -- benutzt von der Edge Function kunden-portal
// UND vom CRM (Einplanen), damit beide immer dasselbe sagen.
//
// Fassie, 27.12.2026: Es wird NICHT auf die Freigabe gewartet. Eingeplantes geht raus,
// wenn der Kunde nichts sagt. Bis zur Frist (je Kunde 24 bis 72 Stunden vorher) kann er freigeben oder
// etwas aendern lassen, danach kommt der Post in Metricool (Cloud-Aufgabe).
// Freigeben ist endgueltig (0106): das Video verschwindet aus "Freigeben" und ist nicht mehr abspielbar.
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
  /** Seit wann der Termin steht (setzt die Datenbank, 0106) */
  portal_termin_am?: string | null
  /** Einstellung des Kunden, kunden_portale.frist_stunden */
  frist_stunden?: number
}
export interface Rueckmeldung { video_id: string; art: string; vorschau_version: number | null; created_at: string }

/** Offener Schnitt-Auftrag? Gescheiterte zaehlen nicht als laufend. */
export function auftragStand(a: { status: string; chat_status: string | null }[]): AuftragStand {
  return a.some((x) => ['offen', 'laeuft', 'uebergeben'].includes(x.status) && x.chat_status !== 'fehler') ? 'laeuft' : null
}

/** Frist, wenn beim Kunden nichts anderes eingestellt ist. */
export const SPERRE_STUNDEN = 24
const STUNDE = 3600_000

/** Zeitpunkt des Posts. Zeiten sind deutsche Ortszeit; ohne Uhrzeit gilt 8 Uhr. */
export function postMs(datum: string, uhrzeit?: string | null): number {
  const roh = Date.parse(`${datum}T${(uhrzeit ?? '08:00').slice(0, 5)}:00Z`)
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'longOffset' }).formatToParts(new Date(roh)).find((x) => x.type === 'timeZoneName')?.value ?? ''
  return roh - Number(/GMT([+-]\d+)/.exec(name)?.[1] ?? 1) * STUNDE
}
/** Bis dahin kann der Kunde freigeben oder aendern lassen. Gleiche Rechnung wie portal_frist (0106):
 *  normal frist_stunden vor dem Post; kommt das Video spaeter bei ihm an, 24 Stunden ab dann, hoechstens bis 6 Stunden vorher. */
export function fristMs(v: Pick<PortalVideo, 'scheduled_date' | 'scheduled_time' | 'freigegeben_am' | 'portal_termin_am' | 'frist_stunden'>): number {
  const post = postMs(v.scheduled_date!, v.scheduled_time)
  const da = Math.max(...[v.freigegeben_am, v.portal_termin_am].map((x) => (x ? Date.parse(x) : -Infinity)))
  return Math.max(post - (v.frist_stunden ?? SPERRE_STUNDEN) * STUNDE, Math.min(da + 24 * STUNDE, post - 6 * STUNDE))
}

/** "Noch 13 Stunden zum Freigeben". Nie "zum Aendern": er soll freigeben. */
export function restText(frist: string, jetzt = Date.now()): string | null {
  const min = Math.floor((Date.parse(frist) - jetzt) / 60_000)
  if (min <= 0) return null
  const [n, eins, viele] = min < 60 ? [min, 'Minute', 'Minuten'] : min < 48 * 60 ? [Math.floor(min / 60), 'Stunde', 'Stunden'] : [Math.floor(min / 1440), 'Tag', 'Tage']
  return `Noch ${n} ${n === 1 ? eins : viele} zum Freigeben`
}

/** Laeuft das automatische Einplanen noch normal? Erst 3 Stunden vor dem Post ist "fehlt in Metricool" ein Problem; ab da plant nur noch ein Mensch ein (0106). */
export const automatikHatZeit = (datum: string, uhrzeit: string | null | undefined, jetzt = Date.now()): boolean =>
  postMs(datum, uhrzeit) - 3 * STUNDE > jetzt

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
  return v.status === 'planned' && !!v.scheduled_date && fristMs(v) <= jetzt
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
  // Eine Freigabe gilt nur fuer die Fassung, die er gesehen hat (auch wenn eine neue Datei dieselbe Nummer traegt). Wie portal_frei (0106).
  // 'direkt' = wir haben nach seinem Wunsch entschieden, dass er nicht nochmal schauen muss.
  if ((letzte?.art === 'freigabe' || letzte?.art === 'direkt') && (letzte.vorschau_version ?? 0) === v.vorschau_version
    && (!v.vorschau_am || Date.parse(letzte.created_at) > Date.parse(v.vorschau_am))) return geplant ? 'eingeplant' : 'freigegeben'
  return 'ansehen'
}

/** Darf der Kunde jetzt noch antworten? Nach seiner Freigabe nicht mehr. */
export const aenderbar = (v: PortalVideo, bereich: PortalBereich, jetzt = Date.now()): boolean =>
  !!v.vorschau_version && !ungeprueft(v) && bereich === 'ansehen' && !zuSpaet(v, jetzt)
