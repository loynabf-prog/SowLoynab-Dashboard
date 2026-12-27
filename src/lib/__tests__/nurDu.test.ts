import { describe, expect, it } from 'vitest'
import { nurDu, type NurDuEingang, type NKunde, type NVideo } from '../nurDu'

const tag = '2026-12-22'
const k = (id: string, x: Partial<NKunde> = {}): NKunde => ({ id, name: id, logo_url: null, client_type: 'zahlend', ziel: 10, gepostet: 4, pausiert: false, metricool: true, naechster_dreh: null, ...x })
const v = (id: string, client_id: string, x: Partial<NVideo> = {}): NVideo => ({ id, client_id, title: id, status: 'todo', produktion_stufe: null, scheduled_date: null, scheduled_time: null, ...x })
const rechne = (x: Partial<NurDuEingang>) => nurDu({ tag, minuten: 12 * 60, jetzt: Date.parse('2026-12-22T11:00:00Z'), kunden: [], videos: [], uploads: [], auftraege: [], rechnungen: [], leads: [], jobs: [], ...x })
const arten = (x: Partial<NurDuEingang>) => rechne(x).schritte.map((s) => s.art)

describe('nurDu: ein Kunde, ein nächster Schritt', () => {
  it('Prüfen kommt vor Einplanen und Drehen', () => {
    const r = rechne({ kunden: [k('hajo')], videos: [
      v('a', 'hajo', { produktion_stufe: 'pruefung', vorschau_am: '2026-12-10T10:00:00Z' }),
      v('b', 'hajo', { produktion_stufe: 'pruefung', vorschau_am: '2026-12-07T10:00:00Z' }),
      v('c', 'hajo', { status: 'ready', produktion_stufe: 'fertig' }),
    ] })
    expect(r.schritte).toHaveLength(1)
    expect(r.schritte[0]).toMatchObject({ art: 'pruefen', titel: '2 Videos ansehen', ziel: '/schnitt/b' })
  })
  it('ein "ready"-Video in Prüfung gilt nicht als fertig', () => {
    expect(arten({ kunden: [k('kraft')], videos: [v('a', 'kraft', { status: 'ready', produktion_stufe: 'pruefung' })] })).toEqual(['pruefen'])
  })
  it('fertig ohne Termin -> einplanen', () => {
    expect(arten({ kunden: [k('m')], videos: [v('a', 'm', { status: 'ready', produktion_stufe: 'fertig' })] })).toEqual(['einplanen'])
  })
  it('kein Material und nichts eingeplant -> drehen; mit Drehtag im Kalender nicht', () => {
    expect(arten({ kunden: [k('m')] })).toEqual(['drehen'])
    expect(arten({ kunden: [k('m', { naechster_dreh: '2026-12-29' })] })).toEqual([])
  })
  it('gut versorgte und pausierte Kunden und solche ohne Ziel bleiben still', () => {
    expect(arten({ kunden: [k('m')], videos: [v('a', 'm', { status: 'planned', scheduled_date: '2027-01-03' })], uploads: [{ client_id: 'm', video_id: 'a', datum: '2027-01-03', uhrzeit: '16:00', status: 'geplant' }] })).toEqual([])
    expect(arten({ kunden: [k('p', { pausiert: true }), k('o', { ziel: 0 })] })).toEqual([])
  })
  it('Kunden, bei denen nichts mehr rausgeht, stehen oben', () => {
    const r = rechne({ kunden: [k('voll'), k('leer')], videos: [
      v('a', 'voll', { produktion_stufe: 'pruefung' }), v('p', 'voll', { status: 'planned', scheduled_date: '2026-12-30' }),
      v('b', 'leer', { produktion_stufe: 'pruefung' }),
    ], uploads: [{ client_id: 'voll', video_id: 'p', datum: '2026-12-30', uhrzeit: null, status: 'geplant' }] })
    expect(r.schritte.map((s) => s.kunde?.id)).toEqual(['leer', 'voll'])
    expect(r.schritte[0].satz).toContain('Nichts eingeplant')
  })
})

