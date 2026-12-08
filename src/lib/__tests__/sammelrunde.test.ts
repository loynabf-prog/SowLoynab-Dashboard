import { describe, expect, it } from 'vitest'
import { sammelPlan, type Vorgabe } from '../schnitt'

const g = (id: string, extra: Partial<Vorgabe> = {}): Vorgabe => ({
  id, client_id: 'k', serie: null, text: id, referenz_video_id: null, referenz_sekunde: null, automatisch: true, created_at: '', ...extra,
})
const v = (id: string, extra: Record<string, unknown> = {}) => ({
  id, title: `MHZ S1 – ${id}`, client_id: 'k', status: 'todo', produktion_stufe: 'pruefung', vorschau_version: 2, ...extra,
})

describe('sammelPlan', () => {
  it('schickt offene Vorgaben nur an wartende Videos und nennt Uebersprungene', () => {
    const videos = [
      v('a'),
      v('b', { produktion_stufe: 'fertig' }),
      v('c'),
      v('d'),
      v('e'),
      v('ref'),
      v('f', { produktion_stufe: 'feinschliff' }),
      v('t', { status: 'ready' }),
      v('p', { status: 'planned' }),
    ]
    const vorgaben = [g('musik', { referenz_video_id: 'ref' }), g('bild')]
    const plan = sammelPlan(
      videos, vorgaben,
      new Map([['e', new Set(['musik', 'bild'])], ['a', new Set(['musik'])]]),
      new Set(['c']),
      new Map([['d', 2]]),
    )
    expect(plan.senden.map((s) => [s.v.id, s.vorgaben.map((x) => x.id)])).toEqual([['a', ['bild']], ['ref', ['bild']], ['t', ['musik', 'bild']]])
    expect(plan.uebersprungen.map((s) => [s.v.id, s.grund])).toEqual([['c', 'Auftrag läuft schon'], ['d', '2 eigene Korrekturen noch nicht abgeschickt']])
  })

  it('ignoriert nicht-automatische Vorgaben und fremde Kunden', () => {
    const plan = sammelPlan([v('a'), v('x', { client_id: 'z' })], [g('m', { automatisch: false }), g('b')], new Map(), new Set(), new Map())
    expect(plan.senden.map((s) => s.v.id)).toEqual(['a'])
  })
})
