// Drehtage setzen: wer braucht einen, drei freie Tage zur Wahl, ein Tipp
// traegt alle ein. Vorschlaege: lib/drehplan.ts. Eingetragen wird nur bei uns
// im Kalender; die Nachricht an den Kunden wird kopiert, nie verschickt.
import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Minus, Plus } from 'lucide-react'
import Modal from './Modal'
import LogoFrame from './LogoFrame'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { datumPlus, heute } from '../lib/datum'
import { kundenLage, type PilotKunde } from '../lib/pilot'
import { MAX_VIDEOS, drehFrage, drehVorschlaege, type DTermin, type DrehVorschlag, type Zeitfenster } from '../lib/drehplan'
import '../styles/drehplan.css'

const kurz = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })
interface Wahl { an: boolean; tag: number; videos: number }

export async function ladeDrehVorschlaege(): Promise<DrehVorschlag[]> {
  const tag = heute()
  const [k, e] = await Promise.all([
    supabase.from('pilot_kunden').select('*'),
    supabase.from('events').select('starts_on, ends_on, starts_at, ends_at, member_ids, client_id, kind, kategorie').is('deleted_at', null)
      .lte('starts_on', datumPlus(tag, 45)).or(`ends_on.gte.${tag},and(ends_on.is.null,starts_on.gte.${tag})`),
  ])
  const f = k.error ?? e.error
  if (f) throw new Error(f.message)
  return drehVorschlaege(((k.data ?? []) as PilotKunde[]).map((x) => kundenLage(x)), (e.data ?? []) as DTermin[], tag)
}

