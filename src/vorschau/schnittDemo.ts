// Nur DEV: Demo-Daten fuer den Korrektur-Player (/vorschau/schnitt) -- in-memory,
// "Whisper" antwortet nach 1,5 s, der Auftrag laeuft in ein paar Sekunden durch.
// Video: public/.vorschau-demo/demo.mp4 (nicht im Repo; sonst schwarzes Bild).
import type { Kommentar, Vorgabe } from '../lib/schnitt'
import type { SAuftrag, SchnittDaten, SVideo } from '../lib/schnittDaten'

export function baueSchnittDemo(): SchnittDaten {
  let video: SVideo = {
    id: 'demo', title: 'MHZ S1 – Beispielladen', client_id: 'k1', status: 'todo', produktion_stufe: 'pruefung', scheduled_date: null,
    dropbox_pfad: null, archiv_pfad: null, video_url: null, vorschau_pfad: 'demo/v2.mp4', vorschau_version: 2,
    vorschau_datei: 'Vorschau v2.mp4', schnitt_in_arbeit: false, chat_session: 'local_demo', clients: { name: 'Das Licht eV.' },
  }
  let kommentare: Kommentar[] = []
  let auftrag: SAuftrag | null = null
  let vorgaben: Vorgabe[] = [{
    id: 'g-demo', client_id: 'k1', serie: 'MHZ S1', text: 'Klavier-Grundsound schneller und mit mehr Druck', referenz_video_id: 'andere', referenz_sekunde: 8,
    automatisch: true, created_at: new Date().toISOString(), referenz: { title: 'MHZ S1 – Biano', dropbox_pfad: '/Sow & Loynab Media/2 In Arbeit/Das Licht - Biano', archiv_pfad: null },
  }]
  // Viele lange Lesezeichen, damit die Breite am Handy geprueft wird
  for (const [i, text] of ['Untertitel immer eine Zeile höher als das Kinn, nie über dem Gesicht', 'Musik am Ende 2 Sekunden länger ausklingen lassen', 'Zoom beim Schnitt im Sprechen, Augen an derselben Stelle', 'Endkarte 85 Prozent', 'Titel max zwei Zeilen'].entries())
    vorgaben.push({ ...vorgaben[0], id: `g-demo-${i}`, text, referenz_sekunde: 3 + i })
  const erledigt = new Set<string>()
  const hoerer = new Set<{ kommentare: () => void; auftrag: () => void; video: () => void }>()
  const melde = (was: 'kommentare' | 'auftrag' | 'video') => hoerer.forEach((h) => h[was]())
  ;(window as unknown as { __schnittDemo: unknown }).__schnittDemo = { get kommentare() { return kommentare }, get auftrag() { return auftrag }, get video() { return video } }
  return {
    async ladeVideo() { return { ...video } },
    // Wie live: kurze Wartezeit + jedes Mal ein neuer Link (localStorage 'schnittDemoLink' = echte signierte URL)
    async vorschauLink() { await new Promise((r) => setTimeout(r, 300)); return (localStorage.getItem('schnittDemoLink') || '/.vorschau-demo/demo.mp4') + `#n${Math.random()}` },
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
    async ladeVorgaben() { return { vorgaben: [...vorgaben], erledigt: [...erledigt] } },
    async merkeVorgabe(g) {
      vorgaben = [{ ...g, id: crypto.randomUUID(), created_at: new Date().toISOString(), referenz: g.referenz_video_id ? { title: video.title, dropbox_pfad: video.dropbox_pfad, archiv_pfad: null } : null }, ...vorgaben]
    },
    async vorgabeUeberspringen(id) { erledigt.add(id) },
    async vorgabeBeenden(id) { vorgaben = vorgaben.filter((g) => g.id !== id) },
    tonLink: async () => '',
    async abschicken(_v, zettel, ids, vorgabeIds = []) {
      vorgabeIds.forEach((g) => erledigt.add(g))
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
    kundeKenntEs: async () => true,
    ohneKunden: async () => {},
    async warteschlange() {
      const zweites = { ...video, id: 'demo2', title: 'MHZ S1 – Zweiter Laden', produktion_stufe: 'pruefung' }
      return [video, zweites]
    },
    async finalNeu() {
      auftrag = { id: crypto.randomUUID(), art: 'final', status: 'uebergeben', chat_status: 'wartet', chat_weg: null, notiz: null, created_at: new Date().toISOString() }
      melde('auftrag')
    },
  }
}
