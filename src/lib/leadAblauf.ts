// Leads: ein fester Ablauf statt einer Tafel, die niemand anfasst.
// ---------------------------------------------------------------------------
// Fassie, 22.12.2026: "Alles andere hat einen festen Ablauf, wo das durchlaeuft."
//
// Jeder Lead hat genau EINEN naechsten Schritt mit Datum. Man sagt nur, was
// beim Kontakt herauskam -- Stufe und naechster Termin ergeben sich daraus:
//
//   nicht erreicht   nach 2, dann 4, dann 7 Tagen wieder; danach 60 Tage Ruhe
//   Interesse        Stufe "Im Gespraech", in 3 Tagen
//   Angebot raus     Stufe "Angebot", nach 4 Tagen nachfragen
//   spaeter          in 30 Tagen
//   Zusage / Absage  fertig
//
// Neue Leads kommen von selbst nach: hoechstens NEU_PRO_TAG am Tag, die
// aussichtsreichsten zuerst. So wird aus "20 neue Leads" ein kleiner Stapel.
//
// Kaltkontakt: nur anrufen oder vorbeigehen. Werbung per WhatsApp, Mail oder DM
// braucht in Deutschland vorher ein Ja (UWG Paragraf 7) -- deshalb gibt es fuer
// neue Leads einen Leitfaden und erst nach dem Gespraech eine Nachricht.
//
// Reine Rechenlogik, ohne Datenbank.

import { datumPlus } from './datum'
import type { Lead, LeadStage } from './types'

export const NEU_PRO_TAG = 3
/** Abstand bis zum naechsten Versuch nach dem 1., 2. und 3. vergeblichen Anruf. */
const NOCHMAL = [2, 4, 7]
const RUHE_TAGE = 60
/** So beginnt der erste Verlaufseintrag -- daran zaehlt der Tagesstapel, was heute schon dran war. */
export const ERSTKONTAKT = 'Erstkontakt: '

export type ALead = Pick<Lead, 'id' | 'name' | 'stage' | 'next_followup' | 'phone' | 'notes' | 'handle_ig' | 'website' | 'contact_person' | 'potential_fee' | 'city'>

export interface LeadInfo { kategorie: string | null; adresse: string | null; note: number | null; bewertungen: number; maps: string | null; rest: string }

