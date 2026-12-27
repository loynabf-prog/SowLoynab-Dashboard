// Kunden-Portal (0102): in welchem Bereich sieht der Kunde ein Video?
// Reine Rechenlogik ohne Datenbank -- benutzt von der Edge Function kunden-portal
// UND vom CRM (Einplanen), damit beide immer dasselbe sagen.
//
//   ansehen      fertig bei uns, noch nicht eingeplant, Kunde hat noch nicht geantwortet
//   bearbeitung  Kunde wollte etwas geaendert haben, wir sind dran
//   freigegeben  Kunde hat genau diese Fassung freigegeben, Termin fehlt noch
//   eingeplant   steht im Kalender
//   gepostet     ist raus
//   null         geht den Kunden (noch) nichts an

import { phaseVon, type AuftragStand, type PhaseVideo } from './phase.ts'

export type PortalBereich = 'ansehen' | 'bearbeitung' | 'freigegeben' | 'eingeplant' | 'gepostet'

export interface PortalVideo extends PhaseVideo {
  id: string
  vorschau_version?: number | null
  freigegeben_am?: string | null
}
export interface Rueckmeldung { video_id: string; art: string; vorschau_version: number | null; created_at: string }

/** Offener Schnitt-Auftrag? Gescheiterte zaehlen nicht als laufend. */
export function auftragStand(a: { status: string; chat_status: string | null }[]): AuftragStand {
  return a.some((x) => ['offen', 'laeuft', 'uebergeben'].includes(x.status) && x.chat_status !== 'fehler') ? 'laeuft' : null
}

export function portalBereich(v: PortalVideo, rueckmeldungen: Rueckmeldung[], auftrag?: AuftragStand): PortalBereich | null {
  const phase = phaseVon(v, auftrag)
  if (phase === 'gepostet') return 'gepostet'
  if (phase === 'geplant') return 'eingeplant'
  const letzte = rueckmeldungen.filter((r) => r.video_id === v.id)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]
  // Was der Kunde noch nie gesehen hat und bei uns nicht fertig ist, bleibt unsichtbar.
  if (phase !== 'bereit') return letzte ? 'bearbeitung' : null
  if (!letzte) return 'ansehen'
  // Eine Freigabe gilt nur fuer die Fassung, die er gesehen hat.
  if (letzte.art === 'freigabe') return (letzte.vorschau_version ?? 0) === (v.vorschau_version ?? 0) ? 'freigegeben' : 'ansehen'
  // Wunsch offen, bis WIR das Video danach wieder freigegeben haben.
  return v.freigegeben_am && Date.parse(v.freigegeben_am) > Date.parse(letzte.created_at) ? 'ansehen' : 'bearbeitung'
}
