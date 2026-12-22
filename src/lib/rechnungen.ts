// Rechnungen: was ist zu tun? Reine Rechenlogik, Quelle bleibt Lexware.
// ---------------------------------------------------------------------------
// Vier Stapel: nachhaken (ueberfaellig), fehlt noch (Monat laeuft, aber keine
// Rechnung), unterwegs, bezahlt. Verschickt und gebucht wird nur in Lexware --
// hier entsteht hoechstens ein Text zum Kopieren.

export interface RRechnung {
  id: string; client_id: string | null; number: string | null; name: string
  amount: number; gross: number | null; open_amount: number | null
  status: string; lexware_status: string | null
  issued_on: string | null; due_date: string | null; paid_on: string | null; service_period: string | null
}
export interface RKunde { id: string; name: string; client_type: string | null; active: boolean; pausiert_seit: string | null; monthly_fee: number | null; contract_end: string | null }
export interface RPlan { client_id: string; month_key: string; betrag: number | null; status: string | null; zahlstatus: string | null; dabei: boolean | null }

const n = (v: unknown) => { const x = Number(v ?? 0); return isFinite(x) ? x : 0 }
export const stand = (r: RRechnung) => r.lexware_status ?? r.status
/** Was der Kunde ueberweisen muss: offener Betrag, sonst brutto. */
export const zuZahlen = (r: RRechnung) => n(r.open_amount) || n(r.gross) || n(r.amount)

const tageSeit = (von: string, bis: string) => Math.round((Date.parse(bis) - Date.parse(von)) / 86_400_000)

/** "01.10.2026 – 30.11.2026" -> ["2026-10", "2026-11"]; ohne Angabe zaehlt das Rechnungsdatum. */
export function leistungsMonate(r: Pick<RRechnung, 'service_period' | 'issued_on'>): string[] {
  const d = [...(r.service_period ?? '').matchAll(/(\d{2})\.(\d{2})\.(\d{4})/g)].map((m) => `${m[3]}-${m[2]}`)
  if (!d.length) return r.issued_on ? [r.issued_on.slice(0, 7)] : []
  const bis = d[d.length - 1]
  const aus: string[] = []
  for (let k = d[0]; k <= bis && aus.length < 24;) {
    aus.push(k)
    const [j, m] = k.split('-').map(Number)
    k = m === 12 ? `${j + 1}-01` : `${j}-${String(m + 1).padStart(2, '0')}`
  }
  return aus
}

export interface Fehlend { kundeId: string; name: string; monat: string; betrag: number; frage: string }
export interface RechnungsLage { nachhaken: RRechnung[]; unterwegs: RRechnung[]; entwurf: RRechnung[]; bezahlt: RRechnung[]; fehlt: Fehlend[] }

export function rechnungsLage(rechnungen: RRechnung[], kunden: RKunde[], plaene: RPlan[], tag: string): RechnungsLage {
  const aus: RechnungsLage = { nachhaken: [], unterwegs: [], entwurf: [], bezahlt: [], fehlt: [] }
  for (const r of rechnungen) {
    const s = stand(r)
    if (s === 'voided') continue
    if (s === 'paid') aus.bezahlt.push(r)
    else if (s === 'draft') aus.entwurf.push(r)
    else if (r.due_date && r.due_date < tag) aus.nachhaken.push(r)
    else aus.unterwegs.push(r)
  }
  aus.nachhaken.sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''))
  aus.unterwegs.sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9'))
  aus.bezahlt.sort((a, b) => (b.paid_on ?? b.issued_on ?? '').localeCompare(a.paid_on ?? a.issued_on ?? ''))

  const monat = tag.slice(0, 7)
  const gestellt = new Set(rechnungen.filter((r) => stand(r) !== 'voided' && r.client_id).flatMap((r) => leistungsMonate(r).map((m) => `${r.client_id}|${m}`)))
  for (const k of kunden) {
    if (gestellt.has(`${k.id}|${monat}`)) continue
    const p = plaene.find((x) => x.client_id === k.id && x.month_key === monat)
    if (p) {
      if (p.dabei === false || n(p.betrag) <= 0 || p.zahlstatus === 'bezahlt' || p.zahlstatus === 'rechnung') continue
      aus.fehlt.push({ kundeId: k.id, name: k.name, monat, betrag: n(p.betrag), frage: p.status === 'unsicher' ? 'Monat steht noch auf unsicher' : 'Vereinbart, aber keine Rechnung in Lexware' })
    } else if (k.active && !k.pausiert_seit && k.client_type === 'zahlend' && n(k.monthly_fee) > 0) {
      const aus2 = k.contract_end && k.contract_end < `${monat}-01`
      aus.fehlt.push({ kundeId: k.id, name: k.name, monat, betrag: n(k.monthly_fee), frage: aus2 ? `Vertrag lief bis ${datum(k.contract_end!)}. Geht es weiter?` : 'Kein Monatsplan, keine Rechnung' })
    }
  }
  aus.fehlt.sort((a, b) => b.betrag - a.betrag)
  return aus
}

export const datum = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const geld = (v: number) => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })

/** Wie lange drueber? Danach richtet sich der Ton. */
export function mahnStufe(r: RRechnung, tag: string): { tage: number; stufe: 1 | 2 | 3; name: string } {
  const tage = r.due_date ? Math.max(0, tageSeit(r.due_date, tag)) : 0
  return tage <= 7 ? { tage, stufe: 1, name: 'Freundlich erinnern' } : tage <= 21 ? { tage, stufe: 2, name: 'Klar nachfassen' } : { tage, stufe: 3, name: 'Letzte Erinnerung' }
}

/** Fertiger Text zum Verschicken -- die Zahlen kommen aus Lexware, nichts erfunden. */
export function erinnerung(r: RRechnung, tag: string): string {
  const { stufe } = mahnStufe(r, tag)
  const re = `Rechnung ${r.number ?? ''}`.trim()
  const betrag = geld(zuZahlen(r))
  const faellig = r.due_date ? datum(r.due_date) : ''
  if (stufe === 1) return `Hey, kurze Erinnerung: Die ${re} über ${betrag} war am ${faellig} fällig und ist bei uns noch nicht eingegangen. Kannst du einmal nachschauen? Falls sie schon raus ist, vergiss die Nachricht einfach. Danke dir!`
  if (stufe === 2) return `Hey, die ${re} über ${betrag} ist seit dem ${faellig} offen. Kannst du sie bitte diese Woche überweisen? Wenn etwas an der Rechnung nicht passt, sag kurz Bescheid, dann klären wir das.`
  const frist = new Date(Date.parse(tag) + 7 * 86_400_000).toISOString().slice(0, 10)
  return `Hallo, die ${re} über ${betrag} ist seit dem ${faellig} fällig und trotz Erinnerung noch offen. Bitte überweise den Betrag bis zum ${datum(frist)}. Wenn es gerade klemmt, melde dich, dann finden wir eine Lösung.`
}
