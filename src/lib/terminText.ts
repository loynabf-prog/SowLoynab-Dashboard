// Termin aus freiem Text lesen (Fassie, 06.12.2026): "Mi 14 Uhr Abstimmung mit Hajo" ->
// Datum, Uhrzeit, Dauer, Kunde, Kategorie. Reines Rechnen, keine Datenbank, kein Netz.
// Regeln: keine Endzeit = eine Stunde. Uhrzeiten 1-6 ohne Zusatz sind nachmittags
// ("um 3" = 15 Uhr). Was erkannt wurde, fliegt aus dem Titel raus -- der Kundenname bleibt drin.

import { datumPlus } from './datum'

export interface TerminKunde { id: string; name: string }
export interface TerminLesung {
  titel: string
  datum?: string
  start?: string
  ende?: string
  clientId?: string
  kundeName?: string
  dreh: boolean
}

const WOCHENTAGE: [RegExp, number][] = [
  [/montags?|mo\./, 1], [/dienstags?|di\./, 2], [/mittwochs?|mi\./, 3], [/donnerstags?|do\./, 4],
  [/freitags?|fr\./, 5], [/samstags?|sonnabends?|sa\./, 6], [/sonntags?|so\./, 0],
]
const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
// Woerter, die in vielen Kundennamen stehen und allein nichts sagen
const ALLERWELT = new Set(['fahrschule', 'restaurant', 'cafe', 'café', 'gmbh', 'gbr', 'und', 'the', 'der', 'die', 'das', 'media', 'studio', 'praxis', 'imbiss', 'grill', 'haus', 'münster', 'muenster', 'bar', 'co', 'team', 'shop', 'salon', 'pizzeria', 'bäckerei', 'baeckerei'])

const zz = (n: number) => String(n).padStart(2, '0')
const wochentagVon = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay()
const gueltig = (j: number, m: number, t: number) => { const d = new Date(Date.UTC(j, m - 1, t)); return d.getUTCMonth() === m - 1 && d.getUTCDate() === t }

/** Stunde ohne Zusatz: 1-6 meint im Alltag den Nachmittag. */
function stunde(h: number, hinweis?: string): number {
  if (hinweis && /nachm|abend|pm/.test(hinweis) && h < 12) return h + 12
  if (hinweis && /morgens|früh|vorm|am\b/.test(hinweis)) return h
  return h >= 1 && h <= 6 ? h + 12 : h
}
function minuten(t: string): number { const [h, m] = t.split(':').map(Number); return h * 60 + m }
function alsZeit(min: number): string { const m = Math.min(min, 23 * 60 + 59); return `${zz(Math.floor(m / 60))}:${zz(m % 60)}` }

