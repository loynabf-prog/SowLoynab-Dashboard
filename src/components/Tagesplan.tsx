// Tagesplan: ein Tag als Zeitleiste 5-20 Uhr. Agentur = volle Breite,
// Fassie = links, Lion = rechts. Im Kalender gross mit Pfeilen, auf der
// Startseite kompakt (kleinere Stunden, keine Pfeile).

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CalEventRow } from '../lib/types'
import { AGENTUR, plus, spurVon, terminFarbe, type Spur } from '../lib/kalender'
import WochenLeiste, { useWischen } from './WochenLeiste'
import { legeAus, konflikte, freieFenster, dauerText, type Seite } from '../lib/ueberlappung'
import { TriangleAlert } from 'lucide-react'

const VON = 5, BIS = 20

const zeit = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

function minuten(t: string | null | undefined): number | null {
  if (!t) return null
  const [h, m] = t.split(':').map(Number)
  return h * 60 + (m || 0)
}

export default function Tagesplan({ tag, heute, termine, personen, spuren, sichtbar, onTag, onTermin, onNeu, kompakt, hatTermin, stunde }: {
  tag: string; heute: string; termine: CalEventRow[]; personen: string[]; spuren: Spur[]; sichtbar: string[]
  onTag?: (t: string) => void; onTermin: (e: CalEventRow) => void; onNeu: (spur: string, zeit: string) => void
  /** Punkte in der Wochenleiste */
  hatTermin?: (t: string) => boolean
  /** Startseite: kleiner, ohne Pfeile und ohne Ganzer-Tag-Knopf */
  kompakt?: boolean
  /** Fernseher: Hoehe einer Stunde in px (gross, mitlaufend, nur ansehen) */
  stunde?: number
}) {
  const STUNDE = stunde ?? (kompakt ? 36 : 60)
  const [ganz, setGanz] = useState(false)
  const mitZeit = termine.filter((e) => e.starts_at && sichtbar.includes(spurVon(e.member_ids, personen)))
  // Der Tag geht von selbst so weit auf, wie die Termine reichen (Fassie, 06.12.2026):
  // Termin um 21 Uhr -> Plan bis 22 Uhr, Termin um 4 Uhr -> Plan ab 4 Uhr. Sonst 5-20 Uhr.
  const fruehester = Math.min(...mitZeit.map((e) => minuten(e.starts_at)!), VON * 60)
  const spaetester = Math.max(...mitZeit.map((e) => Math.min(24 * 60, Math.max(minuten(e.ends_at) ?? 0, minuten(e.starts_at)! + 60))), BIS * 60)
  const von = ganz ? 0 : Math.floor(fruehester / 60), bis = ganz ? 24 : Math.ceil(spaetester / 60)
  const ganztags = termine.filter((e) => !e.starts_at && sichtbar.includes(spurVon(e.member_ids, personen)))
  const [ich, er] = personen
  const seiteVon = (e: CalEventRow): Seite => {
    const s = spurVon(e.member_ids, personen)
    return s === AGENTUR ? 'beide' : s === ich ? 'links' : s === er ? 'rechts' : 'beide'
  }
  // Gleichzeitige Termine stehen nebeneinander statt uebereinander -- keiner verschwindet mehr
  const bloecke = mitZeit.map((e) => {
    const a = minuten(e.starts_at)!
    const z = minuten(e.ends_at) ?? a + 60
    return { id: e.id, a, z: z > a ? z : a + 60, seite: seiteVon(e), titel: e.title }
  })
  const lagen = legeAus(bloecke)
  const doppelt = konflikte(bloecke)
  const jetztMin = tag === heute ? new Date().getHours() * 60 + new Date().getMinutes() : null
  // "Beide frei": Fenster ab 1 Stunde zwischen 8 und 20 Uhr, in denen weder Fassie noch Lion noch die Agentur etwas hat.
  // Nur wenn beide Personen eingeblendet sind; heute erst ab jetzt, vergangene Tage gar nicht.
  const beideDa = personen.length >= 2 && personen.every((x) => sichtbar.includes(x)) && sichtbar.includes(AGENTUR)
  const freiAb = Math.max(8 * 60, jetztMin != null ? Math.ceil(jetztMin / 15) * 15 : 0)
  const frei = beideDa && tag >= heute ? freieFenster(bloecke, freiAb, 20 * 60) : []
  // Jetzt-Linie wandert jede Minute mit
  const [tick, setTick] = useState(0)
  useEffect(() => { const t = window.setInterval(() => setTick((x) => x + 1), 60_000); return () => window.clearInterval(t) }, [])
  void tick
  const jetzt = tag === heute ? new Date().getHours() * 60 + new Date().getMinutes() : null
  // Wischen auf der Zeitleiste = Tag vor/zurueck (wie iPhone)
  const wisch = useWischen(() => onTag?.(plus(tag, 1)), () => onTag?.(plus(tag, -1)))

  // Startseite: Zeitleiste scrollt in sich und beginnt eine Stunde vor jetzt
  // (bzw. kurz vor dem ersten Termin an anderen Tagen). Fassie, 02.11.2026.
  const box = useRef<HTMLDivElement>(null)
  const erster = mitZeit.map((e) => minuten(e.starts_at)!).sort((a, b) => a - b)[0]
  const ziel = jetzt != null ? jetzt - 60 : erster != null ? erster - 30 : 8 * 60
  const zumZiel = () => { if (kompakt && box.current) box.current.scrollTop = Math.max(0, ((ziel - von * 60) / 60) * STUNDE) }
  const zielRef = useRef(zumZiel); zielRef.current = zumZiel
  useLayoutEffect(() => { zielRef.current() }, [kompakt, tag, von, erster, stunde])
  // Fernseher: laeuft mit der Uhr mit, sonst steht der Plan abends noch auf morgens
  useEffect(() => { if (stunde) zielRef.current() }, [tick, stunde])
  // Hoehe: bis knapp ueber die Leiste unten, damit der Plan den Bildschirm fuellt
  useEffect(() => {
    if (!kompakt || stunde) return
    const passen = () => {
      const el = box.current; if (!el) return
      const oben = el.getBoundingClientRect().top + window.scrollY
      const unten = (document.querySelector('.n-leiste') as HTMLElement | null)?.offsetHeight ?? 0
      el.style.height = `${Math.max(260, window.innerHeight - oben - unten - 16)}px`
    }
    // Erst Hoehe setzen, dann zur Uhrzeit springen -- sonst bleibt der Plan beim App-Start bei 5 Uhr
    passen(); zielRef.current()
    window.addEventListener('resize', passen)
    const t = window.setTimeout(() => { passen(); if (box.current && box.current.scrollTop === 0) zielRef.current() }, 400)
    return () => { window.removeEventListener('resize', passen); window.clearTimeout(t) }
  }, [kompakt, termine.length, stunde])

  function klick(ev: React.MouseEvent<HTMLDivElement>) {
    if (ev.target !== ev.currentTarget) return
    const r = ev.currentTarget.getBoundingClientRect()
    const min = von * 60 + Math.floor(((ev.clientY - r.top) / STUNDE) * 60 / 30) * 30
    const spur = personen.length >= 2 ? ((ev.clientX - r.left) / r.width < 0.5 ? ich : er) : AGENTUR
    onNeu(spur, `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`)
  }

  return (
    <section className={`kal-tagplan ${kompakt ? 'kompakt' : ''}`}>
      {onTag && <WochenLeiste tag={tag} heute={heute} onTag={onTag} hatTermin={hatTermin} />}
      {ganztags.length > 0 && (
        <div className="kal-ganztags">
          {ganztags.map((e) => <button key={e.id} style={{ ['--f' as string]: terminFarbe(e, spuren) }} onClick={() => onTermin(e)}>{e.title}</button>)}
        </div>
      )}
      {doppelt.length > 0 && (
        <p className="kal-doppelt" role="alert">
          <TriangleAlert strokeWidth={2.4} />
          <span>
            {doppelt.length === 1 ? 'Zwei Termine überschneiden sich: ' : `${doppelt.length} Überschneidungen: `}
            {doppelt.slice(0, 2).map(([x, y]) => `„${x.titel}“ und „${y.titel}“ (${zeit(Math.max(x.a, y.a))})`).join(' · ')}
            {doppelt.length > 2 ? ` · +${doppelt.length - 2}` : ''}
          </span>
        </p>
      )}
      <div className="kal-spalten-kopf">
        {personen.length >= 2 ? <><span>{spuren.find((s) => s.key === ich)?.name}</span><span>{spuren.find((s) => s.key === er)?.name}</span></> : <span>Agentur</span>}
      </div>
      <div className={kompakt ? 'kal-scroll' : undefined} ref={box}>
      <div className="kal-zeit" {...(onTag ? wisch : {})}>
        <div className="kal-stunden">
          {Array.from({ length: bis - von + 1 }, (_, i) => <span key={i} style={{ top: i * STUNDE }}>{String(von + i).padStart(2, '0')}</span>)}
        </div>
        <div className="kal-raster-zeit" style={{ height: (bis - von) * STUNDE }} onClick={klick}>
          {Array.from({ length: bis - von }, (_, i) => <i key={i} className="kal-linie" style={{ top: i * STUNDE }} />)}
          {jetzt != null && jetzt > von * 60 && <i className="kal-vorbei" style={{ height: ((Math.min(jetzt, bis * 60) - von * 60) / 60) * STUNDE }} />}
          {frei.map((f) => (
            <i key={f.a} className="kal-frei" style={{ top: ((f.a - von * 60) / 60) * STUNDE, height: ((f.z - f.a) / 60) * STUNDE }}>
              <span>beide frei · {dauerText(f.z - f.a)}</span>
            </i>
          ))}
          <i className="kal-mitte" />
          {jetzt != null && jetzt >= von * 60 && jetzt <= bis * 60 && <i className="kal-jetzt" style={{ top: ((jetzt - von * 60) / 60) * STUNDE }} />}
          {mitZeit.map((e) => {
            const a = Math.max(von * 60, minuten(e.starts_at)!)
            const z = Math.min(bis * 60, minuten(e.ends_at) ?? minuten(e.starts_at)! + 60)
            if (z <= a) return null
            const top = ((a - von * 60) / 60) * STUNDE, hoehe = Math.max(22, ((z - a) / 60) * STUNDE - 2)
            return (
              <button key={e.id} className={`kal-block ${hoehe < (kompakt ? 30 : 40) ? 'klein' : ''} ${lagen.get(e.id)?.konflikt ? 'doppelt' : ''} ${jetzt != null && z <= jetzt ? 'vorbei' : ''}`} style={{ top, height: hoehe, left: `${lagen.get(e.id)?.left ?? 0}%`, width: `calc(${lagen.get(e.id)?.width ?? 100}% - 6px)`, ['--f' as string]: terminFarbe(e, spuren) }} onClick={(ev) => { ev.stopPropagation(); onTermin(e) }}>
                <strong>{e.title}</strong>
                <small>{seiteVon(e) === 'beide' && (lagen.get(e.id)?.width ?? 100) < 100 && personen.length >= 2 ? 'Agentur · ' : ''}{e.starts_at!.slice(0, 5)}{e.ends_at ? `–${e.ends_at.slice(0, 5)}` : ''}{e.clients?.name ? ` · ${e.clients.name}` : ''}</small>
              </button>
            )
          })}
        </div>
      </div>
      </div>
      {!kompakt && <button className="kal-ganz" onClick={() => setGanz((g) => !g)}>{ganz ? `Nur ${Math.floor(fruehester / 60)}–${Math.ceil(spaetester / 60)} Uhr` : 'Ganzer Tag anzeigen'}</button>}
    </section>
  )
}
