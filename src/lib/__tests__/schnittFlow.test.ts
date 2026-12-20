import { describe, expect, it } from 'vitest'
import { korrekturInhalt, naechstesVideo, type FlowVideo } from '../schnitt'

const v = (id: string, client_id: string, extra: Partial<FlowVideo> = {}): FlowVideo => ({
  id, client_id, title: id, scheduled_date: null, produktion_stufe: 'pruefung', status: 'todo', schnitt_in_arbeit: false,
  vorschau_pfad: 'x.mp4', vorschau_version: 1, dropbox_pfad: null, ...extra,
} as FlowVideo)

describe('naechstesVideo', () => {
  it('nimmt zuerst den gleichen Kunden, dann nach Deadline', () => {
    const liste = [v('b1', 'B', { scheduled_date: '2026-12-21' }), v('a2', 'A', { scheduled_date: '2026-12-30' }), v('a1', 'A')]
    expect(naechstesVideo(liste, { id: 'a1', client_id: 'A' }, [])?.id).toBe('a2')
    expect(naechstesVideo(liste, { id: 'x', client_id: 'C' }, [])?.id).toBe('b1')
  })
  it('ueberspringt laufende Korrekturen, Freigegebene und das aktuelle Video', () => {
    const liste = [v('a1', 'A'), v('a2', 'A', { produktion_stufe: 'feinschliff' }), v('a3', 'A', { auftrag_offen: true }), v('a4', 'A', { produktion_stufe: 'fertig' })]
    expect(naechstesVideo(liste, { id: 'a1', client_id: 'A' }, [])).toBeNull()
  })
  it('nimmt gesehene erst, wenn nichts Neues mehr da ist (neue Version)', () => {
    const liste = [v('a1', 'A'), v('a2', 'A'), v('b1', 'B')]
    expect(naechstesVideo(liste, { id: 'a3', client_id: 'A' }, ['a1', 'a2'])?.id).toBe('b1')
    expect(naechstesVideo(liste, { id: 'b1', client_id: 'B' }, ['a2', 'a1', 'b1'])?.id).toBe('a2')
  })
})

describe('korrekturInhalt', () => {
  it('nimmt den Diktat-Text nur, solange Whisper noch nichts geliefert hat', () => {
    expect(korrekturInhalt({ text: '', diktat_text: 'vorläufig' })).toBe('vorläufig')
    expect(korrekturInhalt({ text: 'sauber', diktat_text: 'vorläufig', transkript_status: 'fertig' })).toBe('sauber')
    expect(korrekturInhalt({ text: 'getippt', diktat_text: 'gesprochen', transkript_status: 'wartet' })).toBe('getippt gesprochen')
  })
})
