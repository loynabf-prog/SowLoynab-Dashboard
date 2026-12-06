import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useToast } from '../context/ToastContext'

// Terminbuchung fuer Erstgespraeche (Fassie, 06.12.2026): unser eigenes "Calendly".
// Hier gibt das Team Zeiten frei. Die Website zeigt je Tag das ganze Raster:
// freigegebene Zeiten sind buchbar, gebuchte stehen als "nicht mehr verfuegbar",
// alles andere ist ausgegraut ("nicht verfuegbar").
// Ehrlich bleiben: "nicht mehr verfuegbar" gibt es nur fuer echte Buchungen.
// Das Raster muss zur Funktion supabase/functions/termine passen.
export const RASTER = ['08:00', '08:45', '09:30', '10:15', '11:00', '11:45', '13:00', '13:45', '14:30', '15:15']
const TAGE = 14
const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']

interface Slot {
  id: string
  beginnt_am: string
  status: 'frei' | 'gebucht'
  gebucht_name: string | null
  gebucht_firma: string | null
  gebucht_telefon: string | null
}
interface Belegt { starts_on: string; starts_at: string | null; ends_at: string | null; title: string }

const pad = (n: number) => String(n).padStart(2, '0')
const tagKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const zeitKey = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const zeitpunkt = (tag: string, zeit: string) => new Date(`${tag}T${zeit}:00`)

/** Liegt in dieser halben Stunde schon etwas im Kalender (Dreh, Termin)? */
export function kollidiert(zeit: string, termine: Belegt[]): boolean {
  const [h, m] = zeit.split(':').map(Number)
  const von = h * 60 + m, bis = von + 30
  return termine.some((t) => {
    if (!t.starts_at) return true // ganztaegig
    const [ah, am] = t.starts_at.split(':').map(Number)
    const a = ah * 60 + am
    const e = t.ends_at ? Number(t.ends_at.slice(0, 2)) * 60 + Number(t.ends_at.slice(3, 5)) : a + 60
    return von < e && a < bis
  })
}