/** Nur echte Google-Adressen gelten als Karte (der Host zaehlt, nicht irgendein "google" im Link). */
function mapsLink(z: string): string | null {
  const roh = z.split(/\s+/)[0]
  if (!/^https?:\/\//i.test(roh)) return null
  try { return /(^|\.)(google\.(com?\.)?[a-z]{2,3}|goo\.gl)$/.test(new URL(roh).hostname) ? roh : null } catch { return null }
}

/** Der Google-Maps-Import schreibt alles in die Notiz -- hier wieder auseinandergenommen. */
export function leadInfo(notes: string | null | undefined): LeadInfo {
  const aus: LeadInfo = { kategorie: null, adresse: null, note: null, bewertungen: 0, maps: null, rest: '' }
  const rest: string[] = []
  const zeilen = (notes ?? '').split('\n').map((z) => z.trim()).filter(Boolean)
  const ausMaps = zeilen.some((z) => mapsLink(z))
  zeilen.forEach((z, i) => {
    const sterne = /^(\d(?:[.,]\d)?)(?:\s*\((\d[\d.]*) Bewertungen\))?$/.exec(z)
    const karte = mapsLink(z)
    if (karte) aus.maps = karte
    else if (sterne) { aus.note = Number(sterne[1].replace(',', '.')); aus.bewertungen = Number((sterne[2] ?? '0').replace(/\./g, '')) }
    else if (ausMaps && /\b\d{5}\b/.test(z)) aus.adresse = z
    else if (ausMaps && i === 0 && z.length < 50) aus.kategorie = z
    else rest.push(z)
  })
  aus.rest = rest.join('\n')
  return aus
}

export type Ergebnis = 'nicht_erreicht' | 'interesse' | 'angebot' | 'spaeter' | 'zusage' | 'absage'

/** Was nach einem Kontakt passiert: neue Stufe, naechster Termin, Text fuer den Verlauf. */
export function nachKontakt(lead: Pick<Lead, 'stage'>, ergebnis: Ergebnis, vergeblich: number, tag: string): { patch: { stage: LeadStage; next_followup: string | null }; text: string } {
  const erst = lead.stage === 'new' ? ERSTKONTAKT : ''
  const stufe: LeadStage = lead.stage === 'new' ? 'contacted' : lead.stage
  switch (ergebnis) {
    case 'nicht_erreicht': {
      const tage = NOCHMAL[vergeblich] ?? RUHE_TAGE
      return { patch: { stage: stufe, next_followup: datumPlus(tag, tage) }, text: `${erst}nicht erreicht` }
    }
    case 'interesse': return { patch: { stage: lead.stage === 'offer' ? 'offer' : 'talking', next_followup: datumPlus(tag, 3) }, text: `${erst}Interesse` }
    case 'angebot': return { patch: { stage: 'offer', next_followup: datumPlus(tag, 4) }, text: `${erst}Angebot geschickt` }
    case 'spaeter': return { patch: { stage: stufe, next_followup: datumPlus(tag, 30) }, text: `${erst}meldet sich später` }
    case 'zusage': return { patch: { stage: 'won', next_followup: null }, text: `${erst}Zusage` }
    case 'absage': return { patch: { stage: 'lost', next_followup: null }, text: `${erst}kein Interesse` }
  }
}

/** Vergebliche Anrufe am Stueck -- ein Gespraech dazwischen setzt den Zaehler zurueck. */
export function vergeblicheVersuche(texteNeuesteZuerst: string[]): number {
  let n = 0
  for (const t of texteNeuesteZuerst) {
    if (/nicht erreicht$/.test(t)) n++
    else break
  }
  return n
}

export const ERGEBNISSE: { key: Ergebnis; name: string }[] = [
  { key: 'nicht_erreicht', name: 'Nicht erreicht' },
  { key: 'interesse', name: 'Interesse' },
  { key: 'angebot', name: 'Angebot raus' },
  { key: 'spaeter', name: 'Später' },
  { key: 'zusage', name: 'Zusage' },
  { key: 'absage', name: 'Kein Interesse' },
]

/** Welche Knoepfe ergeben in dieser Stufe Sinn? */
export function moeglich(stage: LeadStage): Ergebnis[] {
  if (stage === 'new' || stage === 'contacted') return ['nicht_erreicht', 'interesse', 'spaeter', 'absage']
  if (stage === 'talking') return ['nicht_erreicht', 'angebot', 'zusage', 'spaeter', 'absage']
  return ['nicht_erreicht', 'zusage', 'spaeter', 'absage']
}

const STUFEN_RANG: Record<LeadStage, number> = { offer: 0, talking: 1, contacted: 2, new: 3, won: 9, lost: 9 }

export interface Stapel<T> {
  /** Heute dran: erst laufende Gespraeche, dann neue */
  dran: T[]
  /** Hat schon ein Datum in der Zukunft */
  geplant: T[]
  /** Neue, die an den naechsten Tagen von selbst nachruecken */
  warten: T[]
}

/** Der Stapel fuer heute. neuHeute = so viele neue Leads wurden heute schon kontaktiert. */
export function stapel<T extends Pick<Lead, 'stage' | 'next_followup' | 'name'> & { phone?: string | null; notes?: string | null }>(leads: T[], tag: string, neuHeute = 0): Stapel<T> {
  const offen = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost')
  const faellig = offen.filter((l) => l.next_followup && l.next_followup <= tag)
    .sort((a, b) => STUFEN_RANG[a.stage] - STUFEN_RANG[b.stage] || a.next_followup!.localeCompare(b.next_followup!))
  const geplant = offen.filter((l) => l.next_followup && l.next_followup > tag).sort((a, b) => a.next_followup!.localeCompare(b.next_followup!))
  // Kontaktiert, aber ohne Datum: durchgerutscht -- gehoert zu heute
  const durchgerutscht = offen.filter((l) => !l.next_followup && l.stage !== 'new').sort((a, b) => STUFEN_RANG[a.stage] - STUFEN_RANG[b.stage])
  const punkte = (l: T) => (l.phone ? 100_000 : 0) + Math.min(leadInfo(l.notes).bewertungen, 50_000)
  const neue = offen.filter((l) => !l.next_followup && l.stage === 'new').sort((a, b) => punkte(b) - punkte(a) || a.name.localeCompare(b.name))
  const platz = Math.max(0, NEU_PRO_TAG - neuHeute)
  return { dran: [...faellig, ...durchgerutscht, ...neue.slice(0, platz)], geplant, warten: neue.slice(platz) }
}

/** Warum steht der Lead heute da? */
export function warumDran(l: Pick<Lead, 'stage' | 'next_followup'>, tag: string): string {
  if (l.stage === 'new' && !l.next_followup) return 'Erster Anruf'
  if (!l.next_followup) return 'Hat keinen nächsten Termin'
  const tage = Math.round((Date.parse(tag) - Date.parse(l.next_followup)) / 86_400_000)
  const was = l.stage === 'offer' ? 'Zum Angebot nachfragen' : l.stage === 'talking' ? 'Dranbleiben' : 'Nochmal versuchen'
  return tage <= 0 ? was : `${was}, seit ${tage} ${tage === 1 ? 'Tag' : 'Tagen'} fällig`
}

/** Telefonnummer fuer tel: und wa.me (0251… -> 49251…). */
export function nummer(phone: string | null | undefined): { tel: string; wa: string } | null {
  // Stehen zwei Nummern im Feld, gilt die erste. Am Schraegstrich nur trennen, wenn
  // danach eine neue Nummer mit 0 oder + beginnt (0251 / 123456 ist eine Nummer)
  const erste = (phone ?? '').split(/[,;\n]|\boder\b|\/(?=\s*(?:\+|0))/i).find((t) => t.replace(/\D/g, '').length >= 6) ?? ''
  const roh = erste.replace(/\(0\)/g, '').replace(/[^\d+]/g, '')
  if (roh.replace(/\D/g, '').length < 6) return null
  const int = roh.startsWith('+') ? roh.slice(1) : roh.startsWith('00') ? roh.slice(2) : roh.startsWith('0') ? `49${roh.slice(1)}` : /^49\d{9,}$/.test(roh) ? roh : `49${roh}`
  return { tel: `+${int}`, wa: int }
}

const vorname = (l: Pick<ALead, 'contact_person'>) => (l.contact_person ?? '').trim().split(/\s+/)[0] || null

/** Was man am Telefon sagt (neu/kontaktiert) -- kurz genug zum Ablesen. */
export function leitfaden(l: ALead, ich: string): string[] {
  const wer = vorname(l)
  return [
    `Moin${wer ? ` ${wer}` : ''}, hier ist ${ich} von Sow & Loynab Media aus Münster. ${wer ? 'Hast du kurz zwei Minuten?' : 'Ist gerade jemand da, der sich bei euch um Instagram und TikTok kümmert?'}`,
    `Wir drehen Kurzvideos mit Läden aus der Stadt. Ich habe zwei Ideen, die zu ${l.name} passen würden.`,
    'Darf ich die Tage auf zehn Minuten vorbeikommen und sie dir zeigen?',
    'Wenn gerade keine Zeit ist: Soll ich dir das kurz per WhatsApp schicken? (Erst nach einem Ja schreiben.)',
  ]
}

/** Nachricht fuer Leads, mit denen wir schon im Gespraech sind. null = erst telefonieren. */
export function nachricht(l: ALead, ich: string): string | null {
  const wer = vorname(l)
  const moin = `Moin${wer ? ` ${wer}` : ''}, hier ist ${ich} von Sow & Loynab Media.`
  if (l.stage === 'talking') return `${moin} Ich wollte kurz hören, ob ihr euch wegen der Videos schon Gedanken gemacht habt. Passt es euch diese oder nächste Woche für zehn Minuten? Dann bringe ich konkrete Ideen für ${l.name} mit.`
  if (l.stage === 'offer') return `${moin} Habt ihr euch das Angebot schon anschauen können? Wenn etwas unklar ist, klären wir das gern kurz am Telefon. Wann passt es dir?`
  return null
}
