// Analyse: was funktioniert bei unseren Videos?
// ---------------------------------------------------------------------------
// Alles kommt aus Daten, die wir ohnehin abrufen (Sicht video_analyse,
// Migration 0044) -- kein zusaetzlicher Apify-Abruf. Die Rechnungen stecken
// in lib/analyse.ts, hier wird nur gezeigt.
//
// Aufbau von oben nach unten -- vom Ueberblick zur Handlung:
//   Lage          wie viele Videos, Views, Follower, Quoten
//   Beste Zeit    wann posten (Wochentag x Tageszeit)
//   Was wirkt     Frage in der Caption? Originalton? kurz oder lang? ...
//   Top-Videos    mit Vorschaubild, umschaltbar
//   Spaetzuender  Videos, die nach Tag 1 noch stark gewachsen sind
//   Sounds        mehrfach genutzte TikTok-Sounds
//   Kunden        Videos, Ø Views und Follower je Kunde

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Play, TrendingUp, Music, Clock, ChevronRight, RefreshCw, ExternalLink } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { nurGesamt, ohneNeueAccounts } from '../lib/accounts'
import { MARKEN, markeVon, type Marke } from '../lib/marken'
import LogoFrame from '../components/LogoFrame'
import {
  normalisiere, indexJeVideo, zeitRaster, besteZeit, nachTageszeit, vergleiche, plattformVerhaeltnis,
  topVideos, spaetzuender, sounds, imZeitraum, median, faktorText, prozentText, kurzZahl,
  proMonat, monatsLabel, followerVerlauf,
  BLOECKE, TAGE, TAGE_LANG, type AnalyseVideo, type Sortierung,
} from '../lib/analyse'
import LineChart from '../components/LineChart'
import Erkenntnisse from '../components/Erkenntnisse'
import { erkenntnisse, formatAus, hatInhalt, type EVideo } from '../lib/erkenntnisse'
import '../styles/zahlen.css'
import Modal from '../components/Modal'
import { zahlenJetztHolen } from '../lib/videoAktionen'
import { useToast } from '../context/ToastContext'

interface Kunde { id: string; name: string; logo_url: string | null; brand: string | null }
interface StatRow { client_id: string; captured_on: string; followers_ig: number | null; followers_tiktok: number | null; account_id?: string | null }

const ZEITRAEUME = [
  { key: '30', label: '30 Tage', tage: 30 },
  { key: '90', label: '90 Tage', tage: 90 },
  { key: 'alle', label: 'Alles', tage: null },
] as const

function datumKurz(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
}


