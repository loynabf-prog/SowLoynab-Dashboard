import { describe, expect, it } from 'vitest'
import { monatsRaster, postTage, tagFarbe, ungesichert, type KKunde, type KUpload, type KVideo } from '../postKalender'

const k = (id: string, x: Partial<KKunde> = {}): [string, KKunde] => [id, { id, name: id, client_type: 'zahlend', brand_color: null, metricool_brand_id: 'm', ...x }]
const kunden = new Map([k('mit'), k('ohne', { metricool_brand_id: null }), k('ehren', { client_type: 'referenz' })])
const v = (id: string, client_id: string, x: Partial<KVideo> = {}): KVideo => ({ id, client_id, title: id, status: 'planned', scheduled_date: '2026-12-28', ...x })
const u = (video_id: string | null, status: string, x: Partial<KUpload> = {}): KUpload => ({ metricool_id: `u-${video_id}-${status}`, client_id: 'mit', video_id, datum: '2026-12-28', uhrzeit: '18:00', status, titel: 'x', ...x })
const eins = (vid: KVideo, ups: KUpload[] = []) => postTage([vid], ups, kunden).get('2026-12-28')![0]

describe('postTage', () => {
  it('eingeplant ist nur, was in Metricool wirklich geplant ist', () => {
    expect(eins(v('a', 'mit'), [u('a', 'geplant')]).zustand).toBe('eingeplant')
    expect(eins(v('a', 'mit'), [u('a', 'entwurf')])).toMatchObject({ zustand: 'offen', grund: 'Liegt in Metricool nur als Entwurf' })
    expect(eins(v('a', 'mit'), [u('a', 'fehler'), u('a', 'geplant')]).zustand).toBe('offen')
    expect(eins(v('a', 'mit', { prep_scheduled: true }))).toMatchObject({ zustand: 'offen', grund: 'Fehlt in Metricool' })
  })
  it('ohne Metricool-Konto zählt das Häkchen im CRM', () => {
    expect(eins(v('a', 'ohne')).zustand).toBe('eingeplant')
    expect(eins(v('a', 'ohne', { status: 'ready' })).zustand).toBe('offen')
  })
  it('veröffentlicht gilt erst mit passender Caption als gepostet', () => {
    const caption = 'Hattest du auch Angst vor dem Ludgerikreisel und so weiter'
    expect(eins(v('a', 'mit', { caption }), [u('a', 'veroeffentlicht', { titel: caption.slice(0, 40) })]).zustand).toBe('gepostet')
    expect(eins(v('a', 'mit', { caption }), [u('a', 'veroeffentlicht', { titel: 'Etwas ganz anderes als geplant war' })]).zustand).toBe('offen')
  })
  it('Metricool-Posts ohne CRM-Video tauchen auf, Entwürfe nicht', () => {
    const t = postTage([], [u(null, 'geplant'), u(null, 'entwurf')], kunden).get('2026-12-28')!
    expect(t).toHaveLength(1)
    expect(t[0].videoId).toBeNull()
  })
})

describe('Farbe und Lücken', () => {
  const tage = postTage([v('a', 'mit'), v('b', 'ehren', { scheduled_date: '2026-12-29' }), v('c', 'ohne', { scheduled_date: '2026-12-30' })], [], kunden)
  it('rot nur bei zahlenden Kunden', () => {
    expect(['28', '29', '30', '31'].map((t) => tagFarbe(tage.get(`2026-12-${t}`)))).toEqual(['rot', 'gelb', 'gruen', 'leer'])
  })
  it('ungesichert in Reihenfolge und im Zeitraum', () => {
    expect(ungesichert(tage, '2026-12-22', '2026-12-31').map((e) => e.key)).toEqual(['a', 'b'])
    expect(ungesichert(tage, '2026-12-29', '2026-12-31').map((e) => e.key)).toEqual(['b'])
  })
})

it('monatsRaster beginnt montags und deckt den Monat', () => {
  const r = monatsRaster('2026-12')
  expect(r[0]).toBe('2026-11-30')
  expect(r.length % 7).toBe(0)
  expect(r).toContain('2026-12-31')
  expect(monatsRaster('2027-02')).toHaveLength(28)
})
