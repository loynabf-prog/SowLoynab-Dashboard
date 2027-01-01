// Schnitt-Raum: Korrektur-Player (17.11.2026, ausgebaut 07.12.2026).
// ---------------------------------------------------------------------------
// Fassie: abspielen, anhalten, an der Stelle Korrektur einsprechen oder tippen,
// weiterschauen. Am Ende Allgemeines (Ton, Musik, Tempo). "Korrektur abschicken"
// buendelt alles ("bei 0:07 – …, allgemein – …") und der Mac-Dienst gibt es
// dem Schnitt-Chat, der das Video geschnitten hat. Neue Vorschau kommt von selbst.
//   - Vorschau: 720p aus dem CRM-Speicher (Mac-Dienst), sonst Dropbox
//   - Sprache -> Whisper auf dem Mac (Text erscheint nach ein paar Sekunden)
//   - Mini-Standbild je Korrektur, Tipp auf eine Korrektur springt hin
//   - Bei Pause aufs Bild tippen = Stelle markieren ("hier")

import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, BadgeCheck, Bookmark, Check, ChevronUp, Copy, Crosshair, Eye, EyeOff, Layers, Loader2, Mic, Pause, Pencil, Play, RefreshCw, Send, SkipBack, SkipForward, Square, Trash2, UserCheck, X, Zap,
} from 'lucide-react'
import { anKundenSchicken, freigabeLink, freigabeNachricht, ladeFreigabe, statusText, whatsappLink, zurueckziehen, type KundenFreigabe } from '../lib/kundenFreigabe'
import { supabase } from '../lib/supabase'
import { dropbox, type Eintrag } from '../lib/medien'
import { heute as heuteIso } from '../lib/datum'
import { useIdentity } from '../context/IdentityContext'
import { aufnahmeMoeglich, diktatMoeglich, istIOS, starteAufnahme, starteDiktat, standbild, type Aufnahme, type Diktat } from '../lib/aufnahme'
import { abspielLage, WACHE_MS, zeit, korrekturInhalt, naechstesVideo, SICHERE_ZONEN, korrekturText, vorschauDateien, deadlineText, deadlineLage, schnittLageText, braucheFinal, serieVon, vorgabePasst, offeneVorgaben, vorgabeKurz, vorgabenText, type Kommentar, type FlowVideo, type Vorgabe } from '../lib/schnitt'
import { ungeprueft, postMs } from '../lib/portalStand'
import { supabaseDaten, type SchnittDaten, type SVideo as Video, type SAuftrag as Auftrag } from '../lib/schnittDaten'
import '../styles/schnitt.css'

/** Steuerung der Haupt-Eingabe von aussen (Leertaste am PC). */
interface EingabeSteuerung {
  /** Laeuft gerade Diktat oder Aufnahme? */
  aktiv: () => boolean
  /** Mikro starten (wie Antippen). */
  starte: () => void
  /** Mikro beenden und merken (wie nochmal Antippen). */
  fertig: () => Promise<void>
  /** Sofort abbrechen, nichts merken, Mikro frei. */
  abbruch: () => void
}

/** Zustand des Mikros fuer die Anzeige im Bild (Handy: Live-Text ueber dem Video). */
export interface MikroZustand { laeuft: boolean; text: string; sek: number }

/** Textfeld + Mikro (20.12.2026). Mikro nimmt immer auf -> Whisper auf dem Mac schreibt sauber um
 *  (kennt Kunden- und Schnittbegriffe). Am Mac zeigt die Browser-Erkennung dabei live einen
 *  vorlaeufigen Text, den Whisper ersetzt. Am iPhone nur Aufnahme (beides zusammen stoert sich dort).
 *  Nach dem Stopp ist das Mikro immer komplett frei (Bluetooth-Kopfhoerer zurueck auf Musik). */
const Eingabe = forwardRef<EingabeSteuerung, {
  platzhalter: string
  onStart?: () => void
  onSpeichern: (text: string, audio: { blob: Blob; endung: string } | null, vorlaeufig?: string) => Promise<boolean>
  onZustand?: (z: MikroZustand) => void
  onFehler?: (text: string) => void
  busy: boolean
  autoFokus?: React.MutableRefObject<HTMLTextAreaElement | null>
  kopf?: React.ReactNode
  schnell?: React.ReactNode
}>(function Eingabe({ platzhalter, onStart, onSpeichern, onZustand, onFehler, busy, autoFokus, kopf, schnell }, steuerRef) {
  const [text, setText] = useState('')
  const [aufnahme, setAufnahme] = useState<Aufnahme | null>(null)
  const [diktat, setDiktat] = useState<Diktat | null>(null)
  const [live, setLive] = useState('')
  const [sek, setSek] = useState(0)
  const [fehler, setFehler] = useState('')
  const eigen = useRef<HTMLTextAreaElement | null>(null)
  const feld = autoFokus ?? eigen
  const basis = useRef('')
  const liveRef = useRef('')
  const textRef = useRef('')
  textRef.current = text
  // aktueller Stand fuer Abbruch/Unmount (State ist in Callbacks oft veraltet)
  const aufnahmeRef = useRef<Aufnahme | null>(null)
  const diktatRef = useRef<Diktat | null>(null)
  const startet = useRef(false)
  const runde = useRef(0) // steigt bei jedem Start/Abbruch -> spaete getUserMedia-Antworten werden verworfen
  const laeuft = !!aufnahme || !!diktat

  const setzeAufnahme = (a: Aufnahme | null) => { aufnahmeRef.current = a; setAufnahme(a) }
  const setzeDiktat = (d: Diktat | null) => { diktatRef.current = d; setDiktat(d) }
  const setzeLive = (t: string) => { liveRef.current = t; setLive(t) }

  useEffect(() => {
    if (!laeuft) return
    const t0 = Date.now()
    const iv = setInterval(() => setSek((Date.now() - t0) / 1000), 200)
    return () => clearInterval(iv)
  }, [laeuft])
  useEffect(() => { onZustand?.({ laeuft, text: live, sek }) }, [laeuft, live, sek, onZustand])
  useEffect(() => { if (fehler) onFehler?.(fehler) }, [fehler, onFehler])
  // Seite verlassen: Mikro sofort frei
  useEffect(() => () => { runde.current++; aufnahmeRef.current?.abbrechen(); diktatRef.current?.abbrechen() }, [])

  async function aufnahmeStarten(meine: number) {
    startet.current = true
    try {
      const a = await starteAufnahme()
      if (meine !== runde.current) { a.abbrechen(); return } // inzwischen abgebrochen
      setzeAufnahme(a)
    } catch {
      if (meine !== runde.current) return
      // Kein Mikro fuer die Aufnahme -> wenigstens das Diktat weiterlaufen lassen
      if (!diktatRef.current) setFehler('Mikrofon nicht erlaubt – in den Browser-Einstellungen freigeben oder das Mikro der Tastatur nutzen.')
    } finally {
      if (meine === runde.current) startet.current = false
    }
  }

  function diktatStarten(meine: number, nurVorschau: boolean) {
    try {
      const d = starteDiktat(
        (t) => { if (meine === runde.current) setzeLive(t) },
        () => {
          if (meine !== runde.current) return
          setzeDiktat(null)
          setzeLive('')
          // Nur Diktat und es geht nicht (z. B. Home-Bildschirm-App) -> doch aufnehmen
          if (!nurVorschau && aufnahmeMoeglich() && !aufnahmeRef.current && !startet.current) aufnahmeStarten(meine)
        },
      )
      setzeDiktat(d)
    } catch { /* Vorschau ist nur Zusatz */ }
  }

  function abbruch() {
    runde.current++
    startet.current = false
    aufnahmeRef.current?.abbrechen()
    diktatRef.current?.abbrechen()
    setzeAufnahme(null)
    setzeDiktat(null)
    setzeLive('')
    setText(basis.current)
  }

  async function stoppen() {
    const d = diktatRef.current
    const a = aufnahmeRef.current
    if (!d && !a) { if (startet.current) abbruch(); return } // Mikro-Freigabe noch offen -> nichts zu merken
    runde.current++
    startet.current = false
    setzeDiktat(null)
    setzeAufnahme(null)
    const [gesagt, r] = await Promise.all([d ? d.stopp() : Promise.resolve(''), a ? a.stopp() : Promise.resolve(null)])
    const vorlaeufig = (gesagt || liveRef.current).trim()
    setzeLive('')
    if (r) {
      if (r.sekunden < 0.6 || r.blob.size < 1500) { setText(basis.current); setFehler('Zu kurz – Mikro antippen, sprechen, nochmal antippen.'); return }
      if (await onSpeichern(basis.current, { blob: r.blob, endung: r.endung }, vorlaeufig)) setText('')
      else setText([basis.current.trim(), vorlaeufig].filter(Boolean).join(' '))
      return
    }
    // nur Diktat (Browser ohne Aufnahme)
    const ganz = [basis.current.trim(), vorlaeufig].filter(Boolean).join(' ')
    setText(ganz)
    if (!vorlaeufig) { setFehler('Nichts verstanden – nochmal versuchen.'); return }
    if (await onSpeichern(ganz, null)) setText('')
  }

  function starten() {
    if (diktatRef.current || aufnahmeRef.current || startet.current) return
    setFehler('')
    onStart?.()
    basis.current = textRef.current
    setzeLive('')
    setSek(0)
    const meine = ++runde.current
    if (aufnahmeMoeglich()) {
      aufnahmeStarten(meine)
      if (diktatMoeglich() && !istIOS()) diktatStarten(meine, true)
      return
    }
    if (diktatMoeglich()) { diktatStarten(meine, false); return }
    setFehler('Dieser Browser kann kein Mikro – bitte tippen.')
  }

  async function mikro() {
    setFehler('')
    if (diktatRef.current || aufnahmeRef.current || startet.current) await stoppen()
    else starten()
  }

  useImperativeHandle(steuerRef, () => ({
    aktiv: () => !!diktatRef.current || !!aufnahmeRef.current || startet.current,
    starte: starten,
    fertig: stoppen,
    abbruch,
  }))

  async function speichern() {
    if (!text.trim()) return
    if (await onSpeichern(text, null)) { setText(''); feld.current?.blur() }
  }

  return (
    <div className="sr-eingabe">
      {kopf}
      {laeuft ? (
        <button className="sr-hoer" onClick={mikro}>
          <span className="sr-welle" aria-hidden><i /><i /><i /><i /><i /></span>
          <span className="sr-hoer-text">
            {[basis.current.trim(), live].filter(Boolean).join(' ') || (aufnahme ? 'Ich höre zu …' : 'Sprich einfach …')}
          </span>
          <span className="sr-hoer-zeit">{zeit(sek)}</span>
        </button>
      ) : (
        <textarea
          ref={feld}
          className="input"
          rows={2}
          placeholder={platzhalter}
          value={text}
          enterKeyHint="send"
          onFocus={onStart}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); speichern() }
            if (e.key === 'Escape') (e.target as HTMLElement).blur()
          }}
        />
      )}
      <div className="sr-eingabe-fuss">
        {laeuft && <span className="sr-hinweis sr-hoert">{aufnahme ? 'Whisper schreibt gleich sauber um' : 'Live-Erkennung'} · Mikro antippen zum Merken</span>}
        {fehler && <span className="sr-hinweis">{fehler}</span>}
        {laeuft && <button className="btn btn-sm" onClick={abbruch}><X size={14} />Verwerfen</button>}
        {(diktatMoeglich() || aufnahmeMoeglich()) && (
          <button className={`sr-mikro ${laeuft ? 'an' : ''}`} onClick={(e) => { e.currentTarget.blur(); mikro() }} disabled={busy} aria-label={laeuft ? 'Fertig gesprochen' : 'Einsprechen'} title={laeuft ? 'Fertig – merken' : 'Einsprechen'}>
            {laeuft ? <Square size={18} fill="currentColor" /> : <Mic size={20} />}
          </button>
        )}
        {!laeuft && <button className="btn btn-sm btn-primary" onClick={speichern} disabled={!text.trim() || busy}><Send size={14} />Merken</button>}
      </div>
      {!laeuft && schnell}
    </div>
  )
})

