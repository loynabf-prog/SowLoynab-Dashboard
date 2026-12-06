import { describe, it, expect } from 'vitest'
import { leseTermin } from '../terminText'

// Sonntag, 6.12.2026
const heute = '2026-12-06'
const kunden = [{ id: 'h', name: 'Fahrschule Hajo' }, { id: 's', name: 'Shaku Maku' }, { id: 'f2', name: 'Fahrschule Nord' }]
const l = (t: string) => leseTermin(t, { heute, kunden })

describe('leseTermin', () => {
  it('Uhrzeit ohne Ende = eine Stunde', () => {
    expect(l('14 Uhr Zahnarzt')).toMatchObject({ start: '14:00', ende: '15:00', titel: 'Zahnarzt' })
    expect(l('Zahnarzt um 9:30')).toMatchObject({ start: '09:30', ende: '10:30', titel: 'Zahnarzt' })
    expect(l('Zahnarzt 14.30 Uhr')).toMatchObject({ start: '14:30', ende: '15:30', titel: 'Zahnarzt' })
  })
  it('von-bis', () => {
    expect(l('14-16 Uhr Dreh Hajo')).toMatchObject({ start: '14:00', ende: '16:00', clientId: 'h', dreh: true, titel: 'Dreh Hajo' })
    expect(l('Meeting von 9 bis 11:30')).toMatchObject({ start: '09:00', ende: '11:30', titel: 'Meeting' })
    expect(l('10:00-10:45 Call')).toMatchObject({ start: '10:00', ende: '10:45', titel: 'Call' })
  })
  it('kleine Stunden sind nachmittags, halb drei auch', () => {
    expect(l('um 3 Kaffee')).toMatchObject({ start: '15:00', ende: '16:00', titel: 'Kaffee' })
    expect(l('halb 3 Friseur')).toMatchObject({ start: '14:30', ende: '15:30', titel: 'Friseur' })
    expect(l('um 8 Frühstück')).toMatchObject({ start: '08:00' })
    expect(l('abends um 8 Essen')).toMatchObject({ start: '20:00', titel: 'Essen' })
  })
  it('Dauer', () => {
    expect(l('15 Uhr Workshop 2 Stunden')).toMatchObject({ start: '15:00', ende: '17:00', titel: 'Workshop' })
    expect(l('15 Uhr Call 30 min')).toMatchObject({ ende: '15:30', titel: 'Call' })
    expect(l('15 Uhr Schnitt 1,5 Std')).toMatchObject({ ende: '16:30' })
  })
  it('Tag', () => {
    expect(l('morgen 10 Uhr Bank')).toMatchObject({ datum: '2026-12-07', start: '10:00', titel: 'Bank' })
    expect(l('Mittwoch 14 Uhr Abstimmung')).toMatchObject({ datum: '2026-12-09', titel: 'Abstimmung' })
    expect(l('am Freitag um 12 Mittagessen mit Shaku Maku')).toMatchObject({ datum: '2026-12-11', start: '12:00', clientId: 's', titel: 'Mittagessen mit Shaku Maku' })
    expect(l('am 12.12. um 18 Uhr Weihnachtsfeier')).toMatchObject({ datum: '2026-12-12', start: '18:00', titel: 'Weihnachtsfeier' })
    expect(l('3.1. Kickoff')).toMatchObject({ datum: '2027-01-03', titel: 'Kickoff' })
    expect(l('15. Januar Steuerberater 11 Uhr')).toMatchObject({ datum: '2027-01-15', start: '11:00', titel: 'Steuerberater' })
    expect(l('übermorgen 16 Uhr Friseur')).toMatchObject({ datum: '2026-12-08', start: '16:00', titel: 'Friseur' })
    expect(l('Workshop um 10 für 2 Stunden')).toMatchObject({ start: '10:00', ende: '12:00', titel: 'Workshop' })
    expect(l('nächsten Sonntag Brunch')).toMatchObject({ datum: '2026-12-13', titel: 'Brunch' })
  })
  it('Kunde: eindeutiges Wort reicht, Allerweltswort nicht', () => {
    expect(l('Termin mit Hajo').clientId).toBe('h')
    expect(l('Fahrschule besuchen').clientId).toBeUndefined()
    expect(l('Zahnarzt').clientId).toBeUndefined()
  })
  it('ohne Zeit bleibt alles leer, Titel unveraendert', () => {
    expect(l('Geburtstag Mama')).toEqual({ titel: 'Geburtstag Mama', dreh: false })
    expect(l('Top 10 Liste schreiben')).toMatchObject({ titel: 'Top 10 Liste schreiben' })
    expect(l('Top 10 Liste schreiben').start).toBeUndefined()
  })
})