export default function Analytics() {
  const navigate = useNavigate()
  const [roh, setRoh] = useState<AnalyseVideo[]>([])
  const [kunden, setKunden] = useState<Kunde[]>([])
  const [stats, setStats] = useState<StatRow[]>([])
  // Fuer Vergleiche ueber die Zeit: ohne Accounts, die erst spaeter dazukamen
  const [statsVergleich, setStatsVergleich] = useState<StatRow[]>([])
  const [loading, setLoading] = useState(true)
  const [fehler, setFehler] = useState<string | null>(null)
  const [zeitraum, setZeitraum] = useState<(typeof ZEITRAEUME)[number]['key']>('90')
  // ?kunde=<id> (z. B. aus der Personal Brand): direkt auf diesen Kunden filtern
  const [params] = useSearchParams()
  const [kunde, setKunde] = useState<string | null>(() => params.get('kunde'))
  const [marke, setMarke] = useState<Marke | 'alle'>('alle')
  const [sortierung, setSortierung] = useState<Sortierung>('index')
  // Angetipptes Video: Blatt mit allen Zahlen und "Aktuelle Zahlen holen".
  const [offen, setOffen] = useState<AnalyseVideo | null>(null)

  const laden = useCallback(() => Promise.all([
      supabase.from('video_analyse').select('*'),
      supabase.from('clients').select('id, name, logo_url, brand').is('deleted_at', null),
      supabase.from('client_stats').select('client_id, captured_on, account_id, followers_ig, followers_tiktok').order('captured_on', { ascending: true }),
      supabase.from('videos').select('id, script').eq('status', 'posted').is('deleted_at', null).ilike('script', '%FORMAT:%'),
    ]).then(([v, k, s, f]) => {
      if (v.error) setFehler(v.error.message)
      const format = new Map(((f.data ?? []) as { id: string; script: string | null }[]).map((x) => [x.id, formatAus(x.script)]))
      setRoh(((v.data ?? []) as Record<string, unknown>[]).map((x) => ({ ...normalisiere(x), format: format.get(x.id as string) ?? null })))
      setKunden((k.data ?? []) as Kunde[])
      setStats(nurGesamt((s.data ?? []) as StatRow[]))
      setStatsVergleich(ohneNeueAccounts((s.data ?? []) as StatRow[]))
      setLoading(false)
    }), [])

  useEffect(() => { laden() }, [laden])

  const kundeVon = useMemo(() => new Map(kunden.map((k) => [k.id, k])), [kunden])
  // Videos geloeschter Kunden fallen raus (die stehen nicht in "kunden").
  const alle = useMemo(() => roh.filter((v) => kundeVon.has(v.client_id)), [roh, kundeVon])
  // Index immer gegen ALLE Videos des Kunden -- sonst verschiebt der
  // Zeitraum-Filter den Massstab.
  const idx = useMemo(() => indexJeVideo(alle), [alle])

  const markenDa = useMemo(() => new Set(alle.map((v) => markeVon(kundeVon.get(v.client_id)?.brand))), [alle, kundeVon])
  const tage = ZEITRAEUME.find((z) => z.key === zeitraum)!.tage

  const videos = useMemo(() => alle.filter((v) => {
    if (!imZeitraum(v, tage)) return false
    if (kunde && v.client_id !== kunde) return false
    if (marke !== 'alle' && markeVon(kundeVon.get(v.client_id)?.brand) !== marke) return false
    return true
  }), [alle, tage, kunde, marke, kundeVon])

  // Kunden-Chips: nur Kunden mit Videos im Zeitraum, meiste zuerst
  const kundenChips = useMemo(() => {
    const n = new Map<string, number>()
    for (const v of alle) if (imZeitraum(v, tage)) n.set(v.client_id, (n.get(v.client_id) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([id, anzahl]) => ({ id, anzahl, name: kundeVon.get(id)?.name ?? 'Kunde' }))
  }, [alle, tage, kundeVon])

  // Was wir daraus machen: je Kunde im gewaehlten Zeitraum. Ohne Auswahl nur Kunden mit einer echten Aussage.
  const ergebnis = useMemo(() => {
    const ids = [...new Set(videos.map((v) => v.client_id))]
    return ids.map((id) => ({ kunde: kundeVon.get(id)!, e: erkenntnisse(id, videos as EVideo[], idx) }))
      .filter((x) => kunde || hatInhalt(x.e)).sort((a, b) => b.e.anzahl - a.e.anzahl)
  }, [videos, idx, kunde, kundeVon])

  // ------------------------------------------------------------ Lage
  const lage = useMemo(() => {
    const views = videos.reduce((s, v) => s + (v.views ?? 0), 0)
    const er = median(videos.map((v) => v.engagement_rate_tiktok).filter((x): x is number => x != null))
    const sr = median(videos.map((v) => v.share_rate_tiktok).filter((x): x is number => x != null))
    const vpf = median(videos.map((v) => v.views_pro_follower_tiktok ?? v.views_pro_follower_ig).filter((x): x is number => x != null))
    return { anzahl: videos.length, views, schnitt: videos.length ? views / videos.length : null, er, sr, vpf }
  }, [videos])

  // Follower: letzter bekannter Stand je Plattform und Kunde + Veraenderung in 30 Tagen.
  // Gesamtzahl aus allen Accounts, Zuwachs nur aus Accounts, die vor 30 Tagen
  // schon mitgemessen wurden (sonst zaehlt ein neu verknuepfter Account als Zuwachs).
  const follower = useMemo(() => {
    const relevant = new Set(kunde ? [kunde] : [...kundeVon.keys()].filter((id) => marke === 'alle' || markeVon(kundeVon.get(id)?.brand) === marke))
    const grenze = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
    const stand = (zeilen: StatRow[]) => {
      const jetzt = new Map<string, { ig: number | null; tt: number | null }>()
      const vorher = new Map<string, { ig: number | null; tt: number | null }>()
      for (const r of zeilen) {
        if (!relevant.has(r.client_id)) continue
        const a = jetzt.get(r.client_id) ?? { ig: null, tt: null }
        jetzt.set(r.client_id, { ig: r.followers_ig ?? a.ig, tt: r.followers_tiktok ?? a.tt })
        if (r.captured_on <= grenze) {
          const b = vorher.get(r.client_id) ?? { ig: null, tt: null }
          vorher.set(r.client_id, { ig: r.followers_ig ?? b.ig, tt: r.followers_tiktok ?? b.tt })
        }
      }
      return { jetzt, vorher }
    }
    const voll = stand(stats)
    let summe = 0
    for (const w of voll.jetzt.values()) summe += (w.ig ?? 0) + (w.tt ?? 0)
    const vgl = stand(statsVergleich)
    let neuSumme = 0, alt = 0, vergleichbar = false
    for (const [id, w] of vgl.jetzt) {
      const v = vgl.vorher.get(id)
      if (!v || (v.ig == null && v.tt == null)) continue
      vergleichbar = true
      // nur Plattformen vergleichen, die es damals schon gab
      if (v.ig != null) { neuSumme += w.ig ?? 0; alt += v.ig }
      if (v.tt != null) { neuSumme += w.tt ?? 0; alt += v.tt }
    }
    return { summe, plus: vergleichbar ? neuSumme - alt : null, proKunde: voll.jetzt }
  }, [stats, statsVergleich, kunde, marke, kundeVon])

  // ------------------------------------------------------- Auswertungen
  const raster = useMemo(() => zeitRaster(videos, idx), [videos, idx])
  const beste = useMemo(() => besteZeit(raster), [raster])
  const tageszeit = useMemo(() => nachTageszeit(videos, idx), [videos, idx])
  const mitZeit = useMemo(() => videos.filter((v) => v.zeit_echt !== false).length, [videos])
  const vgl = useMemo(() => vergleiche(videos, idx), [videos, idx])
  const plattform = useMemo(() => plattformVerhaeltnis(videos), [videos])
  const top = useMemo(() => topVideos(videos, idx, sortierung, 6), [videos, idx, sortierung])
  const spaet = useMemo(() => spaetzuender(videos, 5), [videos])
  const sound = useMemo(() => sounds(videos, idx).slice(0, 5), [videos, idx])

  const proKunde = useMemo(() => {
    const m = new Map<string, { anzahl: number; views: number }>()
    for (const v of videos) {
      const e = m.get(v.client_id) ?? { anzahl: 0, views: 0 }
      e.anzahl++
      e.views += v.views ?? 0
      m.set(v.client_id, e)
    }
    return [...m.entries()].map(([id, e]) => ({ id, ...e, kunde: kundeVon.get(id)! })).sort((a, b) => b.views - a.views)
  }, [videos, kundeVon])

  // ------------------------------------------------------- Entwicklung
  const monate = useMemo(() => proMonat(videos), [videos])
  const maxMonat = useMemo(() => Math.max(1, ...monate.map((m) => m.views)), [monate])
  const fKurve = useMemo(() => {
    const relevant = new Set(kunde ? [kunde] : [...kundeVon.keys()].filter((id) => marke === 'alle' || markeVon(kundeVon.get(id)?.brand) === marke))
    const ab = tage == null ? null : new Date(Date.now() - tage * 86_400_000).toISOString().slice(0, 10)
    return followerVerlauf(statsVergleich, relevant, ab)
  }, [statsVergleich, kunde, marke, kundeVon, tage])

  const maxIndex = useMemo(() => {
    let m = 1
    for (let t = 1; t <= 7; t++) for (const b of BLOECKE) { const z = raster[t][b.key]; if (z.n >= 2 && z.index != null) m = Math.max(m, z.index) }
    return m
  }, [raster])

  const besteTageszeit = useMemo(() => {
    const kandidaten = tageszeit.filter((t) => t.n >= 3 && t.index != null)
    return kandidaten.sort((a, b) => (b.index ?? 0) - (a.index ?? 0))[0] ?? null
  }, [tageszeit])

  return (
    <>
      {fehler && <div className="n-gruppe"><div className="n-leer">Konnte nicht laden: {fehler}</div></div>}

      <div className="n-segment" role="tablist" aria-label="Zeitraum">
        {ZEITRAEUME.map((z) => (
          <button key={z.key} className={zeitraum === z.key ? 'on' : ''} onClick={() => setZeitraum(z.key)}>{z.label}</button>
        ))}
      </div>

      {markenDa.size > 1 && (
        <div className="n-chips" aria-label="Marke">
          <button className={marke === 'alle' ? 'on' : ''} onClick={() => setMarke('alle')}>Beide Marken</button>
          {MARKEN.map((m) => (
            <button key={m.key} className={marke === m.key ? 'on' : ''} onClick={() => { setMarke(m.key); setKunde(null) }}>{m.kurz}</button>
          ))}
        </div>
      )}

      {kundenChips.length > 1 && (
        <div className="n-chips" aria-label="Kunde">
          <button className={!kunde ? 'on' : ''} onClick={() => setKunde(null)}>Alle Kunden</button>
          {kundenChips
            .filter((c) => marke === 'alle' || markeVon(kundeVon.get(c.id)?.brand) === marke)
            .map((c) => (
              <button key={c.id} className={kunde === c.id ? 'on' : ''} onClick={() => setKunde(kunde === c.id ? null : c.id)}>
                {c.name}<small>{c.anzahl}</small>
              </button>
            ))}
        </div>
      )}

      {/* ------------------------------------------------------------ Lage
          Eine grosse Zahl (Views) mit Videos/Ø und Follower darunter, dann
          die drei Quoten klein (02.11.2026: wie gute Dashboards -- eine
          Hauptzahl, Rest ruhig). */}
      <div className="z-held">
        <div className="z-held-zahl">
          <strong>{kurzZahl(lage.views)}</strong><span>Views</span>
        </div>
        <div className="z-held-unter">
          <span><b>{lage.anzahl}</b> Videos</span>
          <span>Ø <b>{kurzZahl(lage.schnitt)}</b></span>
          {follower.summe > 0 && (
            <span><b>{kurzZahl(follower.summe)}</b> Follower{follower.plus != null && follower.plus !== 0 && (
              <em className={follower.plus > 0 ? 'gruen' : 'rot'}> {follower.plus > 0 ? '+' : '−'}{kurzZahl(Math.abs(follower.plus))}</em>
            )}</span>
          )}
        </div>
        <div className="z-quoten">
          <div title="Likes, Kommentare, Shares und Saves geteilt durch Views (TikTok, Median)"><strong>{prozentText(lage.er)}</strong><span>Engagement</span></div>
          <div title="Wie viele Zuschauer das Video weiterschicken (TikTok, Median)"><strong>{prozentText(lage.sr, 2)}</strong><span>Share-Rate</span></div>
          <div title="Views geteilt durch Follower beim Posten (Median). Über 1 = über die eigene Community hinaus."><strong>{lage.vpf == null ? '–' : faktorText(lage.vpf)}</strong><span>pro Follower</span></div>
        </div>
      </div>

      {ergebnis.length > 0 && (
        <>
          <div className="n-abschnitt"><h2>Was wir daraus machen</h2></div>
          <Erkenntnisse key={kunde ?? 'alle'} liste={ergebnis} zeitraum={tage == null ? 'alle bisher' : `letzte ${tage} Tage`} offenStart={!!kunde} />
        </>
      )}

      {/* ------------------------------------------------------- Entwicklung */}
      {monate.length > 0 && (
        <>
          <div className="n-abschnitt"><h2>Entwicklung</h2><span>Views nach Monat der Veröffentlichung</span></div>
          <div className="n-gruppe a-karte">
            <div className="a-legende">
              <span><i className="tt" /> TikTok</span>
              <span><i className="ig" /> Instagram</span>
            </div>
            <div className="a-monate">
              {monate.map((m) => (
                <div key={m.monat} className="a-monat" title={`${monatsLabel(m.monat)}: ${m.anzahl} Videos · TikTok ${kurzZahl(m.tiktok)} · Instagram ${kurzZahl(m.ig)}`}>
                  <span className="a-monat-name">{monatsLabel(m.monat)}</span>
                  <span className="a-balken">
                    <i className="tt" style={{ width: `${(m.tiktok / maxMonat) * 100}%` }} />
                    <i className="ig" style={{ width: `${(m.ig / maxMonat) * 100}%` }} />
                  </span>
                  <span className="a-monat-wert"><b>{kurzZahl(m.views)}</b><small>{m.anzahl} {m.anzahl === 1 ? 'Video' : 'Videos'} · Ø {kurzZahl(m.schnitt)}</small></span>
                </div>
              ))}
            </div>
            {(fKurve.tiktok.length > 1 || fKurve.ig.length > 1) && (
              <>
                <p className="a-zwischen">Follower</p>
                <LineChart series={[
                  ...(fKurve.tiktok.length > 1 ? [{ key: 'tt', label: 'TikTok', color: 'var(--ink)', points: fKurve.tiktok }] : []),
                  ...(fKurve.ig.length > 1 ? [{ key: 'ig', label: 'Instagram', color: '#af52de', points: fKurve.ig }] : []),
                ]} />
              </>
            )}
            <p className="a-fuss">Views = heutiger Stand aller Videos des Monats. Follower: wöchentlich, nur Accounts, die schon am Anfang des Zeitraums gemessen wurden.</p>
          </div>
        </>
      )}

      {/* ------------------------------------------------------------ Kunden */}
      {!kunde && (
        <>
          <div className="n-abschnitt"><h2>Kunden</h2></div>
          <div className="n-gruppe">
            {proKunde.length === 0 ? (
              <div className="n-leer">{loading ? 'Lade …' : 'Keine Videos in diesem Zeitraum.'}</div>
            ) : proKunde.map((k) => {
              const f = follower.proKunde.get(k.id)
              const fSumme = f ? (f.ig ?? 0) + (f.tt ?? 0) : 0
              return (
                <button key={k.id} className="n-zeile" onClick={() => setKunde(k.id)}>
                  <LogoFrame name={k.kunde.name} logoUrl={k.kunde.logo_url} className="a-logo" />
                  <span className="n-text">
                    <span className="n-titel">{k.kunde.name}</span>
                    <span className="n-unter">{k.anzahl} {k.anzahl === 1 ? 'Video' : 'Videos'} · Ø {kurzZahl(k.views / k.anzahl)} Views{fSumme ? ` · ${kurzZahl(fSumme)} Follower` : ''}</span>
                  </span>
                  <span className="a-wert">{kurzZahl(k.views)}</span>
                  <ChevronRight className="n-chevron" />
                </button>
              )
            })}
          </div>
        </>
      )}
      {/* -------------------------------------------------------- Top-Videos */}
      <div className="n-abschnitt"><h2>Top-Videos</h2></div>
      <div className="n-segment">
        <button className={sortierung === 'index' ? 'on' : ''} onClick={() => setSortierung('index')}>Über Schnitt</button>
        <button className={sortierung === 'views' ? 'on' : ''} onClick={() => setSortierung('views')}>Views</button>
        <button className={sortierung === 'share' ? 'on' : ''} onClick={() => setSortierung('share')}>Geteilt</button>
      </div>
      <div className="n-gruppe">
        {top.length === 0 ? (
          <div className="n-leer">{loading ? 'Lade …' : 'Noch keine Zahlen in diesem Zeitraum.'}</div>
        ) : top.map((v) => (
          <VideoZeile
            key={v.id}
            v={v}
            onOpen={setOffen}
            kunde={kunde ? null : kundeVon.get(v.client_id)?.name ?? null}
            wert={sortierung === 'views' ? kurzZahl(v.views) : sortierung === 'index' ? faktorText(idx.get(v.id) ?? null) : prozentText(v.share_rate_tiktok, 2)}
            unterWert={sortierung === 'index' ? kurzZahl(v.views) + ' Views' : sortierung === 'share' ? kurzZahl(v.views_tiktok) + ' Views' : faktorText(idx.get(v.id) ?? null)}
          />
        ))}
      </div>

      <div className="n-abschnitt"><h2>Erkenntnisse</h2></div>
      {/* -------------------------------------------------------- Beste Zeit (eingeklappt) */}
      <details className="z-mehr">
        <summary>
          <span className="z-mehr-ic"><Clock strokeWidth={2.2} /></span>
          <span className="z-mehr-text"><strong>Beste Zeit</strong><small>{beste ? `${TAGE_LANG[beste.tag - 1]} ${BLOECKE.find((b) => b.key === beste.block)!.label.toLowerCase()} · ${faktorText(beste.zelle.index)}` : `${mitZeit} Videos mit echter Uhrzeit`}</small></span>
          <ChevronRight className="z-mehr-pfeil" />
        </summary>
      <div className="n-gruppe a-karte">
        {beste ? (
          <p className="a-satz">
            <Clock /><span>Am besten lief bisher <b>{TAGE_LANG[beste.tag - 1]} {BLOECKE.find((b) => b.key === beste.block)!.label.toLowerCase()}</b>
            {' '}– {faktorText(beste.zelle.index)} so gut wie ein typisches Video ({beste.zelle.n} Videos).</span>
          </p>
        ) : besteTageszeit ? (
          <p className="a-satz">
            <Clock /><span>Tageszeit mit den besten Videos: <b>{BLOECKE.find((b) => b.key === besteTageszeit.block)!.label.toLowerCase()}</b>
            {' '}({faktorText(besteTageszeit.index)}, {besteTageszeit.n} Videos). Für einzelne Wochentage reicht es noch nicht.</span>
          </p>
        ) : (
          <p className="a-satz dim"><Clock /><span>Noch zu wenig Videos mit echter Uhrzeit. Ab jetzt zählt jeder Tipp auf „Gepostet“ mit.</span></p>
        )}
        <div className="a-raster" role="table" aria-label="Wochentag und Tageszeit">
          <span />
          {BLOECKE.map((b) => <span key={b.key} className="a-kopf" title={b.label}>{b.kurz}</span>)}
          {TAGE.map((t, i) => (
            <div key={t} style={{ display: 'contents' }}>
              <span className="a-tag">{t}</span>
              {BLOECKE.map((b) => {
                const z = raster[i + 1][b.key]
                const zeigen = z.n >= 2 && z.index != null
                const staerke = zeigen ? Math.min(1, Math.max(0.12, (z.index! / maxIndex))) : 0
                return (
                  <span
                    key={b.key}
                    className={`a-feld ${zeigen ? (staerke > 0.55 ? 'stark' : '') : 'leer'} ${beste && beste.tag === i + 1 && beste.block === b.key ? 'best' : ''}`}
                    style={zeigen ? { ['--s' as string]: staerke } : undefined}
                    title={zeigen ? `${TAGE_LANG[i]} ${b.label}: ${faktorText(z.index)} · ${z.n} Videos` : `${TAGE_LANG[i]} ${b.label}: ${z.n ? z.n + ' Video' : 'keine Videos'}`}
                  >
                    {zeigen ? faktorText(z.index) : z.n === 1 ? '·' : ''}
                  </span>
                )
              })}
            </div>
          ))}
        </div>
        <p className="a-fuss">1,0× = so gut wie ein typisches Video desselben Kunden. Felder ab 2 Videos.</p>
      </div>
      </details>

      {/* --------------------------------------------------------- Was wirkt (eingeklappt) */}
      <details className="z-mehr">
        <summary>
          <span className="z-mehr-ic"><TrendingUp strokeWidth={2.2} /></span>
          <span className="z-mehr-text"><strong>Was wirkt</strong><small>{(() => { const b = vgl.filter((x) => x.vorteil != null && x.vorteil >= 10).sort((a, c) => (c.vorteil ?? 0) - (a.vorteil ?? 0))[0]; return b ? `${b.titel} · +${b.vorteil} %` : 'Caption, Sound, Länge, Hashtags im Vergleich' })()}</small></span>
          <ChevronRight className="z-mehr-pfeil" />
        </summary>
      <div className="n-gruppe">
        {plattform.faktor != null && plattform.n >= 3 && (
          <div className="n-zeile a-vgl">
            <span className="n-ic tinte"><TrendingUp strokeWidth={2.2} /></span>
            <span className="n-text">
              <span className="n-titel">TikTok vs. Instagram</span>
              <span className="n-unter">dasselbe Video · {plattform.n} Videos</span>
            </span>
            <span className="a-wert">
              {plattform.faktor >= 1
                ? <>TikTok {faktorText(plattform.faktor)}</>
                : <>Instagram {faktorText(1 / plattform.faktor)}</>}
            </span>
          </div>
        )}
        {vgl.map((x) => {
          // Unter 10 % Unterschied ist das eher Rauschen als eine Erkenntnis.
          const art = x.vorteil == null ? 'offen' : Math.abs(x.vorteil) < 10 ? 'gleich' : x.vorteil > 0 ? 'besser' : 'schlechter'
          return (
            <div key={x.key} className="n-zeile a-vgl">
              <span className={`n-ic ${art === 'besser' ? 'gruen' : art === 'schlechter' ? 'rot' : 'grau'}`}>
                <span className="a-pfeil">{art === 'offen' ? '?' : art === 'gleich' ? '=' : art === 'besser' ? '↑' : '↓'}</span>
              </span>
              <span className="n-text">
                <span className="n-titel">{x.titel}</span>
                <span className="n-unter">
                  {x.a.label} {faktorText(x.a.index)} ({x.a.n}) · {x.b.label} {faktorText(x.b.index)} ({x.b.n})
                </span>
              </span>
              <span className={`a-wert ${art === 'besser' ? 'gruen' : art === 'schlechter' ? 'rot' : 'dim'}`}>
                {art === 'offen' ? 'zu wenig' : art === 'gleich' ? 'kein Unterschied' : `${x.vorteil! > 0 ? '+' : ''}${x.vorteil} %`}
              </span>
            </div>
          )
        })}
      </div>
      <p className="p-fuss">Aussagen erst ab 5 Videos je Seite. Caption, Hashtags und Sound füllen sich ab jetzt mit jedem Abruf.</p>
      </details>

      {/* ------------------------------------------------------ Spaetzuender */}
      {spaet.length > 0 && (
        <details className="z-mehr">
          <summary>
            <span className="z-mehr-ic"><Play strokeWidth={2.2} /></span>
            <span className="z-mehr-text"><strong>Spätzünder</strong><small>{spaet.length} Videos wuchsen nach Tag 1 weiter</small></span>
            <ChevronRight className="z-mehr-pfeil" />
          </summary>
          <div className="n-gruppe">
            {spaet.map(({ video: v, faktor }) => (
              <VideoZeile
                key={v.id} v={v} onOpen={setOffen}
                kunde={kunde ? null : kundeVon.get(v.client_id)?.name ?? null}
                wert={faktorText(faktor)}
                unterWert={`${kurzZahl(v.views_tag1)} → ${kurzZahl(v.views_tag28)}`}
              />
            ))}
          </div>
        </details>
      )}

      {/* ------------------------------------------------------------ Sounds */}
      {sound.length > 0 && (
        <details className="z-mehr">
          <summary>
            <span className="z-mehr-ic"><Music strokeWidth={2.2} /></span>
            <span className="z-mehr-text"><strong>Sounds</strong><small>{sound.length} mehrfach genutzt</small></span>
            <ChevronRight className="z-mehr-pfeil" />
          </summary>
          <div className="n-gruppe">
            {sound.map((s) => (
              <div key={s.sound} className="n-zeile a-vgl">
                <span className={`n-ic ${s.original ? 'glut' : 'lila'}`}><Music strokeWidth={2.2} /></span>
                <span className="n-text">
                  <span className="n-titel">{s.sound}</span>
                  <span className="n-unter">{s.original ? 'Originalton' : 'Trend-Sound'} · {s.n} Videos</span>
                </span>
                <span className="a-wert">{faktorText(s.index)}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      {kunde && (
        <div className="n-abschnitt">
          <button className="n-mehr-link" style={{ marginLeft: 0 }} onClick={() => navigate(`/client/${kunde}`)}>
            Zur Kundenakte von {kundeVon.get(kunde)?.name}
          </button>
        </div>
      )}
      {offen && (
        <VideoBlatt
          v={offen}
          kunde={kundeVon.get(offen.client_id)?.name ?? null}
          onClose={() => setOffen(null)}
          onAktualisiert={() => { laden() }}
        />
      )}
    </>
  )
}

function VideoZeile({ v, kunde, wert, unterWert, onOpen }: { v: AnalyseVideo; kunde: string | null; wert: string; unterWert: string; onOpen: (v: AnalyseVideo) => void }) {
  const inhalt = (
    <>
      {v.cover
        ? <img className="a-cover" src={v.cover} alt="" loading="lazy" />
        : <span className="a-cover leer"><Play strokeWidth={2.2} /></span>}
      <span className="n-text">
        <span className="n-titel">{v.title || 'Video'}</span>
        <span className="n-unter">{[kunde, datumKurz(v.veroeffentlicht), v.tiktok_url && v.instagram_url ? 'TikTok + IG' : v.tiktok_url ? 'TikTok' : v.instagram_url ? 'Instagram' : null].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="a-wert-block">
        <b>{wert}</b>
        <small>{unterWert}</small>
      </span>
    </>
  )
  // Antippen oeffnet das Video in der App (Zahlen, aktualisieren, Links) --
  // nicht mehr direkt TikTok, das ging am Handy oft ins Leere.
  return <button type="button" className="n-zeile a-tipp" onClick={() => onOpen(v)}>{inhalt}<ChevronRight className="n-chevron" /></button>
}

interface VideoVoll {
  id: string; client_id: string; title: string | null
  tiktok_url: string | null; instagram_url: string | null; stats_updated_at: string | null
  views_tiktok: number | null; likes_tiktok: number | null; comments_tiktok: number | null; shares_tiktok: number | null; saves_tiktok: number | null
  views_ig: number | null; likes_ig: number | null; comments_ig: number | null; shares_ig: number | null; saves_ig: number | null
}
const VOLL_SPALTEN = 'id, client_id, title, tiktok_url, instagram_url, stats_updated_at, ' +
  'views_tiktok, likes_tiktok, comments_tiktok, shares_tiktok, saves_tiktok, views_ig, likes_ig, comments_ig, shares_ig, saves_ig'

const ZAHL_ZEILEN: { label: string; tt: keyof VideoVoll; ig: keyof VideoVoll }[] = [
  { label: 'Views', tt: 'views_tiktok', ig: 'views_ig' },
  { label: 'Likes', tt: 'likes_tiktok', ig: 'likes_ig' },
  { label: 'Kommentare', tt: 'comments_tiktok', ig: 'comments_ig' },
  { label: 'Geteilt', tt: 'shares_tiktok', ig: 'shares_ig' },
  { label: 'Gespeichert', tt: 'saves_tiktok', ig: 'saves_ig' },
]

function standText(iso: string | null): string {
  if (!iso) return 'Noch nie abgerufen'
  const d = new Date(iso)
  return 'Stand ' + d.toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** Blatt zu einem Video: alle Zahlen je Plattform, jetzt aktualisieren, Links. */
function VideoBlatt({ v, kunde, onClose, onAktualisiert }: { v: AnalyseVideo; kunde: string | null; onClose: () => void; onAktualisiert: () => void }) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const [voll, setVoll] = useState<VideoVoll | null>(null)
  const [holt, setHolt] = useState(false)

  const lade = useCallback(async () => {
    const { data } = await supabase.from('videos').select(VOLL_SPALTEN).eq('id', v.id).maybeSingle()
    setVoll((data as unknown as VideoVoll) ?? null)
  }, [v.id])
  useEffect(() => { lade() }, [lade])

  async function aktualisieren() {
    setHolt(true)
    try {
      if (await zahlenJetztHolen(v.id)) {
        toast('Aktuelle Zahlen geholt')
        await lade()
        onAktualisiert()
      } else {
        toast('Keine neuen Zahlen bekommen – später nochmal versuchen')
      }
    } catch (e) {
      toast('Abruf hat nicht geklappt: ' + (e as Error).message)
    } finally {
      setHolt(false)
    }
  }

  const tt = voll?.tiktok_url ?? v.tiktok_url
  const ig = voll?.instagram_url ?? v.instagram_url
  return (
    <Modal title={v.title || 'Video'} onClose={onClose}>
      <p className="vb-unter">{[kunde, datumKurz(v.veroeffentlicht), standText(voll?.stats_updated_at ?? null)].filter(Boolean).join(' · ')}</p>
      {(tt || ig) && (
        <table className="vb-tabelle">
          <thead><tr><th />{tt && <th>TikTok</th>}{ig && <th>Instagram</th>}</tr></thead>
          <tbody>
            {ZAHL_ZEILEN.map((z) => (
              <tr key={z.label}>
                <td>{z.label}</td>
                {tt && <td>{voll ? kurzZahl((voll[z.tt] as number | null) ?? null) : '…'}</td>}
                {ig && <td>{voll ? kurzZahl((voll[z.ig] as number | null) ?? null) : '…'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!tt && !ig && <p className="vb-unter">Kein Link</p>}
      <div className="vb-knoepfe">
        <button type="button" className="btn btn-primary" onClick={aktualisieren} disabled={holt || (!tt && !ig)}>
          <RefreshCw strokeWidth={2.2} className={holt ? 'vb-dreht' : ''} /> {holt ? '…' : 'Aktualisieren'}
        </button>
        {tt && <a className="btn" href={tt} target="_blank" rel="noopener noreferrer"><ExternalLink strokeWidth={2.2} /> TikTok</a>}
        {ig && <a className="btn" href={ig} target="_blank" rel="noopener noreferrer"><ExternalLink strokeWidth={2.2} /> Instagram</a>}
        <button type="button" className="btn" onClick={() => navigate(`/client/${v.client_id}?video=${v.id}&open=1`)}>Kundenakte</button>
      </div>
    </Modal>
  )
}