/** Sprachaufnahme anhoeren: Link erst beim Antippen holen. */
function Anhoeren({ pfad, tonLink, gross }: { pfad: string; tonLink: (pfad: string) => Promise<string>; gross: boolean }) {
  const [url, setUrl] = useState<string | null>(null)
  const [fehler, setFehler] = useState(false)
  const los = () => { document.querySelectorAll('video').forEach((f) => f.pause()); setFehler(false); tonLink(pfad).then(setUrl).catch(() => setFehler(true)) }
  if (url) return <audio src={url} controls autoPlay />
  return <button className={`sr-anhoeren ${gross ? '' : 'leise'}`} onClick={los}><Play size={gross ? 15 : 11} fill="currentColor" />{fehler ? 'Lädt nicht, nochmal' : 'Anhören'}</button>
}

const KorrekturZeile = memo(function KorrekturZeile({ k, jetzt, onSpringe, onLoeschen, onAendern, onMerken, tonLink }: {
  k: Kommentar
  jetzt: boolean
  onSpringe: (k: Kommentar) => void
  onLoeschen: (k: Kommentar) => void
  onAendern: (k: Kommentar, text: string) => void
  onMerken?: (k: Kommentar) => void
  tonLink: (pfad: string) => Promise<string>
}) {
  const [bearbeiten, setBearbeiten] = useState(false)
  const [text, setText] = useState(k.text)
  useEffect(() => { if (!bearbeiten) setText(k.text) }, [k.text, bearbeiten])
  const umschreiben = k.transkript_status === 'wartet' || k.transkript_status === 'laeuft'
  const fertig = () => { setBearbeiten(false); if (text.trim() && text.trim() !== k.text) onAendern(k, text.trim()) }
  return (
    <div className={`sr-k ${jetzt ? 'jetzt' : ''} ${k.erledigt ? 'erledigt' : ''}`}>
      <button className="sr-k-bild" onClick={() => onSpringe(k)} aria-label={`Zu ${zeit(k.sekunde)} springen`}>
        {k.standbild?.startsWith('data:image/') ? <img src={k.standbild} alt="" /> : null}
        <span>{k.allgemein ? 'allg.' : <>{zeit(k.sekunde)}{k.bis_sekunde != null && `–${zeit(k.bis_sekunde)}`}</>}</span>
      </button>
      <div className="sr-k-text">
        {bearbeiten ? (
          <textarea className="input" rows={3} autoFocus value={text} onChange={(e) => setText(e.target.value)} onBlur={fertig}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); fertig() } }} />
        ) : (
          <span onClick={() => !umschreiben && setBearbeiten(true)}>
            {umschreiben ? <span className="sr-vorlaeufig">{korrekturInhalt(k)}</span> : (k.text || '—')}
            {umschreiben && <em className="sr-umschreiben"><Loader2 size={13} className="dreht" /> Whisper schreibt um …</em>}
          </span>
        )}
        <small>
          {k.kunde_name && <b className="sr-vom-kunden">von {k.kunde_name} · </b>}
          {k.x != null && <><Crosshair size={11} /> Stelle markiert · </>}
          {k.audio_pfad && <><Mic size={11} /> gesprochen · </>}
          {k.erledigt ? 'erledigt' : k.aenderung_id ? 'abgeschickt' : 'neu'}
          {k.vorschau_version ? ` · v${k.vorschau_version}` : ''}
        </small>
        {k.audio_pfad && <div><Anhoeren pfad={k.audio_pfad} tonLink={tonLink} gross={!!k.kunde_name} /></div>}
      </div>
      {onMerken && !bearbeiten && !umschreiben && k.text.trim() && <button className="sr-k-weg" onClick={() => onMerken(k)} title="Für alle Videos der Serie merken"><Bookmark size={14} /></button>}
      {!k.erledigt && !bearbeiten && !umschreiben && <button className="sr-k-weg" onClick={() => setBearbeiten(true)} title="Bearbeiten"><Pencil size={14} /></button>}
      {!k.erledigt && <button className="sr-k-weg" onClick={() => onLoeschen(k)} title="Löschen"><Trash2 size={14} /></button>}
    </div>
  )
})

/** "Für alle Videos der Serie merken": Text, für wen, automatisch mitgeben, Vorbild. */
function MerkPanel({ k, video, onMerken, onZu }: {
  k: Kommentar
  video: Video
  onMerken: (g: { text: string; serie: string | null; automatisch: boolean; vorbild: boolean }) => Promise<void>
  onZu: () => void
}) {
  const serie = serieVon(video.title)
  const [text, setText] = useState(k.text.trim())
  const [nurSerie, setNurSerie] = useState(!!serie)
  const [automatisch, setAutomatisch] = useState(true)
  const [vorbild, setVorbild] = useState(true)
  const [laeuft, setLaeuft] = useState(false)
  const kunde = video.clients?.name ?? 'Kunde'
  return (
    <div className="sr-merk">
      <div className="sr-liste-kopf"><h3><Bookmark size={15} /> Korrektur merken</h3><button className="sr-k-weg" onClick={onZu} aria-label="Schließen"><X size={16} /></button></div>
      <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="sr-merk-wahl">
        {serie && <button className={`sr-mini ${nurSerie ? 'an' : ''}`} onClick={() => setNurSerie(true)}>Serie „{serie}“</button>}
        <button className={`sr-mini ${!nurSerie ? 'an' : ''}`} onClick={() => setNurSerie(false)}>Alle Videos von {kunde}</button>
      </div>
      <label className="sr-merk-haken"><input type="checkbox" checked={automatisch} onChange={(e) => setAutomatisch(e.target.checked)} />
        Bei der nächsten Korrektur jedes Videos automatisch mitschicken</label>
      <label className="sr-merk-haken"><input type="checkbox" checked={vorbild} onChange={(e) => setVorbild(e.target.checked)} />
        Dieses Video als Vorbild ({k.allgemein ? 'ganzes Video' : `bei ${zeit(k.sekunde)}`})</label>
      <p className="muted sr-merk-info">Die anderen Videos werden nicht sofort neu geschnitten. Die Vorgabe geht erst mit, wenn du dort Korrekturen abschickst. Außerdem erscheint sie als Schnellauswahl.</p>
      <div className="sr-aktionen">
        <button className="btn" onClick={onZu}>Abbrechen</button>
        <button className="btn btn-primary" disabled={!text.trim() || laeuft} onClick={async () => {
          setLaeuft(true)
          await onMerken({ text: text.trim(), serie: nurSerie ? serie : null, automatisch, vorbild })
          setLaeuft(false)
        }}><Bookmark size={16} />Merken</button>
      </div>
    </div>
  )
}

