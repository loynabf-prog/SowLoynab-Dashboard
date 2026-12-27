// "Nur du" auf der Startseite: oben gross die EINE wichtigste Sache, darunter
// der Rest als Liste. Logik in lib/nurDu.ts -- hier nur Anzeige und Knoepfe.
// "Spaeter" legt eine Karte bis morgen weg (nur auf diesem Geraet).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, CalendarClock, Camera, Check, ChevronRight, CircleHelp, Eye, Flame, ReceiptEuro, Send, Target, Timer, type LucideIcon } from 'lucide-react'
import LogoFrame from './LogoFrame'
import { useToast } from '../context/ToastContext'
import { useIdentity } from '../context/IdentityContext'
import { useLaufend } from '../lib/jobs'
import { heute, datumPlus } from '../lib/datum'
import { celebrate } from '../lib/confetti'
import { alsGepostet } from '../lib/videoAktionen'
import { einplanen } from '../lib/pilotAktionen'
import { kurzDatum } from '../lib/pilot'
import { nochmalEinplanen, postGeklaert, rausBestaetigen, type Laeuft, type Schritt, type SchrittArt } from '../lib/nurDu'
import '../styles/nurdu.css'

const SYMBOL: Record<SchrittArt, LucideIcon> = {
  stoppen: AlertTriangle, getauscht: AlertTriangle, klemmt: AlertTriangle, fehler: AlertTriangle, posten: Send, bestaetigen: CircleHelp, metricool: AlertTriangle, pruefen: Eye,
  einplanen: CalendarClock, drehen: Camera, haengt: Flame, rechnung: ReceiptEuro, leads: Target,
}
const MERKER = 'sl-spaeter'
const lies = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(MERKER) ?? '{}') } catch { return {} } }

/** Bis morgen weggelegte Karten; Abgelaufenes raeumt sich selbst weg. */
function useSpaeter(): [Record<string, string>, (key: string | null) => void] {
  const [weg, setWeg] = useState(() => Object.fromEntries(Object.entries(lies()).filter(([, bis]) => bis > heute())))
  const setze = useCallback((key: string | null) => {
    setWeg((alt) => {
      const neu = key ? { ...alt, [key]: datumPlus(heute(), 1) } : {}
      try { localStorage.setItem(MERKER, JSON.stringify(neu)) } catch { /* privater Modus */ }
      return neu
    })
  }, [])
  return [weg, setze]
}

function Zeichen({ s }: { s: Schritt }) {
  const I = SYMBOL[s.art]
  if (!s.kunde) return <span className="nd-zeichen"><I strokeWidth={2.1} /></span>
  return <span className="nd-logo"><LogoFrame name={s.kunde.name} logoUrl={s.kunde.logo} /><i className={['stoppen', 'getauscht', 'klemmt', 'fehler', 'metricool'].includes(s.art) ? 'rot' : ''}><I strokeWidth={2.6} /></i></span>
}