describe('nurDu: Posten', () => {
  const plan = (d: string, x: Partial<NVideo> = {}) => v('a', 'm', { status: 'planned', scheduled_date: d, scheduled_time: '10:00', ...x })
  const versorgt = v('z', 'm', { status: 'planned', scheduled_date: '2027-01-05' })
  const zUp = { client_id: 'm', video_id: 'z', datum: '2027-01-05', uhrzeit: null, status: 'geplant' }
  it('von Metricool bestätigt -> keine Frage', () => {
    const cap = 'Fahrstunden auf Arabisch oder Kurdisch?'
    const lage = (titel: string) => arten({ kunden: [k('m')], videos: [plan('2026-12-20', { caption: cap + ' Bei uns geht beides.' }), versorgt], uploads: [zUp, { client_id: 'm', video_id: 'a', datum: '2026-12-20', uhrzeit: null, status: 'veroeffentlicht', titel }] })
    expect(lage(cap)).toEqual([])
    // nur derselbe Tag, anderer Text: kein Beweis -> nachfragen
    expect(lage('Frohe Weihnachten euch allen da draußen')).toEqual(['bestaetigen'])
  })
  it('vorbei und unbestätigt -> eine Frage je Kunde', () => {
    const r = rechne({ kunden: [k('m')], videos: [plan('2026-12-20'), v('b', 'm', { status: 'planned', scheduled_date: '2026-12-21' }), versorgt], uploads: [zUp] })
    expect(r.schritte).toHaveLength(1)
    expect(r.schritte[0]).toMatchObject({ art: 'bestaetigen', videoIds: ['a', 'b'] })
  })
  it('heute von Hand posten nur ohne Metricool-Eintrag', () => {
    expect(arten({ kunden: [k('m', { metricool: false })], videos: [plan('2026-12-22'), versorgt] })).toEqual(['posten'])
    expect(arten({ kunden: [k('m')], videos: [plan('2026-12-22', { scheduled_time: '16:00' }), versorgt], uploads: [zUp, { client_id: 'm', video_id: 'a', datum: '2026-12-22', uhrzeit: '16:00', status: 'geplant' }] })).toEqual([])
  })
  it('steht nur im CRM, nicht in Metricool -> Hinweis', () => {
    expect(arten({ kunden: [k('m')], videos: [plan('2026-12-24'), versorgt], uploads: [zUp] })).toEqual(['metricool'])
  })
  it('Portal-Kunden: vor der Frist still, Fehlendes und Klemmendes wird gemeldet', () => {
    const da = { caption: 'Text', scheduled_time: '18:00', dropbox_pfad: '/Sow & Loynab Media/3 Zum Posten/a.mp4' }
    const lage = (x: Partial<NVideo>, mehr: Partial<NurDuEingang> = {}, d = '2026-12-24') => arten({ kunden: [k('m', { portal: true })], videos: [plan(d, { ...da, ...x }), versorgt], uploads: [zUp], ...mehr })
    expect(lage({})).toEqual([])
    expect(lage({ caption: null })).toEqual(['metricool'])
    expect(lage({}, { einplanung: [{ video_id: 'a', status: 'fehler', gestartet_am: '2026-12-22T09:00:00Z', grund: null }] })).toEqual(['klemmt'])
    expect(lage({}, { einplanung: [{ video_id: 'a', status: 'laeuft', gestartet_am: '2026-12-22T10:50:00Z', grund: null }] })).toEqual([])
    expect(lage({}, {}, '2026-12-22')).toEqual([])
    // keine 3 Stunden mehr und immer noch nicht in Metricool
    expect(lage({ scheduled_time: '13:00' }, {}, '2026-12-22')).toEqual(['posten'])
  })
  it('Fehler in Metricool ist das Wichtigste', () => {
    const r = rechne({ kunden: [k('m')], videos: [plan('2026-12-21'), versorgt], uploads: [zUp, { client_id: 'm', video_id: 'a', datum: '2026-12-21', uhrzeit: null, status: 'fehler' }] })
    expect(r.schritte[0].art).toBe('fehler')
  })
})

