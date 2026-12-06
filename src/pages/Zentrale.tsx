// Verlauf der Sprach-Zentrale: was ich per Action-Button gesagt habe und was
// die Zentrale daraufhin getan hat. Der Push "Zentrale" führt genau hierher
// (/zentrale?id=…), der betreffende Auftrag steht dann oben und ist markiert.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, Loader2, Mic, TriangleAlert } from 'lucide-react'
import { supabase } from '../lib/supabase'
import '../styles/zentrale.css'

type Auftrag = {
  id: string
  created_at: string
  status: string
  transkript: string | null
  text_eingabe: string | null
  antwort: string | null
  ergebnis: string | null
  fehler: string | null
  fertig_at: string | null
}

const SPALTEN = 'id,created_at,status,transkript,text_eingabe,antwort,ergebnis,fehler,fertig_at'

export function wannText(iso: string, jetzt = new Date()): string {
  const d = new Date(iso)
  const tag = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((tag(jetzt) - tag(d)) / 86400000)
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  if (diff === 0) return `Heute, ${uhr}`
  if (diff === 1) return `Gestern, ${uhr}`
  return `${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}, ${uhr}`
}

export default function Zentrale() {
  const [params] = useSearchParams()
  const ziel = params.get('id')
  const [liste, setListe] = useState<Auftrag[] | null>(null)
  const [fehler, setFehler] = useState(false)
  const markiert = useRef<HTMLElement | null>(null)

  const laden = useCallback(async () => {
    const { data, error } = await supabase.from('zentrale_auftraege').select(SPALTEN).order('created_at', { ascending: false }).limit(40)
    if (error) { setFehler(true); return }
    setFehler(false)
    setListe((data ?? []) as Auftrag[])
  }, [])

  useEffect(() => { laden() }, [laden])

  // Solange noch etwas läuft: alle 4 Sekunden nachsehen. Sonst beim Zurückkommen in die App.
  const laeuft = (liste ?? []).some((a) => a.status !== 'fertig' && a.status !== 'fehler')
  useEffect(() => {
    const sicht = () => { if (document.visibilityState === 'visible') laden() }
    document.addEventListener('visibilitychange', sicht)
    const t = laeuft ? window.setInterval(laden, 4000) : undefined
    return () => { document.removeEventListener('visibilitychange', sicht); if (t) window.clearInterval(t) }
  }, [laeuft, laden])

  useEffect(() => { markiert.current?.scrollIntoView({ block: 'center' }) }, [ziel, liste === null])

  return (
    <div className="zt">
      <h1 className="h-gruss">Zentrale</h1>
      <p className="zt-unter">Was du per Knopf gesagt hast – und was daraufhin passiert ist.</p>

      {fehler && <p className="zt-leer" role="alert">Der Verlauf lässt sich gerade nicht laden.</p>}
      {liste && liste.length === 0 && !fehler && <p className="zt-leer">Noch keine Sprachnachricht. Halte den Action-Button am iPhone gedrückt und sprich los.</p>}

      {(liste ?? []).map((a) => {
        const gesagt = a.transkript || a.text_eingabe
        const getan = a.ergebnis || a.antwort
        const kaputt = a.status === 'fehler'
        const fertig = a.status === 'fertig'
        return (
          <article key={a.id} ref={a.id === ziel ? (el) => { markiert.current = el } : undefined}
            className={`zt-karte${a.id === ziel ? ' ziel' : ''}${kaputt ? ' kaputt' : ''}`}>
            <header>
              <span className="zt-wann">{wannText(a.created_at)}</span>
              <span className={`zt-status ${kaputt ? 'rot' : fertig ? 'gruen' : 'laeuft'}`}>
                {kaputt ? <TriangleAlert size={14} /> : fertig ? <Check size={14} /> : <Loader2 size={14} className="zt-dreh" />}
                {kaputt ? 'Hat nicht geklappt' : fertig ? 'Erledigt' : 'Läuft noch'}
              </span>
            </header>
            <p className="zt-gesagt"><Mic size={14} aria-hidden /> {gesagt || 'Aufnahme wird gerade verstanden …'}</p>
            {kaputt
              ? <p className="zt-getan">{a.fehler || 'Unbekannter Fehler.'}</p>
              : getan
                ? <p className="zt-getan">{getan}</p>
                : <p className="zt-getan warte">Ich bin dran …</p>}
          </article>
        )
      })}
    </div>
  )
}
