// Kunden-Portal /portal/:token (0102) – die eigene App des Kunden, ohne Login.
// Vier Bereiche: Freigeben, In Arbeit, Fertig, Hochladen. Ein Video laeuft im
// Vollbild; darunter stehen genau zwei Antworten: Ändern (einsprechen) oder Freigeben.
// Freigegeben ist endgueltig: das Video ist weg und steht nur noch mit Termin unter Fertig.
// Ohne Antwort geht es nach der Frist raus. Das sagen wir ihm nicht, er soll freigeben.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { CalendarCheck, Check, CirclePlay, Clapperboard, Instagram, Loader2, Mic, Pause, Play, RotateCcw, Send, Share, Square, Timer, Upload, X } from 'lucide-react'
import { portalZugang, type KundenVideo, type PortalAnsicht, type PortalZugang } from '../lib/portal'
import { aufnahmeMoeglich, istIOS, starteAufnahme, type Aufnahme } from '../lib/aufnahme'
import { setzeBeschaeftigt } from '../lib/beschaeftigt'
import { groesse } from '../lib/medien'
import { zeit } from '../lib/schnitt'
import { restText } from '../lib/portalStand'
import '../styles/kundenPortal.css'

type Reiter = 'ansehen' | 'arbeit' | 'fertig' | 'hochladen'
type Antwort = 'frei' | 'aendern'

