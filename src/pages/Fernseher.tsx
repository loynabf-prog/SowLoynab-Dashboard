// Fernseher -- die Heute-Seite fuer die Wand (Fassie, 24.11.2026).
// Laeuft 24/7 im Querformat, ohne Menue und ohne Knoepfe: Uhr, Tagesplan,
// was heute zu posten ist, offene Aufgaben und was heute schon erledigt ist.
// Aktualisiert sich selbst (Realtime + alle 2 Minuten), haelt den Bildschirm
// wach und laedt alle 6 Stunden neu, damit neue Versionen ankommen.
// Ab 20 Uhr ohne aktiven Termin zeigt der Tagesplan morgen (wie Heute).
//
// 06.12.2026 (Leitstand): vier Szenen im Wechsel -- Heute, Produktion, Woche,
// Vertrieb & Geld. Pfeiltasten blaettern, Leertaste haelt an, /tv?szene=woche
// bleibt auf einer Szene stehen. Daten: lib/leitstand.ts + lib/pipeline.ts.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Send, CheckCircle2, Clapperboard, FileText, WifiOff } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import Tagesplan from '../components/Tagesplan'
import LogoFrame from '../components/LogoFrame'
import LexwareStand from '../components/LexwareStand'
import { AGENTUR, liegtAn, type Spur } from '../lib/kalender'
import type { CalEventRow } from '../lib/types'
import { supabase } from '../lib/supabase'
import { useTeam } from '../context/TeamContext'
import { heute as heuteIso, datumPlus } from '../lib/datum'
import { tagesplanTag, jetztMinuten } from '../lib/tagesplanTag'
import '../styles/kalender.css'
import '../styles/start.css'
import { ladeLeitstand, type Leitstand } from '../lib/leitstand'
import { OFFENE_PHASEN, phaseInfo } from '../lib/pipeline'
import { monatName } from '../lib/spiel'
import { WT, ausIso } from '../lib/kalender'
import { DrehKarte, KundenBalken, Legende, tagKurz } from './Produktion'
import '../styles/produktion.css'
import '../styles/fernseher.css'

const SZENEN = [
  { key: 'heute', name: 'Heute', sekunden: 45 },
  { key: 'produktion', name: 'Produktion', sekunden: 40 },
  { key: 'woche', name: 'Woche', sekunden: 35 },
  { key: 'zahlen', name: 'Vertrieb & Geld', sekunden: 30 },
] as const
type SzeneKey = typeof SZENEN[number]['key']
const euro = (v: number) => `${Math.round(v).toLocaleString('de-DE')} €`

export interface TvDemo { leitstand: Leitstand; termine: CalEventRow[]; posts: Post[]; aufgaben: Aufgabe[]; erledigt: Erledigt[] }

export interface Post { id: string; title: string | null; scheduled_date: string; scheduled_time: string | null; kunde: string; logo: string | null }
export interface Aufgabe { id: string; title: string; due_date: string; due_time: string | null; kunde: string | null }
export interface Erledigt { key: string; text: string; unter: string | null; wann: string }

const kurz = (t: string | null | undefined): string | null => (t ? t.slice(0, 5) : null)
type MitKunde = { clients?: { name?: string; logo_url?: string | null } | null }

