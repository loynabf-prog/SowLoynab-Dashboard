import { describe, expect, it } from 'vitest'
import { freigabeNachricht, statusText, whatsappLink } from '../kundenFreigabe'

describe('Kunden-Freigabe', () => {
  it('erste Runde erklaert anhalten und freigeben', () => {
    const t = freigabeNachricht('Bilal', 'Alhayat', 'https://app.sowloynab.de/freigabe/x', 1)
    expect(t).toBe('Hallo Bilal, hier einmal das Alhayat-Video. Schau es dir gerne an oder lass es ändern.\nhttps://app.sowloynab.de/freigabe/x')
    expect(t).toContain('https://app.sowloynab.de/freigabe/x')
  })
  it('ab Runde 2 heisst es neue Version', () => {
    expect(freigabeNachricht('Kunde', 'MHZ S1 – Elben', 'L', 2)).toBe('Hallo, hier die neue Version: das Video „MHZ S1 – Elben“. Schau es dir gerne an oder lass es ändern.\nL')
  })
  it('Status lesbar', () => {
    expect(statusText({ status: 'korrektur', empfaenger: 'Bilal', runde: 1 })).toBe('Bilal hat Korrekturen geschickt')
    expect(statusText({ status: 'beim_kunden', empfaenger: 'Bilal', runde: 2 })).toBe('Bei Bilal zur Freigabe (Runde 2)')
  })
  it('WhatsApp-Link kodiert', () => {
    expect(whatsappLink('a b')).toBe('https://wa.me/?text=a%20b')
  })
})
