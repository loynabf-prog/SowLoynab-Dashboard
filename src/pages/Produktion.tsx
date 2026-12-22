// Produktion -- der eine Ort fuer Drehtage, Skripte und den Weg jedes Videos
// (Fassie, 06.12.2026). Oben die naechsten Drehtage, darunter jedes offene
// Video in seiner Stufe (lib/pipeline.ts), unten je Kunde der Monat.
// Eingetragen wird meist per Zuruf ueber Claude -- die Seite ist zum Sehen.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, Clapperboard, FileText, Play, Send, TriangleAlert } from 'lucide-react'
import LogoFrame from '../components/LogoFrame'
import Modal from '../components/Modal'
import DrehPlaner from '../components/DrehPlaner'
import { supabase } from '../lib/supabase'
import { WT, ausIso } from '../lib/kalender'
import {
  OFFENE_PHASEN, PHASEN, drehtagSetzen, hatSkript, ladePipeline, phaseInfo, skriptSpeichern,
  type Drehtag, type Karte, type KundenZeile, type Phase, type Pipeline,
} from '../lib/pipeline'
import '../styles/produktion.css'

export const tagKurz = (iso: string): string => { const d = ausIso(iso); return `${WT[(d.getDay() + 6) % 7]} ${d.getDate()}.${d.getMonth() + 1}.` }
export const inTagenText = (n: number): string => (n === 0 ? 'heute' : n === 1 ? 'morgen' : `in ${n} Tagen`)