const mal = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`
const tagText = (iso: string) => new Date(iso.length > 10 ? iso : `${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' })
const kommt = (v: KundenVideo) => `Kommt ${tagText(v.datum!)}${v.uhrzeit ? `, ${v.uhrzeit.slice(0, 5)} Uhr` : ''}`
const bis = (v: KundenVideo) => v.frist ? restText(v.frist) : null
const knapp = (v: KundenVideo) => !!v.frist && Date.parse(v.frist) - Date.now() < 24 * 3600_000
const alsApp = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export default function KundenPortal({ zugang }: { zugang?: PortalZugang } = {}) {
  const { token = '' } = useParams<{ token: string }>()
  const api = useMemo(() => zugang ?? portalZugang(token), [zugang, token])
  const [d, setD] = useState<PortalAnsicht | null>(null)
  const [fehler, setFehler] = useState('')
  const [reiter, setReiter] = useState<Reiter>('ansehen')
  const [bilder, setBilder] = useState<Record<string, string>>({})
  const [offen, setOffen] = useState<{ liste: KundenVideo[]; start: number } | null>(null)
  const geholt = useRef(new Set<string>())

  const laden = useCallback(async () => {
    try { setD(await api.laden()); setFehler('') } catch (e) { setFehler((e as Error).message) }
  }, [api])
  useEffect(() => { laden() }, [laden])
  useEffect(() => {
    const frisch = () => { if (document.visibilityState === 'visible') laden() }
    document.addEventListener('visibilitychange', frisch)
    const iv = setInterval(frisch, 90_000)
    return () => { document.removeEventListener('visibilitychange', frisch); clearInterval(iv) }
  }, [laden])
  useEffect(() => {
    document.title = d ? `${d.kunde} – Videos` : 'Meine Videos'
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', 'Meine Videos')
  }, [d])

  // Vorschaubilder in kleinen Paketen nachladen
  useEffect(() => {
    // Neue Fassung = neues Bild, deshalb gehoert die Version zum Merkzettel
    const fehlen = (d?.videos ?? []).filter((v) => v.bereich !== 'bearbeitung' && !geholt.current.has(`${v.id}-${v.version}`))
    if (!fehlen.length) return
    fehlen.forEach((v) => geholt.current.add(`${v.id}-${v.version}`))
    for (let i = 0; i < fehlen.length; i += 12) {
      api.bilder(fehlen.slice(i, i + 12).map((v) => v.id)).then((b) => setBilder((alt) => ({ ...alt, ...b }))).catch(() => { /* ohne Bild geht es auch */ })
    }
  }, [d, api])

  if (!d) return (
    <div className="kp kp-mitte">
      {fehler ? <><h1>Das hat nicht geklappt</h1><p>{fehler}</p><button className="kp-knopf" onClick={laden}>Nochmal laden</button></> : <Loader2 className="kp-dreht" size={28} aria-label="Lädt" />}
    </div>
  )

  const von = (...b: KundenVideo['bereich'][]) => d.videos.filter((v) => b.includes(v.bereich))
  // Was zuerst rausgeht, steht vorne
  const ansehen = von('ansehen').sort((a, b) => (a.datum ?? '9').localeCompare(b.datum ?? '9') || (a.uhrzeit ?? '').localeCompare(b.uhrzeit ?? '') || a.titel.localeCompare(b.titel, 'de', { numeric: true }))
  const arbeit = von('bearbeitung')
  const eingeplant = von('eingeplant').sort((a, b) => (a.datum ?? '9').localeCompare(b.datum ?? '9') || (a.uhrzeit ?? '').localeCompare(b.uhrzeit ?? ''))
  const freigegeben = von('freigegeben')
  const gepostet = von('gepostet').sort((a, b) => (b.datum ?? '').localeCompare(a.datum ?? ''))
  const zeige = (liste: KundenVideo[], v: KundenVideo) => setOffen({ liste, start: Math.max(0, liste.indexOf(v)) })

  const reiterListe: { key: Reiter; name: string; icon: typeof Check; zahl: number }[] = [
    { key: 'ansehen', name: 'Freigeben', icon: CirclePlay, zahl: ansehen.length },
    { key: 'arbeit', name: 'In Arbeit', icon: Clapperboard, zahl: arbeit.length },
    { key: 'fertig', name: 'Fertig', icon: CalendarCheck, zahl: 0 },
    ...(d.hochladen ? [{ key: 'hochladen' as const, name: 'Hochladen', icon: Upload, zahl: 0 }] : []),
  ]

  return (
    <div className="kp">
      <header className="kp-kopf">
        {d.logo ? <img src={d.logo} alt="" /> : <span className="kp-buchstabe" aria-hidden="true">{d.kunde.slice(0, 1)}</span>}
        <span><strong>{d.kunde}</strong><small>mit Sow & Loynab Media</small></span>
      </header>
      {fehler && <p className="kp-warnung" role="alert">{fehler}</p>}

      <main>
        {reiter === 'ansehen' && (
          <>
            <h1>{ansehen.length ? `${mal(ansehen.length, 'Video', 'Videos')} zum Freigeben` : 'Alles freigegeben'}</h1>
            {ansehen.length > 0 ? (
              <>
                <p className="kp-satz">Schau sie dir an und gib sie frei. Dann planen wir sie fest ein.</p>
                <button className="kp-knopf kp-gross" onClick={() => zeige(ansehen, ansehen[0])}><Play size={20} fill="currentColor" />{ansehen.length === 1 ? 'Jetzt ansehen' : 'Nacheinander ansehen'}</button>
                <div className="kp-raster">
                  {ansehen.map((v) => <Kachel key={v.id} v={v} bild={bilder[v.id]} onClick={() => zeige(ansehen, v)} />)}
                </div>
              </>
            ) : <p className="kp-satz">Sobald ein neues Video fertig ist, steht es hier.</p>}
            <HomeHinweis />
          </>
        )}

        {reiter === 'arbeit' && (
          <>
            <h1>{arbeit.length ? `Wir ändern gerade ${mal(arbeit.length, 'Video', 'Videos')}` : 'Gerade nichts in Arbeit'}</h1>
            <p className="kp-satz">{arbeit.length ? 'Wir kümmern uns drum. Du musst gerade nichts tun.' : 'Wünschst du dir bei einem Video eine Änderung, siehst du es hier.'}</p>
            <ul className="kp-liste">{arbeit.map((v) => <Zeile key={v.id} v={v} unter="Dein Wunsch ist bei uns" />)}</ul>
          </>
        )}

        {reiter === 'fertig' && (
          <>
            <h1>{eingeplant.length ? `${mal(eingeplant.length, 'Video ist', 'Videos sind')} eingeplant` : 'Noch nichts eingeplant'}</h1>
            {!eingeplant.length && <p className="kp-satz">Hier steht, welches Video an welchem Tag gepostet wird.</p>}
            <ul className="kp-liste">{eingeplant.map((v) => <Zeile key={v.id} v={v} bild={bilder[v.id]} unter={v.datum ? kommt(v) : 'Termin folgt'} betont />)}</ul>
            {freigegeben.length > 0 && <><h2>Freigegeben, Termin folgt</h2>
              <ul className="kp-liste">{freigegeben.map((v) => <Zeile key={v.id} v={v} bild={bilder[v.id]} unter="Freigegeben" />)}</ul></>}
            {gepostet.length > 0 && <><h2>Zuletzt gepostet</h2>
              <ul className="kp-liste">{gepostet.map((v) => <Zeile key={v.id} v={v} bild={bilder[v.id]} unter={v.datum ? tagText(v.datum) : 'Gepostet'} />)}</ul></>}
          </>
        )}

        {/* bleibt stehen, damit ein Upload beim Reiterwechsel weiterlaeuft */}
        {d.hochladen && <div hidden={reiter !== 'hochladen'}><Hochladen api={api} d={d} onNeu={laden} /></div>}
      </main>

      <nav className="kp-reiter" aria-label="Bereiche">
        {reiterListe.map(({ key, name, icon: I, zahl }) => (
          <button key={key} className={reiter === key ? 'an' : ''} aria-current={reiter === key ? 'page' : undefined} onClick={() => { setReiter(key); window.scrollTo(0, 0) }}>
            <span><I size={24} />{zahl > 0 && <em className={key === 'ansehen' ? '' : 'ruhig'}>{zahl}</em>}</span>{name}
          </button>
        ))}
      </nav>

      {offen && <Kino api={api} liste={offen.liste} start={offen.start} bilder={bilder} onZu={() => { setOffen(null); laden() }} />}
    </div>
  )
}

function Kachel({ v, bild, onClick }: { v: KundenVideo; bild?: string; onClick: () => void }) {
  return (
    <button className="kp-kachel" onClick={onClick}>
      <span className="kp-bild">{bild ? <img src={bild} alt="" /> : <Play size={26} />}{v.dauer != null && <time>{zeit(v.dauer)}</time>}</span>
      <strong>{v.titel}</strong>
      {v.datum && <small>{kommt(v)}</small>}
      {bis(v) && <small className={`frist ${knapp(v) ? 'knapp' : ''}`}><Timer size={14} />{bis(v)}</small>}
    </button>
  )
}

/** Freigegeben, eingeplant oder draussen: nur noch Info, absichtlich nicht anklickbar. */
function Zeile({ v, bild, unter, betont }: { v: KundenVideo; bild?: string; unter: string; betont?: boolean }) {
  return (
    <li><div>
      <span className="kp-bild">{bild ? <img src={bild} alt="" /> : <Clapperboard size={18} />}</span>
      <span className="kp-zeile-text"><strong>{v.titel}</strong><small className={betont ? 'betont' : ''}>{unter}</small></span>
      {v.bereich !== 'bearbeitung' && v.plattformen.length > 0 && <span className="kp-wo">{v.plattformen.map(({ name, link }) => {
        const symbol = name === 'tiktok' ? <TikTok /> : <Instagram size={20} aria-label="Instagram" />
        return link ? <a key={name} href={link} target="_blank" rel="noopener noreferrer">{symbol}</a> : <span key={name}>{symbol}</span>
      })}</span>}
    </div></li>
  )
}
const TikTok = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="TikTok">
    <path d="M9.5 11.2A5 5 0 1 0 14 16.2V3c.4 3 2.4 5 5.5 5.3" />
  </svg>
)

