// Was man ueber einen Kunden wissen muss, bevor man ihm schreibt: Vertrag,
// naechster Monat, naechster Dreh. Steht oben in der Kundenakte.
import { datumPlus } from './datum'
import { artVon } from './kundenart'
import { kurzDatum, monatName, tageZwischen } from './pilot'

export interface StandEingang {
  heute: string
  client_type: string | null
  pausiert: boolean
  contract_end: string | null
  /** Monate mit eigenem Eintrag: "2026-12" -> Videos */
  mengen: Map<string, number>
  /** Kommende Drehtage, "YYYY-MM-DD" */
  drehtage: string[]
}
export interface StandZeile { key: 'vertrag' | 'monat' | 'dreh'; name: string; text: string; warnt: boolean; monat?: string }

/** Ab diesem Tag sollte der naechste Monat stehen. */
export const PLAN_AB = 15

export function kundeStand(e: StandEingang): StandZeile[] {
  const art = artVon(e.client_type)
  if (art === 'passiv' || e.pausiert) return []
  const aus: StandZeile[] = []
  if (art === 'zahlend') {
    const t = e.contract_end ? tageZwischen(e.heute, e.contract_end) : null
    aus.push({ key: 'vertrag', name: 'Vertrag', warnt: t != null && t <= 30,
      text: t == null ? 'Kein Ende eingetragen' : t < 0 ? `Seit ${kurzDatum(e.contract_end!)} ausgelaufen` : t === 0 ? 'Endet heute' : t <= 30 ? `Endet am ${kurzDatum(e.contract_end!)}, in ${t} ${t === 1 ? 'Tag' : 'Tagen'}` : `Läuft bis ${kurzDatum(e.contract_end!)}${e.contract_end!.slice(0, 4)}` })
  }
  const dieser = e.heute.slice(0, 7)
  const naechster = datumPlus(`${dieser}-28`, 7).slice(0, 7)
  // Fehlt schon der laufende Monat, ist der wichtiger als der naechste
  const fehlt = !e.mengen.has(dieser) ? dieser : !e.mengen.has(naechster) && Number(e.heute.slice(8, 10)) >= PLAN_AB ? naechster : null
  const zeig = fehlt ?? (e.mengen.has(naechster) ? naechster : dieser)
  const m = e.mengen.get(zeig)
  aus.push({ key: 'monat', name: monatName(zeig), warnt: !!fehlt && art === 'zahlend', monat: zeig,
    text: fehlt ? 'Noch kein Plan' : m === 0 ? 'Nicht dabei' : `${m} ${m === 1 ? 'Video' : 'Videos'} geplant` })
  const dreh = e.drehtage.filter((d) => d >= e.heute).sort()[0]
  if (dreh || art === 'zahlend') aus.push({ key: 'dreh', name: 'Nächster Dreh', text: dreh ? (dreh === e.heute ? 'Heute' : kurzDatum(dreh)) : 'Keiner angesetzt', warnt: false })
  return aus
}
