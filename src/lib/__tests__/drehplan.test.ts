import { describe, expect, it } from 'vitest'
import { drehFrage, drehVorschlaege, feiertag, freieFenster, type DTermin } from '../drehplan'
import type { KundenLage } from '../pilot'

const tag = '2027-01-04' // Montag
const t = (starts_on: string, a: string | null, z: string | null, x: Partial<DTermin> = {}): DTermin => ({ starts_on, ends_on: null, starts_at: a, ends_at: z, member_ids: [], ...x })
const l = (id: string, fehlt: number, x: Partial<KundenLage['kunde']> = {}, y: Partial<KundenLage> = {}) => ({ fehlt, vorrat: 0, bedarf: fehlt, pausiert: false, kunde: { client_id: id, name: id, logo_url: null, client_type: 'zahlend', contract_end: null, naechster_drehtag: null, ...x }, ...y }) as unknown as KundenLage

it('Feiertage in NRW', () => {
  expect(['2026-12-25', '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-06', '2027-05-17', '2027-05-27'].every(feiertag)).toBe(true)
  expect(feiertag('2027-01-06')).toBe(false)
})

describe('freieFenster', () => {
  it('nimmt den Nachmittag, sonst eine andere Zeit, sonst keinen', () => {
    expect(freieFenster([], tag, 1)).toEqual([{ datum: tag, von: '14:00', bis: '17:00' }])
    expect(freieFenster([t(tag, '16:00', '18:00')], tag, 1)[0].von).toBe('11:00')
    expect(freieFenster([t(tag, '11:30', '17:00')], tag, 1)).toEqual([])
  })
  it('lässt eine halbe Stunde Luft', () => {
    expect(freieFenster([t(tag, '12:00', '13:45')], tag, 1)[0].von).toBe('15:00')
  })
  it('Sonntag, ganztägig, mehrtägig und schon ein Dreh fallen raus', () => {
    expect(freieFenster([], '2027-01-10', 1)).toEqual([])
    expect(freieFenster([t(tag, null, null)], tag, 1)).toEqual([])
    expect(freieFenster([t('2027-01-01', null, null, { ends_on: '2027-01-05' })], tag, 1)).toEqual([])
    expect(freieFenster([t(tag, '08:00', '09:00', { kind: 'dreh' })], tag, 1)).toEqual([])
  })
})

describe('drehVorschlaege', () => {
  it('nur wer wirklich einen Dreh braucht, jeder an einem anderen Tag', () => {
    const v = drehVorschlaege([l('a', 10), l('b', 8), l('wenig', 2), l('pause', 9, {}, { pausiert: true }), l('hat', 9, { naechster_drehtag: '2027-01-20' }), l('wir', 7, { client_type: 'eigen' })], [], tag)
    // eigene Accounts zaehlen seit 23.12.2026 wie jeder Kunde
    expect(v.map((x) => x.clientId)).toEqual(['a', 'b', 'wir'])
    expect(v[0].tage[0].datum).toBe('2027-01-08')
    expect(v[1].tage[0].datum).not.toBe(v[0].tage[0].datum)
    expect(v[0].tage).toHaveLength(3)
  })
  it('wer am dünnsten versorgt ist, kommt zuerst dran', () => {
    expect(drehVorschlaege([l('viel', 10, {}, { vorrat: 10, bedarf: 20 }), l('leer', 5)], [], tag)[0].clientId).toBe('leer')
  })
  it('höchstens 14 Videos, abgelaufener Vertrag wird gefragt', () => {
    const [v] = drehVorschlaege([l('a', 20, { contract_end: '2026-11-30' })], [], tag)
    expect(v.videos).toBe(14)
    expect(v.frage).toContain('30.11.')
  })
})

it('drehFrage nennt Tag und Uhrzeit', () => {
  expect(drehFrage({ datum: '2027-01-08', von: '14:00', bis: '17:00' })).toContain('Freitag, 8. Januar von 14 bis 17 Uhr')
})
