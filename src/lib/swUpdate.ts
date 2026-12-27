// Service-Worker-Registrierung + Erkennung neuer Versionen.
// Wenn eine neue Version deployt wurde, wird das der App gemeldet, damit sie
// eine „Aktualisieren"-Leiste zeigt (kein manuelles App-Schließen mehr nötig).

import { istBeschaeftigt } from './beschaeftigt'

let updated = false
const subs = new Set<() => void>()

export function subscribeUpdate(cb: () => void): () => void {
  subs.add(cb)
  if (updated) cb()
  return () => { subs.delete(cb) }
}

/** Liegt eine neuere Version auf dem Server? (/version.json vom Build) */
async function pruefeVersion() {
  if (updated || import.meta.env.DEV) return
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!r.ok) return
    const { v } = (await r.json()) as { v?: string }
    if (v && v !== __APP_VERSION__) fire()
  } catch { /* offline */ }
}

/** Zurueck in der App und nichts angefangen? Dann gleich die neue Version laden. */
function stillNeuLaden() {
  const aktiv = document.activeElement?.tagName
  if (aktiv === 'TEXTAREA' || aktiv === 'INPUT') return
  if (istBeschaeftigt()) return // Upload oder Aufnahme im Kunden-Portal
  window.location.reload()
}

function fire() {
  updated = true
  subs.forEach((c) => c())
}

export function registerSW() {
  // Versionsabgleich unabhaengig vom Service Worker: eine lange offene App
  // (Handy-Home-Bildschirm, Mac-Fenster) bekommt neue Funktionen sonst nie mit.
  pruefeVersion()
  setInterval(pruefeVersion, 120_000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    if (updated) stillNeuLaden()
    else pruefeVersion().then(() => { if (updated) stillNeuLaden() })
  })
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker
    .register('/sw.js')
    .then((reg) => {
      // Schon eine wartende Version vorhanden?
      if (reg.waiting && navigator.serviceWorker.controller) fire()

      // Neue Version wird installiert -> melden, sobald sie bereit ist
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing
        if (!nw) return
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) fire()
        })
      })

      // Regelmäßig + beim Zurückkehren zur App nach Updates schauen
      setInterval(() => reg.update().catch(() => {}), 60_000)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {})
      })
    })
    .catch(() => {})
}
