import { describe, expect, it } from 'vitest'
import { nachAenderung, wannText, zuletztGeaendert } from '../schnitt'

const v = (id: string, updated_at: string | null, produktion_stufe: string | null = 'pruefung', vorschau_am: string | null = null) =>
  ({ id, title: id, status: 'todo', produktion_stufe, updated_at, vorschau_am })

describe('Kürzlich geändert', () => {
  it('nimmt die neueste Zeit aus Video, Vorschau und Korrektur', () => {
    const k = new Map([['a', '2026-12-30T10:00:00+00:00']])
    expect(zuletztGeaendert(v('a', '2026-12-29T10:00:00Z', 'pruefung', '2026-12-28T10:00:00Z'), k)).toBe(Date.parse('2026-12-30T10:00:00Z'))
    expect(zuletztGeaendert(v('b', null), k)).toBe(0)
  })
  it('stellt das zuletzt korrigierte Video nach oben', () => {
    const liste = [v('alt', '2026-12-20T10:00:00Z'), v('neu', '2026-12-30T10:00:00Z')]
    expect(nachAenderung(liste, new Map()).map((x) => x.id)).toEqual(['neu', 'alt'])
    expect(nachAenderung(liste, new Map([['alt', '2026-12-31T10:00:00Z']])).map((x) => x.id)).toEqual(['alt', 'neu'])
  })
  it('laesst Sammel-Eintragungen ohne Schnitt nicht vordraengeln', () => {
    const liste = [v('idee', '2026-12-31T10:00:00Z', null), v('schnitt', '2026-12-20T10:00:00Z')]
    expect(nachAenderung(liste, new Map()).map((x) => x.id)).toEqual(['schnitt', 'idee'])
  })
  it('sagt, wann es war', () => {
    const jetzt = Date.parse('2026-12-31T12:00:00Z')
    const t = (iso: string) => wannText(Date.parse(iso), jetzt)
    expect(t('2026-12-31T11:59:40Z')).toBe('gerade eben')
    expect(t('2026-12-31T11:55:00Z')).toBe('vor 5 Min.')
    expect(t('2026-12-31T08:30:00Z')).toBe('vor 3 Std.')
    expect(t('2026-12-30T20:00:00Z')).toBe('gestern')
    expect(t('2026-12-20T10:00:00Z')).toBe('am 20.12.')
  })
})
