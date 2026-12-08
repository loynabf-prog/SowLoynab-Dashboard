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

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, BadgeCheck, Check, Crosshair, Loader2, Mic, Pause, Pencil, Play, RefreshCw, Send, SkipBack, SkipForward, Square, Trash2, X,
} from 'lucide-react'
import { dropbox, type Eintrag } from '../lib/medien'
import { heute as heuteIso } from '../lib/datum'
import { useIdentity } from '../context/IdentityContext'
import { aufnahmeMoeglich, diktatMoeglich, starteAufnahme, starteDiktat, standbild, type Aufnahme, type Diktat } from '../lib/aufnahme'
import { zeit, korrekturText, vorschauDateien, deadlineText, deadlineLage, schnittLageText, braucheFinal, type Kommentar } from '../lib/schnitt'
import { supabaseDaten, type SchnittDaten, type SVideo as Video, type SAuftrag as Auftrag } from '../lib/schnittDaten'
import '../styles/schnitt.css'

/** Textfeld + Mikro. Mikro = Diktat: Sprache steht sofort als Text im Feld (wie die
 *  Handy-Tastatur). Geht das im Browser nicht, nimmt es auf und der Mac schreibt um. */
function Eingabe({ platzhalter, onStart, onSpeichern, busy, autoFokus, kopf }: {
  platzhalter: string
  onStart?: () => void
  onSpeichern: (text: string, audio: { blob: Blob; endung: string } | null) => Promise<boolean>
  busy: boolean
  autoFokus?: React.MutableRefObject<HTMLTextAreaElement | null>
  kopf?: React.ReactNode
}) {
  const [text, setText] = useState('')
  const [aufnahme, setAufnahme] = useState<Aufnahme | null>(null)
  const [diktat, setDiktat] = useState<Diktat | null>(null)
  const [sek, setSek] = useState(0)
  const [fehler, setFehler] = useState('')
  const eigen = useRef<HTMLTextAreaElement | null>(null)
  const feld = autoFokus ?? eigen
  const basis = useRef('')
  const laeuft = !!aufnahme || !!diktat

  useEffect(() => {
    if (!laeuft) return
    const t0 = Date.now()
    const iv = setInterval(() => setSek((Date.now() - t0) / 1000), 200)
    return () => clearInterval(iv)
  }, [laeuft])
  useEffect(() => () => { aufnahme?.abbrechen() }, [aufnahme])
  useEffect(() => () => { diktat?.abbrechen() }, [diktat])

  async function aufnahmeStarten() {
    try {
      setSek(0)
      setAufnahme(await starteAufnahme())
    } catch {
      setFehler('Mikrofon nicht erlaubt – in den Browser-Einstellungen freigeben oder das Mikro der Tastatur nutzen.')
    }
  }

  async function mikro() {
    setFehler('')
    // ---- Stopp
    if (diktat) {
      const d = diktat
      setDiktat(null)
      const gesagt = await d.stopp()
      const ganz = [basis.current.trim(), gesagt].filter(Boolean).join(' ')
      setText(ganz)
      if (!gesagt) { setFehler('Nichts verstanden – nochmal versuchen.'); return }
      if (await onSpeichern(ganz, null)) setText('')
      return
    }
    if (aufnahme) {
      const a = aufnahme
      setAufnahme(null)
      const r = await a.stopp()
      if (r.sekunden < 0.6 || r.blob.size < 1500) { setFehler('Zu kurz – Mikro antippen, sprechen, nochmal antippen.'); return }
      if (await onSpeichern(text, { blob: r.blob, endung: r.endung })) setText('')
      return
    }
    // ---- Start
    onStart?.()
    if (!diktatMoeglich()) { await aufnahmeStarten(); return }
    basis.current = text
    setSek(0)
    try {
      const d = starteDiktat(
        (t) => setText([basis.current.trim(), t].filter(Boolean).join(' ')),
        () => {
          // Spracherkennung laeuft hier nicht (z. B. Home-Bildschirm-App) -> aufnehmen, Mac schreibt um
          setDiktat(null)
          setText(basis.current)
          aufnahmeStarten()
        },
      )
      setDiktat(d)
    } catch {
      await aufnahmeStarten()
    }
  }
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
        {laeuft && (
          <button className="btn btn-sm" onClick={() => {
            aufnahme?.abbrechen(); diktat?.abbrechen()
            setAufnahme(null); setDiktat(null); setText(basis.current)
          }}><X size={14} />Verwerfen</button>
        )}
        {(diktatMoeglich() || aufnahmeMoeglich()) && (
          <button className={`sr-mikro ${laeuft ? 'an' : ''}`} onClick={mikro} disabled={busy} aria-label={laeuft ? 'Fertig gesprochen' : 'Einsprechen'} title={laeuft ? 'Fertig – merken' : 'Einsprechen'}>
            {laeuft ? <Square size={18} fill="currentColor" /> : <Mic size={20} />}
          </button>
        )}
        {!laeuft && <button className="btn btn-sm btn-primary" onClick={speichern} disabled={!text.trim() || busy}><Send size={14} />Merken</button>}
      </div>
    </div>
  )
}