describe('nurDu: Funde der Pruefung vom 22.12.', () => {
  const up = (video_id: string, status: string, datum = tag) => ({ client_id: 'm', video_id, datum, uhrzeit: null, status })
  it('ein Entwurf in Metricool gilt nicht als eingeplant', () => {
    const lage = (d: string) => arten({ kunden: [k('m')], videos: [v('a', 'm', { status: 'planned', scheduled_date: d }), v('z', 'm', { status: 'planned', scheduled_date: '2027-01-05' })], uploads: [up('a', 'entwurf', d), up('z', 'geplant', '2027-01-05')] })
    expect(lage('2026-12-21')).toEqual(['bestaetigen'])
    expect(lage('2026-12-22')).toEqual(['posten'])
    expect(lage('2026-12-23')).toEqual(['metricool'])
  })
  it('ein Fehler bleibt sichtbar, egal in welcher Reihenfolge geladen', () => {
    const lage = (uploads: ReturnType<typeof up>[]) => arten({ kunden: [k('m')], videos: [v('a', 'm', { status: 'planned', scheduled_date: tag })], uploads })
    expect(lage([up('a', 'fehler'), up('a', 'veroeffentlicht')])).toContain('fehler')
    expect(lage([up('a', 'veroeffentlicht'), up('a', 'fehler')])).toContain('fehler')
  })
  it('ein fremder Post am selben Tag laesst kein Video verschwinden', () => {
    const lage = (x: Partial<NVideo>, d = '2026-12-17') => arten({ kunden: [k('m')], videos: [v('a', 'm', { scheduled_date: d, caption: 'Unser ganz eigener langer Text', ...x })], uploads: [{ ...up('a', 'veroeffentlicht', d), titel: 'Etwas völlig anderes vom Kunden' }] })
    expect(lage({ produktion_stufe: 'pruefung' })).toEqual(['pruefen'])
    expect(lage({ status: 'ready', produktion_stufe: 'fertig' })).toEqual(['einplanen'])
    expect(lage({ status: 'planned' })).toContain('bestaetigen')
    expect(lage({ status: 'planned' }, '2026-12-21')).toContain('bestaetigen')
  })
  it('heute geplant: erst nach der Uhrzeit nachfragen', () => {
    const um = (minuten: number) => arten({ minuten, kunden: [k('m')], videos: [v('a', 'm', { status: 'planned', scheduled_date: tag, scheduled_time: '18:00', caption: 'Unser ganz eigener langer Text' })], uploads: [{ ...up('a', 'veroeffentlicht'), titel: 'Etwas völlig anderes vom Kunden' }] })
    expect(um(12 * 60)).not.toContain('bestaetigen')
    expect(um(18 * 60 + 30)).toContain('bestaetigen')
  })
  it('ein gescheitertes Final gilt nicht als fertig', () => {
    expect(arten({ kunden: [k('m')], videos: [v('a', 'm', { status: 'ready', produktion_stufe: 'fertig' })], auftraege: [{ id: 'x', video_id: 'a', client_id: 'm', art: 'final', status: 'uebergeben', chat_status: 'fehler', created_at: '2026-12-10T10:00:00Z' }] })).not.toContain('einplanen')
  })
  it('mehrere Posts werden beim Namen genannt', () => {
    const r = rechne({ kunden: [k('m')], videos: [v('a', 'm', { title: 'Eins', status: 'planned', scheduled_date: '2026-12-20' }), v('b', 'm', { title: 'Zwei', status: 'planned', scheduled_date: '2026-12-21' })] })
    expect(r.schritte.find((s) => s.art === 'bestaetigen')?.videos.map((x) => x.titel)).toEqual(['Eins', 'Zwei'])
  })
})

describe('nurDu: Rest', () => {
  it('hängende Aufträge zählen, erledigte Videos nicht', () => {
    const a = (id: string, video_id: string, x = {}) => ({ id, video_id, client_id: 'm', art: 'final', status: 'uebergeben', chat_status: 'fehler', created_at: '2026-12-10T10:00:00Z', ...x })
    const r = rechne({ videos: [v('x', 'm', { produktion_stufe: 'fertig' })], auftraege: [a('1', 'x'), a('2', 'schon-gepostet'), a('3', 'x', { status: 'laeuft', chat_status: 'laeuft', created_at: '2026-12-22T10:30:00Z' })] })
    expect(r.schritte.map((s) => [s.art, s.anzahl])).toEqual([['haengt', 1]])
  })
  it('Rechnungen und Leads je eine Karte', () => {
    const r = rechne({ rechnungen: [{ id: 'r', name: 'X', betrag: 500, due_date: '2026-12-01' }, { id: 's', name: 'Y', betrag: 452, due_date: '2026-12-10' }], leads: [{ id: 'l', name: 'A', stage: 'talking', next_followup: '2026-12-01' }] })
    expect(r.schritte.map((s) => s.art)).toEqual(['rechnung', 'leads'])
    expect(r.schritte[0].satz).toContain('952')
  })
  it('sagt, was von selbst läuft, und warnt bei stillem Ausfall', () => {
    const r = rechne({ kunden: [k('m')], videos: [v('a', 'm', { status: 'planned', scheduled_date: tag })], uploads: [{ client_id: 'm', video_id: 'a', datum: tag, uhrzeit: '16:00:00', status: 'geplant' }],
      jobs: [{ job: 'metricool-sync', last_ok: '2026-12-20T10:00:00Z', last_error: null }, { job: 'posts-abgleich', last_ok: '2026-12-22T02:00:00Z', last_error: 'Apify 403: Monthly usage hard limit exceeded' }] })
    expect(r.laeuft.find((x) => x.key === 'posten')?.text).toContain('heute 16:00')
    expect(r.laeuft.find((x) => x.key === 'abgleich')?.ok).toBe(false)
    expect(r.laeuft.find((x) => x.key === 'zahlen')).toMatchObject({ ok: false })
  })
})
