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
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, BadgeCheck, Bookmark, Check, Copy, Crosshair, Layers, Loader2, Mic, Pause, Pencil, Play, RefreshCw, Send, SkipBack, SkipForward, Square, Trash2, UserCheck, X,
} from 'lucide-react'
import { anKundenSchicken, freigabeLink, freigabeNachricht, ladeFreigabe, statusText, whatsappLink, zurueckziehen, type KundenFreigabe } from '../lib/kundenFreigabe'
import { supabase } from '../lib/supabase'
import { dropbox, type Eintrag } from '../lib/medien'
import { heute as heuteIso } from '../lib/datum'
import { useIdentity } from '../context/IdentityContext'
import { aufnahmeMoeglich, diktatMoeglich, starteAufnahme, starteDiktat, standbild, type Aufnahme, type Diktat } from '../lib/aufnahme'
import { zeit, korrekturText, vorschauDateien, deadlineText, deadlineLage, schnittLageText, braucheFinal, serieVon, vorgabePasst, offeneVorgaben, vorgabeKurz, vorgabenText, type Kommentar, type Vorgabe } from '../lib/schnitt'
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

/** Textfeld + Mikro. Mikro = Diktat: Sprache steht sofort als Text im Feld (wie die
 *  Handy-Tastatur). Geht das im Browser nicht, nimmt es auf und der Mac schreibt um.
 *  Nach dem Stopp ist das Mikro immer komplett frei (Bluetooth-Kopfhoerer zurueck auf Musik). */