/** "An Kunden schicken" (0097): Link ohne Login fuer genau dieses Video, z. B. an Bilal per WhatsApp. */
function KundenPanel({ video, freigabe, memberId, onNeu, onZu }: {
  video: Video
  freigabe: KundenFreigabe | null
  memberId: string | null
  onNeu: (f: KundenFreigabe | null) => void
  onZu: () => void
}) {
  const [name, setName] = useState(freigabe?.empfaenger && freigabe.empfaenger !== 'Kunde' ? freigabe.empfaenger : '')
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState('')
  const [kopiert, setKopiert] = useState(false)
  const [frisch, setFrisch] = useState<KundenFreigabe | null>(null)

  // Ansprechpartner des Kunden als Vorschlag
  useEffect(() => {
    if (name) return
    supabase.from('clients').select('contact_person').eq('id', video.client_id).maybeSingle()
      .then(({ data }) => { const p = (data as { contact_person: string | null } | null)?.contact_person?.trim(); if (p) setName((x) => x || p.split(/\s+/)[0]) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video.client_id])

  const aktuell = frisch ?? freigabe
  const versionNeu = !!freigabe && (freigabe.vorschau_version ?? 0) !== (video.vorschau_version ?? 0)
  const mussSchicken = !aktuell || aktuell.status === 'korrektur' || aktuell.status === 'freigegeben' || versionNeu
  const link = aktuell ? freigabeLink(aktuell.token) : ''
  const nachricht = aktuell ? freigabeNachricht(aktuell.empfaenger, video.title, link, aktuell.runde) : ''

  async function schicken() {
    setLaeuft(true); setFehler('')
    try { const f = await anKundenSchicken(video, name, memberId); setFrisch(f); onNeu(f) } catch (e) { setFehler((e as Error).message) }
    setLaeuft(false)
  }
  async function kopieren() {
    try { await navigator.clipboard.writeText(nachricht); setKopiert(true); setTimeout(() => setKopiert(false), 2000) } catch { setFehler('Kopieren ging nicht – Link lange drücken.') }
  }
  async function weg() {
    if (!aktuell || !confirm('Link zurückziehen? Der Kunde kann das Video dann nicht mehr öffnen.')) return
    try { await zurueckziehen(aktuell); setFrisch(null); onNeu(null); onZu() } catch (e) { setFehler((e as Error).message) }
  }

  return (
    <div className="sr-merk sr-kunde">
      <div className="sr-liste-kopf"><h3><UserCheck size={15} /> An Kunden zur Freigabe</h3><button className="sr-k-weg" onClick={onZu} aria-label="Schließen"><X size={16} /></button></div>
      <p className="muted sr-merk-info">Der Kunde bekommt einen Link ohne Login, sieht nur dieses Video (v{video.vorschau_version ?? 1}), kann anhalten und Korrekturen reinschreiben oder freigeben. Seine Korrekturen landen hier als „neu“ – du prüfst sie und schickst sie wie gewohnt ab. Gibt er frei, ist das wie „Passt – freigeben“.</p>
      {mussSchicken ? (
        <>
          <input className="input" placeholder="Name, z. B. Bilal" value={name} onChange={(e) => setName(e.target.value)} />
          {versionNeu && aktuell?.status === 'beim_kunden' && <p className="muted sr-merk-info">Der Kunde sieht noch v{aktuell.vorschau_version}. Schicken = er sieht ab jetzt v{video.vorschau_version}.</p>}
          <div className="sr-aktionen">
            <button className="btn" onClick={onZu}>Abbrechen</button>
            <button className="btn btn-primary" disabled={laeuft || !video.vorschau_pfad} onClick={schicken}>
              {laeuft ? <Loader2 size={16} className="dreht" /> : <Send size={16} />}{aktuell && aktuell.status !== 'freigegeben' ? 'Neue Version freigeben' : 'Link erstellen'}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="sr-kunde-link">{link}</div>
          <div className="sr-aktionen">
            <a className="btn btn-primary" href={whatsappLink(nachricht)} target="_blank" rel="noreferrer"><Send size={16} />Per WhatsApp schicken</a>
            <button className="btn" onClick={kopieren}><Copy size={16} />{kopiert ? 'Kopiert ✓' : 'Text + Link kopieren'}</button>
          </div>
          <button className="sr-erl-knopf" onClick={weg}>Link zurückziehen</button>
        </>
      )}
      {fehler && <p className="sr-hinweis">{fehler}</p>}
    </div>
  )
}

function finalText(a: Auftrag): { text: string; art: 'laeuft' | 'fehler' | 'info' } | null {
  if (a.status === 'erledigt') return { text: 'Final liegt in „3 Zum Posten“, Arbeitsordner ist im Archiv.', art: 'info' }
  if (a.status !== 'uebergeben') return null
  switch (a.chat_status) {
    case 'wartet': return { text: 'Freigegeben – der Mac gibt den Final-Export gleich an den Schnitt-Chat …', art: 'laeuft' }
    case 'laeuft':
    case 'gesendet': return { text: 'Final wird exportiert (volle Qualität, ohne Metadaten). Danach landet es von selbst in „3 Zum Posten“.', art: 'laeuft' }
    case 'fertig': return { text: 'Final ist exportiert – wird nach „3 Zum Posten“ gelegt …', art: 'laeuft' }
    case 'fehler': return { text: `Final hängt: ${a.notiz ?? 'unbekannter Fehler'}`, art: 'fehler' }
    case 'trocken': return { text: 'Testlauf – Final nicht an den Chat geschickt.', art: 'info' }
    default: return null
  }
}

function auftragText(a: Auftrag | null, stufe: string | null): { text: string; art: 'laeuft' | 'fehler' | 'info' } | null {
  if (a?.art === 'final') return finalText(a)
  if (!a || a.status !== 'uebergeben') return null
  switch (a.chat_status) {
    case 'wartet': return { text: 'Korrektur ist raus – der Mac gibt sie gleich an den Schnitt-Chat …', art: 'laeuft' }
    case 'laeuft':
    case 'gesendet': return { text: `Korrektur läuft – Claude schneidet${a.chat_weg?.startsWith('neuer Chat') ? ' (neuer Chat mit den Notizen)' : ''}. Neue Vorschau kommt von selbst.`, art: 'laeuft' }
    case 'fertig': return { text: stufe === 'feinschliff' ? 'Claude ist fertig – die neue Vorschau wird gerade hochgeladen …' : 'Claude ist fertig.', art: 'info' }
    case 'fehler': return { text: `Korrektur hängt: ${a.notiz ?? 'unbekannter Fehler'}`, art: 'fehler' }
    case 'trocken': return { text: 'Testlauf – nicht an den Chat geschickt.', art: 'info' }
    default: return null
  }
}

// ---------- Flow-Zustand (gilt fuer die laufende Sitzung im Browser-Tab)
const FLOW = 'schnitt-flow'
const GESEHEN = 'schnitt-flow-gesehen'
function flowAn(): boolean { try { return sessionStorage.getItem(FLOW) === '1' } catch { return false } }
function setzeFlow(an: boolean) {
  try {
    if (an) sessionStorage.setItem(FLOW, '1')
    else { sessionStorage.removeItem(FLOW); sessionStorage.removeItem(GESEHEN) }
  } catch { /* egal */ }
}
function flowGesehen(): string[] { try { return JSON.parse(sessionStorage.getItem(GESEHEN) ?? '[]') as string[] } catch { return [] } }
function flowMerke(id: string) {
  try { sessionStorage.setItem(GESEHEN, JSON.stringify([...flowGesehen().filter((x) => x !== id), id].slice(-200))) } catch { /* egal */ }
}

/** iPhone: falls iOS beim Tippen reingezoomt hat, Tastatur zu und Zoom zuruecksetzen (21.12.2026). */
function zoomZurueck() {
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  const meta = document.querySelector('meta[name=viewport]')
  if (!meta) return
  const alt = meta.getAttribute('content') ?? ''
  meta.setAttribute('content', alt.replace(/,?\s*maximum-scale=[^,]*/, '') + ', maximum-scale=1.0')
  requestAnimationFrame(() => meta.setAttribute('content', alt))
}

/** TikTok-/Insta-Zonen halbtransparent ueber dem Video (wie die App es spaeter ueberdeckt). */
function Zonen({ name }: { name: string }) {
  const z = SICHERE_ZONEN
  const pct = (x: number) => `${x * 100}%`
  return (
    <div className="sr-zonen" aria-hidden>
      <div className="sr-zone oben" style={{ height: pct(z.oben) }}><span>Folge ich</span><b>Für dich</b></div>
      <div className="sr-zone rechts" style={{ width: pct(z.rechts), top: pct(z.rechtsVon), height: pct(z.rechtsBis - z.rechtsVon) }}>
        <i className="profil" /><i /><i /><i /><i />
      </div>
      <div className="sr-zone unten" style={{ height: pct(z.unten), right: pct(z.rechts) }}>
        <strong>@{name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '')}</strong>
        <span className="zeile" /><span className="zeile kurz" />
        <small>♫ Originalton</small>
      </div>
      <div className="sr-zone-rand links" style={{ width: pct(z.links) }} />
    </div>
  )
}

/** Eigener Schluessel je Video: beim Weiterspringen im Flow startet der Player frisch. */
export default function SchnittRaumSeite(props: { daten?: SchnittDaten; demoId?: string } = {}) {
  const { id } = useParams<{ id: string }>()
  // Direkt an <body>: die Seiten-Animation des App-Rahmens (transform) wuerde das
  // Vollbild (position: fixed) sonst in einen kleinen Kasten oben einsperren (Handy, 20.12.2026).
  return createPortal(<SchnittRaum key={props.demoId ?? id} {...props} />, document.body)
}

function SchnittRaum({ daten = supabaseDaten, demoId }: { daten?: SchnittDaten; demoId?: string } = {}) {
  const { id: paramId } = useParams<{ id: string }>()
  const id = demoId ?? paramId
  const navigate = useNavigate()
  const { memberId } = useIdentity()
  const ref = useRef<HTMLVideoElement>(null)
  const textFeld = useRef<HTMLTextAreaElement | null>(null)
  const haupt = useRef<EingabeSteuerung | null>(null)
  const letzteLeertaste = useRef(0)
  const weiterNach = useRef(0) // Zaehler: Doppel-Leertaste verhindert das Weiterspielen nach dem Merken
  // Abspielen robust: Link-Alter, laufendes Laden, Fehler-Versuche, Stelle zum Weitermachen
  const linkZeit = useRef(0)
  const quelleLaedt = useRef(false)
  const versuche = useRef(0)
  const waechter = useRef<number | null>(null)
  const fortsetzen = useRef<number | null>(null)
  const wollteSpielen = useRef(false)

  const [video, setVideo] = useState<Video | null>(null)
  const [dateien, setDateien] = useState<Eintrag[]>([])
  const [datei, setDatei] = useState<string | null>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [ausSpeicher, setAusSpeicher] = useState(false)
  const [geladenVersion, setGeladenVersion] = useState<number | null>(null)
  const [laedt, setLaedt] = useState(true)
  const [fehler, setFehler] = useState('')
  const [kommentare, setKommentare] = useState<Kommentar[]>([])
  const [auftrag, setAuftrag] = useState<Auftrag | null>(null)

  const [t, setT] = useState(0)
  const [dauer, setDauer] = useState(0)
  const [spielt, setSpielt] = useState(false)
  const [tempo, setTempo] = useState(1)
  const [puffert, setPuffert] = useState(false)
  const [stumm, setStumm] = useState(false)       // Ton am Geraet gestoert -> ohne Ton weiterspielen
  const [spielFehler, setSpielFehler] = useState('')

  const [ab, setAb] = useState<number | null>(null)      // Stelle der Korrektur (beim Anhalten gemerkt)
  const [bis, setBis] = useState<number | null>(null)
  const [punkt, setPunkt] = useState<{ x: number; y: number } | null>(null)
  const [zeigeErledigt, setZeigeErledigt] = useState(false)
  const [hinweis, setHinweis] = useState('')
  const [busy, setBusy] = useState(false)
  const [vorgaben, setVorgaben] = useState<Vorgabe[]>([])
  const [vorgabenErledigt, setVorgabenErledigt] = useState<Set<string>>(new Set())
  const [abgewaehlt, setAbgewaehlt] = useState<Set<string>>(new Set())
  const [merkeK, setMerkeK] = useState<Kommentar | null>(null)
  const [freigabe, setFreigabe] = useState<KundenFreigabe | null>(null)
  const [kundenPanel, setKundenPanel] = useState(false)
  const [stelleWahl, setStelleWahl] = useState(false)
  const [zonen, setZonen] = useState(() => { try { return localStorage.getItem('schnitt-zonen') !== 'aus' } catch { return true } })
  const [mikro, setMikro] = useState<MikroZustand>({ laeuft: false, text: '', sek: 0 })
  const [blitzText, setBlitzText] = useState('')
  const blitzTimer = useRef<number | null>(null)
  const seiteRef = useRef<HTMLDivElement>(null)
  const tag = heuteIso()
  useEffect(() => { try { localStorage.setItem('schnitt-zonen', zonen ? 'an' : 'aus') } catch { /* egal */ } }, [zonen])
  const [blitzArt, setBlitzArt] = useState<'ok' | 'warn'>('ok')
  function blitz(text: string, art: 'ok' | 'warn' = 'ok') {
    setBlitzText(text)
    setBlitzArt(art)
    if (blitzTimer.current) clearTimeout(blitzTimer.current)
    blitzTimer.current = window.setTimeout(() => setBlitzText(''), art === 'warn' ? 4000 : 1400)
  }
  const warnung = useCallback((text: string) => blitz(text, 'warn'), [])

  // ---------- Laden
  const ladeVideo = useCallback(async () => {
    if (!id) return null
    return daten.ladeVideo(id)
  }, [id, daten])

  const ladeQuelle = useCallback(async (v: Video) => {
    quelleLaedt.current = true
    setSrc(null)
    setFehler('')
    setSpielFehler('')
    if (v.vorschau_pfad) {
      const link = await daten.vorschauLink(v.vorschau_pfad).catch(() => null)
      if (link) { linkZeit.current = Date.now(); quelleLaedt.current = false; setAusSpeicher(true); setGeladenVersion(v.vorschau_version); setSrc(link); return }
    }
    quelleLaedt.current = false
    setAusSpeicher(false)
    const ordner = [v.dropbox_pfad, v.archiv_pfad].filter(Boolean) as string[]
    const liste = ordner.length ? await vorschauDateien(ordner) : []
    setDateien(liste)
    if (liste[0]) setDatei(liste[0].pfad)
    else if (v.video_url) setSrc(v.video_url)
    else setFehler(v.schnitt_in_arbeit ? 'Wird gerade geschnitten – die Vorschau kommt von selbst.' : 'Noch keine Vorschau.')
  }, [daten])

  useEffect(() => {
    ;(async () => {
      const v = await ladeVideo()
      if (!v) { setFehler('Video nicht gefunden.'); setLaedt(false); return }
      setVideo(v)
      await ladeQuelle(v)
      setLaedt(false)
    })()
  }, [ladeVideo, ladeQuelle])

  useEffect(() => {
    if (!datei || ausSpeicher) return
    dropbox.link(datei).then(setSrc).catch((e) => setFehler(`Vorschau nicht ladbar: ${(e as Error).message}`))
  }, [datei, ausSpeicher])

  const ladeKommentare = useCallback(async () => {
    if (!id) return
    setKommentare(await daten.ladeKommentare(id))
  }, [id, daten])
  const ladeAuftrag = useCallback(async () => {
    if (!id) return
    setAuftrag(await daten.ladeAuftrag(id))
  }, [id, daten])
  const ladeKundenFreigabe = useCallback(async () => {
    if (!id || demoId) return
    setFreigabe(await ladeFreigabe(id).catch(() => null))
  }, [id, demoId])
  useEffect(() => { ladeKundenFreigabe() }, [ladeKundenFreigabe])

  const clientId = video?.client_id
  const ladeVorgaben = useCallback(async () => {
    if (!id || !clientId) return
    try {
      const r = await daten.ladeVorgaben(clientId, id)
      setVorgaben(r.vorgaben)
      setVorgabenErledigt(new Set(r.erledigt))
    } catch { /* Vorgaben sind Zusatz – Player laeuft auch ohne */ }
  }, [id, clientId, daten])
  useEffect(() => { ladeVorgaben() }, [ladeVorgaben])

  // Live: Korrekturen (Whisper-Text), Auftrag, neue Vorschau
  useEffect(() => {
    if (!id) return
    ladeKommentare()
    ladeAuftrag()
    const ab = daten.abonnieren(id, {
      kommentare: () => { ladeKommentare() },
      auftrag: () => { ladeAuftrag() },
      video: () => { ladeVideo().then((v) => v && setVideo(v)) },
    })
    // Rueckfall, falls Realtime am Handy einschlaeft
    const iv = setInterval(() => { if (document.visibilityState === 'visible') { ladeKommentare(); ladeAuftrag(); ladeKundenFreigabe(); ladeVideo().then((v) => v && setVideo(v)) } }, 20_000)
    return () => { ab(); clearInterval(iv) }
  }, [id, daten, ladeKommentare, ladeAuftrag, ladeKundenFreigabe, ladeVideo])

  const neueVersion = video?.vorschau_pfad && ausSpeicher && geladenVersion != null && (video.vorschau_version ?? 0) !== geladenVersion
  const ersteVorschau = video?.vorschau_pfad && !ausSpeicher && !src

  // Vorschau kam erst nach dem Oeffnen (Realtime) -> einmal laden, nicht doppelt
  useEffect(() => { if (ersteVorschau && video && !quelleLaedt.current) ladeQuelle(video) }, [ersteVorschau, video, ladeQuelle])

  // Signierter Link gilt 12 h: lange offene App (Handy-Startbildschirm) holt beim Zurueckkommen einen frischen
  useEffect(() => {
    const zurueck = () => {
      const el = ref.current
      if (document.visibilityState !== 'visible' || !ausSpeicher || !video || !el?.paused) return
      if (Date.now() - linkZeit.current > 5 * 3600_000) { fortsetzen.current = el.currentTime; ladeQuelle(video) }
    }
    document.addEventListener('visibilitychange', zurueck)
    return () => document.removeEventListener('visibilitychange', zurueck)
  }, [ausSpeicher, video, ladeQuelle])

  /** Abspielen klappt nicht: 1. frischer Link (abgelaufen/Netz), 2. ohne Ton (Ton-Ausgabe gestoert), sonst Meldung. */
  function abspielFehler(el: HTMLVideoElement) {
    const meldung = el.error?.message ?? ''
    fortsetzen.current = el.currentTime || fortsetzen.current
    const tonKaputt = /audio/i.test(meldung)
    if (!tonKaputt && versuche.current === 0 && ausSpeicher && video) {
      versuche.current = 1
      ladeQuelle(video)
      return
    }
    if (versuche.current < 2) { ohneTon(el); return }
    setSpielFehler('Vorschau lässt sich nicht abspielen. Seite neu laden oder später nochmal versuchen.')
  }

  // ---------- Player
  const pause = () => { ref.current?.pause() }
  /** Ton-Ausgabe des Geraets kaputt -> ohne Ton neu laden und an derselben Stelle weiterspielen. */
  function ohneTon(el: HTMLVideoElement) {
    versuche.current = 2
    fortsetzen.current = el.currentTime || fortsetzen.current
    setStumm(true)
    setSpielFehler('')
    el.muted = true
    el.load()
  }

  /** Waechter: Safari meldet eine haengende Ton-Ausgabe nicht als Fehler, das Bild bleibt einfach stehen.
   *  Steht es nach dem Play wirklich, obwohl genug geladen ist -> ohne Ton weiter (Regel: abspielLage). */
  function wache(el: HTMLVideoElement) {
    if (waechter.current) clearInterval(waechter.current)
    const stellen: number[] = []
    const iv = window.setInterval(() => {
      if (ref.current !== el || el.paused || el.muted || !wollteSpielen.current) { clearInterval(iv); return }
      if (el.readyState < 3 || el.seeking) { stellen.length = 0; return } // Netz langsam / springt gerade: weiter warten
      stellen.push(el.currentTime)
      const lage = abspielLage(stellen)
      if (lage === 'unklar') return
      clearInterval(iv)
      if (lage === 'haengt') { ohneTon(el); return }
      // Laeuft mit Ton: fruehere Fehler sind erledigt, der naechste Netzfehler bekommt wieder erst einen frischen Link.
      // Nicht direkt nach dem Neuladen, sonst laedt eine kaputte Stelle in der Datei endlos neu.
      if (Date.now() - linkZeit.current > 60_000) versuche.current = 0
    }, WACHE_MS)
    waechter.current = iv
  }

  const spiele = (el: HTMLVideoElement) => {
    wollteSpielen.current = true
    setSpielFehler('')
    if (!el.muted) wache(el)
    el.play().catch((e: Error) => {
      if (e.name === 'AbortError') return
      if (e.name === 'NotAllowedError') { setHinweis('Zum Abspielen nochmal auf Play tippen.'); return }
      abspielFehler(el)
    })
  }
  const umschalten = () => { const el = ref.current; if (!el) return; if (el.paused) spiele(el); else { wollteSpielen.current = false; el.pause() } }
  const springe = useCallback((s: number) => { const el = ref.current; if (!el) return; el.currentTime = Math.min(Math.max(0, s), el.duration || s); setT(el.currentTime) }, [])
  useEffect(() => { if (ref.current) ref.current.playbackRate = tempo }, [tempo, src])

  /** Anhalten und Stelle merken (beim Antippen von Textfeld oder Mikro). */
  function merkeStelle() {
    pause()
    if (ab == null) setAb(ref.current?.currentTime ?? t)
  }
  /** Tipp aufs Bild (20.12.2026), wie die Leertaste: laeuft -> anhalten + Mikro an; Mikro an -> merken + weiter;
   *  angehalten -> weiter. Nur nach "Stelle" markiert der Tipp eine Stelle im Bild. */
  function bildTipp(e: React.MouseEvent<HTMLDivElement>) {
    const el = ref.current
    if (!el) return
    if (stelleWahl) {
      const r = e.currentTarget.getBoundingClientRect()
      setPunkt({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height })
      if (ab == null) setAb(el.currentTime)
      setStelleWahl(false)
      setHinweis('')
      return
    }
    leertaste()
  }
  function bereich() {
    const jetzt = ref.current?.currentTime ?? t
    if (ab == null) { setAb(jetzt); setHinweis('Start gesetzt – bis zum Ende abspielen und nochmal tippen'); ref.current?.play().catch(() => {}); return }
    if (bis == null && jetzt > ab + 0.05) { setBis(jetzt); pause(); setHinweis(''); return }
    setBis(null)
  }
  function zuruecksetzen() { setAb(null); setBis(null); setPunkt(null); setHinweis('') }

  async function speichere(text: string, audio: { blob: Blob; endung: string } | null, allgemein: boolean, vorlaeufig?: string): Promise<boolean> {
    if (!id || (!text.trim() && !audio)) return false
    setBusy(true)
    setHinweis('')
    const sek = allgemein ? 0 : (ab ?? ref.current?.currentTime ?? t)
    let audio_pfad: string | null = null
    if (audio) {
      try { audio_pfad = await daten.sprachUpload(id, audio.blob, audio.endung) } catch (e) { setBusy(false); setHinweis('Aufnahme nicht gespeichert: ' + (e as Error).message); return false }
    }
    const bild = allgemein ? null : standbild(ref.current)
    const error = await daten.neueKorrektur({
      video_id: id, datei: ausSpeicher ? video?.vorschau_datei ?? null : datei, vorschau_version: ausSpeicher ? geladenVersion : null,
      sekunde: Number(sek.toFixed(2)), bis_sekunde: !allgemein && bis != null ? Number(bis.toFixed(2)) : null,
      x: allgemein ? null : punkt?.x ?? null, y: allgemein ? null : punkt?.y ?? null,
      text: text.trim(), diktat_text: audio && vorlaeufig?.trim() ? vorlaeufig.trim() : null, allgemein, standbild: bild, audio_pfad, transkript_status: audio ? 'wartet' : null, member_id: memberId,
    }).then(() => null, (e: Error) => e)
    setBusy(false)
    if (error) { setHinweis(error.message); return false }
    ladeKommentare()
    blitz('Gemerkt')
    if (!allgemein) {
      zuruecksetzen()
      ref.current?.play().catch(() => {}) // anhalten, sagen, weiterschauen
    }
    return true
  }

  const aendern = useCallback(async (k: Kommentar, text: string) => {
    setKommentare((alt) => alt.map((x) => (x.id === k.id ? { ...x, text } : x)))
    await daten.aendereText(k.id, text).catch((e: Error) => setHinweis(e.message))
  }, [daten])
  const loeschen = useCallback(async (k: Kommentar) => {
    if (!confirm('Korrektur löschen?')) return
    setKommentare((alt) => alt.filter((x) => x.id !== k.id))
    await daten.loesche(k).catch((e: Error) => setHinweis(e.message))
  }, [daten])
  const springeZu = useCallback((k: Kommentar) => { pause(); if (!k.allgemein) springe(k.sekunde) }, [springe])

  const offen = useMemo(() => kommentare.filter((k) => !k.erledigt), [kommentare])
  const erledigte = useMemo(() => kommentare.filter((k) => k.erledigt), [kommentare])
  const neu = offen.filter((k) => !k.aenderung_id)
  const mitZeit = offen.filter((k) => !k.allgemein)
  const allgemeine = offen.filter((k) => k.allgemein)
  const wartetAufText = neu.some((k) => k.transkript_status === 'wartet' || k.transkript_status === 'laeuft')
  const jetztId = useMemo(() => {
    let best: string | null = null
    for (const k of mitZeit) if (Math.abs(k.sekunde - t) < 0.5) best = k.id
    return best
  }, [mitZeit, t])

  const offen_vorgaben = useMemo(() => (video ? offeneVorgaben(vorgaben, vorgabenErledigt, video) : []), [vorgaben, vorgabenErledigt, video])
  const mitgehende = offen_vorgaben.filter((g) => !abgewaehlt.has(g.id))
  const schnellwahl = useMemo(() => (video ? vorgaben.filter((g) => vorgabePasst(g, video)).slice(0, 8) : []), [vorgaben, video])
  const nochOffen = neu.length + mitgehende.length

  async function abschicken() {
    if (!video || !nochOffen || !id) return
    haupt.current?.abbruch()
    setBusy(true)
    // Whisper ist meist nach 2-3 s fertig -> kurz warten statt nachzufragen (max. 30 s)
    let liste = neu
    if (wartetAufText) {
      // Nur mitschicken, was beim Klick schon da war -- ein Kundenwunsch kann jederzeit dazukommen
      const dabei = new Set(neu.map((k) => k.id))
      const vomKundenOffen = neu.some((k) => k.kunde_name && (k.transkript_status === 'wartet' || k.transkript_status === 'laeuft'))
      setHinweis('Whisper schreibt noch um – schicke gleich ab …')
      const bis = Date.now() + 30_000
      while (Date.now() < bis) {
        await new Promise((r) => setTimeout(r, 1500))
        const frisch = await daten.ladeKommentare(id)
        setKommentare(frisch)
        liste = frisch.filter((k) => dabei.has(k.id) && !k.erledigt && !k.aenderung_id)
        if (!liste.some((k) => k.transkript_status === 'wartet' || k.transkript_status === 'laeuft')) break
      }
      setHinweis('')
      if (vomKundenOffen) { setBusy(false); setHinweis('Der Kundenwunsch steht jetzt als Text da. Kurz drüberlesen, dann nochmal abschicken.'); return }
    }
    const kunde = video.clients?.name ?? 'Kunde'
    const zettel = korrekturText(video.title ?? 'Video', kunde, ausSpeicher ? `v${geladenVersion} (${video.vorschau_datei ?? 'Vorschau'})` : datei, liste) + vorgabenText(mitgehende)
    let a: Auftrag
    try { a = await daten.abschicken(video, zettel, liste.map((k) => k.id), mitgehende.map((g) => g.id)) } catch (e) { setBusy(false); setHinweis((e as Error).message); return }
    setVideo({ ...video, produktion_stufe: 'feinschliff' })
    setAuftrag(a)
    setBusy(false)
    ladeKommentare()
    ladeVorgaben()
    fertigMitVideo('abgeschickt')
  }

  async function merken(g: { text: string; serie: string | null; automatisch: boolean; vorbild: boolean }) {
    if (!video || !merkeK) return
    try {
      await daten.merkeVorgabe({
        client_id: video.client_id, serie: g.serie, text: g.text, automatisch: g.automatisch,
        referenz_video_id: g.vorbild ? video.id : null,
        referenz_sekunde: g.vorbild && !merkeK.allgemein ? Number(merkeK.sekunde.toFixed(2)) : null,
      })
      setMerkeK(null)
      setHinweis(g.automatisch ? 'Gemerkt – geht bei der nächsten Korrektur der anderen Videos automatisch mit.' : 'Gemerkt – steht jetzt in der Schnellauswahl.')
      ladeVorgaben()
    } catch (e) { setHinweis((e as Error).message) }
  }

  async function vorgabeNichtHier(g: Vorgabe) {
    if (!id) return
    try { await daten.vorgabeUeberspringen(g.id, id); ladeVorgaben() } catch (e) { setHinweis((e as Error).message) }
  }
  async function vorgabeBeenden(g: Vorgabe) {
    if (!confirm(`Vorgabe „${g.text.slice(0, 60)}“ für alle Videos beenden?`)) return
    try { await daten.vorgabeBeenden(g.id); ladeVorgaben() } catch (e) { setHinweis((e as Error).message) }
  }

  const schnellKnoepfe = (allgemein: boolean) => schnellwahl.length > 0 && (
    <div className="sr-schnell" aria-label="Gemerkte Korrekturen">
      {schnellwahl.map((g) => (
        <button key={g.id} className="sr-schnell-chip" title={vorgabeKurz(g)} disabled={busy}
          onClick={() => { if (!allgemein) merkeStelle(); speichere(vorgabeKurz(g), null, allgemein) }}>
          <Bookmark size={12} /><span>{g.text}</span>
        </button>
      ))}
    </div>
  )

  // Nach einem Wunsch aus dem Kunden-Portal: nochmal zeigen oder direkt einplanen?
  const [zweiteRunde, setZweiteRunde] = useState(false)
  useEffect(() => {
    let weg = false
    setZweiteRunde(false)
    if (video) daten.kundeKenntEs(video).then((x) => { if (!weg) setZweiteRunde(x) }).catch(() => {})
    return () => { weg = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video?.id, video?.vorschau_version, daten])

  async function freigeben(ohneKunden = false) {
    if (!video) return
    if (neu.length && !confirm(`${neu.length} Korrekturen sind noch nicht abgeschickt. Trotzdem freigeben?`)) return
    if (!neu.length && mitgehende.length && !confirm(`${mitgehende.length} Serien-Vorgabe(n) wurden bei diesem Video noch nicht umgesetzt. Trotzdem freigeben?`)) return
    // Er kann hoechstens bis 6 Stunden vor dem Post antworten (portal_frist, 0106)
    if (zweiteRunde && !ohneKunden && video.scheduled_date && postMs(video.scheduled_date, video.scheduled_time) - Date.now() < 9 * 3600_000
      && !confirm('Der Post ist in weniger als 9 Stunden dran. Der Kunde hat kaum noch oder keine Zeit zum Freigeben, danach wird automatisch eingeplant. Trotzdem nochmal zum Kunden?')) return
    try { await daten.freigeben(video, memberId); if (ohneKunden) await daten.ohneKunden(video.id) } catch (e) { setHinweis((e as Error).message); return }
    setVideo({ ...video, produktion_stufe: 'fertig', freigegeben_am: new Date().toISOString() })
    fertigMitVideo('freigegeben')
  }

  // ---------- Flow (20.12.2026): fertig mit einem Video -> einmal fragen, im Flow automatisch weiter
  const [flow, setFlow] = useState<{ art: 'abgeschickt' | 'freigegeben'; ziel: FlowVideo | null; laedt: boolean; sek: number | null; durch: boolean } | null>(null)
  const flowTimer = useRef<number | null>(null)
  const stoppeFlowTimer = () => { if (flowTimer.current) { clearInterval(flowTimer.current); flowTimer.current = null } }
  useEffect(() => stoppeFlowTimer, [])

  async function sucheNaechstes(): Promise<FlowVideo | null> {
    try { return naechstesVideo(await daten.warteschlange(), video, flowGesehen()) } catch { return null }
  }
  function oeffne(ziel: FlowVideo) {
    stoppeFlowTimer()
    if (demoId) { setFlow(null); setHinweis(`Demo: jetzt käme „${ziel.title}“`); return }
    navigate(`/schnitt/${ziel.id}`)
  }
  async function fertigMitVideo(art: 'abgeschickt' | 'freigegeben') {
    zoomZurueck()
    if (id) flowMerke(id)
    wollteSpielen.current = false
    pause()
    const an = flowAn()
    setFlow({ art, ziel: null, laedt: true, sek: null, durch: false })
    const ziel = await sucheNaechstes()
    if (!an) { setFlow({ art, ziel, laedt: false, sek: null, durch: !ziel }); return }
    if (!ziel) { setFlow({ art, ziel: null, laedt: false, sek: null, durch: true }); return }
    // Im Flow: nach 2 s von selbst weiter
    let rest = 2
    setFlow({ art, ziel, laedt: false, sek: rest, durch: false })
    stoppeFlowTimer()
    flowTimer.current = window.setInterval(() => {
      rest -= 1
      if (rest <= 0) { oeffne(ziel); return }
      setFlow((f) => (f ? { ...f, sek: rest } : f))
    }, 1000)
  }
  function flowWeiter() {
    setzeFlow(true)
    if (flow?.ziel) oeffne(flow.ziel)
  }
  function hierbleiben() { stoppeFlowTimer(); setFlow(null) }
  function flowBeenden() { stoppeFlowTimer(); setzeFlow(false); setFlow(null); navigate('/schnitt') }

  // Alles durch: auf die naechste fertige Vorschau warten und dann von selbst oeffnen
  const wartetAufNaechstes = !!flow?.durch && flowAn()
  useEffect(() => {
    if (!wartetAufNaechstes) return
    let aus = false
    const pruefe = async () => {
      if (document.visibilityState !== 'visible') return
      const ziel = await sucheNaechstes()
      if (ziel && !aus) oeffne(ziel)
    }
    const iv = setInterval(pruefe, 8000)
    return () => { aus = true; clearInterval(iv) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wartetAufNaechstes])

  async function finalNeuStarten() {
    if (!video) return
    setBusy(true)
    try { await daten.finalNeu(video) } catch (e) { setHinweis((e as Error).message) }
    setBusy(false)
    ladeAuftrag()
  }

  // ---------- Tastatur (PC)
  // Leertaste: laeuft das Video -> stoppen + Mikro an dieser Stelle. Nochmal -> Korrektur
  // merken + weiterspielen. Zweimal schnell (< 300 ms) -> nur stoppen, Mikro abbrechen.
  function leertaste() {
    const jetzt = performance.now()
    const doppelt = jetzt - letzteLeertaste.current < 300
    letzteLeertaste.current = doppelt ? 0 : jetzt
    const ein = haupt.current
    if (doppelt) {
      weiterNach.current++
      ein?.abbruch()
      pause()
      return
    }
    if (ein?.aktiv()) {
      const meine = ++weiterNach.current
      ein.fertig().then(() => { if (meine === weiterNach.current) ref.current?.play().catch(() => {}) })
      return
    }
    const el = ref.current
    if (el && !el.paused) { merkeStelle(); ein?.starte(); return }
    el?.play().catch(() => {})
  }

  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      const ziel = e.target as HTMLElement | null
      const tagName = ziel?.tagName
      const schreibt = (tagName === 'TEXTAREA' && !(ziel as HTMLTextAreaElement).readOnly) || tagName === 'INPUT' || tagName === 'SELECT' || ziel?.isContentEditable
      if (schreibt) return
      if (e.key === ' ') {
        e.preventDefault()
        if (e.repeat) return
        if (tagName === 'BUTTON') ziel?.blur()
        leertaste()
      }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); springe((ref.current?.currentTime ?? 0) - 2) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); springe((ref.current?.currentTime ?? 0) + 2) }
      else if (e.key === 'c' || e.key === 'k') { e.preventDefault(); merkeStelle(); textFeld.current?.focus() }
    }
    window.addEventListener('keydown', taste)
    return () => window.removeEventListener('keydown', taste)
  })

  const sichtbarePunkte = mitZeit.filter((k) => k.x != null && k.y != null && Math.abs(k.sekunde - t) < 0.6)
  const markerZeit = ab ?? t
  const status = auftragText(auftrag, video?.produktion_stufe ?? null)
  // Freigegeben, aber kein laufendes Final (Fehler oder Freigabe aus alter App-Version) -> neu starten
  const finalHaengt = video?.produktion_stufe === 'fertig' && braucheFinal(video.dropbox_pfad) &&
    (auftrag?.art === 'final' ? auftrag.chat_status === 'fehler' : true)

  if (laedt) return <div className="sr kino"><div className="sr-laedt"><Loader2 size={22} className="dreht" /> Lade Video …</div></div>
  if (!video) return <div className="sr kino"><div className="sr-laedt">{fehler || 'Video nicht gefunden.'}<button className="btn" onClick={() => navigate('/schnitt')}>Zur Liste</button></div></div>
  const lage = deadlineLage(video.scheduled_date, tag)
  const imFlow = flowAn()
  // Kam nach der Freigabe noch eine neue Fassung, muss sie neu freigegeben werden
  const schonFrei = video.produktion_stufe === 'fertig' && !ungeprueft(video)
  const aktionen = (
    <>
      <button className="btn btn-primary sr-los" onClick={abschicken} disabled={!nochOffen || busy}>
        {busy ? <Loader2 size={16} className="dreht" /> : <Send size={16} />}
        {nochOffen ? `Abschicken (${neu.length}${mitgehende.length ? ` + ${mitgehende.length}` : ''})` : 'Nichts Neues'}
      </button>
      {finalHaengt ? (
        <button className="btn sr-frei" onClick={finalNeuStarten} disabled={busy}><RefreshCw size={16} />Final neu</button>
      ) : (
        <>
          {zweiteRunde && !schonFrei && <button className="btn sr-frei" onClick={() => freigeben(true)}><BadgeCheck size={16} />Direkt einplanen</button>}
          <button className="btn sr-frei" onClick={() => freigeben()} disabled={schonFrei}>
            {schonFrei ? <><Check size={16} />Freigegeben</> : <><BadgeCheck size={16} />{zweiteRunde ? 'Nochmal zum Kunden' : 'Passt'}</>}
          </button>
        </>
      )}
    </>
  )

  return (
    <div className={`sr kino ${mikro.laeuft ? 'hoert' : ''} ${zweiteRunde && !schonFrei && !finalHaengt ? 'zwei-wege' : ''}`}>
      <div className="sr-kopf">
        <button className="sr-zurueck" onClick={() => navigate('/schnitt')} aria-label="Zurück"><ArrowLeft size={20} /></button>
        <div className="sr-titel">
          <strong>{video.title || 'Ohne Titel'}</strong>
          <small>
            {video.clients?.name} · {schnittLageText(video)} · <span className={`sl-frist ${lage}`}>{deadlineText(video.scheduled_date, tag)}</span>
          </small>
        </div>
        {imFlow && <button className="sr-flow-chip" onClick={() => { if (confirm('Flow beenden?')) flowBeenden() }} title="Flow beenden"><Zap size={13} fill="currentColor" />Flow</button>}
        {ausSpeicher && geladenVersion != null && <span className="sr-version-chip" title={video.vorschau_datei ?? ''}>v{geladenVersion}</span>}
      </div>

      {status && <div className={`sr-status ${status.art}`}>{status.art === 'laeuft' && <Loader2 size={15} className="dreht" />}{status.text}</div>}
      {freigabe && (
        <button className={`sr-status kunde ${freigabe.status}`} onClick={() => setKundenPanel(true)}>
          <UserCheck size={15} /> {statusText(freigabe)}{freigabe.status === 'beim_kunden' && freigabe.vorschau_version != null ? ` · sieht v${freigabe.vorschau_version}` : ''}
          {freigabe.status === 'korrektur' ? ' – unten prüfen und abschicken' : ''}
        </button>
      )}
      {neueVersion && (
        <button className="sr-status neu" onClick={() => video && ladeQuelle(video)}>
          <RefreshCw size={15} /> Neue Vorschau v{video.vorschau_version} ist da – jetzt laden
        </button>
      )}

      <div className="sr-buehne">
        <div className="sr-player-spalte">
          {!ausSpeicher && dateien.length > 1 && (
            <select className="input sr-version" value={datei ?? ''} onChange={(e) => setDatei(e.target.value)}>
              {dateien.map((d, i) => <option key={d.pfad} value={d.pfad}>{i === 0 ? 'Neueste: ' : ''}{d.name}</option>)}
            </select>
          )}
          <div className={`sr-player ${stelleWahl ? 'zielt' : ''}`} onClick={bildTipp}>
            {src ? (
              <video
                key={src}
                ref={ref}
                src={src}
                crossOrigin={ausSpeicher ? 'anonymous' : undefined}
                playsInline
                muted={stumm}
                preload="auto"
                onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => {
                  const el = e.currentTarget
                  setDauer(el.duration)
                  if (fortsetzen.current != null) { el.currentTime = fortsetzen.current; fortsetzen.current = null }
                  if (wollteSpielen.current) spiele(el) // nach Neuladen (frischer Link / ohne Ton) weiterspielen
                }}
                onWaiting={() => setPuffert(true)}
                onPlaying={() => { setPuffert(false); setSpielFehler('') }}
                onCanPlay={() => setPuffert(false)}
                onPlay={() => { setSpielt(true); zuruecksetzen() }}
                onPause={() => setSpielt(false)}
                onError={(e) => abspielFehler(e.currentTarget)}
              />
            ) : (
              <div className="sr-kein">{fehler || 'Vorschau wird geladen …'}</div>
            )}
            {zonen && src && <Zonen name={video.clients?.name ?? 'kunde'} />}
            {spielFehler && <div className="sr-spielfehler">{spielFehler}</div>}
            {stumm && !spielFehler && <div className="sr-stumm">Ton am Gerät gestört – läuft ohne Ton</div>}
            {puffert && spielt && <div className="sr-puffer"><Loader2 size={28} className="dreht" /></div>}
            {!spielt && src && !puffert && !mikro.laeuft && !stelleWahl && (
              <button className="sr-gross-play" onClick={(e) => { e.stopPropagation(); umschalten() }} aria-label="Abspielen"><Play size={30} fill="currentColor" /></button>
            )}
            {sichtbarePunkte.map((k) => <span key={k.id} className="sr-pin alt" style={{ left: `${k.x! * 100}%`, top: `${k.y! * 100}%` }} title={k.text} />)}
            {punkt && <span className="sr-pin neu" style={{ left: `${punkt.x * 100}%`, top: `${punkt.y * 100}%` }} />}
            {stelleWahl && <div className="sr-tipp-hinweis">Tipp auf die Stelle im Bild</div>}
            {mikro.laeuft && (
              <div className="sr-bild-mikro">
                <span className="sr-welle" aria-hidden><i /><i /><i /><i /><i /></span>
                <span className="sr-bild-mikro-text">{mikro.text || 'Ich höre zu …'}</span>
                <small>{zeit(markerZeit)} · tippen zum Merken</small>
              </div>
            )}
            {blitzText && !mikro.laeuft && <div className={`sr-blitz ${blitzArt}`}>{blitzArt === 'ok' ? <Check size={16} /> : <Mic size={15} />}{blitzText}</div>}
            <button className={`sr-zonen-knopf ${zonen ? 'an' : ''}`} onClick={(e) => { e.stopPropagation(); setZonen((x) => !x) }} title={zonen ? 'TikTok-Zonen ausblenden' : 'TikTok-Zonen zeigen'} aria-label="TikTok-Zonen">
              {zonen ? <Eye size={15} /> : <EyeOff size={15} />}<span>Zonen</span>
            </button>
          </div>

          <div className="sr-zeitleiste">
            <span className="sr-zeit">{zeit(t)}</span>
            <div className="sr-leiste">
              <input type="range" min={0} max={dauer || 0} step={0.05} value={t} onChange={(e) => { pause(); springe(Number(e.target.value)) }} aria-label="Zeitleiste"
                style={{ ['--fort' as string]: `${dauer ? (t / dauer) * 100 : 0}%` }} />
              {dauer > 0 && mitZeit.map((k) => (
                <button key={k.id} className="sr-marke" style={{ left: `${(k.sekunde / dauer) * 100}%`, width: k.bis_sekunde ? `${((k.bis_sekunde - k.sekunde) / dauer) * 100}%` : undefined }}
                  onClick={() => springeZu(k)} title={`${zeit(k.sekunde)} ${k.text}`} />
              ))}
              {dauer > 0 && ab != null && <span className="sr-marke neu" style={{ left: `${(ab / dauer) * 100}%`, width: bis ? `${((bis - ab) / dauer) * 100}%` : undefined }} />}
            </div>
            <span className="sr-zeit leise">{zeit(dauer)}</span>
          </div>

          <div className="sr-knoepfe">
            <button className="sr-tempo" onClick={() => setTempo((x) => (x === 1 ? 0.5 : 1))}>{tempo === 1 ? '1×' : '½×'}</button>
            <button onClick={() => springe(t - 2)} aria-label="2 Sekunden zurück"><SkipBack size={18} /></button>
            <button className="sr-play" onClick={(e) => { e.currentTarget.blur(); if (spielt || mikro.laeuft) leertaste(); else umschalten() }} aria-label={spielt ? 'Anhalten und einsprechen' : 'Abspielen'}>{spielt ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button>
            <button onClick={() => springe(t + 2)} aria-label="2 Sekunden vor"><SkipForward size={18} /></button>
            <button className={`sr-mikro-gross ${mikro.laeuft ? 'an' : ''}`} onClick={leertaste} aria-label={mikro.laeuft ? 'Merken und weiter' : 'Anhalten und einsprechen'}>
              {mikro.laeuft ? <Square size={16} fill="currentColor" /> : <Mic size={18} />}
            </button>
          </div>
          <p className="sr-tasten">Leertaste oder Tipp aufs Video: anhalten + sprechen · nochmal: merken + weiter</p>
        </div>

        <div className="sr-seite" ref={seiteRef}>
          <Eingabe
            ref={haupt}
            schnell={schnellKnoepfe(false)}
            platzhalter={spielt ? 'Anhalten und sagen oder schreiben, was nicht passt' : `Was passt bei ${zeit(markerZeit)} nicht?`}
            onStart={merkeStelle}
            onSpeichern={(text, audio, vorl) => speichere(text, audio, false, vorl)}
            onZustand={setMikro}
            onFehler={warnung}
            busy={busy}
            autoFokus={textFeld}
            kopf={
              <div className="sr-eingabe-kopf">
                <span className="sr-bei">Korrektur bei <b>{zeit(markerZeit)}</b>{bis != null && <> bis <b>{zeit(bis)}</b></>}</span>
                <button className={`sr-mini ${bis != null ? 'an' : ''}`} onClick={bereich}>{bis != null ? 'Bereich ✓' : ab != null && hinweis ? 'Ende setzen' : 'Bereich'}</button>
                <button className={`sr-mini ${punkt || stelleWahl ? 'an' : ''}`} onClick={() => { if (punkt) { setPunkt(null); return } merkeStelle(); setStelleWahl((x) => !x) }}><Crosshair size={14} />{punkt ? 'Stelle ✓' : 'Stelle'}</button>
              </div>
            }
          />
          {hinweis && <p className="sr-hinweis sr-hinweis-frei">{hinweis}</p>}

          {kundenPanel && video && <KundenPanel video={video} freigabe={freigabe} memberId={memberId} onNeu={setFreigabe} onZu={() => setKundenPanel(false)} />}
          {merkeK && video && <MerkPanel key={merkeK.id} k={merkeK} video={video} onMerken={merken} onZu={() => setMerkeK(null)} />}

          {offen_vorgaben.length > 0 && (
            <div className="sr-liste sr-vorgaben">
              <div className="sr-liste-kopf"><h3><Layers size={15} /> Serien-Vorgaben</h3><span>gehen mit der nächsten Korrektur mit</span></div>
              {offen_vorgaben.map((g) => (
                <div key={g.id} className={`sr-vorgabe ${abgewaehlt.has(g.id) ? 'aus' : ''}`}>
                  <label>
                    <input type="checkbox" checked={!abgewaehlt.has(g.id)} onChange={() => setAbgewaehlt((x) => { const n = new Set(x); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n })} />
                    <span>{vorgabeKurz(g)}<small>{g.serie ? `Serie „${g.serie}“` : `alle Videos von ${video.clients?.name ?? 'Kunde'}`}</small></span>
                  </label>
                  <button className="sr-mini" onClick={() => vorgabeNichtHier(g)} title="Für dieses Video nicht">Nicht hier</button>
                  <button className="sr-k-weg" onClick={() => vorgabeBeenden(g)} title="Vorgabe für alle Videos beenden"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          )}

          <div className="sr-liste" id="sr-korrekturen">
            <div className="sr-liste-kopf"><h3>Korrekturen</h3><span>{mitZeit.length} mit Zeit{neu.length ? ` · ${neu.length} neu` : ''}</span></div>
            {mitZeit.length === 0 && <p className="muted sr-leer">Noch nichts. Tipp aufs Video (oder Leertaste), sag was nicht passt, nochmal tippen – weiter geht's.</p>}
            {mitZeit.map((k) => <KorrekturZeile tonLink={daten.tonLink} key={k.id} k={k} jetzt={k.id === jetztId} onSpringe={springeZu} onLoeschen={loeschen} onAendern={aendern} onMerken={setMerkeK} />)}
          </div>

          <div className="sr-liste">
            <div className="sr-liste-kopf"><h3>Allgemein</h3><span>Ton, Musik, Tempo …</span></div>
            {allgemeine.map((k) => <KorrekturZeile tonLink={daten.tonLink} key={k.id} k={k} jetzt={false} onSpringe={springeZu} onLoeschen={loeschen} onAendern={aendern} onMerken={setMerkeK} />)}
            <div className="sr-allgemein-eingabe">
              <Eingabe platzhalter="z. B. Musik leiser, Tempo am Anfang höher" onSpeichern={(text, audio, vorl) => speichere(text, audio, true, vorl)} busy={busy} schnell={schnellKnoepfe(true)} />
            </div>
          </div>

          {erledigte.length > 0 && (
            <div className="sr-liste">
              <button className="sr-erl-knopf" onClick={() => setZeigeErledigt((x) => !x)}>{zeigeErledigt ? 'Erledigte ausblenden' : `${erledigte.length} erledigt (frühere Runden)`}</button>
              {zeigeErledigt && erledigte.map((k) => <KorrekturZeile tonLink={daten.tonLink} key={k.id} k={k} jetzt={false} onSpringe={springeZu} onLoeschen={loeschen} onAendern={aendern} onMerken={setMerkeK} />)}
            </div>
          )}

          <div className="sr-aktionen sr-aktionen-gross">{aktionen}</div>
          {video.produktion_stufe !== 'fertig' && video.vorschau_pfad && !demoId && (
            <div className="sr-aktionen sr-kunden-zeile">
              <button className="btn sr-an-kunden" onClick={() => setKundenPanel((x) => !x)}>
                <UserCheck size={16} />{freigabe && freigabe.status !== 'freigegeben' ? (freigabe.status === 'korrektur' || (freigabe.vorschau_version ?? 0) !== (video.vorschau_version ?? 0) ? `Neue Version an ${freigabe.empfaenger}` : `Link an ${freigabe.empfaenger}`) : 'An Kunden zur Freigabe'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Handy: Daumen-Leiste unten */}
      <div className="sr-daumen">
        <button className="sr-daumen-liste" onClick={() => seiteRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          <ChevronUp size={16} />{offen.length}
        </button>
        {aktionen}
      </div>

      {flow && (
        <div className="sr-flow" role="dialog" aria-label="Wie geht's weiter?">
          <div className="sr-flow-karte">
            <div className="sr-flow-haken">{flow.art === 'freigegeben' ? <BadgeCheck size={30} /> : <Send size={26} />}</div>
            <h2>{flow.art === 'freigegeben' ? 'Freigegeben' : 'Korrektur ist raus'}</h2>
            {flow.laedt ? (
              <p className="sr-flow-info"><Loader2 size={15} className="dreht" /> Suche das nächste Video …</p>
            ) : flow.durch ? (
              <>
                <p className="sr-flow-info">{imFlow ? 'Alles durch. Sobald die nächste Vorschau fertig ist, geht es hier von selbst weiter.' : 'Gerade wartet kein weiteres Video auf dich.'}</p>
                {imFlow && <div className="sr-flow-warte"><span className="sl-live" /> wartet auf neue Vorschau …</div>}
                <div className="sr-flow-knoepfe">
                  <button className="btn" onClick={() => { stoppeFlowTimer(); navigate('/schnitt') }}>Zur Liste</button>
                  {imFlow && <button className="btn" onClick={flowBeenden}>Flow beenden</button>}
                </div>
              </>
            ) : flow.ziel && (
              <>
                <div className="sr-flow-ziel">
                  <small>Als Nächstes</small>
                  <strong>{flow.ziel.title || 'Ohne Titel'}</strong>
                  <span>{flow.ziel.client_id === video.client_id ? (video.clients?.name ?? '') : 'anderer Kunde'}{flow.ziel.vorschau_version ? ` · v${flow.ziel.vorschau_version}` : ''}</span>
                </div>
                {flow.sek != null ? (
                  <>
                    <div className="sr-flow-balken"><i style={{ animationDuration: '2s' }} /></div>
                    <div className="sr-flow-knoepfe">
                      <button className="btn" onClick={hierbleiben}>Hierbleiben</button>
                      <button className="btn btn-primary" onClick={() => flow.ziel && oeffne(flow.ziel)}>Jetzt weiter</button>
                    </div>
                  </>
                ) : (
                  <div className="sr-flow-knoepfe">
                    <button className="btn" onClick={() => navigate('/schnitt')}>Zurück zur Liste</button>
                    <button className="btn btn-primary" onClick={flowWeiter}><Zap size={15} fill="currentColor" />Weiter zum nächsten</button>
                  </div>
                )}
                {flow.sek == null && <p className="sr-flow-tipp">„Weiter“ schaltet den Flow an: danach geht es nach jedem Abschicken oder Freigeben von selbst weiter.</p>}
              </>
            )}
            {!flow.laedt && <button className="sr-flow-zu" onClick={hierbleiben} aria-label="Hierbleiben"><X size={18} /></button>}
          </div>
        </div>
      )}
    </div>
  )
}
