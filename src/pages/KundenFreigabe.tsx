// Oeffentliche Freigabe-Seite fuer Kunden (0097, 10.12.2026) – /freigabe/:token
// ---------------------------------------------------------------------------
// Kein Login, nur dieses eine Video. Bewusst einfacher als der interne Player:
// abspielen, anhalten, reinschreiben was anders soll (Moment oder Bereich),
// am Ende Allgemeines, dann "Korrekturen abschicken" – oder "Video freigeben".
// Korrekturen landen erst bei uns im Korrektur-Player (wir pruefen, dann Schnitt).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { BadgeCheck, Check, ChevronDown, Loader2, Pause, Pencil, Play, RotateCcw, Send, Trash2, X } from 'lucide-react'
import { kunde, type KundenAnsicht, type KundenNotiz } from '../lib/kundenFreigabe'
import { standbild } from '../lib/aufnahme'
import { zeit } from '../lib/schnitt'
import '../styles/kundenFreigabe.css'

export default function KundenFreigabe() {
  const { token = '' } = useParams<{ token: string }>()
  const ref = useRef<HTMLVideoElement>(null)
  const feld = useRef<HTMLTextAreaElement>(null)

  const [daten, setDaten] = useState<KundenAnsicht | null>(null)
  const [fehler, setFehler] = useState('')
  const [laedt, setLaedt] = useState(true)
  const [notizen, setNotizen] = useState<KundenNotiz[]>([])

  const [t, setT] = useState(0)
  const [dauer, setDauer] = useState(0)
  const [spielt, setSpielt] = useState(false)
  const [ende, setEnde] = useState(false)

  const [ab, setAb] = useState<number | null>(null)
  const [bis, setBis] = useState<number | null>(null)
  const [bereichLaeuft, setBereichLaeuft] = useState(false)
  const [text, setText] = useState('')
  const [allgText, setAllgText] = useState('')
  const [busy, setBusy] = useState(false)
  const [hinweis, setHinweis] = useState('')
  const [anleitung, setAnleitung] = useState(() => { try { return localStorage.getItem('sl-freigabe-anleitung') !== 'zu' } catch { return true } })
  const [fertig, setFertig] = useState<null | 'korrektur' | 'freigegeben'>(null)

  const laden = useCallback(async () => {
    try {
      const d = await kunde.laden(token)
      setDaten(d)
      setNotizen(d.notizen.map((n) => ({ ...n, sekunde: Number(n.sekunde), bis_sekunde: n.bis_sekunde == null ? null : Number(n.bis_sekunde) })))
      setFehler('')
    } catch (e) { setFehler((e as Error).message) }
    setLaedt(false)
  }, [token])
  useEffect(() => { laden() }, [laden])

  useEffect(() => {
    document.title = daten?.titel ? `${daten.titel} – Freigabe` : 'Video-Freigabe'
  }, [daten?.titel])

  const anleitungZu = () => { setAnleitung(false); try { localStorage.setItem('sl-freigabe-anleitung', 'zu') } catch { /* egal */ } }

  // ---------- Player
  const umschalten = () => {
    const el = ref.current
    if (!el) return
    if (el.paused) { setEnde(false); el.play().catch(() => setHinweis('Zum Abspielen nochmal tippen.')) } else el.pause()
  }
  const springe = (s: number) => { const el = ref.current; if (!el) return; el.currentTime = Math.min(Math.max(0, s), el.duration || s); setT(el.currentTime) }

  /** Beim Anhalten merkt sich die Seite die Stelle. */
  function angehalten() {
    setSpielt(false)
    const el = ref.current
    if (!el) return
    if (bereichLaeuft && ab != null) {
      if (el.currentTime > ab + 0.3) setBis(el.currentTime)
      setBereichLaeuft(false)
    } else if (!el.ended) {
      setAb(el.currentTime)
      setBis(null)
    }
    setTimeout(() => feld.current?.focus({ preventScroll: true }), 50)
  }

  function bereichStarten() {
    const el = ref.current
    if (!el) return
    setAb(ab ?? el.currentTime)
    setBis(null)
    setBereichLaeuft(true)
    setHinweis('')
    el.play().catch(() => {})
  }

  function abbrechen() { setAb(null); setBis(null); setBereichLaeuft(false); setText('') }

  async function speichern(allgemein: boolean) {
    const inhalt = (allgemein ? allgText : text).trim()
    if (!inhalt) return
    setBusy(true)
    setHinweis('')
    try {
      const sek = allgemein ? 0 : (ab ?? ref.current?.currentTime ?? t)
      const n = await kunde.notiz(token, {
        sekunde: Number(sek.toFixed(2)), bis_sekunde: allgemein || bis == null ? null : Number(bis.toFixed(2)),
        allgemein, text: inhalt, standbild: allgemein ? null : standbild(ref.current),
      })
      setNotizen((alt) => [...alt, n])
      if (allgemein) setAllgText('')
      else {
        setText(''); setAb(null); setBis(null)
        ref.current?.play().catch(() => {}) // weiterschauen
      }
    } catch (e) { setHinweis((e as Error).message) }
    setBusy(false)
  }

  async function loeschen(n: KundenNotiz) {
    setNotizen((alt) => alt.filter((x) => x.id !== n.id))
    await kunde.loeschen(token, n.id).catch((e: Error) => { setHinweis(e.message); laden() })
  }
  async function aendern(n: KundenNotiz, neu: string) {
    setNotizen((alt) => alt.map((x) => (x.id === n.id ? { ...x, text: neu } : x)))
    await kunde.aendern(token, n.id, neu).catch((e: Error) => { setHinweis(e.message); laden() })
  }

  async function abschicken() {
    if (!offeneNotizen.length) return
    setBusy(true)
    try { await kunde.abschicken(token); setFertig('korrektur'); ref.current?.pause() } catch (e) { setHinweis((e as Error).message) }
    setBusy(false)
  }
  async function freigeben() {
    if (offeneNotizen.length && !confirm(`Du hast ${offeneNotizen.length} Anmerkung${offeneNotizen.length > 1 ? 'en' : ''} geschrieben. Wenn du freigibst, werden sie nicht umgesetzt. Trotzdem freigeben?`)) return
    setBusy(true)
    try { await kunde.freigeben(token); setFertig('freigegeben'); ref.current?.pause() } catch (e) { setHinweis((e as Error).message) }
    setBusy(false)
  }

  const offeneNotizen = useMemo(() => notizen.filter((n) => !n.eingereicht), [notizen])
  const momente = offeneNotizen.filter((n) => !n.allgemein).sort((a, b) => a.sekunde - b.sekunde)
  const allgemeine = offeneNotizen.filter((n) => n.allgemein)
  const status = fertig ?? (daten?.status === 'beim_kunden' ? null : daten?.status === 'freigegeben' ? 'freigegeben' : daten?.status === 'korrektur' ? 'korrektur' : null)

  // ---------- Ansichten
  if (laedt) return <div className="kf-voll"><Loader2 className="dreht" size={28} /></div>
  if (!daten) return (
    <div className="kf-voll">
      <div className="kf-karte kf-mitte">
        <h2>Link nicht gefunden</h2>
        <p>{fehler || 'Dieser Link ist ungültig oder nicht mehr aktiv.'}</p>
        <p className="kf-leise">Melde dich einfach kurz bei Sow & Loynab Media.</p>
      </div>
    </div>
  )

  const marke = <div className="kf-marke">Sow & Loynab Media</div>

  if (status) return (
    <div className="kf">
      {marke}
      <div className="kf-karte kf-mitte kf-danke">
        <div className={`kf-haken ${status === 'freigegeben' ? 'gruen' : ''}`}>{status === 'freigegeben' ? <BadgeCheck size={34} /> : <Send size={30} />}</div>
        {status === 'freigegeben' ? (
          <>
            <h2>Freigegeben – danke!</h2>
            <p>„{daten.titel}“ ist abgenommen. Wir machen jetzt die finale Version fertig.</p>
          </>
        ) : (
          <>
            <h2>Danke, ist angekommen!</h2>
            <p>Wir setzen deine Korrekturen zu „{daten.titel}“ um. Sobald die neue Version fertig ist, bekommst du wieder einen Link – es ist derselbe wie dieser.</p>
          </>
        )}
      </div>
    </div>
  )

  const stelle = ab ?? t

  return (
    <div className="kf">
      {marke}
      <header className="kf-kopf">
        <h1>{daten.titel || 'Dein Video'}</h1>
        <p>{daten.kunde}{daten.runde > 1 ? ` · neue Version (Runde ${daten.runde})` : ''}</p>
      </header>

      <section className={`kf-anleitung ${anleitung ? 'offen' : ''}`}>
        <button className="kf-anleitung-kopf" onClick={() => (anleitung ? anleitungZu() : setAnleitung(true))}>
          <span>So funktioniert's</span><ChevronDown size={18} />
        </button>
        {anleitung && (
          <ol>
            <li><b>Video abspielen</b> und in Ruhe anschauen.</li>
            <li><b>Fällt dir etwas auf?</b> Video anhalten und unten reinschreiben, was anders soll. Wir sehen dann genau die Stelle.</li>
            <li>Geht es um eine <b>längere Szene</b>? „Bereich markieren“ tippen, bis zum Ende der Szene laufen lassen, anhalten, reinschreiben.</li>
            <li><b>Etwas fürs ganze Video</b> (z. B. Musik leiser)? Unten bei „Allgemein“ eintragen.</li>
            <li>Zum Schluss <b>„Korrekturen abschicken“</b>. Passt alles, tipp auf <b>„Video freigeben“</b>.</li>
          </ol>
        )}
      </section>

      <div className="kf-buehne">
        <div className="kf-player" onClick={umschalten}>
          {daten.link ? (
            <video
              ref={ref}
              src={daten.link}
              crossOrigin="anonymous"
              playsInline
              preload="auto"
              onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setDauer(e.currentTarget.duration)}
              onPlay={() => setSpielt(true)}
              onPause={angehalten}
              onEnded={() => { setEnde(true); setSpielt(false) }}
              onError={() => setHinweis('Video lädt nicht – Seite bitte neu laden.')}
            />
          ) : <div className="kf-kein">Video wird vorbereitet – bitte später nochmal öffnen.</div>}
          {!spielt && daten.link && (
            <span className="kf-gross-play">{ende ? <RotateCcw size={30} /> : <Play size={34} fill="currentColor" />}</span>
          )}
          {bereichLaeuft && <span className="kf-bereich-chip">Bereich läuft ab {zeit(ab ?? 0)} – anhalten, wo die Szene endet</span>}
        </div>

        <div className="kf-zeitleiste">
          <button className="kf-play-klein" onClick={umschalten} aria-label={spielt ? 'Pause' : 'Abspielen'}>
            {spielt ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
          <span className="kf-zeit">{zeit(t)}</span>
          <div className="kf-leiste">
            <input type="range" min={0} max={dauer || 0} step={0.05} value={t}
              onChange={(e) => { ref.current?.pause(); springe(Number(e.target.value)) }} aria-label="Zeitleiste" />
            {dauer > 0 && momente.map((n) => (
              <span key={n.id} className="kf-marke-punkt" style={{ left: `${(n.sekunde / dauer) * 100}%`, width: n.bis_sekunde ? `${((n.bis_sekunde - n.sekunde) / dauer) * 100}%` : undefined }} />
            ))}
          </div>
          <span className="kf-zeit leise">{zeit(dauer)}</span>
        </div>
      </div>

      {/* Moment-Korrektur: erscheint gross, sobald angehalten wurde */}
      <section className={`kf-karte kf-eingabe ${!spielt && ab != null ? 'aktiv' : ''}`}>
        {spielt && !bereichLaeuft ? (
          <p className="kf-tipp"><Pause size={15} /> Anhalten, wenn dir etwas auffällt</p>
        ) : (
          <>
            <div className="kf-eingabe-kopf">
              <span>Was soll bei <b>{zeit(stelle)}</b>{bis != null && <> bis <b>{zeit(bis)}</b></>} anders sein?</span>
              {ab != null && <button className="kf-link" onClick={abbrechen}><X size={14} />Abbrechen</button>}
            </div>
            <textarea
              ref={feld}
              className="input"
              rows={2}
              placeholder="z. B. Diese Szene kann raus / Name falsch geschrieben"
              value={text}
              onFocus={() => { ref.current?.pause(); if (ab == null) setAb(ref.current?.currentTime ?? t) }}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); speichern(false) } }}
            />
            <div className="kf-eingabe-fuss">
              <button className={`kf-mini ${bis != null ? 'an' : ''}`} onClick={bereichStarten} disabled={bereichLaeuft}>
                {bis != null ? <><Check size={14} />Bereich {zeit(ab ?? 0)}–{zeit(bis)}</> : 'Bereich markieren'}
              </button>
              <button className="btn btn-primary" onClick={() => speichern(false)} disabled={!text.trim() || busy}>Hinzufügen</button>
            </div>
          </>
        )}
      </section>

      {hinweis && <p className="kf-hinweis">{hinweis}</p>}

      <section className="kf-karte">
        <h3>Deine Anmerkungen{momente.length ? ` (${momente.length})` : ''}</h3>
        {momente.length === 0 && <p className="kf-leise">Noch keine. Anhalten und reinschreiben, was anders soll.</p>}
        {momente.map((n) => <Zeile key={n.id} n={n} onSpringe={() => { ref.current?.pause(); springe(n.sekunde) }} onLoeschen={() => loeschen(n)} onAendern={(x) => aendern(n, x)} />)}
      </section>

      <section className="kf-karte">
        <h3>Allgemein <small>fürs ganze Video, z. B. Musik, Länge, Text</small></h3>
        {allgemeine.map((n) => <Zeile key={n.id} n={n} onLoeschen={() => loeschen(n)} onAendern={(x) => aendern(n, x)} />)}
        <textarea className="input" rows={2} placeholder="z. B. Musik etwas leiser" value={allgText}
          onChange={(e) => setAllgText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); speichern(true) } }} />
        <div className="kf-eingabe-fuss">
          <span />
          <button className="btn" onClick={() => speichern(true)} disabled={!allgText.trim() || busy}>Hinzufügen</button>
        </div>
      </section>

      <div className="kf-leiste-unten">
        {offeneNotizen.length > 0 ? (
          <>
            <button className="btn btn-primary kf-gross" onClick={abschicken} disabled={busy}>
              {busy ? <Loader2 size={18} className="dreht" /> : <Send size={18} />}
              {offeneNotizen.length} Korrektur{offeneNotizen.length > 1 ? 'en' : ''} abschicken
            </button>
            <button className="kf-link kf-frei-klein" onClick={freigeben} disabled={busy}>Doch alles gut – freigeben</button>
          </>
        ) : (
          <button className="btn kf-gross kf-frei" onClick={freigeben} disabled={busy}>
            {busy ? <Loader2 size={18} className="dreht" /> : <BadgeCheck size={18} />}Passt – Video freigeben
          </button>
        )}
      </div>
    </div>
  )
}

