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
  const rec = new MediaRecorder(stream, typ.mime ? { mimeType: typ.mime } : undefined)
  const teile: Blob[] = []
  const start = Date.now()
  rec.ondataavailable = (e) => { if (e.data.size) teile.push(e.data) }
  rec.start(250)
  const ende = () => stream.getTracks().forEach((t) => t.stop())
  return {
    stopp: () => new Promise((resolve) => {
      rec.onstop = () => {
        ende()
        resolve({ blob: new Blob(teile, { type: rec.mimeType || typ.mime || 'audio/webm' }), endung: typ.endung, sekunden: (Date.now() - start) / 1000 })
      }
      rec.stop()
    }),
    abbrechen: () => { try { rec.stop() } catch { /* egal */ } ende() },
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
