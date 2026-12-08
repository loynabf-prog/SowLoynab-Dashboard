// Nur DEV: Demo-Daten fuer den Korrektur-Player (/vorschau/schnitt) -- in-memory,
// "Whisper" antwortet nach 1,5 s, der Auftrag laeuft in ein paar Sekunden durch.
// Video: public/.vorschau-demo/demo.mp4 (nicht im Repo; sonst schwarzes Bild).
import type { Kommentar } from '../lib/schnitt'
import type { SAuftrag, SchnittDaten, SVideo } from '../lib/schnittDaten'

export function baueSchnittDemo(): SchnittDaten {
  let video: SVideo = {
    id: 'demo', title: 'MHZ S1 – Beispielladen', client_id: 'k1', status: 'todo', produktion_stufe: 'pruefung', scheduled_date: null,
    dropbox_pfad: null, archiv_pfad: null, video_url: null, vorschau_pfad: 'demo/v2.mp4', vorschau_version: 2,
    vorschau_datei: 'Vorschau v2.mp4', schnitt_in_arbeit: false, chat_session: 'local_demo', clients: { name: 'Das Licht eV.' },
  }
  let kommentare: Kommentar[] = []
  let auftrag: SAuftrag | null = null
  const hoerer = new Set<{ kommentare: () => void; auftrag: () => void; video: () => void }>()
  const melde = (was: 'kommentare' | 'auftrag' | 'video') => hoerer.forEach((h) => h[was]())
  ;(window as unknown as { __schnittDemo: unknown }).__schnittDemo = { get kommentare() { return kommentare }, get auftrag() { return auftrag }, get video() { return video } }
  return {
    async ladeVideo() { return { ...video } },
    async vorschauLink() { return '/.vorschau-demo/demo.mp4' },
    async ladeKommentare() { return [...kommentare].sort((a, b) => a.sekunde - b.sekunde) },
    async ladeAuftrag() { return auftrag },
    abonnieren(_id, bei) { hoerer.add(bei); return () => { hoerer.delete(bei) } },
    async sprachUpload(_id, blob, endung) { return `demo/${blob.size}.${endung}` },
    async neueKorrektur(k) {
      const neu: Kommentar = { ...k, id: crypto.randomUUID(), erledigt: false, aenderung_id: null, created_at: new Date().toISOString() }
      kommentare.push(neu)
      if (k.audio_pfad) setTimeout(() => { neu.text = 'Hier den Untertitel etwas höher setzen'; neu.transkript_status = 'fertig'; melde('kommentare') }, 1500)
    },
    async aendereText(id, text) { kommentare = kommentare.map((k) => (k.id === id ? { ...k, text } : k)) },
    async loesche(k) { kommentare = kommentare.filter((x) => x.id !== k.id) },
    async abschicken(_v, zettel, ids) {
      console.log('[Demo] Auftrag an den Schnitt-Chat:\n' + zettel)
      auftrag = { id: crypto.randomUUID(), status: 'uebergeben', chat_status: 'wartet', chat_weg: null, notiz: zettel, created_at: new Date().toISOString() }
      kommentare = kommentare.map((k) => (ids.includes(k.id) ? { ...k, aenderung_id: auftrag!.id } : k))
      video = { ...video, produktion_stufe: 'feinschliff' }
      setTimeout(() => { auftrag = { ...auftrag!, chat_status: 'gesendet', chat_weg: 'Schnitt-Chat fortgesetzt (Demo)' }; melde('auftrag') }, 2000)
      return auftrag
    },
    async freigeben() {
      video = { ...video, produktion_stufe: 'fertig' }
      auftrag = { id: crypto.randomUUID(), art: 'final', status: 'uebergeben', chat_status: 'wartet', chat_weg: null, notiz: null, created_at: new Date().toISOString() }
      melde('video'); melde('auftrag')
    },
    async finalNeu() {
      auftrag = { id: crypto.randomUUID(), art: 'final', status: 'uebergeben', chat_status: 'wartet', chat_weg: null, notiz: null, created_at: new Date().toISOString() }
      melde('auftrag')
    },
  }
}
