// Schnitt-Raum: Liste (17.11.2026).
// ---------------------------------------------------------------------------
// Alle offenen Videos -- nach Kunde gruppiert, darin nach Deadline; oder als
// eine Liste nach Deadline. Tipp oeffnet den Korrektur-Player (/schnitt/:id).
// 07.12.2026: Live-Stand (Realtime + 30-s-Rueckfall): wird geschnitten / Vorschau vN
// da / Korrektur laeuft / freigegeben -- gemeldet vom Mac-Dienst (NOTIZEN.md + Vorschau).
// 08.12.2026: "Vorgaben an alle schicken" pro Kunde -- gemerkte Serien-Vorgaben mit einem
// Tipp an alle Videos mit Vorschau (wie "Korrektur abschicken", mit dem eigenen Login).
// 31.12.2026: Ansicht "Kürzlich geändert" und Kunden zum Zuklappen (merkt sich das Geraet).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronRight, Layers, MessageSquareText } from 'lucide-react'
import LogoFrame from '../components/LogoFrame'
import { supabase } from '../lib/supabase'
import { heute as heuteIso } from '../lib/datum'
import { deadlineLage, aktionVon, deadlineText, korrekturText, nachAktion, nachAenderung, sammelPlan, zuletztGeaendert, schnittLage, schnittLageText, titelOhneAktion, vorgabenText, wannText, type Vorgabe } from '../lib/schnitt'
import { supabaseDaten, VORGABE_FELDER, type SVideo } from '../lib/schnittDaten'
import '../styles/schnitt.css'

export interface V {
  id: string
  title: string | null
  client_id: string
  status: string
  produktion_stufe: string | null
  scheduled_date: string | null
  prep_shot: boolean | null
  dropbox_pfad: string | null
  schnitt_in_arbeit: boolean | null
  vorschau_version: number | null
  vorschau_pfad: string | null
  vorschau_datei: string | null
  vorschau_am: string | null
  updated_at: string | null
  clients: { name: string; logo_url: string | null; active: boolean | null; pausiert_seit: string | null; deleted_at: string | null } | null
}

type Ansicht = 'kunden' | 'deadline' | 'neu'

const FELDER = 'id, title, client_id, status, produktion_stufe, scheduled_date, prep_shot, dropbox_pfad, schnitt_in_arbeit, vorschau_version, vorschau_pfad, vorschau_datei, vorschau_am, updated_at, clients(name, logo_url, active, pausiert_seit, deleted_at)'
const GEPOSTET_TAGE = 60
const gemerkt = (key: string): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]) } catch { return new Set() } }
const umgeschaltet = (x: Set<string>, k: string) => { const n = new Set(x); if (n.has(k)) n.delete(k); else n.add(k); return n }

