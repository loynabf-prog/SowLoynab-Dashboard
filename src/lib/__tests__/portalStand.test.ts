import { describe, expect, it } from 'vitest'
import { aenderbar, auftragStand, fristMs, portalBereich, restText, postHindernis, wunschOffen, zuSpaet, type PortalVideo, type Rueckmeldung } from '../portalStand'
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
  const JETZT = Date.parse('2026-12-27T10:00:00Z')
  const plan = (x: Partial<PortalVideo> = {}) => v({ status: 'planned', scheduled_date: '2026-12-30', scheduled_time: '18:00:00', ...x })
  const b = (x: PortalVideo, rm: Rueckmeldung[] = []) => portalBereich(x, rm, null, JETZT)
  it('Eingeplantes bleibt ansehbar, bis der Kunde es freigibt', () => {
    expect(b(plan())).toBe('ansehen')
    expect(b(plan(), [r('freigabe', '2026-12-21T10:00:00Z')])).toBe('eingeplant')
    expect(aenderbar(plan(), 'eingeplant', JETZT)).toBe(false) // Freigeben ist endgueltig
    expect(aenderbar(plan(), 'ansehen', JETZT)).toBe(true)
  })
  it('Wunsch zu Eingeplantem gilt, auch wenn der Abgleich es noch als geplant fuehrt', () => {
    expect(b(plan(), [WUNSCH])).toBe('bearbeitung')
    expect(wunschOffen(plan(), [WUNSCH])).toBe(true)
  })
  it('kurz vor dem Posten ist Schluss (deutsche Zeit, Winter und Sommer)', () => {
    expect(zuSpaet(plan(), Date.parse('2026-12-29T16:59:00Z'))).toBe(false)
    expect(zuSpaet(plan(), Date.parse('2026-12-29T17:00:00Z'))).toBe(true)
    expect(zuSpaet(plan({ scheduled_date: '2026-07-01', freigegeben_am: '2026-06-01T10:00:00Z' }), Date.parse('2026-06-30T15:59:00Z'))).toBe(false)
    expect(zuSpaet(plan({ scheduled_date: '2026-07-01', freigegeben_am: '2026-06-01T10:00:00Z' }), Date.parse('2026-06-30T16:00:00Z'))).toBe(true)
    expect(b(plan({ scheduled_date: '2026-12-27', scheduled_time: '12:00:00' }))).toBe('eingeplant')
    expect(aenderbar(plan({ scheduled_date: '2026-12-26' }), 'eingeplant', JETZT)).toBe(false)
  })
  it('Frist je Kunde, und Zeit fuer kurzfristige Videos', () => {
    expect(zuSpaet(plan({ frist_stunden: 72 }), Date.parse('2026-12-27T17:00:00Z'))).toBe(true)
    // am 29. um 18 Uhr geschickt, Post am 30. um 18 Uhr: Zeit bis 12 Uhr
    const kurz = plan({ portal_termin_am: '2026-12-29T17:00:00Z' })
    expect(new Date(fristMs(kurz)).toISOString()).toBe('2026-12-30T11:00:00.000Z')
    // lange vorher geschickt: normale Frist
    expect(new Date(fristMs(plan({ portal_termin_am: '2026-12-20T10:00:00Z' }))).toISOString()).toBe('2026-12-29T17:00:00.000Z')
  })
  it('zaehlt zum Freigeben runter', () => {
    const in_ = (min: number) => restText(new Date(JETZT + min * 60_000).toISOString(), JETZT)
    expect(in_(13 * 60 + 5)).toBe('Noch 13 Stunden zum Freigeben')
    expect(in_(60)).toBe('Noch 1 Stunde zum Freigeben')
    expect(in_(40)).toBe('Noch 40 Minuten zum Freigeben')
    expect(in_(3 * 1440 + 5)).toBe('Noch 3 Tage zum Freigeben')
    expect(in_(0)).toBeNull()
  })
  it('nach seinem Wunsch direkt von uns freigegeben: er sieht es nicht nochmal', () => {
    const neu = { vorschau_version: 6, freigegeben_am: '2026-12-22T10:00:00Z' }
    expect(b(plan(neu), [WUNSCH, r('direkt', '2026-12-22T10:00:01Z', 6)])).toBe('eingeplant')
    expect(b(v(neu), [WUNSCH, r('direkt', '2026-12-22T10:00:01Z', 6)])).toBe('freigegeben')
    expect(b(plan({ ...neu, vorschau_version: 7 }), [WUNSCH, r('direkt', '2026-12-22T10:00:01Z', 6)])).toBe('ansehen')
  })
  it('ersetzte Fassung mit gleicher Nummer: die alte Freigabe zaehlt nicht', () => {
    const ersetzt = plan({ vorschau_am: '2026-12-22T10:00:00Z', freigegeben_am: '2026-12-22T11:00:00Z' })
    expect(b(ersetzt, [r('freigabe', '2026-12-21T10:00:00Z')])).toBe('ansehen')
    expect(b(ersetzt, [r('freigabe', '2026-12-22T12:00:00Z')])).toBe('eingeplant')
  })
  it('was schon in Metricool liegt, ist fest, auch mit spaeterem Termin oder noch nicht als geplant gefuehrt', () => {
    expect(b(plan({ in_metricool: true }))).toBe('eingeplant')
    expect(b(v({ in_metricool: true }))).toBe('eingeplant')
    expect(aenderbar(plan({ in_metricool: true }), 'eingeplant', JETZT)).toBe(false)
  })
  it('sagt, was zum Einplanen fehlt', () => {
    const ok = { caption: 'Text', scheduled_time: '13:30', dropbox_pfad: '/Sow & Loynab Media/3 Zum Posten/Das Licht - A.mp4' }
    expect(postHindernis(ok)).toBeNull()
    expect(postHindernis({ ...ok, caption: ' ' })).toBe('Caption fehlt')
    expect(postHindernis({ ...ok, dropbox_pfad: '/Sow & Loynab Media/2 In Arbeit/Das Licht - A' })).toBe('Fertige Datei fehlt')
  })
  it('ohne Vorschau nur der Termin', () => {
    expect(b(plan({ vorschau_version: null }))).toBe('eingeplant')
    expect(b(v({ vorschau_version: null }))).toBeNull()
  })
  it('Ungeprueftes zeigt auch eingeplant kein Video zum Freigeben', () => expect(b(plan({ produktion_stufe: 'pruefung' }))).toBe('eingeplant'))
  it('gepostet schlaegt alles', () => expect(portalBereich(v({ status: 'posted' }), [WUNSCH])).toBe('gepostet'))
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
  it('wartet beim Einplanen nicht auf den Kunden', () =>
    expect(nurDu(basis).schritte.find((s) => s.art === 'einplanen')?.videoIds).toEqual(['a', 'b']))
  const mit = (u: object, v: object = {}, k: object = {}) => nurDu({ ...basis,
    kunden: [{ ...basis.kunden[0], ...k }], videos: [{ ...basis.videos[0], ...v }],
    uploads: [{ client_id: 'k', video_id: 'a', datum: '2026-12-28', uhrzeit: '18:00:00', status: 'geplant', ueberholt_am: '2026-12-27T09:00:00Z', ...u }] }).schritte
  it('warnt, solange die alte Fassung in Metricool steht, auch bei pausierten Kunden', () => {
    expect(mit({}, { produktion_stufe: 'pruefung' })[0]).toMatchObject({ art: 'stoppen', ziel: '/schnitt/a' })
    expect(mit({}, { produktion_stufe: 'pruefung' }, { pausiert: true })[0]).toMatchObject({ art: 'stoppen' })
    expect(mit({ ueberholt_am: null }).some((s) => s.art === 'stoppen' || s.art === 'getauscht')).toBe(false)
  })
  it('warnt nach unserer neuen Freigabe weiter, bis getauscht ist', () =>
    expect(mit({}, { freigegeben_am: '2026-12-27T09:30:00Z' })[0]).toMatchObject({ art: 'getauscht', aktion: 'Ist getauscht' }))
  it('meldet, wenn die alte Fassung doch rausging', () =>
    expect(mit({ status: 'veroeffentlicht', datum: '2026-12-26' })[0]).toMatchObject({ art: 'getauscht', aktion: 'Ist geklärt' }))
})

describe('neue Vorschau nach unserer Freigabe', () => {
  it('bleibt fuer den Kunden unsichtbar', () => {
    const neu = v({ freigegeben_am: '2026-12-20T10:00:00Z', vorschau_am: '2026-12-21T10:00:00Z' })
    expect(portalBereich(neu, [])).toBeNull()
    expect(aenderbar(neu, 'ansehen')).toBe(false)
  })
})