// ---------- Vollbild: Video + zwei Antworten

function Kino({ api, liste, start, bilder, onZu }: { api: PortalZugang; liste: KundenVideo[]; start: number; bilder: Record<string, string>; onZu: () => void }) {
  const [i, setI] = useState(start)
  const [antworten, setAntworten] = useState<Record<string, Antwort>>({})
  const [url, setUrl] = useState<string | null>(null)
  const [spielt, setSpielt] = useState(false)
  const [t, setT] = useState(0)
  const [dauer, setDauer] = useState(0)
  const [wunsch, setWunsch] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState('')
  const [versuch, setVersuch] = useState(0)
  const film = useRef<HTMLVideoElement>(null)
  const v = liste[i]
  const antwort = antworten[v.id]
  const antwortbar = v.aenderbar
  const fertig = liste.every((x) => antworten[x.id])

  useEffect(() => {
    let weg = false
    setUrl(null); setT(0); setDauer(v.dauer ?? 0); setFehler(''); setSpielt(false)
    api.video(v.id).then((u) => { if (!weg) setUrl(u) }).catch((e: Error) => { if (!weg) setFehler(e.message) })
    return () => { weg = true }
  }, [api, v, versuch])
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    setzeBeschaeftigt('portal-kino', true)
    return () => { document.body.style.overflow = ''; setzeBeschaeftigt('portal-kino', false) }
  }, [])
  useEffect(() => {
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape' && !wunsch) onZu() }
    window.addEventListener('keydown', taste)
    return () => window.removeEventListener('keydown', taste)
  }, [wunsch, onZu])

  const umschalten = () => { const f = film.current; if (!f) return; if (f.paused) f.play().catch(() => {}); else f.pause() }
  /** Naechstes noch unbeantwortetes Video, sonst zurueck zur Uebersicht. */
  function weiter(neu: Record<string, Antwort>) {
    const reihe = [...liste.slice(i + 1), ...liste.slice(0, i)]
    const ziel = reihe.find((x) => !neu[x.id])
    setTimeout(() => { if (ziel) setI(liste.indexOf(ziel)); else if (liste.length === 1) onZu() }, 900)
  }
  function gemerkt(a: Antwort) { const neu = { ...antworten, [v.id]: a }; setAntworten(neu); weiter(neu) }
  async function freigeben() {
    setBusy(true); setFehler(''); film.current?.pause()
    try { await api.freigeben(v); gemerkt('frei') } catch (e) { setFehler((e as Error).message) }
    setBusy(false)
  }

  const frei = Object.values(antworten).filter((a) => a === 'frei').length
  const anders = Object.values(antworten).length - frei
  if (fertig && liste.length > 1) return (
    <div className="kp-kino kp-mitte" role="dialog" aria-modal="true" aria-label="Geschafft">
      <span className="kp-haken"><Check size={40} /></span>
      <h1>Das waren alle</h1>
      <p>{[frei && `${frei} freigegeben`, anders && `${anders} mit Änderungswunsch`].filter(Boolean).join(', ')}. Wir kümmern uns um den Rest.</p>
      <button className="kp-knopf" onClick={onZu}>Zur Übersicht</button>
    </div>
  )

  return (
    <div className="kp-kino" role="dialog" aria-modal="true" aria-label={v.titel}>
      <div className="kp-kino-kopf">
        {liste.length > 1 && <div className="kp-striche">{liste.map((x, n) => (
          <button key={x.id} className={`${antworten[x.id] ?? ''} ${n === i ? 'jetzt' : ''}`} onClick={() => setI(n)} aria-label={`Video ${n + 1}: ${x.titel}`} />
        ))}</div>}
        <div><span><strong>{v.titel}</strong>{v.datum && v.bereich !== 'gepostet' && <small>{[bis(v), kommt(v)].filter(Boolean).join('. ')}</small>}</span><button onClick={onZu} aria-label="Schließen"><X size={24} /></button></div>
      </div>

      <div className="kp-film" onClick={umschalten}>
        {url ? <video key={url} ref={film} src={url} poster={bilder[v.id]} playsInline autoPlay preload="auto"
          onPlay={() => setSpielt(true)} onPause={() => setSpielt(false)} onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDauer(e.currentTarget.duration)} onError={() => setFehler('Das Video lädt nicht.')} />
          : !fehler && <Loader2 className="kp-dreht" size={30} aria-label="Lädt" />}
        {url && !spielt && !antwort && !fehler && <span className="kp-play">{dauer > 0 && t >= dauer - 0.2 ? <RotateCcw size={30} /> : <Play size={32} fill="currentColor" />}</span>}
        {antwort && <span className={`kp-stempel ${antwort}`}>{antwort === 'frei' ? <><Check size={24} />Freigegeben</> : <><Send size={20} />Wunsch ist bei uns</>}</span>}
      </div>

      <div className="kp-kino-fuss">
        <div className="kp-spur">
          <button onClick={umschalten} aria-label={spielt ? 'Pause' : 'Abspielen'}>{spielt ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
          <input type="range" min={0} max={dauer || 1} step={0.05} value={Math.min(t, dauer || 1)} aria-label="Stelle im Video"
            onChange={(e) => { const s = Number(e.target.value); if (film.current) film.current.currentTime = s; setT(s) }} />
          <time>{zeit(Math.max(0, dauer - t))}</time>
        </div>
        {fehler && <p className="kp-warnung" role="alert">{fehler} <button onClick={() => setVersuch((x) => x + 1)}>Neu laden</button></p>}
        {antwortbar && !antwort && v.caption && <PostText key={v.id} text={v.caption} />}
        {antwortbar && !antwort && (
          <div className="kp-antworten">
            <button className="aendern" disabled={busy} onClick={() => { film.current?.pause(); setWunsch(true) }}><Mic size={20} />Ändern</button>
            <button className="frei" disabled={busy} onClick={freigeben}>{busy ? <Loader2 className="kp-dreht" size={20} /> : <Check size={20} />}Freigeben</button>
            <p>{v.caption ? 'Du gibst Video und Text zusammen frei.' : 'Nach dem Freigeben planen wir das Video fest ein.'}</p>
          </div>
        )}
      </div>

      {wunsch && <Wunsch onZu={() => setWunsch(false)} onSenden={async (text, ton) => { await api.aendern(v, text, ton); setWunsch(false); gemerkt('aendern') }} />}
    </div>
  )
}