export function leseTermin(text: string, opts: { heute: string; kunden?: TerminKunde[] }): TerminLesung {
  let rest = ` ${text} `
  const raus = (re: RegExp) => { rest = rest.replace(re, ' ') }
  const out: TerminLesung = { titel: '', dreh: false }
  const klein = () => rest.toLowerCase()

  // ---- Datum
  let m: RegExpMatchArray | null
  if ((m = klein().match(/\b(?:am\s+)?(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}|\d{2}))?(?!\d)/))) {
    const t = +m[1], mo = +m[2]
    let j = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : +opts.heute.slice(0, 4)
    if (mo >= 1 && mo <= 12 && gueltig(j, mo, t)) {
      if (!m[3] && `${j}-${zz(mo)}-${zz(t)}` < opts.heute) j++
      out.datum = `${j}-${zz(mo)}-${zz(t)}`
      raus(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))
    }
  }
  if (!out.datum && (m = klein().match(new RegExp(`\\b(?:am\\s+)?(\\d{1,2})\\.\\s?(${MONATE.join('|')}|maerz)(?:\\s(\\d{4}))?`)))) {
    const t = +m[1], mo = m[2] === 'maerz' ? 3 : MONATE.indexOf(m[2]) + 1
    let j = m[3] ? +m[3] : +opts.heute.slice(0, 4)
    if (gueltig(j, mo, t)) {
      if (!m[3] && `${j}-${zz(mo)}-${zz(t)}` < opts.heute) j++
      out.datum = `${j}-${zz(mo)}-${zz(t)}`
      raus(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))
    }
  }
  if (!out.datum) {
    if (/(?<![a-zäöüß])übermorgen\b/i.test(rest)) { out.datum = datumPlus(opts.heute, 2); raus(/(?<![a-zäöüß])übermorgen\b/i) }
    // "morgens"/"morgen früh" ist eine Tageszeit bzw. morgen + früh
    else if (/\bmorgen\b/i.test(rest)) { out.datum = datumPlus(opts.heute, 1); raus(/\bmorgen\b/i) }
    else if (/\bheute\b/i.test(rest)) { out.datum = opts.heute; raus(/\bheute\b/i) }
    else {
      for (const [re, wt] of WOCHENTAGE) {
        const voll = new RegExp(`(?:^|\\s)(?:(?:am|an|diesen|kommenden|nächsten|naechsten)\\s+)?(?:${re.source})(?=[\\s,]|$)`, 'i')
        const treffer = rest.match(voll)
        if (!treffer) continue
        // naechster solcher Tag; heute zaehlt mit, "nächsten Dienstag" nie heute
        let ab = (wt - wochentagVon(opts.heute) + 7) % 7
        if (ab === 0 && /nächsten|naechsten|kommenden/i.test(treffer[0])) ab = 7
        out.datum = datumPlus(opts.heute, ab)
        raus(voll)
        break
      }
    }
  }

  // ---- Uhrzeit
  const Z = '(\\d{1,2})(?:[:.](\\d{2}))?'
  const tageszeit = (klein().match(/\b(nachmittags?|abends?|morgens|früh|vormittags?)\b/) ?? [])[0]
  // "14-15 Uhr", "14:30 bis 16", "von 9 bis 11 Uhr"
  if ((m = rest.match(new RegExp(`(?:\\b(?:von|ab|um)\\s+)?\\b${Z}\\s?(?:uhr\\s?)?(?:-|–|bis)\\s?${Z}\\s?(uhr\\b)?`, 'i'))) && (m[5] || m[2] || m[4] || /\b(?:von|ab|um)\s/i.test(m[0])) && +m[1] < 24 && +m[3] < 24) {
    let a = stunde(+m[1], tageszeit), b = +m[3]
    if (m[2] === undefined && +m[1] >= 7) a = +m[1]
    if (b * 60 + +(m[4] ?? 0) <= a * 60 + +(m[2] ?? 0) && b < 12) b += 12
    out.start = `${zz(a)}:${m[2] ?? '00'}`
    out.ende = `${zz(b)}:${m[4] ?? '00'}`
    raus(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))
  } else if ((m = klein().match(/\b(?:um\s+)?halb\s+(\d{1,2})\b/)) && +m[1] >= 1 && +m[1] <= 12) {
    const h = stunde(+m[1], tageszeit) - 1
    out.start = `${zz(h)}:30`
    raus(/\b(?:um\s+)?halb\s+\d{1,2}\b/i)
  } else if ((m = rest.match(new RegExp(`\\b(?:(?:um|ab)\\s+)?${Z}\\s?uhr\\b`, 'i'))) && +m[1] < 24) {
    out.start = `${zz(stunde(+m[1], tageszeit))}:${m[2] ?? '00'}`
    raus(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))
  } else if ((m = rest.match(/\b(?:(?:um|ab)\s+)?(\d{1,2}):(\d{2})\b/)) && +m[1] < 24 && +m[2] < 60) {
    out.start = `${zz(+m[1])}:${m[2]}`
    raus(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  } else if ((m = rest.match(/\b(?:um|ab)\s+(\d{1,2})\b(?!\s?(?:\.|min|std|stunden|tage))/i)) && +m[1] < 24) {
    out.start = `${zz(stunde(+m[1], tageszeit))}:00`
    raus(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))
  }
  if (out.start && tageszeit) raus(/\b(nachmittags?|abends?|morgens|früh|vormittags?)\b/i)

  // ---- Dauer: "2 Stunden", "1,5 Std", "90 min", "2h"
  if (out.start && !out.ende) {
    let dauer = 60
    if ((m = klein().match(/(?:(?<![a-zäöüß])für\s+)?\b(\d+(?:[.,]\d)?)\s?(stunden?|std\.?|h)(?=[\s,]|$)/))) { dauer = Math.round(parseFloat(m[1].replace(',', '.')) * 60); raus(/(?:(?<![a-zäöüß])für\s+)?\b\d+(?:[.,]\d)?\s?(?:stunden?|std\.?|h)(?=[\s,]|$)/i) }
    else if ((m = klein().match(/(?:(?<![a-zäöüß])für\s+)?\b(\d{1,3})\s?(?:minuten|min\.?)(?=[\s,]|$)/))) { dauer = +m[1]; raus(/(?:(?<![a-zäöüß])für\s+)?\b\d{1,3}\s?(?:minuten|min\.?)(?=[\s,]|$)/i) }
    else if (/\b(?:eine\s+)?halbe\s+stunde\b/i.test(rest)) { dauer = 30; raus(/(?:(?<![a-zäöüß])für\s+)?\b(?:eine\s+)?halbe\s+stunde\b/i) }
    out.ende = alsZeit(minuten(out.start) + Math.max(5, dauer))
  }

  // ---- Kunde: ganzer Name oder ein Wort, das nur zu EINEM Kunden gehoert
  const kunden = opts.kunden ?? []
  const worte = (s: string) => s.toLowerCase().split(/[^a-z0-9äöüß]+/).filter((w) => w.length >= 3 && !ALLERWELT.has(w))
  const imText = new Set(worte(text))
  const ganz = kunden.filter((k) => k.name.trim().length >= 3 && text.toLowerCase().includes(k.name.trim().toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length)[0]
  if (ganz) { out.clientId = ganz.id; out.kundeName = ganz.name }
  else {
    const zahl = new Map<string, number>()
    for (const k of kunden) for (const w of new Set(worte(k.name))) zahl.set(w, (zahl.get(w) ?? 0) + 1)
    const treffer = kunden.filter((k) => worte(k.name).some((w) => imText.has(w) && zahl.get(w) === 1))
    if (treffer.length === 1) { out.clientId = treffer[0].id; out.kundeName = treffer[0].name }
  }

  out.dreh = /\bdreh(?:tag|termin|en)?\b/i.test(text)

  // ---- Titel aufraeumen
  let titel = rest.replace(/\s+/g, ' ').trim()
  titel = titel.replace(/^(?:[,;:\-–]|\b(?:um|am|von|ab|bis|uhr)\b)\s*/gi, '').replace(/\s*(?:[,;:\-–]|\b(?:um|am|von|ab|bis|uhr))$/gi, '').replace(/\s+([,.;])/g, '$1').trim()
  out.titel = titel ? titel[0].toUpperCase() + titel.slice(1) : (out.kundeName ?? text.trim())
  return out
}
