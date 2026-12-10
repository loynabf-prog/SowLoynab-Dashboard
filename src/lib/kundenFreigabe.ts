// Kunden-Freigabe per Link (0097, 10.12.2026).
// Team-Seite: Link anlegen / wieder schicken / zurueckziehen. Kunden-Seite: alles
// ueber die Edge Function kunden-freigabe (Token im Link, kein Login).

import { supabase } from './supabase'

export type FreigabeStatus = 'beim_kunden' | 'korrektur' | 'freigegeben' | 'zurueckgezogen'

export interface KundenFreigabe {
  id: string
  video_id: string
  token: string
  empfaenger: string
  status: FreigabeStatus
  runde: number
  vorschau_version: number | null
  geschickt_am: string
  eingereicht_am: string | null
  freigegeben_am: string | null
  zuletzt_geoeffnet: string | null
}

export interface KundenNotiz {
  id: string
  sekunde: number
  bis_sekunde: number | null
  allgemein: boolean
  text: string
  standbild: string | null
  eingereicht: boolean
  created_at: string
}

export interface KundenAnsicht {
  titel: string | null
  kunde: string
  empfaenger: string
  status: FreigabeStatus
  runde: number
  version: number | null
  link: string | null
  notizen: KundenNotiz[]
  eingereicht_am: string | null
  freigegeben_am: string | null
}

const FELDER = 'id, video_id, token, empfaenger, status, runde, vorschau_version, geschickt_am, eingereicht_am, freigegeben_am, zuletzt_geoeffnet'

export function freigabeLink(token: string): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}freigabe/${token}`
}

/** Text fuer WhatsApp. Runde 1 = erste Vorschau, danach "neue Version". */
export function freigabeNachricht(empfaenger: string, titel: string | null, link: string, runde: number): string {
  const name = empfaenger.trim() && empfaenger !== 'Kunde' ? `Hey ${empfaenger.trim()}, ` : 'Hey, '
  const was = titel ? `„${titel}“` : 'das Video'
  return runde > 1
    ? `${name}die neue Version von ${was} ist fertig. Schau sie dir hier an und gib sie frei – oder schreib, was noch anders soll:\n${link}`
    : `${name}hier ist ${was} zum Anschauen. Halt einfach an, wo dir etwas auffällt, und schreib es dazu – oder gib es direkt frei:\n${link}`
}

export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`

export function statusText(f: Pick<KundenFreigabe, 'status' | 'empfaenger' | 'runde'>): string {
  switch (f.status) {
    case 'beim_kunden': return `Bei ${f.empfaenger} zur Freigabe${f.runde > 1 ? ` (Runde ${f.runde})` : ''}`
    case 'korrektur': return `${f.empfaenger} hat Korrekturen geschickt`
    case 'freigegeben': return `${f.empfaenger} hat freigegeben`
    default: return 'Link zurückgezogen'
  }
}

// ---------- Team (eingeloggt)

export async function ladeFreigabe(videoId: string): Promise<KundenFreigabe | null> {
  const { data } = await supabase.from('kunden_freigaben').select(FELDER)
    .eq('video_id', videoId).is('deleted_at', null).neq('status', 'zurueckgezogen')
    .order('created_at', { ascending: false }).limit(1)
  return ((data ?? [])[0] as KundenFreigabe) ?? null
}

export async function ladeFreigabenFuer(videoIds: string[]): Promise<Map<string, KundenFreigabe>> {
  const m = new Map<string, KundenFreigabe>()
  if (!videoIds.length) return m
  const { data } = await supabase.from('kunden_freigaben').select(FELDER)
    .in('video_id', videoIds).is('deleted_at', null).neq('status', 'zurueckgezogen')
  for (const f of (data ?? []) as KundenFreigabe[]) m.set(f.video_id, f)
  return m
}

/**
 * Link anlegen oder (bei bestehendem Link) die aktuelle Vorschau wieder an den Kunden geben.
 * Der Kunde sieht immer die Version, die beim Schicken aktuell war – neue Vorschauen erst nach erneutem Schicken.
 */
export async function anKundenSchicken(v: { id: string; vorschau_pfad: string | null; vorschau_version: number | null }, empfaenger: string, memberId: string | null): Promise<KundenFreigabe> {
  if (!v.vorschau_pfad) throw new Error('Noch keine Vorschau im CRM – kann nicht an den Kunden gehen.')
  const alt = await ladeFreigabe(v.id)
  const name = empfaenger.trim() || 'Kunde'
  if (alt && alt.status !== 'freigegeben') {
    const neueRunde = alt.status === 'korrektur' || (alt.vorschau_version ?? 0) !== (v.vorschau_version ?? 0)
    const { data, error } = await supabase.from('kunden_freigaben').update({
      empfaenger: name, status: 'beim_kunden', runde: neueRunde ? alt.runde + 1 : alt.runde,
      vorschau_pfad: v.vorschau_pfad, vorschau_version: v.vorschau_version, geschickt_am: new Date().toISOString(),
      member_id: memberId,
    }).eq('id', alt.id).select(FELDER).single()
    if (error) throw new Error(error.message)
    return data as KundenFreigabe
  }
  if (alt) {
    // schon freigegeben -> alten Link schliessen, neuen anlegen
    await supabase.from('kunden_freigaben').update({ status: 'zurueckgezogen' }).eq('id', alt.id)
  }
  const { data, error } = await supabase.from('kunden_freigaben').insert({
    video_id: v.id, empfaenger: name, vorschau_pfad: v.vorschau_pfad, vorschau_version: v.vorschau_version, member_id: memberId,
  }).select(FELDER).single()
  if (error) throw new Error(error.message)
  return data as KundenFreigabe
}

export async function zurueckziehen(f: KundenFreigabe): Promise<void> {
  const { error } = await supabase.from('kunden_freigaben').update({ status: 'zurueckgezogen' }).eq('id', f.id)
  if (error) throw new Error(error.message)
}

// ---------- Kunde (ohne Login)

async function rufe<T>(token: string, aktion: string, mehr: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('kunden-freigabe', { body: { token, aktion, ...mehr } })
  if (error) {
    // Fehlertext aus der Antwort holen (supabase-js packt ihn in context)
    const ctx = (error as { context?: Response }).context
    const text = ctx ? await ctx.json().then((j: { error?: string }) => j.error).catch(() => null) : null
    throw new Error(text || 'Verbindung fehlgeschlagen – bitte nochmal versuchen.')
  }
  return data as T
}

export const kunde = {
  laden: (token: string) => rufe<KundenAnsicht>(token, 'laden'),
  notiz: (token: string, n: { sekunde: number; bis_sekunde: number | null; allgemein: boolean; text: string; standbild: string | null }) =>
    rufe<{ notiz: KundenNotiz }>(token, 'notiz', n).then((r) => ({ ...r.notiz, sekunde: Number(r.notiz.sekunde), bis_sekunde: r.notiz.bis_sekunde == null ? null : Number(r.notiz.bis_sekunde) })),
  aendern: (token: string, id: string, text: string) => rufe<{ ok: true }>(token, 'aendern', { id, text }),
  loeschen: (token: string, id: string) => rufe<{ ok: true }>(token, 'loeschen', { id }),
  abschicken: (token: string) => rufe<{ ok: true; anzahl: number }>(token, 'abschicken'),
  freigeben: (token: string) => rufe<{ ok: true }>(token, 'freigeben'),
}