const KorrekturZeile = memo(function KorrekturZeile({ k, jetzt, onSpringe, onLoeschen, onAendern }: {
  k: Kommentar
  jetzt: boolean
  onSpringe: (k: Kommentar) => void
  onLoeschen: (k: Kommentar) => void
  onAendern: (k: Kommentar, text: string) => void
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
          {k.x != null && <><Crosshair size={11} /> Stelle markiert · </>}
          {k.audio_pfad && <><Mic size={11} /> gesprochen · </>}
          {k.erledigt ? 'erledigt' : k.aenderung_id ? 'abgeschickt' : 'neu'}
          {k.vorschau_version ? ` · v${k.vorschau_version}` : ''}
        </small>
      </div>
      {!k.erledigt && !bearbeiten && !umschreiben && <button className="sr-k-weg" onClick={() => setBearbeiten(true)} title="Bearbeiten"><Pencil size={14} /></button>}
      {!k.erledigt && <button className="sr-k-weg" onClick={() => onLoeschen(k)} title="Löschen"><Trash2 size={14} /></button>}
    </div>
  )
})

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

  const [ab, setAb] = useState<number | null>(null)      // Stelle der Korrektur (beim Anhalten gemerkt)
  const [bis, setBis] = useState<number | null>(null)
  const [punkt, setPunkt] = useState<{ x: number; y: number } | null>(null)
  const [zeigeErledigt, setZeigeErledigt] = useState(false)
  const [hinweis, setHinweis] = useState('')
  const [busy, setBusy] = useState(false)
  const tag = heuteIso()

  // ---------- Laden
  const ladeVideo = useCallback(async () => {
    if (!id) return null
    return daten.ladeVideo(id)
  }, [id, daten])

  const ladeQuelle = useCallback(async (v: Video) => {
    setSrc(null)
    setFehler('')
    if (v.vorschau_pfad) {
      const link = await daten.vorschauLink(v.vorschau_pfad)
      if (link) { setAusSpeicher(true); setGeladenVersion(v.vorschau_version); setSrc(link); return }
    }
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
    const iv = setInterval(() => { if (document.visibilityState === 'visible') { ladeKommentare(); ladeAuftrag(); ladeVideo().then((v) => v && setVideo(v)) } }, 20_000)
    return () => { ab(); clearInterval(iv) }
  }, [id, daten, ladeKommentare, ladeAuftrag, ladeVideo])

  const neueVersion = video?.vorschau_pfad && ausSpeicher && geladenVersion != null && (video.vorschau_version ?? 0) !== geladenVersion
  const ersteVorschau = video?.vorschau_pfad && !ausSpeicher && !src

  useEffect(() => { if (ersteVorschau && video) ladeQuelle(video) }, [ersteVorschau, video, ladeQuelle])

  // ---------- Player
  const pause = () => { ref.current?.pause() }
  const umschalten = () => { const el = ref.current; if (!el) return; el.paused ? el.play().catch(() => {}) : el.pause() }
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

  async function abschicken() {
    if (!video || !neu.length) return
    if (wartetAufText && !confirm('Eine Sprachnachricht wird noch umgeschrieben. Trotzdem jetzt abschicken?')) return
    setBusy(true)
    const kunde = video.clients?.name ?? 'Kunde'
    const zettel = korrekturText(video.title ?? 'Video', kunde, ausSpeicher ? `v${geladenVersion} (${video.vorschau_datei ?? 'Vorschau'})` : datei, neu)
    let a: Auftrag
    try { a = await daten.abschicken(video, zettel, neu.map((k) => k.id)) } catch (e) { setBusy(false); setHinweis((e as Error).message); return }
    setVideo({ ...video, produktion_stufe: 'feinschliff' })
    setAuftrag(a)
    setBusy(false)
    ladeKommentare()
  }

  async function freigeben() {
    if (!video) return
    if (neu.length && !confirm(`${neu.length} Korrekturen sind noch nicht abgeschickt. Trotzdem freigeben?`)) return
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

  // ---------- Tastatur (Laptop)
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      const tagName = (e.target as HTMLElement)?.tagName
      if (tagName === 'TEXTAREA' || tagName === 'INPUT') return
      if (e.key === ' ') { e.preventDefault(); umschalten() }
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
                preload="auto"
                onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => setDauer(e.currentTarget.duration)}
                onWaiting={() => setPuffert(true)}
                onPlaying={() => setPuffert(false)}
                onCanPlay={() => setPuffert(false)}
                onPlay={() => { setSpielt(true); zuruecksetzen() }}
                onPause={() => setSpielt(false)}
                onError={() => setFehler('Vorschau lässt sich nicht abspielen.')}
              />
            ) : (
              <div className="sr-kein">{fehler || 'Vorschau wird geladen …'}</div>
            )}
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

          <div className="sr-liste">
            <div className="sr-liste-kopf"><h3>Korrekturen</h3><span>{mitZeit.length} mit Zeit{neu.length ? ` · ${neu.length} neu` : ''}</span></div>
            {mitZeit.length === 0 && <p className="muted sr-leer">Noch nichts. Anhalten, Mikro antippen, sagen was nicht passt, weiterschauen.</p>}
            {mitZeit.map((k) => <KorrekturZeile key={k.id} k={k} jetzt={k.id === jetztId} onSpringe={springeZu} onLoeschen={loeschen} onAendern={aendern} />)}
          </div>

          <div className="sr-liste">
            <div className="sr-liste-kopf"><h3>Allgemein</h3><span>Ton, Musik, Tempo …</span></div>
            {allgemeine.map((k) => <KorrekturZeile key={k.id} k={k} jetzt={false} onSpringe={springeZu} onLoeschen={loeschen} onAendern={aendern} />)}
            <div className="sr-allgemein-eingabe">
              <Eingabe platzhalter="z. B. Musik leiser, Tempo am Anfang höher" onSpeichern={(text, audio) => speichere(text, audio, true)} busy={busy} />
            </div>
          </div>

          {erledigte.length > 0 && (
            <div className="sr-liste">
              <button className="sr-erl-knopf" onClick={() => setZeigeErledigt((x) => !x)}>{zeigeErledigt ? 'Erledigte ausblenden' : `${erledigte.length} erledigt (frühere Runden)`}</button>
              {zeigeErledigt && erledigte.map((k) => <KorrekturZeile key={k.id} k={k} jetzt={false} onSpringe={springeZu} onLoeschen={loeschen} onAendern={aendern} />)}
            </div>
          )}

          <div className="sr-aktionen">
            <button className="btn btn-primary" onClick={abschicken} disabled={!neu.length || busy}>
              <Send size={16} />{neu.length ? `Korrektur abschicken (${neu.length})` : 'Nichts Neues'}
            </button>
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
