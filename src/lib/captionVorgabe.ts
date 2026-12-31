// Hausstil fuer Captions: Hashtags und Tonalitaet.
// ---------------------------------------------------------------------------
// Wir benutzen ohnehin immer dieselben Hashtags. Statt sie jedes Mal
// mitzudiktieren, stehen sie einmal in den Einstellungen und werden an jede
// Caption angehaengt.
//
// Liegt im JSON von app_settings -- keine eigene Tabelle noetig.

import { supabase } from './supabase'

export interface CaptionVorgabe {
  /** Feste Hashtags, die immer ans Ende kommen. */
  hashtags?: string
  /** Ein Satz zum Ton, z. B. "locker, nie werblich, Münsteraner Dialektfarbe". */
  tonalitaet?: string
}

export async function getCaptionVorgabe(): Promise<CaptionVorgabe> {
  const { data } = await supabase.from('app_settings').select('data').eq('id', 1).single()
  return ((data?.data as any)?.caption ?? {}) as CaptionVorgabe
}

export async function saveCaptionVorgabe(caption: CaptionVorgabe): Promise<void> {
  const { data } = await supabase.from('app_settings').select('data').eq('id', 1).single()
  const next = { ...((data?.data as any) ?? {}), caption }
  await supabase.from('app_settings').update({ data: next, updated_at: new Date().toISOString() }).eq('id', 1)
}

/** Mehr geht nicht auf beiden Plattformen (Fassie, 31.12.2026). */
export const HASHTAGS_MAX = 5
const HASHTAG = /#[\p{L}\p{N}_]+/gu

/**
 * Feste Hashtags ans Ende haengen -- keinen doppelt und zusammen hoechstens fuenf.
 * Die festen gehen vor; was die KI darueber hinaus einstreut, faellt weg.
 */
export function mitHashtags(caption: string, hashtags?: string): string {
  const eigene = caption.match(HASHTAG) ?? []
  const klein = (l: string[]) => new Set(l.map((h) => h.toLowerCase()))
  const feste = [...new Map((hashtags?.match(HASHTAG) ?? []).map((h) => [h.toLowerCase(), h])).values()].slice(0, HASHTAGS_MAX)
  const bleibt = klein(feste)
  for (const h of eigene) if (bleibt.size < HASHTAGS_MAX) bleibt.add(h.toLowerCase())

  const gesehen = new Set<string>()
  const text = caption.replace(/[ \t]*#[\p{L}\p{N}_]+/gu, (m) => {
    const h = m.trim().toLowerCase()
    if (!bleibt.has(h) || gesehen.has(h)) return ''
    gesehen.add(h)
    return m
  }).replace(/^[ \t]+(?=#)/gm, '').trim()
  const neue = feste.filter((h) => !gesehen.has(h.toLowerCase()))
  return neue.length ? `${text}\n${neue.join(' ')}`.trim() : text
}