export default function Termine() {
  const { toast } = useToast()
  const [slots, setSlots] = useState<Slot[]>([])
  const [belegt, setBelegt] = useState<Belegt[]>([])
  const [loading, setLoading] = useState(true)
  const [proTag, setProTag] = useState(3)

  const tage = useMemo(() => {
    const out: string[] = []
    const d = new Date()
    for (let i = 0; i <= TAGE; i++) {
      const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i)
      if (x.getDay() !== 0 && x.getDay() !== 6) out.push(tagKey(x))
    }
    return out
  }, [])

  async function load() {
    const von = new Date(); von.setHours(0, 0, 0, 0)
    const [s, e] = await Promise.all([
      supabase.from('termin_slots').select('id, beginnt_am, status, gebucht_name, gebucht_firma, gebucht_telefon').gte('beginnt_am', von.toISOString()).order('beginnt_am'),
      supabase.from('events').select('starts_on, starts_at, ends_at, title').is('deleted_at', null).gte('starts_on', tage[0]).lte('starts_on', tage[tage.length - 1]),
    ])
    setSlots((s.data ?? []) as Slot[])
    setBelegt((e.data ?? []) as Belegt[])
    setLoading(false)
  }
  useEffect(() => { load() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [])

  const nachZeit = useMemo(() => {
    const m = new Map<string, Slot>()
    for (const s of slots) { const d = new Date(s.beginnt_am); m.set(`${tagKey(d)} ${zeitKey(d)}`, s) }
    return m
  }, [slots])

  async function umschalten(tag: string, zeit: string) {
    const s = nachZeit.get(`${tag} ${zeit}`)
    if (s?.status === 'gebucht') return
    if (s) {
      setSlots((p) => p.filter((x) => x.id !== s.id))
      const { error } = await supabase.from('termin_slots').delete().eq('id', s.id).eq('status', 'frei')
      if (error) { toast('Fehler: ' + error.message); load() }
      return
    }
    const t = zeitpunkt(tag, zeit)
    if (t.getTime() < Date.now()) return
    const { data, error } = await supabase.from('termin_slots').insert({ beginnt_am: t.toISOString() }).select('id, beginnt_am, status, gebucht_name, gebucht_firma, gebucht_telefon').single()
    if (error) { toast('Fehler: ' + error.message); return }
    setSlots((p) => [...p, data as Slot])
  }

  // Vorschlag: je Tag bis zu N Zeiten freigeben, die nicht mit dem Kalender kollidieren.
  // Tage, an denen schon genug frei/gebucht ist, bleiben unangetastet.
  async function vorschlagen() {
    const neu: { beginnt_am: string }[] = []
    for (const tag of tage) {
      const vorhanden = RASTER.filter((z) => nachZeit.has(`${tag} ${z}`)).length
      const termine = belegt.filter((b) => b.starts_on === tag)
      const moeglich = RASTER.filter((z) => !nachZeit.has(`${tag} ${z}`) && zeitpunkt(tag, z).getTime() > Date.now() + 3 * 3600000 && !kollidiert(z, termine))
      for (let i = moeglich.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [moeglich[i], moeglich[j]] = [moeglich[j], moeglich[i]] }
      for (const z of moeglich.slice(0, Math.max(0, proTag - vorhanden))) neu.push({ beginnt_am: zeitpunkt(tag, z).toISOString() })
    }
    if (neu.length === 0) { toast('Nichts zu ergänzen – überall ist schon genug freigegeben.'); return }
    const { error } = await supabase.from('termin_slots').insert(neu)
    if (error) { toast('Fehler: ' + error.message); return }
    toast(`${neu.length} Zeiten freigegeben`)
    load()
  }

  const frei = slots.filter((s) => s.status === 'frei' && new Date(s.beginnt_am).getTime() > Date.now()).length
  const gebucht = slots.filter((s) => s.status === 'gebucht')

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Termine</h1>
          <span className="sub">{loading ? 'Lade …' : `${frei} Zeiten frei · ${gebucht.length} gebucht`}</span>
        </div>
      </div>

      <div className="section-block">
        <p className="muted" style={{ fontSize: 13, margin: '0 0 10px' }}>
          Tippe eine Zeit an, um sie für Erstgespräche freizugeben oder wieder zu sperren. Die Website zeigt nur freigegebene Zeiten als buchbar.
          Durchgestrichen = da steht schon etwas im Kalender.
        </p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-primary" onClick={vorschlagen}>Vorschlag: {proTag} je Tag freigeben</button>
          <select className="input" style={{ width: 'auto' }} value={proTag} onChange={(e) => setProTag(Number(e.target.value))} aria-label="Zeiten je Tag">
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} je Tag</option>)}
          </select>
        </div>
      </div>

      {gebucht.length > 0 && (
        <div className="section-block">
          <h2 className="section-title">Gebuchte Erstgespräche</h2>
          <div className="task-list">
            {gebucht.map((s) => {
              const d = new Date(s.beginnt_am)
              return (
                <div className="task-item" key={s.id}>
                  <div className="task-body">
                    <div className="task-title">{s.gebucht_firma} · {s.gebucht_name}</div>
                    <div className="task-meta">{WT[d.getDay()]} {d.toLocaleDateString('de-DE')} · {zeitKey(d)} Uhr · {s.gebucht_telefon}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="section-block">
        <h2 className="section-title">Nächste {TAGE} Tage</h2>
        {tage.map((tag) => {
          const d = zeitpunkt(tag, '12:00')
          const termine = belegt.filter((b) => b.starts_on === tag)
          return (
            <div key={tag} style={{ padding: '10px 0', borderTop: '1px solid var(--hair)' }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>{WT[d.getDay()]} {d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}
                {termine.length > 0 && <span className="muted" style={{ fontWeight: 400, fontSize: 12.5 }}> · {termine.map((t) => t.title).join(', ')}</span>}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6 }}>
                {RASTER.map((z) => {
                  const s = nachZeit.get(`${tag} ${z}`)
                  const vorbei = zeitpunkt(tag, z).getTime() < Date.now()
                  const voll = kollidiert(z, termine)
                  const stil: React.CSSProperties = s?.status === 'gebucht'
                    ? { background: 'var(--ink)', color: 'var(--on-ink)', borderColor: 'var(--ink)' }
                    : s ? { background: 'var(--gruen)', color: '#fff', borderColor: 'var(--gruen)' }
                    : { opacity: vorbei ? 0.35 : 1, textDecoration: voll ? 'line-through' : undefined }
                  return (
                    <button key={z} className="btn btn-sm" style={{ ...stil, padding: '8px 0', justifyContent: 'center' }} disabled={vorbei || s?.status === 'gebucht'}
                      onClick={() => umschalten(tag, z)} title={s?.status === 'gebucht' ? `Gebucht: ${s.gebucht_firma}` : s ? 'Frei – antippen zum Sperren' : 'Antippen zum Freigeben'}>
                      {z}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
