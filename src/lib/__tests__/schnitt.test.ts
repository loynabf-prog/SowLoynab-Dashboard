import { describe, it, expect } from 'vitest'
import { korrekturText, schnittLage, schnittLageText, zeit, type Kommentar } from '../schnitt'

const k = (p: Partial<Kommentar>): Kommentar => ({
  id: Math.random().toString(), video_id: 'v', datei: null, sekunde: 0, bis_sekunde: null, x: null, y: null,
  text: '', erledigt: false, aenderung_id: null, member_id: null, created_at: '', ...p,
})

describe('korrekturText', () => {
  it('sortiert nach Zeit und haengt Allgemeines ans Ende', () => {
    const t = korrekturText('Spicy', 'Das Licht', 'Vorschau v2.mp4', [
      k({ sekunde: 15.4, text: 'Untertitel zu tief' }),
      k({ allgemein: true, text: 'Musik leiser' }),
      k({ sekunde: 7.2, text: 'Zoom zu hart ' }),
    ])
    const zeilen = t.split('\n').filter((z) => z.startsWith('•'))
    expect(zeilen).toEqual(['• bei 0:07 – Zoom zu hart', '• bei 0:15 – Untertitel zu tief', '• allgemein – Musik leiser'])
    expect(t).toContain('Das Licht – Spicy')
  })
  it('zeigt Bereiche und markierte Stellen', () => {
    const t = korrekturText('X', 'Y', null, [k({ sekunde: 61, bis_sekunde: 64, x: 0.5, y: 0.25, text: 'hier' })])
    expect(t).toContain('• bei 1:01–1:04 – hier [zeigt ungefähr auf: 50 % von links, 25 % von oben]')
  })
})

describe('schnittLage', () => {
  it('Korrektur geht vor allem anderen (ausser fertig/eingeplant)', () => {
    expect(schnittLage({ produktion_stufe: 'feinschliff', status: 'todo', schnitt_in_arbeit: true })).toBe('korrektur')
    expect(schnittLage({ produktion_stufe: 'fertig', status: 'todo' })).toBe('fertig')
    expect(schnittLage({ produktion_stufe: 'pruefung', status: 'planned' })).toBe('eingeplant')
  })
  it('in Arbeit laut NOTIZEN.md schlaegt alte Vorschau', () => {
    expect(schnittLage({ produktion_stufe: 'pruefung', status: 'todo', schnitt_in_arbeit: true, vorschau_version: 2 })).toBe('in_arbeit')
    expect(schnittLageText({ produktion_stufe: 'pruefung', status: 'todo', schnitt_in_arbeit: true, vorschau_version: 2 })).toBe('Wird geschnitten · v2 da')
  })
  it('Vorschau mit Versionsnummer', () => {
    expect(schnittLageText({ produktion_stufe: 'pruefung', status: 'todo', vorschau_version: 3 })).toBe('Vorschau v3 da')
    expect(schnittLage({ produktion_stufe: null, status: 'todo' })).toBe('offen')
  })
})

describe('zeit', () => {
  it('rundet auf ganze Sekunden', () => { expect(zeit(7.6)).toBe('0:08'); expect(zeit(125)).toBe('2:05') })
})

describe('Freigabe -> Final (0093)', () => {
  it('Final nur fuer eigene Ordner direkt in 2 In Arbeit', async () => {
    const { braucheFinal } = await import('../schnitt')
    expect(braucheFinal('/Sow & Loynab Media/2 In Arbeit/Das Licht - Spicy')).toBe(true)
    expect(braucheFinal('/Sow & Loynab Media/2 In Arbeit/Das Licht - Spicy/')).toBe(true)
    expect(braucheFinal('/Sow & Loynab Media/2 In Arbeit/A/B')).toBe(false)
    expect(braucheFinal('/Sow & Loynab Media/2 In Arbeit/')).toBe(false)
    expect(braucheFinal('/Sow & Loynab Media/3 Zum Posten/Das Licht - Spicy.mp4')).toBe(false)
    expect(braucheFinal(null)).toBe(false)
  })
  it('zeigt, wo das Final steht', () => {
    const fertig = { produktion_stufe: 'fertig', status: 'todo' }
    expect(schnittLageText({ ...fertig, dropbox_pfad: '/Sow & Loynab Media/2 In Arbeit/X - Y' })).toBe('Freigegeben · Final läuft')
    expect(schnittLageText({ ...fertig, dropbox_pfad: '/Sow & Loynab Media/3 Zum Posten/X - Y.mp4' })).toBe('Final in 3 Zum Posten')
    expect(schnittLageText({ ...fertig, dropbox_pfad: null })).toBe('Freigegeben')
  })
})
