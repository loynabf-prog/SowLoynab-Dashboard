import { describe, expect, it } from 'vitest'
import { bauePipeline, phaseVon, type PVideo } from '../pipeline'

const K = { name: 'Hajo', client_type: 'zahlend', monthly_quota: 4, active: true }
const v = (id: string, x: Partial<PVideo> = {}): PVideo => ({ id, title: id, client_id: 'k1', status: 'todo', scheduled_date: null, clients: K, ...x })

describe('phaseVon', () => {
  it('ordnet jede Stufe genau einmal zu', () => {
    expect(phaseVon(v('a'))).toBe('idee')
    expect(phaseVon(v('a', { script: 'Hook: Wusstest du, dass man hier nicht parken darf?' }))).toBe('skript')
    expect(phaseVon(v('a', { prep_shot: true }))).toBe('gedreht')
    expect(phaseVon(v('a', { produktion_stufe: 'roh' }))).toBe('schnitt')
    expect(phaseVon(v('a', { prep_shot: true }), 'offen')).toBe('schnitt')
    expect(phaseVon(v('a', { produktion_stufe: 'pruefung' }))).toBe('pruefen')
    expect(phaseVon(v('a', { produktion_stufe: 'feinschliff' }))).toBe('pruefen')
    expect(phaseVon(v('a', { produktion_stufe: 'fertig' }))).toBe('bereit')
    expect(phaseVon(v('a', { status: 'ready' }))).toBe('bereit')
    expect(phaseVon(v('a', { status: 'ready', produktion_stufe: 'pruefung' }))).toBe('pruefen')
    expect(phaseVon(v('a', { status: 'planned', produktion_stufe: 'fertig' }))).toBe('geplant')
    expect(phaseVon(v('a', { status: 'posted', produktion_stufe: 'pruefung' }))).toBe('gepostet')
  })
  it('ein laufender Änderungswunsch holt ein fertiges Video zurück in den Schnitt', () => {
    expect(phaseVon(v('a', { status: 'ready' }), 'laeuft')).toBe('schnitt')
  })
})

describe('bauePipeline', () => {
  const tag = '2026-12-06'
  const p = bauePipeline({
    tag,
    videos: [
      v('idee'),
      v('pruef1', { produktion_stufe: 'pruefung' }),
      v('pruef2', { produktion_stufe: 'pruefung', scheduled_date: '2026-12-09' }),
      v('plan', { status: 'planned', scheduled_date: '2026-12-08' }),
      v('post', { status: 'posted', posted_at: '2026-12-02T10:00:00Z' }),
      v('alt', { status: 'posted', posted_at: '2026-11-20T10:00:00Z' }),
      v('januar', { status: 'ready', scheduled_date: '2027-01-04' }),
      v('weg', { clients: { ...K, active: false } }),
      v('dreh', { shoot_event_id: 'e1', script: 'Ein ausreichend langes Skript für den Dreh.' }),
    ],
    termine: [
      { id: 'e1', title: 'Drehtag Hajo', kind: 'dreh', client_id: 'k1', planned_videos: 3, starts_on: '2026-12-10' },
      { id: 'e0', title: 'vorbei', kind: 'dreh', client_id: 'k1', starts_on: '2026-12-01' },
      { id: 'e2', title: 'Sport', kind: 'spiel', starts_on: '2026-12-07' },
    ],
    plaene: new Map([['k1', 6]]),
  })
  it('zählt Gepostetes nur im laufenden Monat und lässt inaktive Kunden weg', () => {
    expect(p.spalten.gepostet.map((k) => k.video.id)).toEqual(['post'])
    expect(p.karten.some((k) => k.video.id === 'weg')).toBe(false)
  })
  it('findet den Engpass und die Woche', () => {
    expect(p.engpass).toEqual({ phase: 'pruefen', anzahl: 2 })
    expect(p.dieseWoche).toBe(2)
  })
  it('rechnet je Kunde mit dem Monatsplan und ohne Videos aus späteren Monaten', () => {
    const z = p.kunden[0]
    expect(z.soll).toBe(6)
    expect(z.zaehlung.gepostet).toBe(1)
    expect(z.zaehlung.bereit).toBe(0)
    expect(z.sicher).toBe(2)
  })
  it('zeigt kommende Drehtage mit Videos und Skripten', () => {
    expect(p.drehtage.map((d) => d.termin.id)).toEqual(['e1'])
    expect(p.drehtage[0]).toMatchObject({ istDreh: true, videos: 1, mitSkript: 1, geplant: 3, inTagen: 4 })
  })

  it('Kunde mit Soll, aber ohne ein einziges Video bekommt trotzdem eine Zeile', () => {
    const p = bauePipeline({ videos: [], tag: '2026-12-06', kunden: [
      { id: 'leer', name: 'Leer', monthly_quota: 8, active: true },
      { id: 'pause', name: 'Pause', monthly_quota: 8, active: true, pausiert_seit: '2026-11-01' },
    ] })
    expect(p.kunden.map((z) => z.id)).toEqual(['leer'])
    expect(p.kunden[0].soll).toBe(8)
    expect(p.kunden[0].sicher).toBe(0)
  })

  it('Monatsplan mit Soll 0 (nicht dabei) schlaegt das Standard-Soll', () => {
    const p = bauePipeline({ videos: [], tag: '2026-12-06', plaene: new Map([['a', 0]]), kunden: [{ id: 'a', name: 'A', monthly_quota: 8, active: true }] })
    expect(p.kunden).toEqual([])
  })
})
