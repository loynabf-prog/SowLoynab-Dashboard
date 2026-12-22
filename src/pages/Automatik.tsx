// /automatik: Was von selbst laeuft, was steht -- und was bald fehlt.
// Ersetzt seit 22.12.2026 die Seite "Pilot" und den Systemstatus in den
// Einstellungen. Regeln: lib/automatik.ts (Ablaeufe) und lib/pilot.ts (Vorschau).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { heute } from '../lib/datum'
import { wann } from '../lib/zeitpunkt'
import { useIdentity } from '../context/IdentityContext'
import { ablaeufe, automatikSatz, type AAuftrag, type AStatus, type Ablauf } from '../lib/automatik'
import { meine, type Pilot } from '../lib/pilot'
import { KundenZeile, PilotListe, usePilot } from '../components/Pilot'
import '../styles/automatik.css'

export interface AutomatikDemo { ablaeufe: Ablauf[]; pilot: Pilot }

async function ladeAblaeufe(): Promise<Ablauf[]> {
  const [st, au, up] = await Promise.all([
    supabase.from('system_status').select('job, last_ok, last_error, detail'),
    supabase.from('video_aenderungen').select('status, chat_status, created_at').is('deleted_at', null).neq('status', 'erledigt'),
    supabase.from('uploads').select('metricool_id', { count: 'exact', head: true }).is('deleted_at', null).eq('status', 'geplant').gte('datum', heute()),
  ])
  for (const r of [st, au, up]) if (r.error) throw r.error
  return ablaeufe({ jetzt: Date.now(), status: (st.data ?? []) as AStatus[], auftraege: (au.data ?? []) as AAuftrag[], eingeplant: up.count ?? 0 })
}

export default function Automatik({ demo }: { demo?: AutomatikDemo } = {}) {
  const navigate = useNavigate()
  const { memberId } = useIdentity()
  const echt = usePilot(!demo)
  const pilot = demo?.pilot ?? echt.pilot
  const [laeufe, setLaeufe] = useState<Ablauf[] | null>(demo?.ablaeufe ?? null)
  const [fehler, setFehler] = useState<string | null>(null)
  const [wer, setWer] = useState<'meine' | 'alle'>('meine')

  const laden = useCallback(async () => {
    if (demo) return
    try { setLaeufe(await ladeAblaeufe()); setFehler(null) } catch (e) { setFehler((e as Error)?.message || 'Konnte den Stand nicht laden') }
  }, [demo])
  useEffect(() => {
    laden()
    const t = setInterval(laden, 5 * 60_000)
    return () => clearInterval(t)
  }, [laden])

  // Ohne "wer bin ich" gibt es kein "Meine"
  const nur = memberId ? wer : 'alle'
  const liste = useMemo(() => (!pilot ? [] : nur === 'meine' ? meine(pilot.empfehlungen, memberId) : pilot.empfehlungen), [pilot, nur, memberId])
  const lagen = useMemo(() => (pilot?.lagen ?? []).filter((l) => l.kunde.client_type !== 'eigen'), [pilot])

  return (
    <div className="page at">
      <h1 className="at-titel">{laeufe ? automatikSatz(laeufe) : fehler ? 'Stand unbekannt.' : 'Schaut nach …'}</h1>
      {(fehler || echt.fehler) && <div className="error-box" style={{ marginBottom: 16 }}>{fehler ?? echt.fehler}</div>}

      {laeufe && (
        <div className="at-liste">
          {laeufe.map((a) => {
            const innen = (
              <>
                <i className="at-punkt" aria-hidden />
                <span className="at-text">
                  <strong>{a.name}</strong>
                  <span className="at-stand">{a.ok && a.zuletzt ? `Zuletzt ${wann(a.zuletzt)}` : a.stand}{!a.ok && a.zuletzt ? `, zuletzt ${wann(a.zuletzt)}` : ''}</span>
                  <small>{a.hilfe ?? a.was}</small>
                </span>
                {a.ziel && <ChevronRight className="n-chevron" />}
              </>
            )
            return a.ziel
              ? <button key={a.key} className={`at-zeile ${a.ok ? '' : 'steht'}`} onClick={() => navigate(a.ziel!)}>{innen}</button>
              : <div key={a.key} className={`at-zeile ${a.ok ? '' : 'steht'}`}>{innen}</div>
          })}
        </div>
      )}
      <p className="p-fuss">Morgen-Nachricht, Briefkasten und Drive-Import laufen auch, melden dem CRM aber keinen Stand.</p>

      <div className="n-abschnitt"><h2>Was bald fehlt</h2></div>
      {memberId && (
        <div className="n-segment" role="radiogroup" aria-label="Wessen Kunden">
          <button role="radio" aria-checked={wer === 'meine'} className={wer === 'meine' ? 'on' : ''} onClick={() => setWer('meine')}>Meine Kunden</button>
          <button role="radio" aria-checked={wer === 'alle'} className={wer === 'alle' ? 'on' : ''} onClick={() => setWer('alle')}>Alle</button>
        </div>
      )}
      {pilot && <PilotListe liste={liste} onNeu={echt.neu} leer={<div className="pl-leer">Für die nächsten 30 Tage ist alles da.</div>} />}

      {lagen.length > 0 && <div className="n-abschnitt"><h2>Monat je Kunde</h2></div>}
      {lagen.map((l) => <KundenZeile key={l.kunde.client_id} l={l} />)}
    </div>
  )
}