export default function Produktion({ demo }: { demo?: Pipeline } = {}) {
  const [p, setP] = useState<Pipeline | null>(demo ?? null)
  const [fehler, setFehler] = useState<string | null>(null)
  const [kunde, setKunde] = useState<string>('')
  const [offen, setOffen] = useState<Karte | null>(null)
  // /produktion?drehtage=1 oeffnet die Vorschlaege direkt (Heute und Automatik)
  const [params, setParams] = useSearchParams()
  const [planer, setPlaner] = useState(false)
  const gewuenscht = params.get('drehtage') === '1'
  useEffect(() => { if (gewuenscht) setPlaner(true) }, [gewuenscht])
  const planerZu = () => { setPlaner(false); if (gewuenscht) setParams((x) => { x.delete('drehtage'); return x }, { replace: true }) }
  // Handy: statt sieben Spalten nebeneinander eine Stufe zur Zeit, per Daumen umschaltbar
  const [stufe, setStufe] = useState<Phase | null>(null)
  const brett = useRef<HTMLElement>(null)

  const laden = useCallback(() => { if (demo) return; ladePipeline().then((x) => { setP(x); setFehler(null) }).catch((e) => setFehler(e.message ?? String(e))) }, [demo])
  useEffect(() => {
    laden()
    let warte = 0
    const bald = () => { window.clearTimeout(warte); warte = window.setTimeout(laden, 500) }
    const ch = supabase.channel(`produktion-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'videos' }, bald)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, bald)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_aenderungen' }, bald)
      .subscribe()
    window.addEventListener('daten-geaendert', laden)
    return () => { window.clearTimeout(warte); supabase.removeChannel(ch); window.removeEventListener('daten-geaendert', laden) }
  }, [laden])

  // Handy: die gewaehlte Stufe in der Reihe sichtbar halten (nur seitlich schieben, Seite bleibt stehen)
  const reihe = useRef<HTMLDivElement>(null)
  const aktivKey = stufe ?? p?.engpass?.phase ?? ''
  useEffect(() => {
    const box = reihe.current, knopf = box?.querySelector<HTMLElement>('button.on')
    if (box && knopf) box.scrollTo({ left: knopf.offsetLeft - (box.clientWidth - knopf.offsetWidth) / 2, behavior: 'smooth' })
  }, [aktivKey, p === null])
  const kunden = useMemo(() => (p ? p.kunden.map((z) => ({ id: z.id, name: z.kunde.name })) : []), [p])
  if (fehler && !p) return <div className="pr"><div className="pr-leer">Konnte nicht laden: {fehler}</div></div>
  if (!p) return <div className="pr"><div className="pr-leer">Lade …</div></div>

  const zeig = (k: Karte) => !kunde || k.video.client_id === kunde
  const naechsterDreh = p.drehtage.find((d) => d.istDreh)
  // Start am Handy: dort, wo es sich staut -- sonst die erste Stufe, in der etwas liegt
  const aktiv: Phase = stufe ?? p.engpass?.phase ?? OFFENE_PHASEN.find((ph) => p.spalten[ph].some(zeig)) ?? 'idee'
  const zurStufe = (ph: Phase) => { setStufe(ph); brett.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  return (
    <div className="pr">
      <header className="pr-kopf">
        <div className="pr-kennzahl"><b>{p.offen}</b><span>Videos in Arbeit</span></div>
        <button type="button" className={`pr-kennzahl ${p.engpass && p.engpass.anzahl >= 8 ? 'warn' : ''}`} onClick={() => p.engpass && zurStufe(p.engpass.phase)}>
          <b>{p.engpass ? p.engpass.anzahl : 0}</b>
          <span>{p.engpass ? `stauen sich bei „${phaseInfo(p.engpass.phase).name}“` : 'kein Stau'}</span>
        </button>
        <div className="pr-kennzahl"><b>{p.dieseWoche}</b><span>gehen in 7 Tagen raus</span></div>
        <div className="pr-kennzahl"><b>{naechsterDreh ? tagKurz(naechsterDreh.termin.starts_on) : '–'}</b><span>{naechsterDreh ? `Dreh ${naechsterDreh.termin.clients?.name ?? naechsterDreh.termin.title}` : 'kein Drehtag eingetragen'}</span></div>
      </header>

      <section className="pr-block">
        <div className="pr-zeile-kopf">
          <h2><Clapperboard strokeWidth={2.2} /> Drehtage &amp; Kundentermine</h2>
          <button className={`dp-auf ${naechsterDreh ? 'leise' : ''}`} onClick={() => setPlaner(true)}>Drehtage setzen</button>
        </div>
        {p.drehtage.length === 0
          ? <p className="pr-hinweis">Noch nichts eingetragen.</p>
          : <div className="pr-drehs">{p.drehtage.slice(0, 12).map((d) => <DrehKarte key={d.termin.id} d={d} />)}</div>}
      </section>

      <section className="pr-block pr-brett" ref={brett}>
        <div className="pr-zeile-kopf">
          <h2><Play strokeWidth={2.2} /> Wo steht jedes Video</h2>
          <div className="pr-filter">
            <button className={!kunde ? 'on' : ''} onClick={() => setKunde('')}>Alle</button>
            {kunden.map((k) => <button key={k.id} className={kunde === k.id ? 'on' : ''} onClick={() => setKunde(kunde === k.id ? '' : k.id)}>{k.name}</button>)}
          </div>
        </div>
        <div className="pr-stufen" role="tablist" aria-label="Stufe" ref={reihe}>
          {OFFENE_PHASEN.map((ph) => {
            const info = phaseInfo(ph)
            return (
              <button key={ph} role="tab" aria-selected={aktiv === ph} className={aktiv === ph ? 'on' : ''} style={{ ['--f' as string]: info.farbe }} onClick={() => setStufe(ph)}>
                {info.name}<span>{p.spalten[ph].filter(zeig).length}</span>
              </button>
            )
          })}
        </div>
        <p className="pr-stufen-satz">{phaseInfo(aktiv).satz}</p>
        <div className="pr-board">
          {OFFENE_PHASEN.map((ph) => {
            const info = phaseInfo(ph)
            const karten = p.spalten[ph].filter(zeig)
            return (
              <div className={`pr-spalte ${aktiv === ph ? 'aktiv' : ''}`} key={ph} style={{ ['--f' as string]: info.farbe }}>
                <div className="pr-spalte-kopf" title={info.satz}><i /><strong>{info.name}</strong><span>{karten.length}</span></div>
                <div className="pr-karten">
                  {karten.length === 0 && <div className="pr-nichts"><span className="pr-nur-pc">–</span><span className="pr-nur-handy">Hier liegt gerade nichts.</span></div>}
                  {karten.map((k) => <VideoKarte key={k.video.id} k={k} onClick={() => setOffen(k)} />)}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="pr-block">
        <h2><Send strokeWidth={2.2} /> Dieser Monat je Kunde</h2>
        <div className="pr-kunden">{p.kunden.map((z) => <KundenBalken key={z.id} z={z} />)}</div>
        <Legende />
      </section>

      {planer && <DrehPlaner onClose={planerZu} onSaved={laden} />}
      {offen && <VideoDialog k={offen} drehtage={p.drehtage.filter((d) => d.termin.client_id === offen.video.client_id)} onClose={() => setOffen(null)} onSaved={() => { setOffen(null); laden() }} />}
    </div>
  )
}

export function DrehKarte({ d }: { d: Drehtag }) {
  const t = d.termin
  return (
    <div className={`pr-dreh ${d.istDreh ? 'dreh' : ''}`} style={{ ['--f' as string]: t.clients?.brand_color ?? '#3d7a80' }}>
      <div className="pr-dreh-tag"><strong>{tagKurz(t.starts_on)}</strong><span>{t.starts_at ? t.starts_at.slice(0, 5) : 'ganztags'} · {inTagenText(d.inTagen)}</span></div>
      <div className="pr-dreh-wer">
        {t.clients && <LogoFrame name={t.clients.name} logoUrl={t.clients.logo_url ?? null} className="pr-logo" />}
        <span><strong>{t.clients?.name ?? t.title}</strong><small>{d.istDreh ? 'Drehtag' : t.title}</small></span>
      </div>
      {d.istDreh && (
        <div className="pr-dreh-stand">
          <span><CalendarDays strokeWidth={2.2} /> {d.videos}{d.geplant ? ` von ${d.geplant}` : ''} Videos</span>
          <span className={d.videos > 0 && d.mitSkript < d.videos ? 'fehlt' : ''}><FileText strokeWidth={2.2} /> {d.mitSkript} mit Skript</span>
        </div>
      )}
    </div>
  )
}

function VideoKarte({ k, onClick }: { k: Karte; onClick: () => void }) {
  const v = k.video
  const spaet = k.tage != null && k.tage < 0
  const knapp = k.tage != null && k.tage >= 0 && k.tage <= 2 && k.phase !== 'geplant'
  return (
    <button className="pr-karte" onClick={onClick}>
      <LogoFrame name={k.kunde} logoUrl={v.clients?.logo_url ?? null} className="pr-logo" />
      <span className="pr-karte-text">
        <strong>{v.title || 'Video'}</strong>
        <small>
          {k.kunde}
          {v.scheduled_date && <b className={spaet ? 'rot' : knapp ? 'gelb' : ''}> · {spaet ? 'überfällig' : tagKurz(v.scheduled_date)}</b>}
        </small>
      </span>
      {hatSkript(v) && <FileText className="pr-skript" strokeWidth={2.2} aria-label="Skript vorhanden" />}
    </button>
  )
}

export function KundenBalken({ z }: { z: KundenZeile }) {
  const summe = Math.max(z.soll, PHASEN.reduce((s, p) => s + z.zaehlung[p.key], 0), 1)
  const fehlt = Math.max(0, z.soll - z.sicher)
  return (
    <div className="pr-kunde">
      <LogoFrame name={z.kunde.name} logoUrl={z.kunde.logo_url ?? null} className="pr-logo" />
      <div className="pr-kunde-mitte">
        <div className="pr-kunde-zeile"><strong>{z.kunde.name}</strong><span>{z.zaehlung.gepostet} von {z.soll || '–'} gepostet{fehlt > 0 && z.soll > 0 ? <em> · {fehlt} noch nicht fertig</em> : z.soll > 0 ? <em className="gut"> · Monat steht</em> : null}</span></div>
        <div className="pr-balken">
          {[...PHASEN].reverse().map((p) => z.zaehlung[p.key] > 0 && (
            <i key={p.key} title={`${p.name}: ${z.zaehlung[p.key]}`} style={{ width: `${(z.zaehlung[p.key] / summe) * 100}%`, background: p.farbe }} />
          ))}
        </div>
      </div>
    </div>
  )
}

export function Legende() {
  return <div className="pr-legende">{[...PHASEN].reverse().map((p) => <span key={p.key}><i style={{ background: p.farbe }} />{p.name}</span>)}</div>
}

function VideoDialog({ k, drehtage, onClose, onSaved }: { k: Karte; drehtage: Drehtag[]; onClose: () => void; onSaved: () => void }) {
  const v = k.video
  const info = phaseInfo(k.phase)
  const [text, setText] = useState(v.script ?? '')
  const [dreh, setDreh] = useState(v.shoot_event_id ?? '')
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const drehs = drehtage.filter((d) => d.istDreh)
  // Haengt das Video an einem Dreh, der schon vorbei ist, steht er nicht in der Liste -- trotzdem anzeigen, sonst wuerde er beim Speichern geloest
  const alterDreh = !!v.shoot_event_id && !drehs.some((d) => d.termin.id === v.shoot_event_id)
  const geaendert = text.trim() !== (v.script ?? '').trim() || dreh !== (v.shoot_event_id ?? '')

  async function speichern() {
    setBusy(true); setFehler(null)
    try {
      if (text.trim() !== (v.script ?? '').trim()) await skriptSpeichern(v.id, text)
      if (dreh !== (v.shoot_event_id ?? '')) await drehtagSetzen(v.id, dreh || null)
      onSaved()
    } catch (e) { setFehler((e as Error).message); setBusy(false) }
  }

  const weiter: Partial<Record<Phase, string>> = { schnitt: 'Im Schnitt ansehen', pruefen: 'Vorschau prüfen', bereit: 'Vorschau ansehen', geplant: 'Vorschau ansehen', gedreht: 'Zum Schnitt' }
  return (
    <Modal title={v.title || 'Video'} onClose={onClose}>
      <div className="stack pr-dialog">
        <div className="pr-dialog-kopf">
          <span className="pr-pille" style={{ background: info.farbe }}>{info.name}</span>
          <span>{k.kunde}{v.scheduled_date ? ` · geplant ${tagKurz(v.scheduled_date)}` : ''}</span>
        </div>
        <p className="muted" style={{ margin: 0 }}>{info.satz}</p>
        {fehler && <div className="error-box">{fehler}</div>}
        <div>
          <label htmlFor="pr-skript">Skript</label>
          <textarea id="pr-skript" className="input" rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder="Hook, Ablauf, Schluss – oder Claude sagen: „Schreib das Skript für …“" />
        </div>
        {(drehs.length > 0 || alterDreh) && (
          <div>
            <label htmlFor="pr-dreh">Drehtag</label>
            <select id="pr-dreh" className="input" value={dreh} onChange={(e) => setDreh(e.target.value)}>
              <option value="">Noch keinem Drehtag zugeordnet</option>
              {alterDreh && <option value={v.shoot_event_id!}>Bisheriger Drehtag (schon vorbei)</option>}
              {drehs.map((d) => <option key={d.termin.id} value={d.termin.id}>{tagKurz(d.termin.starts_on)} · {d.termin.title}</option>)}
            </select>
          </div>
        )}
        {v.notes && <p className="pr-notiz">{v.notes}</p>}
        <div className="pr-dialog-fuss">
          <Link className="btn btn-sm" to={weiter[k.phase] ? `/schnitt/${v.id}` : `/client/${v.client_id}`}>{weiter[k.phase] ?? 'Zum Kunden'}</Link>
          <button className="btn btn-sm btn-primary" disabled={!geaendert || busy} onClick={speichern}>{busy ? 'Speichert …' : 'Speichern'}</button>
        </div>
      </div>
    </Modal>
  )
}

export function Stau({ p }: { p: Pipeline }) {
  if (!p.engpass || p.engpass.anzahl < 8) return null
  return <div className="pr-stau"><TriangleAlert strokeWidth={2.2} /> {p.engpass.anzahl} Videos warten bei „{phaseInfo(p.engpass.phase).name}“</div>
}
