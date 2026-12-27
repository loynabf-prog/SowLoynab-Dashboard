import { describe, expect, it } from 'vitest'
import { ablaeufe, automatikSatz, leerGelaufen, type AutomatikEingang } from '../automatik'

const jetzt = Date.parse('2026-12-22T14:00:00Z')
const vor = (h: number) => new Date(jetzt - h * 3600_000).toISOString()
const gut = (job: string, h = 2) => ({ job, last_ok: vor(h), last_error: null, detail: null })
const alle = ['metricool-sync', 'portal-einplanen', 'posts-abgleich', 'fetch-post-links', 'refresh-stats', 'refresh-account-stats', 'lexware-sync'].map((j) => gut(j))
const e = (p: Partial<AutomatikEingang> = {}): AutomatikEingang => ({ jetzt, status: alle, auftraege: [], eingeplant: 4, ...p })
const ersetzt = (job: string, p: object) => alle.map((s) => (s.job === job ? { ...s, ...p } : s))

describe('ablaeufe', () => {
  it('alles gruen', () => {
    expect(automatikSatz(ablaeufe(e()))).toBe('Alles läuft von selbst.')
  })
  it('ein Lauf ohne Ergebnis ist kein Erfolg', () => {
    expect(leerGelaufen('0 aktualisiert von 36 fälligen (275 insgesamt mit Link)')).toBe(36)
    expect(leerGelaufen('0 aktualisiert von 0 fälligen')).toBeNull()
    const a = ablaeufe(e({ status: ersetzt('refresh-stats', { detail: '0 aktualisiert von 36 fälligen (275 insgesamt mit Link)' }) }))
    expect(a[0]).toMatchObject({ key: 'refresh-stats', ok: false, stand: 'Lief, hat aber keins von 36 Videos geschafft' })
  })
  it('Apify-Limit wird beim Namen genannt, ohne Fehlertext', () => {
    const a = ablaeufe(e({ status: ersetzt('posts-abgleich', { last_error: 'x: Apify 403 Monthly usage hard limit exceeded' }) }))
    expect(a[0].hilfe).toContain('Monatslimit bei Apify')
    expect(a[0].stand).toBe('Steht still')
  })
  it('zu alt heisst ueberfaellig, aber Links duerfen ruhen', () => {
    expect(ablaeufe(e({ status: ersetzt('metricool-sync', { last_ok: vor(30) }) }))[0]).toMatchObject({ key: 'metricool-sync', stand: 'Überfällig' })
    expect(ablaeufe(e({ status: ersetzt('fetch-post-links', { last_ok: vor(300) }) })).every((x) => x.ok)).toBe(true)
  })
  it('haengende Auftraege stehen oben, erledigte zaehlen nie', () => {
    const a = ablaeufe(e({ auftraege: [
      { status: 'offen', chat_status: null, created_at: vor(60) },
      { status: 'uebergeben', chat_status: 'fehler', created_at: vor(1) },
      { status: 'erledigt', chat_status: 'fertig', created_at: vor(90) },
      { status: 'laeuft', chat_status: null, created_at: vor(1) },
    ] }))
    expect(a[0]).toMatchObject({ key: 'schnitt', stand: '2 Aufträge hängen' })
    expect(automatikSatz(a)).toBe('Ein Ablauf steht.')
  })
})
