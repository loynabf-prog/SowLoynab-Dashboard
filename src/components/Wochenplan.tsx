// Woche auf einen Blick, in derselben Logik wie der Tagesplan (Fassie, 06.12.2026):
// je Tag eine schmale Zeitleiste, links Fassie, rechts Lion, volle Breite Agentur.
// Gruen = beide frei. Tipp auf einen Tag oeffnet ihn unten im Tagesplan.

import type { CalEventRow } from '../lib/types'
import { AGENTUR, WT, ausIso, liegtAn, plus, spurVon, terminFarbe, iso, type Spur } from '../lib/kalender'
import { alsMinuten, freieFenster, legeAus, type Seite } from '../lib/ueberlappung'

function montag(d: Date): Date { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }

export default function Wochenplan({ tag, heute, termine, personen, spuren, sichtbar, onTag }: {
  tag: string; heute: string; termine: CalEventRow[]; personen: string[]; spuren: Spur[]; sichtbar: string[]
  onTag: (t: string) => void
}) {
  const start = iso(montag(ausIso(tag)))
  const tage = Array.from({ length: 7 }, (_, i) => plus(start, i))
  const [ich, er] = personen
  const seiteVon = (e: CalEventRow): Seite => { const s = spurVon(e.member_ids, personen); return s === ich ? 'links' : s === er ? 'rechts' : 'beide' }
  const zeigen = (e: CalEventRow) => sichtbar.includes(spurVon(e.member_ids, personen))
  const proTag = tage.map((t) => {
    const alle = termine.filter((e) => liegtAn(e, t) && zeigen(e))
    const mitZeit = alle.filter((e) => e.starts_at).map((e) => {
      const a = alsMinuten(e.starts_at)!
      const z = alsMinuten(e.ends_at) ?? a + 60
      return { e, id: e.id, a, z: z > a ? z : a + 60, seite: seiteVon(e) }
    })
    return { t, mitZeit, ganztags: alle.filter((e) => !e.starts_at) }
  })
  // Gemeinsamer Zeitrahmen der Woche: 8-20 Uhr, weiter nur wenn Termine es brauchen
  const alleBloecke = proTag.flatMap((d) => d.mitZeit)
  const von = Math.floor(Math.min(8 * 60, ...alleBloecke.map((b) => b.a)) / 60)
  const bis = Math.ceil(Math.max(20 * 60, ...alleBloecke.map((b) => Math.min(b.z, 24 * 60))) / 60)
  const spanne = (bis - von) * 60
  const pz = (min: number) => `${((min - von * 60) / spanne) * 100}%`
  const beideDa = personen.length >= 2 && personen.every((x) => sichtbar.includes(x)) && sichtbar.includes(AGENTUR)
  const jetzt = new Date().getHours() * 60 + new Date().getMinutes()
  const stunden = Array.from({ length: Math.floor((bis - von) / 2) + 1 }, (_, i) => von + i * 2)

  return (
    <section className="kal-woche" aria-label="Woche">
      <div className="kw-kopf">
        <span />
        {proTag.map(({ t }, i) => (
          <button key={t} className={`kw-tagkopf ${t === heute ? 'heute' : ''} ${t === tag ? 'gewaehlt' : ''}`} onClick={() => onTag(t)}>
            <small>{WT[i]}</small><b>{Number(t.slice(8))}</b>
          </button>
        ))}
      </div>
      <div className="kw-ganztags">
        <span />
        {proTag.map(({ t, ganztags }) => (
          <div key={t}>{ganztags.slice(0, 2).map((e) => <i key={e.id} title={e.title} style={{ background: terminFarbe(e, spuren) }}>{e.title}</i>)}</div>
        ))}
      </div>
      <div className="kw-raster">
        <div className="kw-stunden">{stunden.map((h) => <span key={h} style={{ top: pz(h * 60) }}>{String(h).padStart(2, '0')}</span>)}</div>
        {proTag.map(({ t, mitZeit }) => {
          const lagen = legeAus(mitZeit)
          const frei = beideDa && t >= heute ? freieFenster(mitZeit, Math.max(8 * 60, t === heute ? Math.ceil(jetzt / 15) * 15 : 0), 20 * 60) : []
          return (
            <button key={t} className={`kw-tag ${t === heute ? 'heute' : ''} ${t === tag ? 'gewaehlt' : ''} ${t < heute ? 'vorbei' : ''}`} onClick={() => onTag(t)}
              aria-label={`${ausIso(t).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}, ${mitZeit.length} Termine`}>
              {stunden.map((h) => <i key={h} className="kw-linie" style={{ top: pz(h * 60) }} />)}
              {frei.map((f) => <i key={f.a} className="kw-frei" style={{ top: pz(f.a), height: `${((f.z - f.a) / spanne) * 100}%` }} />)}
              {t === heute && jetzt >= von * 60 && jetzt <= bis * 60 && <i className="kw-jetzt" style={{ top: pz(jetzt) }} />}
              {mitZeit.map((b) => {
                const l = lagen.get(b.id)!
                return (
                  <span key={b.id} className={`kw-block ${l.konflikt ? 'doppelt' : ''}`} title={`${b.e.starts_at!.slice(0, 5)} ${b.e.title}`}
                    style={{ top: pz(Math.max(b.a, von * 60)), height: `max(6px, calc(${((Math.min(b.z, bis * 60) - Math.max(b.a, von * 60)) / spanne) * 100}% - 1px))`, left: `${l.left}%`, width: `calc(${l.width}% - 2px)`, ['--f' as string]: terminFarbe(b.e, spuren) }}>
                    <em>{b.e.title}</em>
                  </span>
                )
              })}
            </button>
          )
        })}
      </div>
      {beideDa && <p className="kw-legende"><i /> beide frei (ab 1 Stunde, 8–20 Uhr) · links {spuren.find((s) => s.key === ich)?.name}, rechts {spuren.find((s) => s.key === er)?.name}, volle Breite Agentur</p>}
    </section>
  )
}
