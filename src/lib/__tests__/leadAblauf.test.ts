import { describe, expect, it } from 'vitest'
import { ERSTKONTAKT, leadInfo, leitfaden, moeglich, nachKontakt, nachricht, nummer, stapel, vergeblicheVersuche, warumDran, type ALead } from '../leadAblauf'

const tag = '2026-12-22'
const l = (name: string, x: Partial<ALead> = {}): ALead => ({ id: name, name, stage: 'new', next_followup: null, phone: null, notes: null, handle_ig: null, website: null, contact_person: null, potential_fee: null, city: null, ...x })

describe('leadInfo', () => {
  it('nimmt die Google-Maps-Notiz auseinander', () => {
    const i = leadInfo('Italienisches Restaurant\nHammer Str. 1, 48153 Münster\n4.6 (1.234 Bewertungen)\nhttps://www.google.com/maps/place/x')
    expect(i).toMatchObject({ kategorie: 'Italienisches Restaurant', adresse: 'Hammer Str. 1, 48153 Münster', note: 4.6, bewertungen: 1234, rest: '' })
    expect(i.maps).toContain('google')
  })
  it('laesst eigene Notizen in Ruhe', () => {
    expect(leadInfo('Will im Januar starten\nBudget klein')).toMatchObject({ kategorie: null, note: null, rest: 'Will im Januar starten\nBudget klein' })
    expect(leadInfo(null).rest).toBe('')
  })
})

describe('nachKontakt', () => {
  it('nicht erreicht: 2, 4, 7 Tage, dann lange Ruhe', () => {
    const wann = [0, 1, 2, 3].map((n) => nachKontakt({ stage: 'contacted' }, 'nicht_erreicht', n, tag).patch.next_followup)
    expect(wann).toEqual(['2026-12-24', '2026-12-26', '2026-12-29', '2027-02-20'])
  })
  it('neuer Lead wird "kontaktiert" und zaehlt als Erstkontakt', () => {
    const r = nachKontakt({ stage: 'new' }, 'nicht_erreicht', 0, tag)
    expect(r.patch.stage).toBe('contacted')
    expect(r.text.startsWith(ERSTKONTAKT)).toBe(true)
    expect(nachKontakt({ stage: 'talking' }, 'nicht_erreicht', 0, tag)).toMatchObject({ patch: { stage: 'talking' }, text: 'nicht erreicht' })
  })
  it('Zusage und Absage beenden den Ablauf; Interesse wirft ein Angebot nicht zurueck', () => {
    expect(nachKontakt({ stage: 'offer' }, 'zusage', 0, tag).patch).toEqual({ stage: 'won', next_followup: null })
    expect(nachKontakt({ stage: 'new' }, 'absage', 0, tag).patch).toEqual({ stage: 'lost', next_followup: null })
    expect(nachKontakt({ stage: 'offer' }, 'interesse', 0, tag).patch.stage).toBe('offer')
  })
  it('zaehlt nur vergebliche Versuche am Stueck', () => {
    expect(vergeblicheVersuche(['nicht erreicht', `${ERSTKONTAKT}nicht erreicht`])).toBe(2)
    expect(vergeblicheVersuche(['nicht erreicht', 'Interesse', 'nicht erreicht'])).toBe(1)
    expect(vergeblicheVersuche([])).toBe(0)
  })
})

