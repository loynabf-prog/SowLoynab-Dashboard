import { describe, it, expect } from 'vitest'
import { legeAus, konflikte, freieFenster, type Zeitblock } from '../ueberlappung'

const b = (id: string, a: number, z: number, seite: Zeitblock['seite']): Zeitblock => ({ id, a: a * 60, z: z * 60, seite })

describe('legeAus', () => {
  it('ohne Ueberschneidung bleibt jeder in seiner Spur', () => {
    const l = legeAus([b('a', 9, 10, 'links'), b('b', 9, 10, 'rechts'), b('c', 11, 12, 'beide')])
    expect(l.get('a')).toEqual({ left: 0, width: 50, konflikt: false })
    expect(l.get('b')).toEqual({ left: 50, width: 50, konflikt: false })
    expect(l.get('c')).toEqual({ left: 0, width: 100, konflikt: false })
  })
  it('zwei gleichzeitige Termine derselben Person stehen nebeneinander', () => {
    const l = legeAus([b('a', 14, 15, 'links'), b('b', 14, 15, 'links')])
    expect(l.get('a')).toEqual({ left: 0, width: 25, konflikt: true })
    expect(l.get('b')).toEqual({ left: 25, width: 25, konflikt: true })
  })
  it('Agentur-Termin und privater Termin teilen sich die Breite, keiner liegt drunter', () => {
    const l = legeAus([b('ag', 14, 16, 'beide'), b('ich', 15, 16, 'links')])
    expect(l.get('ich')).toEqual({ left: 0, width: 50, konflikt: true })
    expect(l.get('ag')).toEqual({ left: 50, width: 50, konflikt: true })
  })
  it('nacheinander in derselben Gruppe teilt sich eine Spalte', () => {
    const l = legeAus([b('lang', 9, 12, 'links'), b('x', 9, 10, 'links'), b('y', 10, 11, 'links')])
    expect(l.get('lang')!.width).toBe(25)
    expect(l.get('x')!.left).toBe(l.get('y')!.left)
  })
  it('angrenzend ist keine Ueberschneidung', () => {
    expect(konflikte([b('a', 9, 10, 'links'), b('b', 10, 11, 'links')])).toEqual([])
    expect(konflikte([b('a', 9, 10, 'links'), b('b', 9, 10, 'rechts')])).toEqual([])
    expect(konflikte([b('a', 9, 10, 'links'), b('b', 9, 10, 'beide')])).toHaveLength(1)
  })
})

describe('freieFenster', () => {
  const m = (a: number, z: number) => ({ a: a * 60, z: z * 60 })
  it('Luecken ab einer Stunde, egal wessen Termin dazwischen liegt', () => {
    expect(freieFenster([m(9, 10), m(9.5, 11), m(11.5, 12), m(15, 16)], 8 * 60, 20 * 60)).toEqual([m(8, 9), m(12, 15), m(16, 20)])
  })
  it('leerer Tag = ein grosses Fenster; voller Tag = keins', () => {
    expect(freieFenster([], 8 * 60, 20 * 60)).toEqual([m(8, 20)])
    expect(freieFenster([m(7, 21)], 8 * 60, 20 * 60)).toEqual([])
  })
})