function Zeile({ n, onSpringe, onLoeschen, onAendern }: { n: KundenNotiz; onSpringe?: () => void; onLoeschen: () => void; onAendern: (text: string) => void }) {
  const [bearbeiten, setBearbeiten] = useState(false)
  const [text, setText] = useState(n.text)
  const fertig = () => { setBearbeiten(false); if (text.trim() && text.trim() !== n.text) onAendern(text.trim()) }
  return (
    <div className="kf-zeile">
      {!n.allgemein && (
        <button className="kf-zeile-bild" onClick={onSpringe}>
          {n.standbild ? <img src={n.standbild} alt="" /> : null}
          <span>{zeit(n.sekunde)}{n.bis_sekunde != null && `–${zeit(n.bis_sekunde)}`}</span>
        </button>
      )}
      <div className="kf-zeile-text">
        {bearbeiten ? (
          <textarea className="input" rows={2} autoFocus value={text} onChange={(e) => setText(e.target.value)} onBlur={fertig}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); fertig() } }} />
        ) : <span onClick={() => setBearbeiten(true)}>{n.text}</span>}
      </div>
      {!bearbeiten && <button className="kf-weg" onClick={() => setBearbeiten(true)} aria-label="Ändern"><Pencil size={14} /></button>}
      <button className="kf-weg" onClick={onLoeschen} aria-label="Löschen"><Trash2 size={14} /></button>
    </div>
  )
}
