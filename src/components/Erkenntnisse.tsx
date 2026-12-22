// "Was wir daraus machen": je Kunde ein Satz, aufgeklappt die Belege, und ein
// Knopf, der es ins gemeinsame Wissen schreibt (Tabelle wissen). Dort liest
// Claude es beim naechsten Skript. Regeln: lib/erkenntnisse.ts.
import { useEffect, useState } from 'react'
import { BookmarkPlus, Check, ChevronDown, TrendingDown, TrendingUp } from 'lucide-react'
import LogoFrame from './LogoFrame'
import { supabase } from '../lib/supabase'
import { useIdentity } from '../context/IdentityContext'
import { useToast } from '../context/ToastContext'
import { heute } from '../lib/datum'
import { LEARNING_TITEL, befundText, hatInhalt, learningText, type KundenErkenntnis } from '../lib/erkenntnisse'
import '../styles/erkenntnisse.css'

export interface EKunde { id: string; name: string; logo_url: string | null }

export default function Erkenntnisse({ liste, zeitraum, offenStart, demo }: { liste: { kunde: EKunde; e: KundenErkenntnis }[]; zeitraum: string; offenStart?: boolean; demo?: boolean }) {
  const { memberId } = useIdentity()
  const { toast } = useToast()
  const [offen, setOffen] = useState<string | null>(null)
  const [gemerkt, setGemerkt] = useState<Record<string, { id: string; tag: string }>>({})
  const [laeuft, setLaeuft] = useState<string | null>(null)

  useEffect(() => {
    if (demo) return
    supabase.from('wissen').select('id, client_id, updated_at').eq('titel', LEARNING_TITEL).eq('kategorie', 'learning').is('deleted_at', null)
      .then(({ data }) => setGemerkt(Object.fromEntries(((data ?? []) as { id: string; client_id: string | null; updated_at: string }[]).filter((w) => w.client_id).map((w) => [w.client_id!, { id: w.id, tag: w.updated_at.slice(0, 10) }]))))
  }, [demo])

  async function merken(k: EKunde, e: KundenErkenntnis) {
    if (laeuft) return
    setLaeuft(k.id)
    const tag = heute()
    let alt: { id: string } | undefined = gemerkt[k.id]
    // Frisch nachsehen, statt der geladenen Liste zu glauben: sonst entsteht ein zweiter Eintrag
    if (!demo && !alt) {
      const da = await supabase.from('wissen').select('id').eq('client_id', k.id).eq('titel', LEARNING_TITEL).eq('kategorie', 'learning').is('deleted_at', null).limit(1)
      if (da.error) { setLaeuft(null); toast('Konnte nicht speichern: ' + (da.error.message || 'keine Verbindung')); return }
      alt = (da.data as { id: string }[])[0]
    }
    const inhalt = learningText(e, tag, zeitraum)
    // Je Kunde genau ein Eintrag, der mitwaechst; aeltere Staende hebt der Verlauf auf
    const r = demo ? { data: { id: 'demo' }, error: null } : alt
      ? await supabase.from('wissen').update({ inhalt, geaendert_von: memberId ?? null }).eq('id', alt.id).select('id').maybeSingle()
      : await supabase.from('wissen').insert({ client_id: k.id, kategorie: 'learning', titel: LEARNING_TITEL, inhalt, tags: ['zahlen'], autor_id: memberId ?? null }).select('id').maybeSingle()
    setLaeuft(null)
    if (r.error || !r.data) { toast('Konnte nicht speichern' + (r.error ? ': ' + r.error.message : '')); return }
    setGemerkt((g) => ({ ...g, [k.id]: { id: (r.data as { id: string }).id, tag } }))
    toast('Gemerkt. Claude liest es beim nächsten Skript.')
  }

  if (!liste.length) return null
  return (
    <div className="ek">
      {liste.map(({ kunde, e }) => {
        const auf = offenStart ? offen !== kunde.id : offen === kunde.id
        const g = gemerkt[kunde.id]
        return (
          <section key={kunde.id} className="ek-kunde">
            <button className="ek-kopf" aria-expanded={auf} onClick={() => setOffen(offen === kunde.id ? null : kunde.id)}>
              <LogoFrame name={kunde.name} logoUrl={kunde.logo_url} className="a-logo" />
              <span><small>{kunde.name}</small><strong>{e.satz}</strong></span>
              <ChevronDown className={auf ? 'auf' : ''} />
            </button>
            {auf && (
              <div className="ek-innen">
                {e.mehr.map((b) => <p key={b.key} className="mehr"><TrendingUp /><span><b>{b.name}</b> {befundText(b)}<small>{b.n} Videos, zum Beispiel {b.beispiele.join(' und ')}</small></span></p>)}
                {e.weniger.map((b) => <p key={b.key} className="weniger"><TrendingDown /><span><b>{b.name}</b> {befundText(b)}<small>{b.n} Videos, zum Beispiel {b.beispiele.join(' und ')}</small></span></p>)}
                {e.vorbilder.length > 0 && <p className="vorbild"><span>Als Vorlage: {e.vorbilder.map((v) => v.titel).join(', ')}</span></p>}
                <p className="ek-basis">{e.anzahl} Videos mit Zahlen, {zeitraum}. Videoart aus Titel, Caption und Skript erkannt.</p>
                {hatInhalt(e) && (
                  <button className="btn btn-primary btn-sm" disabled={laeuft === kunde.id || g?.tag === heute()} onClick={() => merken(kunde, e)}>
                    {g?.tag === heute() ? <><Check size={16} /> Gemerkt</> : <><BookmarkPlus size={16} /> {g ? 'Learning auffrischen' : 'Als Learning merken'}</>}
                  </button>
                )}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
