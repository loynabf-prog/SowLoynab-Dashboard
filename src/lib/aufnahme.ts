// Sprachaufnahme im Browser (Korrektur-Player, 07.12.2026).
// iPhone-Safari nimmt audio/mp4 auf, Chrome audio/webm. Umgeschrieben wird auf
// dem Mac mit Whisper (zuverlaessiger als die eingebaute Spracherkennung, die
// in der Home-Bildschirm-App auf iOS oft gar nicht laeuft).

export function aufnahmeMoeglich(): boolean {
  return typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

export function audioTyp(): { mime: string; endung: string } {
  const kandidaten = [
    { mime: 'audio/mp4', endung: 'm4a' },
    { mime: 'audio/webm;codecs=opus', endung: 'webm' },
    { mime: 'audio/webm', endung: 'webm' },
    { mime: 'audio/ogg;codecs=opus', endung: 'ogg' },
  ]
  for (const k of kandidaten) {
    try { if (MediaRecorder.isTypeSupported(k.mime)) return k } catch { /* weiter */ }
  }
  return { mime: '', endung: 'webm' }
}

export interface Aufnahme {
  stopp: () => Promise<{ blob: Blob; endung: string; sekunden: number }>
  abbrechen: () => void
}

export async function starteAufnahme(): Promise<Aufnahme> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  const typ = audioTyp()
  // Mikro immer komplett freigeben (alle Spuren stoppen): sonst bleiben Bluetooth-
  // Kopfhoerer im Telefon-Modus mit schlechtem Ton haengen.
  let frei = false
  const freigeben = () => { if (frei) return; frei = true; stream.getTracks().forEach((t) => { try { t.stop() } catch { /* schon aus */ } }) }
  let rec: MediaRecorder
  try {
    rec = new MediaRecorder(stream, typ.mime ? { mimeType: typ.mime } : undefined)
  } catch (e) {
    freigeben()
    throw e
  }
  const teile: Blob[] = []
  const start = Date.now()
  rec.ondataavailable = (e) => { if (e.data.size) teile.push(e.data) }
  rec.start(250)
  return {
    stopp: () => new Promise((resolve) => {
      let fertig = false
      const ergebnis = () => {
        if (fertig) return
        fertig = true
        freigeben()
        resolve({ blob: new Blob(teile, { type: rec.mimeType || typ.mime || 'audio/webm' }), endung: typ.endung, sekunden: (Date.now() - start) / 1000 })
      }
      rec.onstop = ergebnis
      try { rec.stop() } catch { ergebnis() }
      setTimeout(ergebnis, 2000) // Notfall, falls onstop nie kommt
    }),
    abbrechen: () => { try { if (rec.state !== 'inactive') rec.stop() } catch { /* egal */ } freigeben() },
  }
}

/** Mini-Standbild der aktuellen Stelle als JPEG-data-URL (~5 KB). null, wenn der Browser es nicht erlaubt. */
export function standbild(video: HTMLVideoElement | null, breite = 120): string | null {
  if (!video || !video.videoWidth) return null
  try {
    const c = document.createElement('canvas')
    c.width = breite
    c.height = Math.round((video.videoHeight / video.videoWidth) * breite)
    const ctx = c.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.6)
  } catch {
    return null // fremde Quelle (z. B. Dropbox-Link) -> kein Standbild
  }
}

// ---------- Diktat (08.12.2026): Sprache landet direkt als Text im Feld, wie das
// Mikro der Handy-Tastatur. Nutzt die Spracherkennung des Browsers (Chrome/Safari am
// Mac, Safari am iPhone). Klappt sie nicht, faellt der Player auf die Aufnahme +
// Whisper auf dem Mac zurueck.

interface SRErgebnis { isFinal: boolean; 0: { transcript: string } }
interface SREreignis { resultIndex: number; results: ArrayLike<SRErgebnis> }
interface SRFehler { error: string }
interface SR {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: SREreignis) => void) | null
  onerror: ((e: SRFehler) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type SRKlasse = new () => SR

function srKlasse(): SRKlasse | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: SRKlasse; webkitSpeechRecognition?: SRKlasse }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function diktatMoeglich(): boolean {
  return srKlasse() != null
}

export interface Diktat {
  /** Beenden; liefert den fertigen Text (leer, wenn nichts verstanden). */
  stopp: () => Promise<string>
  abbrechen: () => void
}

/**
 * Startet das Diktat. onText bekommt laufend den bisherigen Text (fertig + vorlaeufig).
 * onFehler kommt, wenn die Erkennung gar nicht laeuft (kein Zugriff, kein Netz) –
 * dann soll der Aufrufer auf die Aufnahme umschalten.
 */
export function starteDiktat(onText: (text: string) => void, onFehler: (grund: string) => void): Diktat {
  const K = srKlasse()
  if (!K) throw new Error('Diktat nicht verfuegbar')
  let fertig = ''
  let vorlaeufig = ''
  let aktiv = true
  let gehoert = false
  let rec: SR
  let ende: ((t: string) => void) | null = null
  const ganz = () => [fertig, vorlaeufig].map((x) => x.trim()).filter(Boolean).join(' ')

  const neu = () => {
    rec = new K()
    rec.lang = 'de-DE'
    rec.continuous = true
    rec.interimResults = true
    rec.onresult = (e) => {
      vorlaeufig = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        const t = r[0].transcript
        if (r.isFinal) fertig = `${fertig} ${t}`.trim()
        else vorlaeufig += t
      }
      gehoert = true
      onText(ganz())
    }
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return
      if (!gehoert || e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
        aktiv = false
        try { rec.abort() } catch { /* egal */ }
        if (!gehoert) onFehler(e.error)
      }
    }
    rec.onend = () => {
      // Chrome/Safari beenden nach Pausen von selbst -> weiterhoeren, bis Fassie stoppt
      if (aktiv) {
        if (vorlaeufig) { fertig = `${fertig} ${vorlaeufig}`.trim(); vorlaeufig = '' }
        try { neu() } catch { aktiv = false }
        return
      }
      ende?.(ganz())
    }
    rec.start()
  }
  neu()

  return {
    stopp: () => new Promise((resolve) => {
      aktiv = false
      // Safari liefert die letzten Woerter manchmal erst nach stop(); kurz warten, dann trotzdem fertig
      const notfall = setTimeout(() => { ende = null; try { rec.abort() } catch { /* egal */ } resolve(ganz()) }, 1500)
      ende = (t) => { clearTimeout(notfall); resolve(t) }
      try { rec.stop() } catch { clearTimeout(notfall); resolve(ganz()) }
    }),
    abbrechen: () => { aktiv = false; ende = null; try { rec.abort() } catch { /* egal */ } },
  }
}

/** iPhone/iPad (auch iPad mit Desktop-Kennung): dort stoeren sich Browser-Erkennung und Aufnahme. */
export function istIOS(): boolean {
  if (typeof navigator === 'undefined') return false
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}
