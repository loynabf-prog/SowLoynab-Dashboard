import { describe, expect, it } from 'vitest'
import { aktionVon, nachAktion, titelOhneAktion } from '../schnitt'

const v = (title: string | null, status = 'todo', produktion_stufe: string | null = null) =>
  ({ title, status, produktion_stufe, schnitt_in_arbeit: null, vorschau_version: null, vorschau_pfad: null, dropbox_pfad: null })

describe('Aktionen in der Schnitt-Liste', () => {
  it('liest die Aktion aus dem Titel', () => {
    expect(aktionVon('MHZ S1 – Elben')).toBe('Samstag 1')
    expect(aktionVon('MHZ – Gesamtfilm (alle Samstage)')).toBe('Alle Samstage')
    expect(aktionVon('Beauty Day 16.12. – Hauptvideo')).toBe('Beauty Day 16.12.')
    expect(aktionVon('Biano')).toBeNull()
    expect(aktionVon(null)).toBeNull()
  })
  it('kuerzt den Titel nur, wenn eine Aktion davor steht', () => {
    expect(titelOhneAktion('MHZ S2 – Bei Memo')).toBe('Bei Memo')
    expect(titelOhneAktion('Biano')).toBe('Biano')
  })
  it('sortiert Samstage zuerst, Rest ans Ende, und zaehlt den Stand', () => {
    const g = nachAktion([v('Biano'), v('Beauty Day – Film'), v('MHZ S2 – A'), v('MHZ – Gesamtfilm'), v('MHZ S1 – B', 'ready', 'fertig'), v('MHZ S1 – C', 'todo', 'pruefung'), v('MHZ S1 – D', 'posted', 'fertig')])
    expect(g.map((x) => x.name)).toEqual(['Samstag 1', 'Samstag 2', 'Alle Samstage', 'Beauty Day', null])
    expect(g[0]).toMatchObject({ fertig: 2, vorschau: 1, laeuft: 0, offen: 0 })
    expect(g[0].videos[0].title).toBe('MHZ S1 – C')
  })
})