/** demo: Beispieldaten fuer /vorschau/schnittliste (nur beim Entwickeln) */
export default function SchnittListe({ demo }: { demo?: { videos: V[]; aktiv: Map<string, string> } }) {
  const navigate = useNavigate()
  const [videos, setVideos] = useState<V[]>([])
  // zuletzt gepostete Videos -- nur fuer den Fortschritt je Aktion
  const [gepostet, setGepostet] = useState<V[]>([])
  const [zu, setZu] = useState<Set<string>>(() => gemerkt('schnitt-aktionen-zu'))
  const [kundenZu, setKundenZu] = useState<Set<string>>(() => gemerkt('schnitt-kunden-zu'))
  // letzte Korrektur / letzter Auftrag je Video -- fuer "Kürzlich geändert"
  const [aktiv, setAktiv] = useState<Map<string, string>>(new Map())
  const [offen, setOffen] = useState<Map<string, number>>(new Map())
  const [ansicht, setAnsicht] = useState<Ansicht>(() => (localStorage.getItem('schnitt-ansicht') as Ansicht) || 'kunden')
  const [nurFreigabe, setNurFreigabe] = useState(false)
  const [laedt, setLaedt] = useState(true)
  const [vorgaben, setVorgaben] = useState<Vorgabe[]>([])
  const [erledigt, setErledigt] = useState<Map<string, Set<string>>>(new Map())
  const [auftraege, setAuftraege] = useState<Set<string>>(new Set())
  const [sammel, setSammel] = useState<{ client: string; text: string } | null>(null)
  const [auswahl, setAuswahl] = useState<{ client: string; an: Set<string> } | null>(null)
  const [sendet, setSendet] = useState<string | null>(null)
  const sendetRef = useRef(false)
  const tag = heuteIso()

  const laden = useCallback(async () => {
    if (demo) { setVideos(demo.videos); setAktiv(demo.aktiv); setLaedt(false); return }
    const [{ data: vs }, { data: ks }, { data: ps }, { data: lk }, { data: la }] = await Promise.all([
      supabase.from('videos')
        .select(FELDER)
        .is('deleted_at', null).neq('status', 'posted'),
      supabase.from('video_kommentare').select('video_id').eq('erledigt', false).is('aenderung_id', null),
      supabase.from('videos').select(FELDER).is('deleted_at', null).eq('status', 'posted')
        .gte('posted_at', new Date(Date.now() - GEPOSTET_TAGE * 86_400_000).toISOString()),
      supabase.from('video_kommentare').select('video_id, created_at').order('created_at', { ascending: false }).limit(500),
      supabase.from('video_aenderungen').select('video_id, updated_at').is('deleted_at', null).order('updated_at', { ascending: false }).limit(500),
    ])
    if (lk && la) {
      const am = new Map<string, string>()
      for (const [id, wann] of [...lk.map((k) => [k.video_id, k.created_at]), ...la.map((a) => [a.video_id, a.updated_at])] as [string | null, string | null][]) {
        if (id && wann && Date.parse(wann) > Date.parse(am.get(id) ?? '1970-01-01')) am.set(id, wann)
      }
      setAktiv(am)
    }
    // Abfrage fehlgeschlagen (ps = null): alten Stand behalten, sonst stimmt der Fortschritt still nicht
    if (ps) setGepostet((ps as unknown as V[]).filter((v) => aktionVon(v.title)))
    // Pausierte Kunden: nur ausblenden, solange am Video noch nichts geschnitten wird --
    // ein Video mit Schnitt-Stufe oder Vorschau gehoert in die Liste (sonst ist es unauffindbar).
    const imSchnitt = (v: V) => !!v.produktion_stufe || !!v.vorschau_pfad || !!v.schnitt_in_arbeit
    const lebend = ((vs ?? []) as unknown as V[]).filter((v) => v.clients && v.clients.active !== false && !v.clients.deleted_at && (!v.clients.pausiert_seit || imSchnitt(v)))
    // Serien-Vorgaben (Zusatz -- die Liste laeuft auch ohne)
    // nur fuer Videos, die gerade auf eine Abnahme warten (begrenzt die Abfrage)
    const ids = lebend.filter((v) => v.produktion_stufe === 'pruefung' || schnittLage(v) === 'vorschau').map((v) => v.id)
    const [{ data: gs }, { data: ev }, { data: au }] = await Promise.all([
      supabase.from('schnitt_vorgaben').select(VORGABE_FELDER).is('deleted_at', null).eq('automatisch', true),
      supabase.from('schnitt_vorgabe_videos').select('vorgabe_id, video_id').in('video_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']),
      supabase.from('video_aenderungen').select('video_id').in('video_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).is('deleted_at', null).in('chat_status', ['wartet', 'laeuft', 'gesendet']),
    ])
    setVorgaben(((gs ?? []) as unknown as Vorgabe[]))
    const em = new Map<string, Set<string>>()
    for (const e of (ev ?? []) as { vorgabe_id: string; video_id: string }[]) em.set(e.video_id, (em.get(e.video_id) ?? new Set()).add(e.vorgabe_id))
    setErledigt(em)
    setAuftraege(new Set(((au ?? []) as { video_id: string }[]).map((a) => a.video_id)))
    setVideos(lebend)
    const m = new Map<string, number>()
    for (const k of (ks ?? []) as { video_id: string }[]) m.set(k.video_id, (m.get(k.video_id) ?? 0) + 1)
    setOffen(m)
    setLaedt(false)
  }, [demo])

  // Live: Aenderungen an Videos/Korrekturen -> gebuendelt neu laden (max. 1x pro Sekunde)
  const timer = useRef<number | null>(null)
  useEffect(() => {
    laden()
    if (demo) return
    const bald = () => { if (timer.current) return; timer.current = window.setTimeout(() => { timer.current = null; laden() }, 800) }
    const ch = supabase.channel(`schnitt-liste-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'videos' }, bald)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_kommentare' }, bald)
      .subscribe()
    const iv = setInterval(() => { if (document.visibilityState === 'visible') laden() }, 30_000)
    const sichtbar = () => { if (document.visibilityState === 'visible') laden() }
    document.addEventListener('visibilitychange', sichtbar)
    return () => { supabase.removeChannel(ch); clearInterval(iv); document.removeEventListener('visibilitychange', sichtbar); if (timer.current) clearTimeout(timer.current) }
  }, [laden, demo])

  useEffect(() => { try { localStorage.setItem('schnitt-ansicht', ansicht) } catch { /* egal */ } }, [ansicht])

  const sortiert = useMemo(() => {
    const liste = nurFreigabe ? videos.filter((v) => schnittLage(v) === 'vorschau') : videos
    return [...liste].sort((a, b) => (a.scheduled_date ?? '9999').localeCompare(b.scheduled_date ?? '9999') || (a.title ?? '').localeCompare(b.title ?? ''))
  }, [videos, nurFreigabe])

  const gruppen = useMemo(() => {
    const m = new Map<string, V[]>()
    for (const v of sortiert) m.set(v.client_id, [...(m.get(v.client_id) ?? []), v])
    // Kunde mit der dringendsten Deadline zuerst
    return [...m.values()].sort((a, b) => (a[0].scheduled_date ?? '9999').localeCompare(b[0].scheduled_date ?? '9999'))
  }, [sortiert])

  const neueste = useMemo(() => nachAenderung(sortiert, aktiv), [sortiert, aktiv])

  useEffect(() => { try { localStorage.setItem('schnitt-aktionen-zu', JSON.stringify([...zu])) } catch { /* egal */ } }, [zu])

  useEffect(() => { try { localStorage.setItem('schnitt-kunden-zu', JSON.stringify([...kundenZu])) } catch { /* egal */ } }, [kundenZu])

  // Kunde mit mindestens einer Aktion -> Untergruppen; sonst null (Liste wie gehabt)
  const aktionen = (g: V[]) => {
    const kunde = g[0].client_id
    const alle = videos.filter((v) => v.client_id === kunde)
    if (!alle.some((v) => aktionVon(v.title))) return null
    return nachAktion([...alle, ...gepostet.filter((v) => v.client_id === kunde)])
  }

  const freigabeAnzahl = videos.filter((v) => schnittLage(v) === 'vorschau').length
  const zaehle = (g: V[]) => {
    const z = { in_arbeit: 0, vorschau: 0, korrektur: 0 }
    for (const v of g) { const l = schnittLage(v); if (l in z) z[l as keyof typeof z]++ }
    return z
  }

  const planFuer = (g: V[]) => sammelPlan(g, vorgaben, erledigt, auftraege, offen)

  // Vor dem Abschicken direkt aus der Datenbank: offene Auftraege + Vorgaben-Stand dieser Videos
  async function frischerPlan(g: V[]) {
    const ids = g.map((v) => v.id)
    const [{ data: au }, { data: ev }, { data: ks }] = await Promise.all([
      supabase.from('video_aenderungen').select('video_id').in('video_id', ids).is('deleted_at', null).in('chat_status', ['wartet', 'laeuft', 'gesendet']),
      supabase.from('schnitt_vorgabe_videos').select('vorgabe_id, video_id').in('video_id', ids),
      supabase.from('video_kommentare').select('video_id').in('video_id', ids).eq('erledigt', false).is('aenderung_id', null),
    ])
    const em = new Map<string, Set<string>>()
    for (const e of (ev ?? []) as { vorgabe_id: string; video_id: string }[]) em.set(e.video_id, (em.get(e.video_id) ?? new Set()).add(e.vorgabe_id))
    const km = new Map<string, number>()
    for (const k of (ks ?? []) as { video_id: string }[]) km.set(k.video_id, (km.get(k.video_id) ?? 0) + 1)
    return sammelPlan(g, vorgaben, em, new Set(((au ?? []) as { video_id: string }[]).map((a) => a.video_id)), km)
  }

  async function anAlleSchicken(g: V[]) {
    if (!auswahl || auswahl.client !== g[0].client_id || sendetRef.current) return
    sendetRef.current = true // sofort sperren: kein Doppeltipp
    setSendet(g[0].client_id)
    // frisch planen (Daten koennen sich seit dem Oeffnen geaendert haben), nur die angehakten
    const plan = await frischerPlan(g)
    const senden = plan.senden.filter((s) => auswahl.an.has(s.v.id))
    if (!senden.length) { sendetRef.current = false; setSendet(null); setAuswahl(null); return }
    const kunde = g[0].clients?.name ?? 'Kunde'
    const fehler: string[] = []
    let ok = 0
    for (const s of senden) {
      const datei = s.v.vorschau_version ? `v${s.v.vorschau_version}${s.v.vorschau_datei ? ` (${s.v.vorschau_datei})` : ''}` : null
      const zettel = korrekturText(s.v.title ?? 'Video', kunde, datei, []) + vorgabenText(s.vorgaben)
      try { await supabaseDaten.abschicken(s.v as unknown as SVideo, zettel, [], s.vorgaben.map((x) => x.id)); ok++ } catch (e) { fehler.push(`${s.v.title}: ${(e as Error).message}`) }
    }
    sendetRef.current = false
    setSendet(null)
    setAuswahl(null)
    setSammel({ client: g[0].client_id, text: `${ok} von ${senden.length} abgeschickt${fehler.length ? ` – Fehler: ${fehler.join('; ')}` : ' – der Schnitt-Dienst arbeitet sie nacheinander ab.'}` })
    laden()
  }

  const SammelPanel = ({ g }: { g: V[] }) => {
    const plan = planFuer(g)
    if (!auswahl || auswahl.client !== g[0].client_id) return null
    const umschalten = (id: string) => setAuswahl((x) => { if (!x) return x; const an = new Set(x.an); if (an.has(id)) an.delete(id); else an.add(id); return { ...x, an } })
    const n = plan.senden.filter((s) => auswahl.an.has(s.v.id)).length
    return (
      <div className="sl-sammel-panel">
        <p>Gemerkte Vorgaben als Korrektur abschicken – wie „Korrektur abschicken“ im Player. Der Schnitt-Dienst arbeitet sie nacheinander ab.</p>
        {plan.senden.map((s) => (
          <label key={s.v.id} className="sl-sammel-zeile">
            <input type="checkbox" checked={auswahl.an.has(s.v.id)} onChange={() => umschalten(s.v.id)} />
            <span>{s.v.title ?? 'Video'}<small>{s.vorgaben.map((x) => x.text.replace(/[\r\n]+/g, ' ').slice(0, 28)).join(' · ')}</small></span>
          </label>
        ))}
        {plan.uebersprungen.map((s) => <div key={s.v.id} className="sl-sammel-zeile aus"><span>{s.v.title ?? 'Video'}<small>nicht dabei – {s.grund}</small></span></div>)}
        <div className="sl-sammel-knoepfe">
          <button className="sl-sammel los" disabled={!n || sendet === g[0].client_id} onClick={() => anAlleSchicken(g)}>
            {sendet === g[0].client_id ? 'Wird abgeschickt …' : `An ${n} Video${n === 1 ? '' : 's'} abschicken`}
          </button>
          <button className="sl-sammel" disabled={sendet === g[0].client_id} onClick={() => setAuswahl(null)}>Abbrechen</button>
        </div>
      </div>
    )
  }

  const Zeile = ({ v, mitKunde, kurz }: { v: V; mitKunde: boolean; kurz?: boolean }) => {
    const l = schnittLage(v)
    const lage = deadlineLage(v.scheduled_date, tag)
    const n = offen.get(v.id) ?? 0
    return (
      <button className="sl-zeile" onClick={() => navigate(`/schnitt/${v.id}`)}>
        {mitKunde && <LogoFrame name={v.clients?.name ?? ''} logoUrl={v.clients?.logo_url ?? null} className="sl-logo" />}
        <span className="sl-text">
          <strong>{(kurz ? titelOhneAktion(v.title) : v.title) || 'Ohne Titel'}</strong>
          <small>
            <span className={`sl-stufe ${l}`}>{(l === 'in_arbeit' || l === 'korrektur') && <span className="sl-live" />}{v.status === 'posted' ? 'Gepostet' : l === 'offen' && v.prep_shot ? 'Gedreht · noch kein Schnitt' : schnittLageText(v)}</span>
            {mitKunde && <> · {v.clients?.name}</>}
            {ansicht === 'neu' && zuletztGeaendert(v, aktiv) > 0 && <> · {wannText(zuletztGeaendert(v, aktiv))}</>}
          </small>
        </span>
        {n > 0 && <span className="sl-anm" title={`${n} Korrekturen noch nicht abgeschickt`}><MessageSquareText size={14} />{n}</span>}
        {v.status !== 'posted' && <span className={`sl-frist ${lage}`}>{deadlineText(v.scheduled_date, tag)}</span>}
        <ChevronRight size={16} className="sl-pfeil" />
      </button>
    )
  }

  return (
    <div className="sl">
      <div className="sl-kopf">
        <div className="seg">
          <button className={`seg-btn ${ansicht === 'kunden' ? 'on' : ''}`} onClick={() => setAnsicht('kunden')}>Kunden</button>
          <button className={`seg-btn ${ansicht === 'deadline' ? 'on' : ''}`} onClick={() => setAnsicht('deadline')}>Deadline</button>
          <button className={`seg-btn ${ansicht === 'neu' ? 'on' : ''}`} onClick={() => setAnsicht('neu')}>Kürzlich geändert</button>
        </div>
        <button className={`sl-filter ${nurFreigabe ? 'an' : ''}`} onClick={() => setNurFreigabe((x) => !x)}>
          Vorschau da{freigabeAnzahl ? ` · ${freigabeAnzahl}` : ''}
        </button>
      </div>

      {!laedt && sortiert.length === 0 && <div className="sl-leer">{nurFreigabe ? 'Gerade keine neue Vorschau.' : 'Keine offenen Videos.'}</div>}

      {ansicht === 'kunden' ? (
        gruppen.map((g) => (
          <section key={g[0].client_id} className="sl-gruppe">
            <button className="sl-gruppe-kopf" aria-expanded={!kundenZu.has(g[0].client_id)} onClick={() => setKundenZu((x) => umgeschaltet(x, g[0].client_id))}>
              <LogoFrame name={g[0].clients?.name ?? ''} logoUrl={g[0].clients?.logo_url ?? null} className="sl-logo" />
              <h2>{g[0].clients?.name}</h2>
              <span>{g.length}</span>
              <ChevronDown size={18} className={`sl-kunde-klapp ${kundenZu.has(g[0].client_id) ? '' : 'auf'}`} />
            </button>
            {(() => { const z = zaehle(g); return (z.in_arbeit + z.vorschau + z.korrektur) > 0 && (
              <div className="sl-zaehler">
                {z.in_arbeit > 0 && <span><b>{z.in_arbeit}</b> im Schnitt</span>}
                {z.vorschau > 0 && <span>· <b>{z.vorschau}</b> Vorschau da</span>}
                {z.korrektur > 0 && <span>· <b>{z.korrektur}</b> in Korrektur</span>}
              </div>
            ) })()}
            {!kundenZu.has(g[0].client_id) && <>
            {(() => { const p = planFuer(g); const n = p.senden.length; return n > 0 && auswahl?.client !== g[0].client_id && (
              <button className="sl-sammel" onClick={() => { setSammel(null); setAuswahl({ client: g[0].client_id, an: new Set(p.senden.map((s) => s.v.id)) }) }}>
                <Layers size={15} />Gemerkte Vorgaben an {n} Video{n === 1 ? '' : 's'} schicken …
              </button>
            ) })()}
            <SammelPanel g={g} />
            {sammel?.client === g[0].client_id && <p className="sl-sammel-info">{sammel.text}</p>}
            {aktionen(g)?.map((a) => {
              const zeilen = nurFreigabe ? a.videos.filter((v) => schnittLage(v) === 'vorschau') : a.videos
              if (!zeilen.length) return null
              const schluessel = `${g[0].client_id}:${a.name ?? ''}`
              const offenGeklappt = nurFreigabe || !zu.has(schluessel)
              const stand = [a.vorschau && `${a.vorschau} Vorschau da`, a.laeuft && `${a.laeuft} im Schnitt`, a.offen && `${a.offen} noch ohne Schnitt`].filter(Boolean).join(' · ')
              return (
                <div key={schluessel} className="sl-aktion">
                  <button className="sl-aktion-kopf" aria-expanded={offenGeklappt} onClick={() => setZu((x) => umgeschaltet(x, schluessel))}>
                    <span className="sl-aktion-titel"><strong>{a.name ?? 'Weitere Videos'}</strong><b>{a.fertig} von {a.videos.length} fertig</b></span>
                    <span className="sl-balken"><i style={{ width: `${(a.fertig / a.videos.length) * 100}%` }} /></span>
                    {stand && <small>{stand}</small>}
                    <ChevronDown size={16} className={`sl-klapp ${offenGeklappt ? 'auf' : ''}`} />
                  </button>
                  {offenGeklappt && <div className="sl-liste">{zeilen.map((v) => <Zeile key={v.id} v={v} mitKunde={false} kurz />)}</div>}
                </div>
              )
            }) ?? <div className="sl-liste">{g.map((v) => <Zeile key={v.id} v={v} mitKunde={false} />)}</div>}
            </>}
          </section>
        ))
      ) : (
        <div className="sl-liste">{(ansicht === 'neu' ? neueste : sortiert).map((v) => <Zeile key={v.id} v={v} mitKunde />)}</div>
      )}
    </div>
  )
}