export default function DrehPlaner({ onClose, onSaved, demo }: { onClose: () => void; onSaved: () => void; demo?: DrehVorschlag[] }) {
  const { user } = useAuth()
  const { toast } = useToast()
  const [liste, setListe] = useState<DrehVorschlag[] | null>(null)
  const [wahl, setWahl] = useState<Record<string, Wahl>>({})
  const [fehler, setFehler] = useState<string | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const [fertig, setFertig] = useState<{ name: string; f: Zeitfenster }[] | null>(null)
  const [kopiert, setKopiert] = useState<string | null>(null)

  const zeige = useCallback((l: DrehVorschlag[]) => {
    setListe(l)
    setWahl(Object.fromEntries(l.map((v) => [v.clientId, { an: !v.frage && v.tage.length > 0, tag: 0, videos: v.videos }])))
  }, [])
  useEffect(() => {
    if (demo) { zeige(demo); return }
    ladeDrehVorschlaege().then(zeige).catch((e) => setFehler((e as Error).message))
  }, [demo, zeige])

  const setze = (id: string, p: Partial<Wahl>) => setWahl((w) => ({ ...w, [id]: { ...w[id], ...p } }))
  const gewaehlt = (liste ?? []).filter((v) => wahl[v.clientId]?.an && v.tage.length)
  const doppelt = new Set(gewaehlt.map((v) => v.tage[wahl[v.clientId].tag].datum)).size < gewaehlt.length

  async function eintragen() {
    if (!gewaehlt.length || laeuft || doppelt) return
    setLaeuft(true); setFehler(null)
    const zeilen = gewaehlt.map((v) => ({ v, f: v.tage[wahl[v.clientId].tag] }))
    if (!demo) {
      // Kurz vorher frisch nachsehen: vielleicht hat der andere gerade denselben Tag belegt
      try {
        const neu = await ladeDrehVorschlaege()
        const frei = zeilen.every(({ v, f }) => neu.some((n) => n.clientId === v.clientId && n.tage.some((t) => t.datum === f.datum && t.von === f.von && t.bis === f.bis)))
        if (!frei) { zeige(neu); setFehler('Im Kalender hat sich gerade etwas geändert. Das sind die neuen Vorschläge.'); setLaeuft(false); return }
      } catch (e) { setFehler((e as Error)?.message || 'Konnte den Kalender nicht prüfen.'); setLaeuft(false); return }
      const { error } = await supabase.from('events').insert(zeilen.map(({ v, f }) => ({
        title: `Drehtag ${v.name}`, kind: 'dreh', kategorie: 'dreh', client_id: v.clientId, planned_videos: wahl[v.clientId].videos,
        starts_on: f.datum, starts_at: f.von, ends_at: f.bis, member_ids: [], created_by: user?.id ?? null,
      })))
      if (error) { setFehler(error.message); setLaeuft(false); return }
      window.dispatchEvent(new Event('daten-geaendert'))
    }
    setLaeuft(false)
    setFertig(zeilen.map(({ v, f }) => ({ name: v.name, f })))
    onSaved()
  }
  async function kopieren(name: string, f: Zeitfenster) {
    try { await navigator.clipboard.writeText(drehFrage(f)); setKopiert(name); toast('Nachricht kopiert') } catch { toast('Kopieren hat nicht geklappt') }
  }

  return (
    <Modal title={fertig ? 'Steht im Kalender' : 'Drehtage setzen'} onClose={onClose}>
      <div className="dp">
        {fehler && <div className="error-box">{fehler}</div>}
        {!liste && !fehler && <p className="dp-leer">Suche freie Tage …</p>}
        {liste?.length === 0 && <p className="dp-leer">Gerade braucht niemand einen neuen Drehtag. Der Vorrat reicht für 30 Tage oder der Dreh steht schon.</p>}

        {fertig ? (
          <>
            <p className="dp-satz">Jetzt noch beim Kunden anfragen. Die Nachricht liegt bereit:</p>
            {fertig.map(({ name, f }) => (
              <div key={name} className="dp-fertig">
                <span><strong>{name}</strong><small>{drehFrage(f)}</small></span>
                <button onClick={() => kopieren(name, f)} aria-label={`Nachricht für ${name} kopieren`}>{kopiert === name ? <Check size={20} /> : <Copy size={20} />}</button>
              </div>
            ))}
            <button className="btn btn-primary dp-los" onClick={onClose}>Fertig</button>
          </>
        ) : liste && liste.length > 0 && (
          <>
            <p className="dp-satz">An diesen Tagen habt ihr beide drei Stunden frei.</p>
            {liste.map((v) => {
              const w = wahl[v.clientId]
              if (!w) return null
              return (
                <div key={v.clientId} className={`dp-kunde ${w.an ? 'an' : ''}`}>
                  <button className="dp-kopf" role="checkbox" aria-checked={w.an} disabled={!v.tage.length} onClick={() => setze(v.clientId, { an: !w.an })}>
                    <LogoFrame name={v.name} logoUrl={v.logo} className="a-logo" />
                    <span><strong>{v.name}</strong><small className={v.frage ? 'frage' : ''}>{v.tage.length === 0 ? 'Kein freier Tag in den nächsten Wochen' : v.frage ?? `${v.fehlt} Videos fehlen in den nächsten 30 Tagen`}</small></span>
                    <i>{w.an && <Check size={15} strokeWidth={3} />}</i>
                  </button>
                  {w.an && (
                    <div className="dp-wahl">
                      <div className="dp-tage" role="radiogroup" aria-label={`Tag für ${v.name}`}>
                        {v.tage.map((f, i) => (
                          <button key={f.datum} role="radio" aria-checked={w.tag === i} onClick={() => setze(v.clientId, { tag: i })}><strong>{kurz(f.datum)}</strong><small>{f.von} Uhr</small></button>
                        ))}
                      </div>
                      <div className="dp-zahl">
                        <button onClick={() => setze(v.clientId, { videos: Math.max(1, w.videos - 1) })} aria-label="Weniger Videos"><Minus size={18} /></button>
                        <span aria-live="polite">{w.videos} {w.videos === 1 ? 'Video' : 'Videos'}</span>
                        <button onClick={() => setze(v.clientId, { videos: Math.min(MAX_VIDEOS + 6, w.videos + 1) })} aria-label="Mehr Videos"><Plus size={18} /></button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
            {doppelt && <p className="dp-warn">Zwei Kunden liegen auf demselben Tag. Nimm bei einem einen anderen.</p>}
            <button className="btn btn-primary dp-los" disabled={!gewaehlt.length || laeuft || doppelt} onClick={eintragen}>
              {laeuft ? 'Trage ein …' : gewaehlt.length === 0 ? 'Niemand ausgewählt' : gewaehlt.length === 1 ? 'Drehtag eintragen' : `${gewaehlt.length} Drehtage eintragen`}
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
