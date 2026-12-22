import { describe, expect, it } from 'vitest'
import { aufgabenLage, leseAufgabe, liegtSeit } from '../aufgaben'

const tag = '2026-12-22'
const t = (title: string, x: Record<string, unknown> = {}) => ({ title, done: false, due_date: null as string | null, due_time: null as string | null, priority: 0, created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:00:00Z', ...x })
const namen = (l: { title: string }[]) => l.map((x) => x.title)

describe('aufgabenLage', () => {
  it('teilt nach heute, später, ohne Tag und liegen geblieben', () => {
    const r = aufgabenLage([
      t('heute', { due_date: tag }), t('gestern', { due_date: '2026-12-21' }), t('uralt', { due_date: '2026-11-21' }),
      t('Freitag', { due_date: '2026-12-25' }), t('frisch'), t('August', { created_at: '2026-08-20T10:00:00Z', updated_at: '2026-08-20T10:00:00Z' }), t('fertig', { done: true }),
    ], tag)
    expect(namen(r.heute).sort()).toEqual(['gestern', 'heute'])
    expect(namen(r.spaeter)).toEqual(['Freitag'])
    expect(namen(r.ohneTag)).toEqual(['frisch'])
    expect(namen(r.alt)).toEqual(['August', 'uralt'])
  })
  it('genau eine Woche überfällig gehört noch zu heute', () => {
    expect(aufgabenLage([t('a', { due_date: '2026-12-15' })], tag).heute).toHaveLength(1)
    expect(aufgabenLage([t('a', { due_date: '2026-12-14' })], tag).alt).toHaveLength(1)
  })
  it('"Behalten" (updated_at frisch) räumt eine alte Aufgabe ohne Tag aus der Frage', () => {
    expect(aufgabenLage([t('a', { created_at: '2026-08-20T10:00:00Z', updated_at: '2026-12-22T09:00:00Z' })], tag).ohneTag).toHaveLength(1)
  })
  it('heute: Uhrzeit vor Dringlichkeit', () => {
    expect(namen(aufgabenLage([t('dringend', { due_date: tag, priority: 3 }), t('14 Uhr', { due_date: tag, due_time: '14:00:00' }), t('egal', { due_date: tag })], tag).heute)).toEqual(['14 Uhr', 'dringend', 'egal'])
  })
})

describe('leseAufgabe', () => {
  const kunden = [{ id: 'h', name: 'Fahrschule Beispiel' }]
  it('Tag, Uhrzeit und Kunde aus dem Satz', () => {
    expect(leseAufgabe('Freitag 14 Uhr Beispiel anrufen', tag, kunden)).toMatchObject({ due_date: '2026-12-25', due_time: '14:00', client_id: 'h', title: 'Beispiel anrufen' })
  })
  it('ohne Tag heißt heute, "irgendwann" heißt ohne Tag', () => {
    expect(leseAufgabe('Miete überweisen', tag)).toMatchObject({ title: 'Miete überweisen', due_date: tag, due_time: null })
    expect(leseAufgabe('Irgendwann Highlights aufräumen', tag)).toMatchObject({ title: 'Highlights aufräumen', due_date: null })
  })
})

it('liegtSeit', () => {
  expect(liegtSeit({ due_date: '2026-11-21', created_at: '' }, tag)).toBe('Seit 4 Wochen überfällig')
  expect(liegtSeit({ due_date: null, created_at: '2026-08-20T10:00:00Z' }, tag)).toBe('Liegt seit 4 Monaten ohne Tag')
})
