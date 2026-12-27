import { describe, expect, it } from 'vitest'
import { auftragStand, portalBereich, type PortalVideo, type Rueckmeldung } from '../portalStand'
import { nurDu, type NurDuEingang } from '../nurDu'

const v = (x: Partial<PortalVideo> = {}): PortalVideo => ({ id: 'a', status: 'ready', produktion_stufe: 'fertig', vorschau_version: 5, freigegeben_am: '2026-12-20T10:00:00Z', ...x })
const r = (art: string, am: string, version = 5): Rueckmeldung => ({ video_id: 'a', art, vorschau_version: version, created_at: am })
const WUNSCH = r('aenderung', '2026-12-21T10:00:00Z')

describe('portalBereich', () => {
  it('fertig und nicht eingeplant landet im Eingang', () => expect(portalBereich(v(), [])).toBe('ansehen'))
  it('ungepruefte Vorschauen sieht der Kunde nicht', () => {
    expect(portalBereich(v({ produktion_stufe: 'pruefung' }), [])).toBeNull()
    expect(portalBereich(v({ status: 'todo', produktion_stufe: 'roh' }), [])).toBeNull()
  })
  it('solange das Final laeuft, noch nicht', () => expect(portalBereich(v(), [], 'laeuft')).toBeNull())
  it('Wunsch -> Bearbeitung, auch waehrend Schnitt und Final', () => {
    expect(portalBereich(v({ produktion_stufe: 'pruefung' }), [WUNSCH])).toBe('bearbeitung')
    expect(portalBereich(v({ produktion_stufe: 'feinschliff' }), [WUNSCH], 'laeuft')).toBe('bearbeitung')
    expect(portalBereich(v(), [WUNSCH])).toBe('bearbeitung')
  })
  it('nach unserer Aenderung zurueck in den Eingang', () =>
    expect(portalBereich(v({ vorschau_version: 6, freigegeben_am: '2026-12-22T10:00:00Z' }), [WUNSCH])).toBe('ansehen'))
  it('Freigabe gilt nur fuer die gesehene Fassung', () => {
    expect(portalBereich(v(), [r('freigabe', '2026-12-21T10:00:00Z')])).toBe('freigegeben')
    expect(portalBereich(v({ vorschau_version: 6 }), [r('freigabe', '2026-12-21T10:00:00Z')])).toBe('ansehen')
  })
  it('die juengste Antwort zaehlt', () =>
    expect(portalBereich(v({ freigegeben_am: '2026-12-20T10:00:00Z' }), [r('freigabe', '2026-12-20T12:00:00Z'), WUNSCH])).toBe('bearbeitung'))
  it('eingeplant und gepostet schlagen alles', () => {
    expect(portalBereich(v({ status: 'planned' }), [WUNSCH])).toBe('eingeplant')
    expect(portalBereich(v({ status: 'posted' }), [])).toBe('gepostet')
  })
  it('fremde Antworten zaehlen nicht', () => expect(portalBereich(v(), [{ ...WUNSCH, video_id: 'b' }])).toBe('ansehen'))
  it('gescheiterte Auftraege laufen nicht', () => {
    expect(auftragStand([{ status: 'uebergeben', chat_status: 'fehler' }])).toBeNull()
    expect(auftragStand([{ status: 'uebergeben', chat_status: 'laeuft' }])).toBe('laeuft')
  })
})

describe('Heute-Liste und Kunden-Portal', () => {
  const basis = { tag: '2026-12-27', minuten: 600, jetzt: Date.parse('2026-12-27T10:00:00Z'), uploads: [], auftraege: [], rechnungen: [], leads: [], jobs: [],
    kunden: [{ id: 'k', name: 'K', logo_url: null, client_type: 'zahlend', ziel: 4, gepostet: 0, pausiert: false, metricool: true, naechster_dreh: null }],
    videos: ['a', 'b'].map((id) => ({ id, client_id: 'k', title: id, status: 'ready', produktion_stufe: 'fertig', scheduled_date: null, scheduled_time: null })) } as unknown as NurDuEingang
  const einplanen = (beimKunden: string[]) => nurDu({ ...basis, beimKunden: new Set(beimKunden) }).schritte.filter((s) => s.art === 'einplanen')
  it('schlaegt nur Freigegebenes zum Einplanen vor', () => {
    expect(einplanen([])[0].videoIds).toEqual(['a', 'b'])
    expect(einplanen(['a'])[0].videoIds).toEqual(['b'])
    expect(einplanen(['a', 'b'])).toEqual([])
  })
})
