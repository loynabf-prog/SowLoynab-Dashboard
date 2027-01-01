import { describe, expect, it } from 'vitest'
import { abspielLage } from '../schnitt'

describe('Waechter im Korrektur-Player', () => {
  it('zweites Ansehen: Start am Ende, springt auf Anfang und laeuft -> kein Haenger', () => {
    expect(abspielLage([30])).toBe('unklar')
    expect(abspielLage([30, 0.2])).toBe('unklar')
    expect(abspielLage([30, 0.2, 0.7])).toBe('laeuft')
    expect(abspielLage([0.2, 0.7])).toBe('laeuft')
  })
  it('zurueckspringen kurz nach Play ist kein Haenger', () => {
    expect(abspielLage([20, 5, 5.5])).toBe('laeuft')
  })
  it('steht das Bild 2,5 s auf derselben Stelle, haengt es', () => {
    expect(abspielLage([0, 0, 0, 0])).toBe('unklar')
    expect(abspielLage([0, 0, 0, 0, 0])).toBe('haengt')
    expect(abspielLage([30, 0, 0, 0, 0, 0])).toBe('haengt')
  })
})
