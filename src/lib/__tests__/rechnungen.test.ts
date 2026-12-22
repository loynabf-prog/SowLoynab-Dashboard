import { describe, expect, it } from 'vitest'
import { erinnerung, leistungsMonate, mahnStufe, rechnungsLage, zuZahlen, type RKunde, type RPlan, type RRechnung } from '../rechnungen'

const tag = '2026-12-28'
const r = (x: Partial<RRechnung>): RRechnung => ({ id: 'x', client_id: 'a', number: 'RE1', name: 'A', amount: 500, gross: 595, open_amount: 595, status: 'sent', lexware_status: 'open', issued_on: '2026-12-19', due_date: '2026-12-26', paid_on: null, service_period: '01.12.2026 – 31.12.2026', ...x })
const k = (id: string, x: Partial<RKunde> = {}): RKunde => ({ id, name: id, client_type: 'zahlend', active: true, pausiert_seit: null, monthly_fee: 1000, contract_end: null, ...x })
const p = (client_id: string, x: Partial<RPlan> = {}): RPlan => ({ client_id, month_key: '2026-12', betrag: 1000, status: 'fest', zahlstatus: 'offen', dabei: true, ...x })

describe('leistungsMonate', () => {
  it('Spanne, Einzeltag, ohne Angabe, über den Jahreswechsel', () => {
    expect(leistungsMonate({ service_period: '01.10.2026 – 30.11.2026', issued_on: null })).toEqual(['2026-10', '2026-11'])
    expect(leistungsMonate({ service_period: '27.11.2026', issued_on: '2026-12-20' })).toEqual(['2026-11'])
    expect(leistungsMonate({ service_period: null, issued_on: '2026-12-20' })).toEqual(['2026-12'])
    expect(leistungsMonate({ service_period: '15.12.2026 – 14.01.2027', issued_on: null })).toEqual(['2026-12', '2027-01'])
  })
})

describe('rechnungsLage', () => {
  it('sortiert in Stapel, Stornos fallen raus', () => {
    const l = rechnungsLage([r({}), r({ id: 'y', due_date: '2026-12-31' }), r({ id: 'z', lexware_status: 'paid' }), r({ id: 'd', lexware_status: 'draft' }), r({ id: 'v', lexware_status: 'voided' })], [], [], tag)
    expect([l.nachhaken, l.unterwegs, l.bezahlt, l.entwurf].map((s) => s.map((x) => x.id))).toEqual([['x'], ['y'], ['z'], ['d']])
  })
  it('am Fälligkeitstag wird noch nicht nachgehakt', () => {
    expect(rechnungsLage([r({ due_date: tag })], [], [], tag).unterwegs).toHaveLength(1)
  })
  it('fehlt nur, wo wirklich eine Rechnung fehlt', () => {
    const kunden = [k('a'), k('plan'), k('ohnePlan'), k('pause', { pausiert_seit: '2026-10-20' }), k('raus'), k('frei', { monthly_fee: 0 }), k('ende', { contract_end: '2026-11-30' }), k('da')]
    const l = rechnungsLage([r({})], kunden, [p('plan', { status: 'unsicher' }), p('raus', { dabei: false }), p('da', { zahlstatus: 'bezahlt' })], tag)
    expect(l.fehlt.map((x) => x.kundeId).sort()).toEqual(['ende', 'ohnePlan', 'plan'])
    expect(l.fehlt.find((x) => x.kundeId === 'ende')!.frage).toContain('30.11.2026')
  })
  it('eine stornierte Rechnung zählt nicht als gestellt', () => {
    expect(rechnungsLage([r({ lexware_status: 'voided' })], [k('a')], [], tag).fehlt).toHaveLength(1)
  })
})

describe('Erinnerung', () => {
  it('Ton nach Tagen, Betrag brutto', () => {
    expect(mahnStufe(r({}), tag)).toMatchObject({ tage: 2, stufe: 1 })
    expect(mahnStufe(r({ due_date: '2026-12-10' }), tag).stufe).toBe(2)
    expect(mahnStufe(r({ due_date: '2026-11-10' }), tag).stufe).toBe(3)
    expect(zuZahlen(r({ open_amount: null }))).toBe(595)
    expect(erinnerung(r({}), tag)).toMatch(/RE1 über 595,00\s€ war am 26\.12\.2026/)
    expect(erinnerung(r({ due_date: '2026-11-10' }), tag)).toContain('04.01.2027')
  })
})
