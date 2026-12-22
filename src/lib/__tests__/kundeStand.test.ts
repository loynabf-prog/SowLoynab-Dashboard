import { describe, expect, it } from 'vitest'
import { kundeStand, type StandEingang } from '../kundeStand'

const e = (p: Partial<StandEingang> = {}): StandEingang => ({ heute: '2026-12-22', client_type: 'vertrag', pausiert: false, contract_end: '2027-06-30', mengen: new Map([['2026-12', 15], ['2027-01', 12]]), drehtage: [], ...p })
const z = (x: StandEingang, k: string) => kundeStand(x).find((r) => r.key === k)

describe('kundeStand', () => {
  it('alles da: ruhig', () => {
    const r = kundeStand(e())
    expect(r.some((x) => x.warnt)).toBe(false)
    expect(z(e(), 'monat')).toMatchObject({ name: 'Januar', text: '12 Videos geplant' })
    expect(z(e(), 'vertrag')!.text).toBe('Läuft bis 30.6.2027')
  })
  it('abgelaufener Vertrag und fehlender Monat warnen', () => {
    const x = e({ contract_end: '2026-11-30', mengen: new Map([['2026-12', 15]]) })
    expect(z(x, 'vertrag')).toMatchObject({ warnt: true, text: 'Seit 30.11. ausgelaufen' })
    expect(z(x, 'monat')).toMatchObject({ warnt: true, name: 'Januar', monat: '2027-01', text: 'Noch kein Plan' })
  })
  it('der laufende Monat geht vor, und Anfang des Monats draengt der naechste nicht', () => {
    expect(z(e({ mengen: new Map() }), 'monat')).toMatchObject({ monat: '2026-12', warnt: true })
    expect(z(e({ heute: '2026-12-03', mengen: new Map([['2026-12', 15]]) }), 'monat')).toMatchObject({ monat: '2026-12', warnt: false, text: '15 Videos geplant' })
  })
  it('0 heisst bewusst nicht dabei, Pause heisst still', () => {
    expect(z(e({ mengen: new Map([['2026-12', 1], ['2027-01', 0]]) }), 'monat')!.text).toBe('Nicht dabei')
    expect(kundeStand(e({ pausiert: true }))).toEqual([])
  })
  it('nimmt den naechsten Dreh, nicht den vergangenen', () => {
    expect(z(e({ drehtage: ['2026-12-01', '2027-01-20', '2027-01-08'] }), 'dreh')!.text).toBe('8.1.')
  })
})
