// Drehtage vorschlagen: wer braucht einen, und wann haben beide Zeit?
// ---------------------------------------------------------------------------
// Bedarf kommt aus dem Piloten (kundenLage.fehlt = was in 30 Tagen fehlt).
// Ein Tag ist frei, wenn weder Fassie noch Lion noch die Agentur in der
// Drehzeit (mit halber Stunde Luft davor und danach) etwas im Kalender hat.
// Sonntage und Feiertage fallen raus. Reine Rechenlogik.

import { datumPlus } from './datum'
import type { KundenLage } from './pilot'

export interface DTermin { starts_on: string; ends_on: string | null; starts_at: string | null; ends_at: string | null; member_ids: string[] | null; client_id?: string | null; kind?: string | null; kategorie?: string | null }
export interface Zeitfenster { datum: string; von: string; bis: string }
export interface DrehVorschlag { clientId: string; name: string; logo: string | null; videos: number; fehlt: number; tage: Zeitfenster[]; /** Vertrag abgelaufen: erst fragen, nicht vorausgewaehlt */ frage: string | null }

export const DREH_DAUER = 180
/** Vorlauf, damit die Skripte noch entstehen koennen. */
export const VORLAUF = 4
/** Ab so vielen fehlenden Videos lohnt ein eigener Drehtag. */
export const AB_VIDEOS = 3
export const MAX_VIDEOS = 14
const LUFT = 30
/** Nachmittag zuerst: so liefen die bisherigen Drehs. */
const STARTS = ['14:00', '11:00', '10:00', '15:00']

const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const uhr = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

function ostern(j: number): string {
  const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const x = h + l - 7 * m + 114
  return `${j}-${String(Math.floor(x / 31)).padStart(2, '0')}-${String((x % 31) + 1).padStart(2, '0')}`
}
/** Feiertage in NRW, dazu Heiligabend und Silvester. */
export function feiertag(iso: string): boolean {
  if (['01-01', '05-01', '10-03', '11-01', '12-24', '12-25', '12-26', '12-31'].includes(iso.slice(5))) return true
  const o = ostern(Number(iso.slice(0, 4)))
  return [-2, 1, 39, 50, 60].some((n) => datumPlus(o, n) === iso)
}
const sonntag = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() === 0

/** Alle freien Drehfenster ab einem Tag, hoechstens eins je Tag. */
export function freieFenster(termine: DTermin[], ab: string, tage: number): Zeitfenster[] {
  const aus: Zeitfenster[] = []
  for (let i = 0; i < tage; i++) {
    const d = datumPlus(ab, i)
    if (sonntag(d) || feiertag(d)) continue
    const am = termine.filter((t) => t.starts_on <= d && (t.ends_on ?? t.starts_on) >= d)
    // Ganztaegig oder schon ein Dreh an dem Tag: nicht noch einen drauf
    if (am.some((t) => !t.starts_at || t.kind === 'dreh' || t.kategorie === 'dreh')) continue
    const von = STARTS.find((s) => {
      const a = min(s) - LUFT, z = min(s) + DREH_DAUER + LUFT
      return am.every((t) => { const ta = min(t.starts_at!), te = t.ends_at ? Math.max(min(t.ends_at), ta + 1) : ta + 60; return te <= a || ta >= z })
    })
    if (von) aus.push({ datum: d, von, bis: uhr(min(von) + DREH_DAUER) })
  }
  return aus
}

export function drehVorschlaege(lagen: KundenLage[], termine: DTermin[], tag: string): DrehVorschlag[] {
  const hatDreh = new Set(termine.filter((t) => (t.kind === 'dreh' || t.kategorie === 'dreh') && t.starts_on >= tag && t.client_id).map((t) => t.client_id))
  const wer = lagen
    .filter((l) => !l.pausiert && l.kunde.client_type !== 'eigen' && l.fehlt >= AB_VIDEOS && !l.kunde.naechster_drehtag && !hatDreh.has(l.kunde.client_id))
    // Wer am duennsten versorgt ist, bekommt den fruehesten Tag
    .sort((a, b) => a.vorrat / Math.max(1, a.bedarf) - b.vorrat / Math.max(1, b.bedarf) || b.fehlt - a.fehlt)
  const frei = freieFenster(termine, datumPlus(tag, VORLAUF), 35)
  const vergeben = new Set<string>()
  return wer.map((l) => {
    const eigene = frei.filter((f) => !vergeben.has(f.datum))
    // Drei Vorschlaege, nicht drei Tage hintereinander
    const tage: Zeitfenster[] = []
    for (const f of eigene) { if (tage.length === 3) break; if (!tage.length || f.datum >= datumPlus(tage[tage.length - 1].datum, 2)) tage.push(f) }
    if (tage[0]) vergeben.add(tage[0].datum)
    const ende = l.kunde.contract_end
    return {
      clientId: l.kunde.client_id, name: l.kunde.name, logo: l.kunde.logo_url, fehlt: l.fehlt, videos: Math.min(MAX_VIDEOS, l.fehlt), tage,
      frage: ende && ende < (tage[0]?.datum ?? tag) ? `Vertrag lief bis ${Number(ende.slice(8, 10))}.${Number(ende.slice(5, 7))}. Geht es weiter?` : null,
    }
  })
}

/** Nachricht an den Kunden -- wird nur kopiert, nie verschickt. */
export function drehFrage(f: Zeitfenster): string {
  const tag = new Date(`${f.datum}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
  const zeit = (t: string) => t.replace(':00', '').replace(/^0/, '')
  return `Hey, wir planen gerade den nächsten Dreh. Passt euch ${tag} von ${zeit(f.von)} bis ${zeit(f.bis)} Uhr? Die Ideen schicken wir euch vorher.`
}
