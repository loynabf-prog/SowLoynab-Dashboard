// Erfundene Daten fuer /vorschau/portal (nur beim Entwickeln).
import type { KundenVideo, PortalZugang } from '../lib/portal'
import { datumPlus, heute } from '../lib/datum'
import { fristMs } from '../lib/portalStand'

const v = (id: string, titel: string, bereich: KundenVideo['bereich'], x: Partial<KundenVideo> = {}): KundenVideo =>
  ({ id, titel, bereich, frist: x.datum && bereich !== 'gepostet' ? new Date(fristMs({ scheduled_date: x.datum, scheduled_time: x.uhrzeit })).toISOString() : null, version: 1, dauer: 42, datum: null, uhrzeit: null, abspielbar: bereich === 'ansehen', aenderbar: bereich === 'ansehen', plattformen: [{ name: 'tiktok', link: null }, { name: 'instagram', link: null }], ...x })
let videos = [
  ...['Lahmacun aus dem Steinofen', 'Mittagsangebot', 'Ein Tag in der Küche', 'Der längste Döner der Stadt'].map((t, i) => v(`a${i}`, t, 'ansehen', { dauer: 31 + i * 7, caption: 'Mit wem feierst du Silvester? Schick der Person das hier vorher.\n\nKommt gut rein. Euer Team 🤍\n\n📍 Imbiss Test, Musterstr. 1, 48153 Münster\n\n#münster #silvester #imbiss #wahregeschichte #münsterwestfalen', ...(i < 2 ? { datum: datumPlus(heute(), 2 + 3 * i), uhrzeit: '18:00:00' } : {}) })),
  v('b1', 'Neue Karte im Winter', 'bearbeitung'),
  v('c1', 'Baklava', 'eingeplant', { datum: datumPlus(heute(), 2), uhrzeit: '18:00:00' }), v('c2', 'Ayran-Test', 'eingeplant', { datum: datumPlus(heute(), 5), uhrzeit: '17:30:00' }),
  v('d1', 'Kundenstimmen', 'freigegeben'), v('e1', 'Eröffnung', 'gepostet', { datum: datumPlus(heute(), -3), plattformen: [{ name: 'tiktok', link: 'https://www.tiktok.com/' }, { name: 'instagram', link: 'https://www.instagram.com/' }] }),
]
const warte = (ms: number) => new Promise((r) => setTimeout(r, ms))
const setze = (id: string, bereich: KundenVideo['bereich']) => { videos = videos.map((x) => (x.id === id ? { ...x, bereich } : x)) }
export const portalDemo: PortalZugang = {
  laden: async () => ({ kunde: 'Imbiss Test', logo: null, ansprechpartner: 'Test', hochladen: true, uploads: [{ id: 'u1', datei: 'IMG_2041.mov', groesse: 88_000_000, created_at: new Date().toISOString() }], videos }),
  bilder: async () => ({}),
  video: async () => { await warte(300); return '/.vorschau-demo/demo.mp4' },
  freigeben: async (x) => { await warte(400); setze(x.id, x.datum ? 'eingeplant' : 'freigegeben') },
  aendern: async (x) => { await warte(600); setze(x.id, 'bearbeitung') },
  hochladen: async (_d, f) => { for (let i = 1; i <= 10; i++) { await warte(200); f(i / 10) } },
  uploadsMelden: async () => {},
}