describe('stapel', () => {
  const maps = (n: number) => `Restaurant\nWeg 1, 48143 Münster\n4.5 (${n} Bewertungen)\nhttps://google.com/maps/x`
  const leads = [
    l('klein', { phone: '1', notes: maps(20) }), l('gross', { phone: '1', notes: maps(900) }), l('ohne Nummer', { notes: maps(5000) }), l('mittel', { phone: '1', notes: maps(200) }),
    l('gespraech', { stage: 'talking', next_followup: '2026-11-20' }), l('angebot', { stage: 'offer', next_followup: '2026-12-22' }),
    l('spaeter', { stage: 'contacted', next_followup: '2026-12-30' }), l('vergessen', { stage: 'contacted' }), l('weg', { stage: 'lost' }),
  ]
  it('Angebote und Gespraeche zuerst, dann hoechstens drei neue, beste zuerst', () => {
    const s = stapel(leads, tag)
    expect(s.dran.map((x) => x.name)).toEqual(['angebot', 'gespraech', 'vergessen', 'gross', 'mittel', 'klein'])
    expect(s.warten.map((x) => x.name)).toEqual(['ohne Nummer'])
    expect(s.geplant.map((x) => x.name)).toEqual(['spaeter'])
  })
  it('heute schon kontaktierte neue Leads verkleinern den Stapel, damit er leer wird', () => {
    expect(stapel(leads, tag, 3).dran.map((x) => x.name)).toEqual(['angebot', 'gespraech', 'vergessen'])
    expect(stapel(leads, tag, 9).dran).toHaveLength(3)
  })
  it('sagt, warum jemand dran ist', () => {
    expect(warumDran({ stage: 'new', next_followup: null }, tag)).toBe('Erster Anruf')
    expect(warumDran({ stage: 'talking', next_followup: '2026-12-20' }, tag)).toBe('Dranbleiben, seit 2 Tagen fällig')
    expect(warumDran({ stage: 'offer', next_followup: tag }, tag)).toBe('Zum Angebot nachfragen')
  })
})

describe('Kontakt', () => {
  it('Nummern fuer Anruf und WhatsApp', () => {
    expect(nummer('0251 123456')).toEqual({ tel: '+49251123456', wa: '49251123456' })
    expect(nummer('+49 (0)251 123456')).toEqual({ tel: '+49251123456', wa: '49251123456' })
    expect(nummer('0049 251 123456')?.wa).toBe('49251123456')
    expect(nummer('–')).toBeNull()
    expect(nummer('0251/123456')?.wa).toBe('49251123456')
    expect(nummer('0251 / 123456')?.wa).toBe('49251123456')
    expect(nummer('0170 / 1234567')?.wa).toBe('491701234567')
    expect(nummer('0049 251 / 123456')?.wa).toBe('49251123456')
    expect(nummer('+49 (0) 251 / 123456')?.wa).toBe('49251123456')
    expect(nummer('0251 123456/0170 1234567')?.wa).toBe('49251123456')
    expect(nummer('0251 123456 / 0170 1234567')?.wa).toBe('49251123456')
    expect(nummer('0251 123456, 0170 1234567')?.wa).toBe('49251123456')
    expect(nummer('170 1234567')?.wa).toBe('491701234567')
    expect(nummer('49 170 1234567')?.wa).toBe('491701234567')
  })
  it('Als Karte zaehlt nur eine echte Google-Adresse', () => {
    expect(leadInfo('https://maps.google.com/?cid=1').maps).toBe('https://maps.google.com/?cid=1')
    expect(leadInfo('https://maps.app.goo.gl/abc').maps).toBe('https://maps.app.goo.gl/abc')
    expect(leadInfo('https://www.google.de/maps/place/x').maps).toBe('https://www.google.de/maps/place/x')
    expect(leadInfo('https://evil.example/?x=google').maps).toBeNull()
    expect(leadInfo('https://google.evil.example/').maps).toBeNull()
  })
  it('kalte Leads bekommen einen Leitfaden, aber keine fertige Nachricht', () => {
    expect(nachricht(l('A'), 'Fassie')).toBeNull()
    expect(nachricht(l('A', { stage: 'contacted' }), 'Fassie')).toBeNull()
    expect(leitfaden(l('Trattoria'), 'Fassie').join(' ')).toContain('Trattoria')
    expect(nachricht(l('A', { stage: 'offer', contact_person: 'Mia Muster' }), 'Lion')).toContain('Moin Mia, hier ist Lion')
  })
  it('Angebot und Zusage gibt es erst nach dem ersten Gespraech', () => {
    expect(moeglich('new')).not.toContain('zusage')
    expect(moeglich('offer')).toContain('zusage')
  })
})
