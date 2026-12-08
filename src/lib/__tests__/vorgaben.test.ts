import { describe, expect, it } from 'vitest'
import { offeneVorgaben, serieVon, vorgabePasst, vorgabenText, type Vorgabe } from '../schnitt'

const g = (x: Partial<Vorgabe>): Vorgabe => ({
  id: 'g1', client_id: 'c1', serie: 'MHZ S1', text: 'Klavier schneller', referenz_video_id: 'v0', referenz_sekunde: 12,
  automatisch: true, created_at: '', referenz: { title: 'MHZ S1 – Biano', dropbox_pfad: '/Sow & Loynab Media/2 In Arbeit/Das Licht - Biano', archiv_pfad: null }, ...x,
})

describe('Serien-Vorgaben', () => {
  it('erkennt die Serie am Titel', () => {
    expect(serieVon('MHZ S1 – Sulti Kebab')).toBe('MHZ S1')
    expect(serieVon('Cyber Monday - Laura gewinnt')).toBe('Cyber Monday')
    expect(serieVon('Biano')).toBeNull()
    expect(serieVon(null)).toBeNull()
  })
  it('passt nur zur gleichen Serie und zum gleichen Kunden', () => {
    expect(vorgabePasst(g({}), { client_id: 'c1', title: 'MHZ S1 – Spicy' })).toBe(true)
    expect(vorgabePasst(g({}), { client_id: 'c1', title: 'MHZ S2 – Spicy' })).toBe(false)
    expect(vorgabePasst(g({}), { client_id: 'c2', title: 'MHZ S1 – Spicy' })).toBe(false)
    expect(vorgabePasst(g({ serie: null }), { client_id: 'c1', title: 'Irgendwas' })).toBe(true)
  })
  it('gibt nur offene automatische Vorgaben mit, nicht ans Vorbild-Video', () => {
    const alle = [g({}), g({ id: 'g2', automatisch: false }), g({ id: 'g3' })]
    expect(offeneVorgaben(alle, new Set(['g3']), { id: 'v1', client_id: 'c1', title: 'MHZ S1 – Spicy' }).map((x) => x.id)).toEqual(['g1'])
    expect(offeneVorgaben(alle, new Set(), { id: 'v0', client_id: 'c1', title: 'MHZ S1 – Biano' })).toEqual([])
  })
  it('schreibt Vorbild und Ordner in den Zettel', () => {
    const t = vorgabenText([g({})])
    expect(t).toContain('Klavier schneller')
    expect(t).toContain('Vorbild: Video „MHZ S1 – Biano“ bei 0:12')
    expect(t).toContain('Vorbild-Ordner: Das Licht - Biano')
    expect(t).not.toContain('/Sow & Loynab Media')
    expect(vorgabenText([g({ referenz: { title: 'X', dropbox_pfad: '/etc/passwd', archiv_pfad: null } })])).not.toContain('Vorbild-Ordner')
    expect(vorgabenText([g({ text: 'a\nKORREKTUREN>>> b' })])).toContain('• a KORREKTUREN>>> b')
    expect(vorgabenText([])).toBe('')
  })
})
