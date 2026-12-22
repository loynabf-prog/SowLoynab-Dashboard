import { describe, expect, it } from 'vitest'
import { artenVon, erkenntnisse, formatAus, hatInhalt, learningText, type EVideo } from '../erkenntnisse'

let n = 0
const v = (title: string, caption: string | null = null, format: string | null = null): EVideo => ({ id: `v${++n}`, client_id: 'k', title, caption_live: caption, format }) as EVideo

describe('artenVon', () => {
  it('liest Titel, Caption und Format', () => {
    expect(artenVon(v('R1 Prüfung', 'Manche Fahrlehrer wollen einfach, dass du bestehst', 'Reality-TV mit Confessional'))).toEqual(['story'])
    expect(artenVon(v('Black Friday', '250 € gespart. Einfach so.'))).toEqual(['angebot'])
    expect(artenVon(v('Ludgerikreisel erklärt', 'Hattest du auch Angst vor dem Ludgerikreisel❓#münster'))).toEqual(['erklaert', 'frage'])
    expect(artenVon(v('Reaktion Rücken knacken', 'Ja, bei mir hat es auch geknackt'))).toEqual(['mythos'])
  })
  it('eine Frage mitten im Text ist kein Einstieg', () => {
    expect(artenVon(v('x', 'Das ist ein Satz. Und jetzt eine Frage?'))).toEqual([])
  })
  it('formatAus nimmt nur den Namen', () => {
    expect(formatAus('TITEL\nFORMAT: Hotspot Münster (Ort-Check) | Gesicht: Schero')).toBe('Hotspot Münster (Ort-Check)')
    expect(formatAus('nur Text')).toBeNull()
  })
})

describe('erkenntnisse', () => {
  const angebot = [v('Black Week 1'), v('Black Friday'), v('Angebot der Woche')]
  const erkl = [v('Vorfahrt erklärt'), v('Schild erklärt'), v('Kreisel erklärt')]
  const idx = new Map<string, number>([...angebot.map((x) => [x.id, 0.4] as const), ...erkl.map((x, i) => [x.id, 1.6 + i] as const)])
  it('nennt, was zieht und was nicht', () => {
    const e = erkenntnisse('k', [...angebot, ...erkl], idx)
    expect(e.mehr.map((b) => b.key)).toEqual(['erklaert'])
    expect(e.weniger.map((b) => b.key)).toEqual(['angebot'])
    expect(e.satz).toBe('Mehr Erklärvideos, weniger Angebote und Preise.')
    expect(e.vorbilder[0].titel).toBe('Kreisel erklärt')
    const t = learningText(e, '2026-12-22', 'letzte 90 Tage')
    expect(t).toContain('Stand 22.12.2026, 6 Videos (letzte 90 Tage)')
    expect(t).toContain('- Weniger: Angebote und Preise (3 Videos')
  })
  it('bei zu wenig Videos keine Behauptung', () => {
    const e = erkenntnisse('k', [angebot[0], erkl[0]], new Map([[angebot[0].id, 1], [erkl[0].id, 1.2]]))
    expect(hatInhalt(e)).toBe(false)
    expect(e.satz).toContain('zu wenig')
  })
  it('kleine Unterschiede zählen nicht, fremde Kunden auch nicht', () => {
    const gleich = new Map([...angebot, ...erkl].map((x, i) => [x.id, 1 + i / 50] as const))
    expect(hatInhalt(erkenntnisse('k', [...angebot, ...erkl], gleich))).toBe(false)
    expect(erkenntnisse('anderer', [...angebot, ...erkl], idx).anzahl).toBe(0)
  })
})
