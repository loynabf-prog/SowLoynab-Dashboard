// Die eine Regel, wo ein Video steht. Eigene Datei ohne Importe, weil auch die
// Edge Function kunden-portal sie benutzt (die App nimmt sie ueber lib/pipeline).

export type Phase = 'idee' | 'skript' | 'gedreht' | 'schnitt' | 'pruefen' | 'bereit' | 'geplant' | 'gepostet'
export type AuftragStand = 'offen' | 'laeuft' | null | undefined

export interface PhaseVideo {
  status: string
  produktion_stufe?: string | null
  prep_shot?: boolean | null
  script?: string | null
}

export const hatSkript = (v: Pick<PhaseVideo, 'script'>): boolean => (v.script ?? '').trim().length >= 20

/** Wo steht das Video? Die eine Regel fuer alle Seiten. */
export function phaseVon(v: PhaseVideo, auftrag?: AuftragStand): Phase {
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