export default function Fernseher({ demo }: { demo?: TvDemo } = {}) {
  const { members } = useTeam()
  const [params] = useSearchParams()
  const fest = SZENEN.findIndex((x) => x.key === params.get('szene'))
  const [nr, setNr] = useState(fest >= 0 ? fest : 0)
  const [pause, setPause] = useState(false)
  // Handy (Hochformat, Touch): kein Kino -- Szenen per Tipp, Seite scrollt, nichts wechselt von selbst
  const [mobil, setMobil] = useState(() => window.matchMedia('(max-width: 760px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)')
    const f = () => setMobil(mq.matches)
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [])
  // Eine Stunde im Tagesplan = 7,4 % der Bildhoehe -> rund 10 Stunden sichtbar, vom Sofa lesbar
  const [stundeHoehe, setStundeHoehe] = useState(() => Math.round(window.innerHeight * 0.074))
  useEffect(() => {
    const f = () => setStundeHoehe(Math.round(window.innerHeight * 0.074))
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  const [ls, setLs] = useState<Leitstand | null>(demo?.leitstand ?? null)
  const [offline, setOffline] = useState(false)
  const personen = useMemo(() => members.map((m) => m.id), [members])
  const spuren: Spur[] = useMemo(() => [...members.map((m) => ({ key: m.id, name: (m.name ?? '').split(' ')[0], farbe: '#1d1d1f' })), { key: AGENTUR, name: 'Agentur', farbe: '#1d1d1f' }], [members])
  const [tag, setTag] = useState(heuteIso())
  const [jetzt, setJetzt] = useState(new Date())
  const [termine, setTermine] = useState<CalEventRow[]>(demo?.termine ?? [])
  const [posts, setPosts] = useState<Post[]>(demo?.posts ?? [])
  const [aufgaben, setAufgaben] = useState<Aufgabe[]>(demo?.aufgaben ?? [])
  const [erledigt, setErledigt] = useState<Erledigt[]>(demo?.erledigt ?? [])

  // Uhr jede Sekunde, Tageswechsel um Mitternacht
  useEffect(() => {
    const t = window.setInterval(() => { setJetzt(new Date()); setTag(heuteIso()) }, 1000)
    return () => window.clearInterval(t)
  }, [])

  // spuren aendert sich, sobald das Team geladen ist -- per Ref lesen, damit Laden/Realtime nicht neu aufgebaut werden
  const spurenRef = useRef(spuren); spurenRef.current = spuren
  const laden = useCallback(async () => {
    if (demo) return
    ladeLeitstand(spurenRef.current).then((x) => { setLs(x); setOffline(false) }).catch(() => setOffline(true))
    const morgen = datumPlus(tag, 1)
    const tagStart = new Date(`${tag}T00:00:00`).toISOString()
    const [k, v, e, a, d, g] = await Promise.all([
      supabase.from('pilot_kunden').select('client_id, ziel, pausiert_seit'),
      supabase.from('videos')
        .select('id, title, scheduled_date, scheduled_time, client_id, clients(name, logo_url)')
        .is('deleted_at', null).neq('status', 'posted')
        .not('scheduled_date', 'is', null).lte('scheduled_date', tag)
        .order('scheduled_date').order('scheduled_time', { nullsFirst: false }),
      supabase.from('events')
        .select('id, title, kind, kategorie, client_id, clients(name, brand_color), starts_on, ends_on, starts_at, ends_at, member_ids, notes, deleted_at')
        .is('deleted_at', null).lte('starts_on', morgen).or(`ends_on.gte.${tag},and(ends_on.is.null,starts_on.gte.${tag})`)
        .order('starts_at', { nullsFirst: true }),
      supabase.from('tasks')
        .select('id, title, due_date, due_time, clients(name)')
        .eq('done', false).is('deleted_at', null)
        .not('due_date', 'is', null).lte('due_date', tag).order('due_date'),
      supabase.from('tasks')
        .select('id, title, done_at, clients(name)')
        .eq('done', true).is('deleted_at', null).gte('done_at', tagStart).order('done_at', { ascending: false }),
      supabase.from('videos')
        .select('id, title, posted_at, clients(name)')
        .is('deleted_at', null).eq('status', 'posted').gte('posted_at', tagStart).order('posted_at', { ascending: false }),
    ])
    // Ohne Netz liefert Supabase leere Antworten mit Fehler -- dann den letzten Stand stehen lassen, kein falsches "Nichts offen"
    if ([k, v, e, a, d, g].some((r) => r.error)) { setOffline(true); return }
    const kpi = new Set(((k.data ?? []) as { client_id: string; ziel: number | null; pausiert_seit: string | null }[])
      .filter((x) => (x.ziel ?? 0) > 0 && !x.pausiert_seit).map((x) => x.client_id))
    setPosts(((v.data ?? []) as unknown as ({ id: string; title: string | null; scheduled_date: string; scheduled_time: string | null; client_id: string } & MitKunde)[])
      .filter((x) => kpi.has(x.client_id))
      .map((x) => ({ id: x.id, title: x.title, scheduled_date: x.scheduled_date, scheduled_time: x.scheduled_time, kunde: x.clients?.name ?? '', logo: x.clients?.logo_url ?? null })))
    setTermine((e.data ?? []) as unknown as CalEventRow[])
    setAufgaben(((a.data ?? []) as unknown as (Omit<Aufgabe, 'kunde'> & MitKunde)[])
      .map((x) => ({ id: x.id, title: x.title, due_date: x.due_date, due_time: x.due_time, kunde: x.clients?.name ?? null })))
    const uhr = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
    setErledigt([
      ...((d.data ?? []) as unknown as ({ id: string; title: string; done_at: string } & MitKunde)[])
        .map((x) => ({ key: 't' + x.id, text: x.title, unter: x.clients?.name ?? null, wann: x.done_at })),
      ...((g.data ?? []) as unknown as ({ id: string; title: string | null; posted_at: string } & MitKunde)[])
        .map((x) => ({ key: 'v' + x.id, text: `Gepostet: ${x.title || 'Video'}`, unter: x.clients?.name ?? null, wann: x.posted_at })),
    ].sort((a, b) => b.wann.localeCompare(a.wann)).map((x) => ({ ...x, wann: uhr(x.wann) })))
  }, [tag, demo])

  // Laden: sofort, bei jeder Aenderung (Realtime) und alle 2 Minuten
  useEffect(() => {
    laden()
    const t = window.setInterval(laden, 2 * 60 * 1000)
    // Viele Aenderungen auf einmal (30 Videos anlegen) = ein Neuladen, nicht dreissig
    let warte = 0
    const bald = () => { window.clearTimeout(warte); warte = window.setTimeout(laden, 600) }
    const ch = supabase.channel(`fernseher-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, bald)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, bald)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'videos' }, bald)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, bald)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_aenderungen' }, bald)
      .subscribe()
    return () => { window.clearInterval(t); window.clearTimeout(warte); supabase.removeChannel(ch) }
  }, [laden])

  // Bildschirm wach halten, alle 6 h neu laden (neue Version), Mauszeiger weg
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const wach = async () => {
      try { lock = await (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null } catch { /* nicht unterstuetzt */ }
    }
    wach()
    const sicht = () => { if (document.visibilityState === 'visible') wach() }
    document.addEventListener('visibilitychange', sicht)
    // Neu laden nur, wenn die Seite wirklich erreichbar ist -- sonst bliebe der Fernseher auf der Fehlerseite des Browsers haengen
    let neu = 0
    const neuLaden = async () => {
      try {
        const r = await fetch(`${import.meta.env.BASE_URL}?t=${Date.now()}`, { cache: 'no-store' })
        if (r.ok) { window.location.reload(); return }
      } catch { /* kein Netz */ }
      neu = window.setTimeout(neuLaden, 10 * 60 * 1000)
    }
    neu = window.setTimeout(neuLaden, 6 * 60 * 60 * 1000)
    document.body.classList.add('tv-modus')
    return () => {
      document.removeEventListener('visibilitychange', sicht)
      window.clearTimeout(neu)
      document.body.classList.remove('tv-modus')
      lock?.release().catch(() => {})
    }
  }, [])

  // Szenenwechsel: jede Szene bleibt ihre Zeit stehen; Pfeile blaettern, Leertaste haelt an
  const dauer = SZENEN[nr].sekunden
  const hatLs = !!ls
  useEffect(() => {
    if (pause || fest >= 0 || mobil) return
    // Solange der Leitstand noch nie geladen wurde, auf "Heute" bleiben statt drei leere Szenen zu zeigen
    const t = window.setTimeout(() => setNr((n) => (hatLs ? (n + 1) % SZENEN.length : 0)), dauer * 1000)
    return () => window.clearTimeout(t)
  }, [nr, pause, fest, dauer, hatLs, mobil])
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setNr((n) => (n + 1) % SZENEN.length)
      else if (e.key === 'ArrowLeft') setNr((n) => (n + SZENEN.length - 1) % SZENEN.length)
      else if (e.key === ' ') { e.preventDefault(); setPause((x) => !x) }
      else if (e.key === 'Escape') window.location.assign(import.meta.env.BASE_URL)
    }
    window.addEventListener('keydown', taste)
    return () => window.removeEventListener('keydown', taste)
  }, [])
  // Gegen Einbrennen: das ganze Bild wandert alle paar Minuten um wenige Pixel
  const schub = Math.floor(jetzt.getTime() / (4 * 60 * 1000)) % 4
  const szene: SzeneKey = SZENEN[nr].key
  const grenze = mobil ? 30 : 3

  const planTag = tagesplanTag(termine, tag, jetztMinuten(jetzt))
  const istMorgen = planTag !== tag

  return (
    <div className={`tv ${mobil ? 'tv-mobil' : ''}`} style={mobil ? undefined : { transform: `translate(${[0, 3, 3, 0][schub]}px, ${[0, 0, 3, 3][schub]}px)` }}>
      <header className="tv-kopf">
        <div className="tv-datum">
          {jetzt.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
        <nav className="tv-szenen" aria-label="Szenen">
          {SZENEN.map((x, i) => <button type="button" key={x.key} className={i === nr ? 'an' : ''} onClick={() => setNr(i)}>{x.name}</button>)}
        </nav>
        <div className="tv-uhr">{jetzt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</div>
      </header>

      {szene === 'produktion' && ls && <SzeneProduktion ls={ls} />}
      {szene === 'woche' && ls && <SzeneWoche ls={ls} heute={tag} />}
      {szene === 'zahlen' && ls && <SzeneZahlen ls={ls} heute={tag} />}
      {szene !== 'heute' && !ls && <main className="tv-warte">{offline ? 'Keine Verbindung – ich versuche es weiter …' : 'Lade …'}</main>}

      {szene === 'heute' && (
      <main className="tv-raster">
        <section className="tv-karte tv-plan">
          <h2>{istMorgen ? 'Morgen' : 'Tagesplan'}</h2>
          <Tagesplan
            kompakt stunde={stundeHoehe} tag={planTag} heute={tag} personen={personen} spuren={spuren} sichtbar={[...personen, AGENTUR]}
            termine={termine.filter((x) => liegtAn(x, planTag))}
            onTermin={() => {}} onNeu={() => {}}
          />
        </section>

        <div className="tv-spalte">
          <section className="tv-karte tv-posten">
            <h2><Send strokeWidth={2.2} /> Heute posten {posts.length > 0 && <span className="tv-zahl">{posts.length}</span>}</h2>
            {posts.length === 0 ? <p className="tv-leer"><Check strokeWidth={2.6} /> Nichts offen</p> : posts.slice(0, grenze).map((p) => {
              const verpasst = p.scheduled_date < tag
              return (
                <div className="tv-zeile" key={p.id}>
                  <LogoFrame name={p.kunde} logoUrl={p.logo} className="st-logo" />
                  <span><strong>{p.title || 'Video'}</strong><small>{verpasst ? <b className="rot">verpasst</b> : kurz(p.scheduled_time)}{(verpasst || kurz(p.scheduled_time)) ? ' · ' : ''}{p.kunde}</small></span>
                </div>
              )
            })}
            {posts.length > grenze && <p className="tv-mehr">+{posts.length - grenze} weitere</p>}
          </section>

          <section className="tv-karte">
            <h2><CheckCircle2 strokeWidth={2.2} /> Aufgaben {aufgaben.length > 0 && <span className="tv-zahl">{aufgaben.length}</span>}</h2>
            {aufgaben.length === 0 ? <p className="tv-leer"><Check strokeWidth={2.6} /> Keine</p> : aufgaben.slice(0, 2).map((a) => (
              <div className="tv-zeile" key={a.id}>
                <span><strong>{a.title}</strong><small>{a.due_date < tag ? <b className="rot">überfällig</b> : kurz(a.due_time) ?? 'heute'}{a.kunde ? ` · ${a.kunde}` : ''}</small></span>
              </div>
            ))}
            {aufgaben.length > 2 && <p className="tv-mehr">+{aufgaben.length - 2} weitere</p>}
          </section>

          <section className="tv-karte tv-erledigt">
            <h2><Check strokeWidth={2.6} /> Heute erledigt {erledigt.length > 0 && <span className="tv-zahl gruen">{erledigt.length}</span>}</h2>
            {erledigt.length === 0 ? <p className="tv-leer">Noch nichts</p> : erledigt.slice(0, 2).map((x) => (
              <div className="tv-zeile fertig" key={x.key}>
                <span><strong>{x.text}</strong><small>{x.wann}{x.unter ? ` · ${x.unter}` : ''}</small></span>
              </div>
            ))}
          </section>
        </div>
      </main>
      )}

      <footer className="tv-fuss">
        <LexwareStand style={{ margin: 0 }} />
        {offline && <span className="tv-offline"><WifiOff strokeWidth={2.2} /> keine Verbindung – zeigt den letzten Stand</span>}
        {ls && <span>Stand {new Date(ls.stand).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>}
        <div className="tv-lauf" key={`${nr}-${pause}`}><i style={{ animationDuration: `${dauer}s`, animationPlayState: pause || fest >= 0 ? 'paused' : 'running' }} /></div>
      </footer>
    </div>
  )
}

// ------------------------------------------------------------ Produktion
function SzeneProduktion({ ls }: { ls: Leitstand }) {
  const p = ls.pipeline
  const max = Math.max(1, ...OFFENE_PHASEN.map((ph) => p.spalten[ph].length))
  const drehs = p.drehtage.slice(0, 4)
  return (
    <main className="tv-szene tv-prod">
      <section className="tv-karte tv-stufen">
        <h2><Clapperboard strokeWidth={2.2} /> Wo stehen die Videos <span className="tv-zahl">{p.offen}</span></h2>
        <div className="tv-rail">
          {OFFENE_PHASEN.map((ph) => {
            const info = phaseInfo(ph); const n = p.spalten[ph].length
            const stau = p.engpass?.phase === ph && n >= 8
            return (
              <div className={`tv-stufe ${stau ? 'stau' : ''}`} key={ph} style={{ ['--f' as string]: info.farbe }}>
                <div className="tv-saeule"><i style={{ height: `${Math.max(4, (n / max) * 100)}%` }} /></div>
                <b>{n}</b>
                <strong>{info.name}</strong>
                <small>{stau ? 'hier staut es sich' : info.satz}</small>
              </div>
            )
          })}
          <div className="tv-stufe fertig" style={{ ['--f' as string]: '#34c759' }}>
            <div className="tv-saeule"><i style={{ height: `${Math.max(4, (p.spalten.gepostet.length / Math.max(max, p.spalten.gepostet.length)) * 100)}%` }} /></div>
            <b>{p.spalten.gepostet.length}</b><strong>Gepostet</strong><small>diesen Monat</small>
          </div>
        </div>
      </section>
      <div className="tv-prod-unten">
        <section className="tv-karte">
          <h2><Send strokeWidth={2.2} /> {monatName(p.monat)} je Kunde</h2>
          <div className="tv-kunden">{p.kunden.slice(0, 8).map((z) => <KundenBalken key={z.id} z={z} />)}</div>
          <Legende />
        </section>
        <section className="tv-karte">
          <h2><Clapperboard strokeWidth={2.2} /> Nächste Drehs &amp; Kundentermine</h2>
          {drehs.length === 0 ? <p className="tv-leer grau">Nichts eingetragen</p> : <div className="tv-drehs">{drehs.map((d) => <DrehKarte key={d.termin.id} d={d} />)}</div>}
        </section>
      </div>
    </main>
  )
}

// ------------------------------------------------------------ Woche
function SzeneWoche({ ls, heute }: { ls: Leitstand; heute: string }) {
  return (
    <main className="tv-szene tv-woche">
      {ls.woche.map((t) => {
        const d = ausIso(t.tag)
        const termine = t.termine.slice(0, 4)
        const posts = t.posts.slice(0, Math.max(0, 7 - termine.length))
        return (
          <section className={`tv-karte tv-tag ${t.tag === heute ? 'heute' : ''}`} key={t.tag}>
            <h2><span>{WT[(d.getDay() + 6) % 7]}</span><b>{d.getDate()}.</b></h2>
            {t.termine.length === 0 && t.posts.length === 0 && <p className="tv-frei">frei</p>}
            {termine.map((e) => (
              <div className={`tv-termin ${e.dreh ? 'dreh' : ''}`} key={e.id} style={{ ['--f' as string]: e.farbe }}>
                <small>{e.starts_at ? e.starts_at.slice(0, 5) : 'ganztags'}{e.dreh ? ' · Dreh' : ''}</small>
                <strong>{e.clients?.name ?? e.title}</strong>
              </div>
            ))}
            {posts.map((v) => (
              <div className={`tv-post ${v.status === 'planned' ? 'ok' : v.status === 'posted' ? 'raus' : ''}`} key={v.id}>
                <LogoFrame name={v.clients?.name ?? ''} logoUrl={v.clients?.logo_url ?? null} className="st-logo" />
                <span><strong>{v.title || 'Video'}</strong><small>{v.status === 'posted' ? 'gepostet' : v.status === 'planned' ? 'eingeplant' : 'noch nicht eingeplant'}</small></span>
              </div>
            ))}
            {t.termine.length + t.posts.length > termine.length + posts.length && <p className="tv-mehr">+{t.termine.length + t.posts.length - termine.length - posts.length} weitere</p>}
          </section>
        )
      })}
    </main>
  )
}

// ------------------------------------------------------------ Vertrieb & Geld
function SzeneZahlen({ ls, heute }: { ls: Leitstand; heute: string }) {
  const { umsatz: u, vertrieb: v } = ls
  const max = Math.max(1, ...v.stufen.map((x) => x.anzahl))
  return (
    <main className="tv-szene tv-zahlen">
      <section className="tv-karte tv-geld">
        <h2>Umsatz {monatName(u.monat)}</h2>
        <div className="tv-gross">{euro(u.gestellt)}</div>
        <div className="tv-geldbalken"><i style={{ width: `${u.gestellt > 0 ? Math.round((u.bezahlt / u.gestellt) * 100) : 0}%` }} /></div>
        <div className="tv-geldzeile"><span><b>{euro(u.bezahlt)}</b> bezahlt</span><span><b>{euro(u.offen)}</b> offen</span></div>
        <p className="tv-ziel">{u.naechster ? <>Nächstes Ziel <b>{euro(u.naechster)}</b> – noch {euro(Math.max(0, u.naechster - u.gestellt))}</> : 'Alle Ziele erreicht'}</p>
        <div className="tv-prokunde">
          {u.proKunde.slice(0, 7).map((k) => <div key={k.id} className={k.zahlstatus === 'bezahlt' ? 'bezahlt' : ''}><span>{k.name}</span><b>{euro(k.betrag)}</b></div>)}
        </div>
      </section>
      <section className="tv-karte tv-trichter">
        <h2>Pipeline <span className="tv-zahl">{v.offen}</span></h2>
        {v.stufen.map((x) => (
          <div className={`tv-trichter-zeile ${x.key}`} key={x.key}>
            <span>{x.name}</span>
            <div><i style={{ width: `${Math.max(2, (x.anzahl / max) * 100)}%` }} /></div>
            <b>{x.anzahl}</b>
          </div>
        ))}
        {v.potenzial > 0 && <p className="tv-ziel">Offenes Potenzial <b>{euro(v.potenzial)}</b> im Monat</p>}
      </section>
      <div className="tv-spalte">
        <section className="tv-karte">
          <h2>Erstgespräche {v.gespraeche.length > 0 && <span className="tv-zahl gruen">{v.gespraeche.length}</span>}</h2>
          {v.gespraeche.length === 0 ? <p className="tv-leer grau">Noch keins gebucht</p> : v.gespraeche.slice(0, 4).map((g) => (
            <div className="tv-zeile" key={g.id}><span><strong>{g.firma || g.name || 'Erstgespräch'}</strong><small>{new Date(g.beginnt_am).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}</small></span></div>
          ))}
        </section>
        <section className="tv-karte">
          <h2><FileText strokeWidth={2.2} /> Nachfassen {v.nachfassen.length > 0 && <span className="tv-zahl">{v.nachfassen.length}</span>}</h2>
          {v.nachfassen.length === 0 ? <p className="tv-leer"><Check strokeWidth={2.6} /> Nichts fällig</p> : v.nachfassen.slice(0, 5).map((l) => (
            <div className="tv-zeile" key={l.id}><span><strong>{l.name}</strong><small>{l.ueberfaellig ? <b className="rot">überfällig</b> : l.next_followup === heute ? 'heute' : tagKurz(l.next_followup!)}</small></span></div>
          ))}
        </section>
      </div>
    </main>
  )
}
