// Die vier Raeume des CRM (Fassie, 01.11.2026: "Agentur-System 2.0").
// ---------------------------------------------------------------------------
//   Heute      Alltag: was ist heute dran? (Heute, Kalender, Plan, Videos)
//   Kunden     das eigentliche CRM (Kunden, Pipeline, Monate, Dokumente)
//   Zahlen     nur Ergebnisse, laeuft im Hintergrund (Analyse, Umsatz)
//   Werkstatt  Produktion: Videos aussuchen, im Chat schneiden; Ideen
// Unten in der Leiste stehen genau diese vier. Jeder Raum hat oben seine
// Reiter. Alles, was in keinem Raum liegt, bleibt unter "Mehr".

import { Sun, Users, BarChart3, Clapperboard, type LucideIcon } from 'lucide-react'

export type RaumKey = 'heute' | 'kunden' | 'zahlen' | 'werkstatt'

export interface RaumReiter { to: string; label: string; end?: boolean }

export interface Raum {
  key: RaumKey
  label: string
  icon: LucideIcon
  /** Erster Reiter = Startseite des Raums */
  reiter: RaumReiter[]
  /** Weitere Pfade (Praefixe), die zu diesem Raum gehoeren, ohne eigenen Reiter */
  auch?: string[]
}

export const RAEUME: Raum[] = [
  // 15.11.2026 (CRM auf 10/10): Raeume nach echter Nutzung neu geschnitten.
  // Heute = nur Tag und Termine; alles rund ums Video in EINEN Raum;
  // Geld und Zahlen zusammen; Dokumente/Firma unter "Mehr".
  { key: 'heute', label: 'Heute', icon: Sun,
    reiter: [
      { to: '/', label: 'Heute', end: true },
      { to: '/kalender', label: 'Kalender' },
      { to: '/plan', label: 'Plan' },
      { to: '/upload', label: 'Upload' },
    ], auch: ['/aufgaben', '/posting', '/zeiten'] },
  { key: 'kunden', label: 'Kunden', icon: Users,
    reiter: [
      { to: '/kunden', label: 'Kunden' },
      { to: '/monate', label: 'Monate' },
      { to: '/leads', label: 'Pipeline' },
    ], auch: ['/client/', '/brand', '/termine'] },
  { key: 'werkstatt', label: 'Videos', icon: Clapperboard,
    // 22.12.2026: Schnitt zuerst -- dort passiert ueber 90 % der Arbeit. Die alte
    // Seite "Videos" (/ofen) liegt im Archiv unter "Mehr"; die Stufen zeigt Produktion.
    reiter: [
      { to: '/schnitt', label: 'Schnitt' },
      { to: '/produktion', label: 'Produktion' },
      { to: '/lexikon', label: 'Ideen' },
    ], auch: ['/ofen', '/videos', '/inspirationen', '/medien', '/werkstatt'] },
  { key: 'zahlen', label: 'Zahlen', icon: BarChart3,
    reiter: [
      { to: '/umsatz', label: 'Umsatz' },
      { to: '/rechnungen', label: 'Rechnungen' },
      { to: '/finanzen', label: 'Konto' },
      { to: '/analyse', label: 'Analyse' },
    ], auch: ['/leistung'] },
]

function passt(pfad: string, to: string, end?: boolean): boolean {
  if (end) return pfad === to
  return pfad === to || pfad.startsWith(to.endsWith('/') ? to : to + '/')
}

/** In welchem Raum liegt dieser Pfad? */
export function raumVon(pfad: string): Raum | undefined {
  return RAEUME.find((r) => r.reiter.some((x) => passt(pfad, x.to, x.end)) || (r.auch ?? []).some((a) => passt(pfad, a)))
}