const Eingabe = forwardRef<EingabeSteuerung, {
  platzhalter: string
  onStart?: () => void
  onSpeichern: (text: string, audio: { blob: Blob; endung: string } | null) => Promise<boolean>
  busy: boolean
  autoFokus?: React.MutableRefObject<HTMLTextAreaElement | null>
  kopf?: React.ReactNode
  schnell?: React.ReactNode
}>(function Eingabe({ platzhalter, onStart, onSpeichern, busy, autoFokus, kopf, schnell }, steuerRef) {
  const [text, setText] = useState('')
  const [aufnahme, setAufnahme] = useState<Aufnahme | null>(null)
  const [diktat, setDiktat] = useState<Diktat | null>(null)
  const [sek, setSek] = useState(0)
  const [fehler, setFehler] = useState('')
  const eigen = useRef<HTMLTextAreaElement | null>(null)
  const feld = autoFokus ?? eigen
  const basis = useRef('')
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

  useEffect(() => {
    if (!laeuft) return
    const t0 = Date.now()
    const iv = setInterval(() => setSek((Date.now() - t0) / 1000), 200)
    return () => clearInterval(iv)
  }, [laeuft])
  // Seite verlassen: Mikro sofort frei
  useEffect(() => () => { runde.current++; aufnahmeRef.current?.abbrechen(); diktatRef.current?.abbrechen() }, [])

  async function aufnahmeStarten() {
    const meine = ++runde.current
    startet.current = true
    try {
      setSek(0)
      const a = await starteAufnahme()
      if (meine !== runde.current) { a.abbrechen(); return } // inzwischen abgebrochen
      setzeAufnahme(a)
    } catch {
      if (meine === runde.current) setFehler('Mikrofon nicht erlaubt – in den Browser-Einstellungen freigeben oder das Mikro der Tastatur nutzen.')
    } finally {
      if (meine === runde.current) startet.current = false
    }
  }

  function abbruch() {
    runde.current++
    startet.current = false
    aufnahmeRef.current?.abbrechen()
    diktatRef.current?.abbrechen()
    setzeAufnahme(null)
    setzeDiktat(null)
    setText(basis.current)
  }

  async function stoppen() {
    const d = diktatRef.current
    if (d) {
      setzeDiktat(null)
      const gesagt = await d.stopp()
      const ganz = [basis.current.trim(), gesagt].filter(Boolean).join(' ')
      setText(ganz)
      if (!gesagt) { setFehler('Nichts verstanden – nochmal versuchen.'); return }
      if (await onSpeichern(ganz, null)) setText('')
      return
    }
    const a = aufnahmeRef.current
    if (a) {
      setzeAufnahme(null)
      const r = await a.stopp()
      if (r.sekunden < 0.6 || r.blob.size < 1500) { setFehler('Zu kurz – Mikro antippen, sprechen, nochmal antippen.'); return }
      if (await onSpeichern(textRef.current, { blob: r.blob, endung: r.endung })) setText('')
      return
    }
    // Aufnahme startet noch (Mikro-Freigabe offen) -> nichts zu merken
    if (startet.current) abbruch()
  }

  function starten() {
    if (diktatRef.current || aufnahmeRef.current || startet.current) return
    setFehler('')
    onStart?.()
    basis.current = textRef.current
    if (!diktatMoeglich()) { aufnahmeStarten(); return }
    const meine = ++runde.current
    setSek(0)
    try {
      const d = starteDiktat(
        (t) => { if (meine === runde.current) setText([basis.current.trim(), t].filter(Boolean).join(' ')) },
        () => {
          if (meine !== runde.current) return
          // Spracherkennung laeuft hier nicht (z. B. Home-Bildschirm-App) -> aufnehmen, Mac schreibt um
          setzeDiktat(null)
          setText(basis.current)
          aufnahmeStarten()
        },
      )
      setzeDiktat(d)
    } catch {
      aufnahmeStarten()
    }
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
      {aufnahme ? (
        <button className="sr-aufnahme" onClick={mikro}>
          <span className="sr-punkt" /> Aufnahme {zeit(sek)} – antippen zum Speichern
        </button>
      ) : (
        <textarea
          ref={feld}
          className={`input ${diktat ? 'sr-diktat' : ''}`}
          rows={diktat ? 3 : 2}
          placeholder={diktat ? 'Sprich einfach – der Text erscheint hier …' : platzhalter}
          value={text}
          readOnly={!!diktat}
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
        {diktat && <span className="sr-hinweis sr-hoert"><span className="sr-punkt" /> Hört zu {zeit(sek)} – Mikro antippen zum Merken</span>}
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

const KorrekturZeile = memo(function KorrekturZeile({ k, jetzt, onSpringe, onLoeschen, onAendern, onMerken }: {
  k: Kommentar
  jetzt: boolean
  onSpringe: (k: Kommentar) => void
  onLoeschen: (k: Kommentar) => void
  onAendern: (k: Kommentar, text: string) => void
  onMerken?: (k: Kommentar) => void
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
            {k.text || (umschreiben ? '' : '—')}
            {umschreiben && <em className="sr-umschreiben"><Loader2 size={13} className="dreht" /> Sprache wird umgeschrieben …</em>}
          </span>
        )}
        <small>
          {k.kunde_name && <b className="sr-vom-kunden">von {k.kunde_name} · </b>}
          {k.x != null && <><Crosshair size={11} /> Stelle markiert · </>}
          {k.audio_pfad && <><Mic size={11} /> gesprochen · </>}
          {k.erledigt ? 'erledigt' : k.aenderung_id ? 'abgeschickt' : 'neu'}
          {k.vorschau_version ? ` · v${k.vorschau_version}` : ''}
        </small>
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

export default function SchnittRaum({ daten = supabaseDaten, demoId }: { daten?: SchnittDaten; demoId?: string } = {}) {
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
  const tag = heuteIso()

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
   *  Laeuft die Zeit nach dem Play nicht los, obwohl genug geladen ist -> ohne Ton weiter. */
  function wache(el: HTMLVideoElement, start: number, runde = 0) {
    setTimeout(() => {
      if (ref.current !== el || el.paused || el.muted || !wollteSpielen.current) return
      if (el.currentTime > start + 0.1) return
      if (el.readyState < 3) { if (runde < 8) wache(el, start, runde + 1); return } // Netz langsam: weiter warten
      ohneTon(el)
    }, 2500)
  }

  const spiele = (el: HTMLVideoElement) => {
    wollteSpielen.current = true
    setSpielFehler('')
    if (!el.muted) wache(el, el.currentTime)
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
  function bildTipp(e: React.MouseEvent<HTMLDivElement>) {
    const el = ref.current
    if (!el) return
    if (!el.paused) { el.pause(); setAb(el.currentTime); return }
    const r = e.currentTarget.getBoundingClientRect()
    setPunkt({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height })
    if (ab == null) setAb(el.currentTime)
  }
  function bereich() {
    const jetzt = ref.current?.currentTime ?? t
    if (ab == null) { setAb(jetzt); setHinweis('Start gesetzt – bis zum Ende abspielen und nochmal tippen'); ref.current?.play().catch(() => {}); return }
    if (bis == null && jetzt > ab + 0.05) { setBis(jetzt); pause(); setHinweis(''); return }
    setBis(null)
  }
  function zuruecksetzen() { setAb(null); setBis(null); setPunkt(null); setHinweis('') }

  async function speichere(text: string, audio: { blob: Blob; endung: string } | null, allgemein: boolean): Promise<boolean> {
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
      text: text.trim(), allgemein, standbild: bild, audio_pfad, transkript_status: audio ? 'wartet' : null, member_id: memberId,
    }).then(() => null, (e: Error) => e)
    setBusy(false)
    if (error) { setHinweis(error.message); return false }
    ladeKommentare()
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
    if (!video || !nochOffen) return
    if (wartetAufText && !confirm('Eine Sprachnachricht wird noch umgeschrieben. Trotzdem jetzt abschicken?')) return
    setBusy(true)
    const kunde = video.clients?.name ?? 'Kunde'
    const zettel = korrekturText(video.title ?? 'Video', kunde, ausSpeicher ? `v${geladenVersion} (${video.vorschau_datei ?? 'Vorschau'})` : datei, neu) + vorgabenText(mitgehende)
    let a: Auftrag
    try { a = await daten.abschicken(video, zettel, neu.map((k) => k.id), mitgehende.map((g) => g.id)) } catch (e) { setBusy(false); setHinweis((e as Error).message); return }
    setVideo({ ...video, produktion_stufe: 'feinschliff' })
    setAuftrag(a)
    setBusy(false)
    ladeKommentare()
    ladeVorgaben()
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

  async function freigeben() {
    if (!video) return
    if (neu.length && !confirm(`${neu.length} Korrekturen sind noch nicht abgeschickt. Trotzdem freigeben?`)) return
    if (!neu.length && mitgehende.length && !confirm(`${mitgehende.length} Serien-Vorgabe(n) wurden bei diesem Video noch nicht umgesetzt. Trotzdem freigeben?`)) return
    try { await daten.freigeben(video, memberId) } catch (e) { setHinweis((e as Error).message); return }
    if (demoId) setVideo({ ...video, produktion_stufe: 'fertig' })
    else navigate('/schnitt')
  }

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

  if (laedt) return <div className="sr-laedt">Lade Video …</div>
  if (!video) return <div className="sr-laedt">{fehler || 'Video nicht gefunden.'}</div>
  const lage = deadlineLage(video.scheduled_date, tag)

  return (
    <div className="sr">
      <div className="sr-kopf">
        <button className="sr-zurueck" onClick={() => navigate('/schnitt')} aria-label="Zurück"><ArrowLeft size={20} /></button>
        <div className="sr-titel">
          <strong>{video.title || 'Ohne Titel'}</strong>
          <small>
            {video.clients?.name} · {schnittLageText(video)} · <span className={`sl-frist ${lage}`}>{deadlineText(video.scheduled_date, tag)}</span>
          </small>
        </div>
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
          <div className="sr-player" onClick={bildTipp}>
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
            {spielFehler && <div className="sr-spielfehler">{spielFehler}</div>}
            {stumm && !spielFehler && <div className="sr-stumm">Ton am Gerät gestört – läuft ohne Ton</div>}
            {puffert && spielt && <div className="sr-puffer"><Loader2 size={28} className="dreht" /></div>}
            {!spielt && src && !puffert && (
              <button className="sr-gross-play" onClick={(e) => { e.stopPropagation(); umschalten() }} aria-label="Abspielen"><Play size={30} fill="currentColor" /></button>
            )}
            {sichtbarePunkte.map((k) => <span key={k.id} className="sr-pin alt" style={{ left: `${k.x! * 100}%`, top: `${k.y! * 100}%` }} title={k.text} />)}
            {punkt && <span className="sr-pin neu" style={{ left: `${punkt.x * 100}%`, top: `${punkt.y * 100}%` }} />}
          </div>

          <div className="sr-zeitleiste">
            <span className="sr-zeit">{zeit(t)}</span>
            <div className="sr-leiste">
              <input type="range" min={0} max={dauer || 0} step={0.05} value={t} onChange={(e) => { pause(); springe(Number(e.target.value)) }} aria-label="Zeitleiste" />
              {dauer > 0 && mitZeit.map((k) => (
                <button key={k.id} className="sr-marke" style={{ left: `${(k.sekunde / dauer) * 100}%`, width: k.bis_sekunde ? `${((k.bis_sekunde - k.sekunde) / dauer) * 100}%` : undefined }}
                  onClick={() => springeZu(k)} title={`${zeit(k.sekunde)} ${k.text}`} />
              ))}
              {dauer > 0 && ab != null && <span className="sr-marke neu" style={{ left: `${(ab / dauer) * 100}%`, width: bis ? `${((bis - ab) / dauer) * 100}%` : undefined }} />}
            </div>
            <span className="sr-zeit leise">{zeit(dauer)}</span>
          </div>

          <div className="sr-knoepfe">
            <button onClick={() => springe(t - 2)} aria-label="2 Sekunden zurück"><SkipBack size={18} /></button>
            <button className="sr-play" onClick={umschalten} aria-label={spielt ? 'Pause' : 'Abspielen'}>{spielt ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button>
            <button onClick={() => springe(t + 2)} aria-label="2 Sekunden vor"><SkipForward size={18} /></button>
            <button className="sr-tempo" onClick={() => setTempo((x) => (x === 1 ? 0.5 : 1))}>{tempo === 1 ? '1×' : '½×'}</button>
          </div>
        </div>

        <div className="sr-seite">
          <Eingabe
            ref={haupt}
            schnell={schnellKnoepfe(false)}
            platzhalter={spielt ? 'Anhalten und sagen oder schreiben, was nicht passt' : `Was passt bei ${zeit(markerZeit)} nicht?`}
            onStart={merkeStelle}
            onSpeichern={(text, audio) => speichere(text, audio, false)}
            busy={busy}
            autoFokus={textFeld}
            kopf={
              <div className="sr-eingabe-kopf">
                <span className="sr-bei">Korrektur bei <b>{zeit(markerZeit)}</b>{bis != null && <> bis <b>{zeit(bis)}</b></>}</span>
                <button className={`sr-mini ${bis != null ? 'an' : ''}`} onClick={bereich}>{bis != null ? 'Bereich ✓' : ab != null && hinweis ? 'Ende setzen' : 'Bereich'}</button>
                <button className={`sr-mini ${punkt ? 'an' : ''}`} onClick={() => (punkt ? setPunkt(null) : (merkeStelle(), setHinweis('Tipp aufs Bild, um die Stelle zu markieren')))}><Crosshair size={14} />{punkt ? 'Stelle ✓' : 'Stelle'}</button>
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

          <div className="sr-liste">
            <div className="sr-liste-kopf"><h3>Korrekturen</h3><span>{mitZeit.length} mit Zeit{neu.length ? ` · ${neu.length} neu` : ''}</span></div>
            {mitZeit.length === 0 && <p className="muted sr-leer">Noch nichts. Anhalten, Mikro antippen, sagen was nicht passt, weiterschauen.</p>}
            {mitZeit.map((k) => <KorrekturZeile key={k.id} k={k} jetzt={k.id === jetztId} onSpringe={springeZu} onLoeschen={loeschen} onAendern={aendern} onMerken={setMerkeK} />)}
          </div>

          <div className="sr-liste">
            <div className="sr-liste-kopf"><h3>Allgemein</h3><span>Ton, Musik, Tempo …</span></div>
            {allgemeine.map((k) => <KorrekturZeile key={k.id} k={k} jetzt={false} onSpringe={springeZu} onLoeschen={loeschen} onAendern={aendern} onMerken={setMerkeK} />)}
            <div className="sr-allgemein-eingabe">
              <Eingabe platzhalter="z. B. Musik leiser, Tempo am Anfang höher" onSpeichern={(text, audio) => speichere(text, audio, true)} busy={busy} schnell={schnellKnoepfe(true)} />
            </div>
          </div>

          {erledigte.length > 0 && (
            <div className="sr-liste">
              <button className="sr-erl-knopf" onClick={() => setZeigeErledigt((x) => !x)}>{zeigeErledigt ? 'Erledigte ausblenden' : `${erledigte.length} erledigt (frühere Runden)`}</button>
              {zeigeErledigt && erledigte.map((k) => <KorrekturZeile key={k.id} k={k} jetzt={false} onSpringe={springeZu} onLoeschen={loeschen} onAendern={aendern} onMerken={setMerkeK} />)}
            </div>
          )}

          <div className="sr-aktionen">
            <button className="btn btn-primary" onClick={abschicken} disabled={!nochOffen || busy}>
              <Send size={16} />{nochOffen ? `Korrektur abschicken (${neu.length}${mitgehende.length ? ` + ${mitgehende.length} Vorgabe${mitgehende.length > 1 ? 'n' : ''}` : ''})` : 'Nichts Neues'}
            </button>
            {video.produktion_stufe !== 'fertig' && video.vorschau_pfad && !demoId && (
              <button className="btn sr-an-kunden" onClick={() => setKundenPanel((x) => !x)}>
                <UserCheck size={16} />{freigabe && freigabe.status !== 'freigegeben' ? (freigabe.status === 'korrektur' || (freigabe.vorschau_version ?? 0) !== (video.vorschau_version ?? 0) ? `Neue Version an ${freigabe.empfaenger}` : `Link an ${freigabe.empfaenger}`) : 'An Kunden zur Freigabe'}
              </button>
            )}
            {finalHaengt ? (
              <button className="btn sr-frei" onClick={finalNeuStarten} disabled={busy}><RefreshCw size={16} />Final neu starten</button>
            ) : (
              <button className="btn sr-frei" onClick={freigeben} disabled={video.produktion_stufe === 'fertig'}>
                {video.produktion_stufe === 'fertig' ? <><Check size={16} />Freigegeben</> : <><BadgeCheck size={16} />Passt – freigeben</>}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
