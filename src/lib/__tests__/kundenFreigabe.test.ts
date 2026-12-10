import { describe, expect, it } from 'vitest'
import { freigabeNachricht, statusText, whatsappLink } from '../kundenFreigabe'

describe('Kunden-Freigabe', () => {
  it('erste Runde erklaert anhalten und freigeben', () => {
    const t = freigabeNachricht('Bilal', 'Alhayat', 'https://app.sowloynab.de/freigabe/x', 1)
    expect(t).toMatch(/^Hey Bilal/)
    expect(t).toContain('„Alhayat“')
    expect(t).toContain('https://app.sowloynab.de/freigabe/x')
  })
  it('ab Runde 2 heisst es neue Version', () => {
    expect(freigabeNachricht('Kunde', null, 'L', 2)).toMatch(/^Hey, die neue Version von das Video/)
  })
  it('Status lesbar', () => {
    expect(statusText({ status: 'korrektur', empfaenger: 'Bilal', runde: 1 })).toBe('Bilal hat Korrekturen geschickt')
    expect(statusText({ status: 'beim_kunden', empfaenger: 'Bilal', runde: 2 })).toBe('Bei Bilal zur Freigabe (Runde 2)')
  })
  it('WhatsApp-Link kodiert', () => {
    expect(whatsappLink('a b')).toBe('https://wa.me/?text=a%20b')
  })
})