/** Der Text, der unter dem Post steht. Zugeklappt zwei Zeilen, damit das Video gross bleibt. */
function PostText({ text }: { text: string }) {
  const [auf, setAuf] = useState(false)
  return (
    <button className={`kp-posttext ${auf ? 'auf' : ''}`} onClick={() => setAuf(!auf)} aria-expanded={auf}>
      <span><strong>Text unter dem Video</strong><em>{auf ? 'Weniger' : 'Ganz lesen'}</em></span>
      <span className="kp-posttext-inhalt">{text}</span>
    </button>
  )
}

/** Unten einsprechen (oder schreiben), anhoeren, abschicken. */
function Wunsch({ onZu, onSenden }: { onZu: () => void; onSenden: (text: string, ton: { blob: Blob; endung: string } | null) => Promise<void> }) {
  const [schreiben, setSchreiben] = useState(!aufnahmeMoeglich())
  const [text, setText] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [startet, setStartet] = useState(false)
  const [sek, setSek] = useState(0)
  const [ton, setTon] = useState<{ blob: Blob; endung: string; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState('')
  const rec = useRef<Aufnahme | null>(null)
  const weg = useRef(false)
  const tonUrl = useRef<string | null>(null)
  useEffect(() => { weg.current = false; return () => { weg.current = true; rec.current?.abbrechen(); if (tonUrl.current) URL.revokeObjectURL(tonUrl.current) } }, [])
  useEffect(() => {
    if (!laeuft) return
    const t0 = Date.now()
    const iv = setInterval(() => { const s = (Date.now() - t0) / 1000; setSek(s); if (s >= 300) stopp() }, 250)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laeuft])

  async function los() {
    if (startet) return
    setStartet(true); setFehler('')
    try {
      const a = await starteAufnahme()
      if (weg.current) { a.abbrechen(); return }
      rec.current = a
      setTon(null); setSek(0); setLaeuft(true)
    } catch {
      setFehler('Das Mikrofon ist nicht erlaubt. Erlaub es in den Einstellungen deines Handys oder schreib deinen Wunsch auf.')
      setSchreiben(true)
    }
    setStartet(false)
  }
  async function stopp() {
    const a = rec.current
    if (!a) return
    rec.current = null
    setLaeuft(false)
    const r = await a.stopp()
    if (weg.current) return
    if (r.blob.size < 500) { setFehler('Da kam kein Ton an. Bitte nochmal einsprechen.'); return }
    if (tonUrl.current) URL.revokeObjectURL(tonUrl.current)
    tonUrl.current = URL.createObjectURL(r.blob)
    setTon({ blob: r.blob, endung: r.endung, url: tonUrl.current })
  }
  async function senden() {
    setBusy(true); setFehler('')
    try { await onSenden(text.trim(), ton) } catch (e) { setFehler((e as Error).message); setBusy(false) }
  }
  const zu = () => { if ((ton || laeuft || text.trim()) && !confirm('Deinen Wunsch verwerfen?')) return; onZu() }

  return (
    <div className="kp-wunsch-grund" onClick={(e) => { if (e.target === e.currentTarget && !busy) zu() }}>
      <section className="kp-wunsch" role="dialog" aria-modal="true" aria-labelledby="kp-wunsch-titel">
        <header><h2 id="kp-wunsch-titel">Was soll anders werden?</h2><button onClick={zu} disabled={busy} aria-label="Schließen"><X size={22} /></button></header>
        {ton ? (
          <div className="kp-ton"><audio src={ton.url} controls /><button className="kp-text-knopf" onClick={los} disabled={busy || startet}><RotateCcw size={16} />Neu einsprechen</button></div>
        ) : !schreiben || laeuft ? (
          <div className="kp-mikro">
            <button className={laeuft ? 'an' : ''} onClick={laeuft ? stopp : los} disabled={startet} aria-label={laeuft ? 'Aufnahme beenden' : 'Einsprechen'}>{laeuft ? <Square size={30} fill="currentColor" /> : <Mic size={38} />}</button>
            <p aria-live="polite">{laeuft ? <><strong>{zeit(sek)}</strong> Tippe, wenn du fertig bist</> : 'Tippen und einfach sagen, was am Video oder am Text anders sein soll'}</p>
          </div>
        ) : null}
        {schreiben && !laeuft && <textarea rows={4} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="z. B. Die Musik ist zu laut" aria-label="Dein Wunsch" />}
        {fehler && <p className="kp-warnung" role="alert">{fehler}</p>}
        {(ton || text.trim()) && !laeuft && <button className="kp-knopf kp-gross" onClick={senden} disabled={busy}>{busy ? <Loader2 className="kp-dreht" size={20} /> : <Send size={20} />}Abschicken</button>}
        {!schreiben && !laeuft && <button className="kp-text-knopf" onClick={() => setSchreiben(true)}>{ton ? 'Noch etwas dazuschreiben' : 'Lieber schreiben'}</button>}
        {schreiben && !ton && !laeuft && aufnahmeMoeglich() && <button className="kp-text-knopf" onClick={() => { setSchreiben(false); setFehler('') }}>Lieber einsprechen</button>}
      </section>
    </div>
  )
}

// ---------- Hochladen

interface Posten { key: string; datei: File; anteil: number; stand: 'wartet' | 'laeuft' | 'da' | 'fehler'; grund?: string }

function Hochladen({ api, d, onNeu }: { api: PortalZugang; d: PortalAnsicht; onNeu: () => void }) {
  const [liste, setListe] = useState<Posten[]>([])
  const warteschlange = useRef<Posten[]>([])
  const arbeitet = useRef(false)
  const stopp = useRef(new AbortController())
  const aendere = (key: string, x: Partial<Posten>) => setListe((l) => l.map((p) => (p.key === key ? { ...p, ...x } : p)))
  const aktiv = liste.some((p) => p.stand === 'laeuft' || p.stand === 'wartet')

  useEffect(() => { stopp.current = new AbortController(); return () => { stopp.current.abort(); setzeBeschaeftigt('portal-upload', false) } }, [])
  // Nicht neu laden, nicht einschlafen, vor dem Schliessen warnen
  useEffect(() => {
    setzeBeschaeftigt('portal-upload', aktiv)
    if (!aktiv) return
    let schloss: { release: () => Promise<void> } | null = null
    let vorbei = false
    const wach = () => {
      const wl = (navigator as { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
      if (document.visibilityState === 'visible') wl?.request('screen').then((s) => { if (vorbei) s.release(); else schloss = s }).catch(() => {})
    }
    const warnen = (e: BeforeUnloadEvent) => { e.preventDefault() }
    wach()
    document.addEventListener('visibilitychange', wach)
    window.addEventListener('beforeunload', warnen)
    return () => { vorbei = true; schloss?.release().catch(() => {}); document.removeEventListener('visibilitychange', wach); window.removeEventListener('beforeunload', warnen) }
  }, [aktiv])

  async function abarbeiten() {
    if (arbeitet.current) return
    arbeitet.current = true
    const signal = stopp.current.signal
    let geschafft = 0
    for (let p = warteschlange.current.shift(); p && !signal.aborted; p = warteschlange.current.shift()) {
      const { key, datei } = p
      aendere(key, { stand: 'laeuft', anteil: 0, grund: undefined })
      try { await api.hochladen(datei, (anteil) => aendere(key, { anteil }), signal); aendere(key, { stand: 'da', anteil: 1 }); geschafft++ } catch (e) { aendere(key, { stand: 'fehler', grund: (e as Error).message }) }
    }
    arbeitet.current = false
    if (geschafft && !signal.aborted) { await api.uploadsMelden().catch(() => {}); onNeu() }
  }
  function dazu(dateien: FileList | null) {
    const neu: Posten[] = [...(dateien ?? [])].map((datei) => ({ key: crypto.randomUUID(), datei, anteil: 0, stand: 'wartet' }))
    if (!neu.length) return
    setListe((l) => [...l, ...neu]); warteschlange.current.push(...neu); abarbeiten()
  }
  const nochmal = (p: Posten) => { aendere(p.key, { stand: 'wartet' }); warteschlange.current.push(p); abarbeiten() }
  const da = liste.filter((p) => p.stand === 'da').length

  return (
    <>
      <h1>{aktiv ? `${da} von ${liste.length} hochgeladen` : 'Videos an uns schicken'}</h1>
      <p className="kp-satz">{aktiv ? 'Lass die App offen, bis alles da ist.' : 'Such die Videos auf deinem Handy aus. Sie landen direkt bei uns im Schnitt.'}</p>
      <label className="kp-knopf kp-gross"><Upload size={20} />{liste.length ? 'Weitere auswählen' : 'Videos auswählen'}
        <input type="file" multiple accept="video/*,image/*" onChange={(e) => { dazu(e.target.files); e.target.value = '' }} /></label>
      <ul className="kp-uploads">
        {liste.map((p) => (
          <li key={p.key}>
            <span><strong>{p.datei.name}</strong><small className={p.stand === 'fehler' ? 'rot' : ''}>{p.stand === 'da' ? 'Ist bei uns' : p.stand === 'fehler' ? p.grund : p.stand === 'wartet' ? 'Wartet' : `${Math.round(p.anteil * 100)} % von ${groesse(p.datei.size)}`}</small></span>
            {p.stand === 'da' ? <Check size={20} className="gruen" /> : p.stand === 'fehler' ? <button className="kp-text-knopf" onClick={() => nochmal(p)}>Nochmal</button> : null}
            {p.stand === 'laeuft' && <progress value={p.anteil} max={1} />}
          </li>
        ))}
      </ul>
      {d.uploads.length > 0 && <><h2>Schon bei uns</h2>
        <ul className="kp-uploads">{d.uploads.map((u) => <li key={u.id}><span><strong>{u.datei}</strong><small>{tagText(u.created_at)}, {groesse(Number(u.groesse))}</small></span></li>)}</ul></>}
    </>
  )
}

// ---------- "Als App auf den Home-Bildschirm"

interface InstallEreignis extends Event { prompt: () => Promise<void> }
function HomeHinweis() {
  const [zu, setZu] = useState(() => { try { return localStorage.getItem('kp-home') === 'zu' } catch { return false } })
  const [install, setInstall] = useState<InstallEreignis | null>(null)
  useEffect(() => {
    const f = (e: Event) => { e.preventDefault(); setInstall(e as InstallEreignis) }
    window.addEventListener('beforeinstallprompt', f)
    return () => window.removeEventListener('beforeinstallprompt', f)
  }, [])
  if (zu || alsApp() || (!istIOS() && !install)) return null
  const weg = () => { setZu(true); try { localStorage.setItem('kp-home', 'zu') } catch { /* egal */ } }
  return (
    <aside className="kp-home">
      <div><strong>Leg dir das als App aufs Handy</strong>
        {install ? <button className="kp-text-knopf" onClick={() => { install.prompt(); weg() }}>Jetzt hinzufügen</button>
          : <p>Tippe {/CriOS/.test(navigator.userAgent) ? 'neben der Adresse' : 'unten'} auf <Share size={16} aria-label="Teilen" /> und dann auf „Zum Home-Bildschirm“.</p>}</div>
      <button onClick={weg} aria-label="Hinweis schließen"><X size={18} /></button>
    </aside>
  )
}