/** imKunden: in der Kundenakte -- ohne Ueberschrift, Logo und Stempeluhr, ohne Knopf auf die eigene Seite */
export function NurDuListe({ schritte, onNeu, imKunden }: { schritte: Schritt[]; onNeu: () => void; imKunden?: string }) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { memberId } = useIdentity()
  const { laufend } = useLaufend(memberId)
  const [weg, spaeter] = useSpaeter()
  const [tut, setTut] = useState<string | null>(null)
  const [fertig, setFertig] = useState<string[]>([])
  const [alle, setAlle] = useState(false)
  // Frisch geladen heisst: die Liste stimmt wieder selbst
  useEffect(() => { setFertig([]) }, [schritte])

  const da = useMemo(() => schritte.filter((s) => !weg[s.key] && !fertig.includes(s.key)), [schritte, weg, fertig])
  const weggelegt = schritte.filter((s) => weg[s.key]).length
  const [erste, ...rest] = da
  const zeigen = alle ? rest : rest.slice(0, 5)

  const sammel = (s: Schritt) => s.videos.length > 1

  /** ids: nur diese Videos (Einzelknopf in der Namensliste), sonst die ganze Karte */
  async function tun(s: Schritt, ids: string[] = s.videoIds) {
    if (tut) return
    if (!['posten', 'bestaetigen', 'einplanen', 'getauscht', 'klemmt'].includes(s.art)) { navigate(s.ziel); return }
    if (s.art === 'klemmt' && !confirm('Hast du in Metricool nachgesehen, dass der Post dort NICHT steht? Sonst geht er doppelt raus.')) return
    setTut(ids.length === s.videoIds.length ? s.key : ids[0])
    try {
      let fehler: string | null = null
      if (s.art === 'einplanen') {
        const r = await einplanen(s.kunde!.id, ids)
        fehler = r.fehler
        if (!fehler) toast(r.anzahl ? `Verteilt auf ${r.tage.map(kurzDatum).join(', ')}` : 'Nichts zu verteilen – ein Schnitt-Auftrag ist noch offen')
      } else if (s.art === 'getauscht') {
        fehler = await postGeklaert(ids)
        if (!fehler) toast('Erledigt')
      } else if (s.art === 'klemmt') {
        fehler = await nochmalEinplanen(ids[0])
        if (!fehler) toast('Wird beim nächsten Lauf neu eingeplant')
      } else if (s.art === 'posten') {
        fehler = await alsGepostet({ id: ids[0] })
        if (!fehler) { celebrate(); toast('Gepostet') }
      } else {
        const r = await rausBestaetigen(ids)
        fehler = r.fehler
        if (!fehler) toast(r.anzahl === 0 ? 'Hat sich inzwischen geändert – neu geladen' : r.anzahl === 1 ? 'Als gepostet eingetragen' : `${r.anzahl} Posts eingetragen`)
      }
      if (fehler) toast('Konnte nicht speichern: ' + fehler)
      else if (ids.length === s.videoIds.length) setFertig((x) => [...x, s.key])
      else setFertig((x) => [...x, ...ids])
    } catch (e) {
      toast('Konnte nicht speichern: ' + ((e as Error)?.message ?? 'Fehler'))
    } finally {
      setTut(null)
      onNeu()
    }
  }

  const stunde = new Date().getHours()
  const ohneJob = !imKunden && !!memberId && !laufend && stunde >= 8 && stunde < 20

  return (
    <section className="nd" aria-label="Was dich braucht">
      {!imKunden && <header className="nd-kopf">
        <h1>{da.length === 0 ? (weggelegt ? 'Für heute fertig.' : 'Alles läuft.') : da.length === 1 ? 'Eine Sache braucht dich.' : `${da.length} Sachen brauchen dich.`}</h1>
        {weggelegt > 0 && <button className="nd-text" onClick={() => spaeter(null)}>{weggelegt} für morgen weggelegt – zurückholen</button>}
      </header>}

      {erste ? (
        <article className="nd-eins" key={erste.key}>
          {!imKunden && <div className="nd-eins-kopf"><Zeichen s={erste} /><span>{erste.kunde?.name ?? 'Agentur'}</span></div>}
          <h2>{erste.titel}</h2>
          <p>{erste.satz}</p>
          {/* Mehrere Posts: erst sehen, welche -- dann einzeln oder alle bestaetigen */}
          {sammel(erste) && (
            <ul className="nd-namen">
              {erste.videos.filter((v) => !fertig.includes(v.id)).map((v) => (
                <li key={v.id}><span>{v.titel}{v.datum && <small>{kurzDatum(v.datum)}</small>}</span>
                  <button disabled={!!tut} onClick={() => tun(erste, [v.id])}>{tut === v.id ? 'Moment …' : 'Ist raus'}</button></li>
              ))}
            </ul>
          )}
          <div className="nd-knoepfe">
            {!(erste.art === 'posten' && sammel(erste)) && <button className="nd-los" disabled={!!tut} onClick={() => tun(erste)}>{tut === erste.key ? 'Moment …' : erste.aktion}</button>}
            {['posten', 'bestaetigen', 'einplanen', 'getauscht', 'klemmt'].includes(erste.art) && erste.ziel !== `/client/${imKunden}` && <button className="nd-leise" onClick={() => navigate(erste.ziel)}>Ansehen</button>}
            <button className="nd-leise" onClick={() => spaeter(erste.key)}>Morgen</button>
          </div>
        </article>
      ) : imKunden ? null : (
        <div className="nd-leer"><Check strokeWidth={2.4} /><span>{weggelegt ? 'Der Rest kommt morgen wieder.' : 'Nichts wartet auf dich. Schönen Tag.'}</span></div>
      )}

      {rest.length > 0 && (
        <div className="nd-rest">
          {zeigen.map((s) => (
            <button key={s.key} className="nd-zeile" onClick={() => navigate(s.ziel)}>
              <Zeichen s={imKunden ? { ...s, kunde: null } : s} />
              <span className="nd-zeile-text"><strong>{s.titel}</strong><small>{[!imKunden && s.kunde?.name, s.satz].filter(Boolean).join(' · ')}</small></span>
              <ChevronRight className="nd-pfeil" />
            </button>
          ))}
          {rest.length > 5 && <button className="nd-mehr" onClick={() => setAlle((x) => !x)}>{alle ? 'Weniger zeigen' : `${rest.length - 5} weitere zeigen`}</button>}
        </div>
      )}
      {ohneJob && (
        <button className="nd-job" onClick={() => window.dispatchEvent(new Event('open-stempeluhr'))}><Timer strokeWidth={2.1} />Kein Job gestempelt<b>Einstempeln</b></button>
      )}
    </section>
  )
}

/** Der ruhige Teil: was gerade ohne euch passiert -- oder still ausgefallen ist. */
export function LaeuftVonSelbst({ laeuft }: { laeuft: Laeuft[] }) {
  return (
    <section className="nd-laeuft" aria-label="Läuft von selbst">
      <h2><Link to="/automatik">Läuft von selbst<ChevronRight aria-hidden /></Link></h2>
      <dl>
        {laeuft.map((l) => (
          <div key={l.key} className={l.ok ? '' : 'warn'}>
            <dt><i aria-hidden />{l.name}</dt>
            <dd>{l.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
