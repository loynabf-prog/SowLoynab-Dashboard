// Schnitt-Raum: Helfer fuer Liste und Korrektur-Player (0081).
// Fassie 17.11.2026: Kunden -> Videos, nach Deadline; im Player pausieren,
// Text schreiben, Claude weiss die genaue Sekunde.

import { dropbox, type Eintrag } from './medien'

export interface Kommentar {
  id: string
  video_id: string
  datei: string | null
  sekunde: number
  bis_sekunde: number | null
  x: number | null
  y: number | null
  text: string
  erledigt: boolean
  aenderung_id: string | null
  member_id: string | null
  created_at: string
  allgemein?: boolean
  standbild?: string | null
  audio_pfad?: string | null
  transkript_status?: 'wartet' | 'laeuft' | 'fertig' | 'fehler' | null
  vorschau_version?: number | null
}

/** Stand eines Videos im Schnitt (Anzeige unter /schnitt). Quelle: produktion_stufe + Mac-Dienst (0092). */
export interface SchnittStand {
  produktion_stufe: string | null
  status: string
  schnitt_in_arbeit?: boolean | null
  vorschau_version?: number | null
  vorschau_pfad?: string | null
  dropbox_pfad?: string | null
}
export type SchnittLage = 'korrektur' | 'in_arbeit' | 'vorschau' | 'fertig' | 'eingeplant' | 'offen'

export function schnittLage(v: SchnittStand): SchnittLage {
  if (v.status === 'planned' || v.status === 'posted') return 'eingeplant'
  if (v.produktion_stufe === 'fertig' || v.status === 'ready') return 'fertig'
  if (v.produktion_stufe === 'feinschliff') return 'korrektur'
  if (v.schnitt_in_arbeit) return 'in_arbeit'
  if (v.produktion_stufe === 'pruefung' || v.vorschau_pfad) return 'vorschau'
  if (v.produktion_stufe === 'roh') return 'in_arbeit'
  return 'offen'
}

export function schnittLageText(v: SchnittStand): string {
  const nr = v.vorschau_version ? ` v${v.vorschau_version}` : ''
  switch (schnittLage(v)) {
    case 'korrektur': return 'Korrektur läuft'
    case 'in_arbeit': return v.vorschau_version ? `Wird geschnitten · v${v.vorschau_version} da` : 'Wird geschnitten'
    case 'vorschau': return `Vorschau${nr} da`
    case 'fertig': return v.dropbox_pfad?.includes('/3 Zum Posten/') ? 'Final in 3 Zum Posten' : braucheFinal(v.dropbox_pfad) ? 'Freigegeben · Final läuft' : 'Freigegeben'
    case 'eingeplant': return 'Eingeplant'
    default: return 'Noch kein Schnitt'
  }
}

export const IN_ARBEIT = '/Sow & Loynab Media/2 In Arbeit/'

/**
 * Nach "Passt – freigeben" macht der Schnitt-Chat das Final (volle Qualitaet, ohne Metadaten),
 * der Mac-Dienst legt es nach 3 Zum Posten und den Arbeitsordner ins Archiv (0093).
 * Geht nur, wenn das Video einen eigenen Ordner direkt in "2 In Arbeit" hat.
 */
export function braucheFinal(pfad: string | null | undefined): boolean {
  if (!pfad?.startsWith(IN_ARBEIT)) return false
  const name = pfad.slice(IN_ARBEIT.length).replace(/\/+$/, '')
  return name.length > 0 && !name.includes('/') && !name.includes('..')
}

export const FPS = 30

/** 12.4 -> "0:12". Fassie (17.11.): ungefaehre Stelle reicht, keine Frames. */
export function zeit(s: number): string {
  const t = Math.max(0, Math.round(s))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

/** Deadline-Ampel: ueberfaellig / bald (<= 2 Tage) / ok / ohne */
export function deadlineLage(datum: string | null, heute: string): 'ueber' | 'bald' | 'ok' | 'ohne' {
  if (!datum) return 'ohne'
  if (datum < heute) return 'ueber'
  const tage = (Date.parse(datum) - Date.parse(heute)) / 86400_000
  return tage <= 2 ? 'bald' : 'ok'
}

export function deadlineText(datum: string | null, heute: string): string {
  if (!datum) return 'ohne Termin'
  const tage = Math.round((Date.parse(datum) - Date.parse(heute)) / 86400_000)
  if (tage === 0) return 'heute'
  if (tage === 1) return 'morgen'
  if (tage === -1) return 'seit gestern'
  if (tage < 0) return `seit ${-tage} Tagen`
  if (tage < 7) return `in ${tage} Tagen`
  return new Date(datum + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
}

/** Der Bestellzettel fuer den Schnitt-Chat: "bei 0:07 – …", am Ende "allgemein – …". */
export function korrekturText(titel: string, kunde: string, datei: string | null, liste: Kommentar[]): string {
  const mitZeit = liste.filter((k) => !k.allgemein).sort((a, b) => a.sekunde - b.sekunde)
  const allgemein = liste.filter((k) => k.allgemein)
  const zeilen = mitZeit.map((k) => {
    const wann = k.bis_sekunde != null ? `${zeit(k.sekunde)}–${zeit(k.bis_sekunde)}` : zeit(k.sekunde)
    const wo = k.x != null && k.y != null ? ` [zeigt ungefähr auf: ${Math.round(k.x * 100)} % von links, ${Math.round(k.y * 100)} % von oben]` : ''
    return `• bei ${wann} – ${k.text.trim()}${wo}`
  })
  return [
    `Korrekturen ${kunde} – ${titel}`,
    datei ? `Vorschau: ${datei}` : null,
    '',
    ...zeilen,
    ...allgemein.map((k) => `• allgemein – ${k.text.trim()}`),
  ].filter((z) => z !== null).join('\n')
}

/** Vorschau-Dateien eines Videos aus Dropbox, neueste zuerst (Vorschau*.mp4 bevorzugt). */
export async function vorschauDateien(ordner: string[]): Promise<Eintrag[]> {
  const alle: Eintrag[] = []
  for (const o of ordner) {
    try {
      const liste = await dropbox.liste(o)
      alle.push(...liste.filter((e) => e.art === 'video'))
      for (const unter of liste.filter((e) => e.ordner && /vorschau|export|render/i.test(e.name))) {
        try { alle.push(...(await dropbox.liste(unter.pfad)).filter((e) => e.art === 'video')) } catch { /* egal */ }
      }
      if (alle.length) break
    } catch { /* Ordner fehlt: naechsten probieren */ }
  }
  const punkte = (e: Eintrag) => (/vorschau|preview/i.test(e.name) ? 1 : 0)
  return alle.sort((a, b) => punkte(b) - punkte(a) || (b.geaendert ?? '').localeCompare(a.geaendert ?? ''))
}
