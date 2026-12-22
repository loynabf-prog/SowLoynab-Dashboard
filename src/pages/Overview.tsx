// Heute -- die Startseite (neu am 22.12.2026).
//   1. Was braucht dich?   lib/nurDu.ts + components/NurDu.tsx, das Wichtigste gross
//   2. Der Tag             Tagesplan und faellige Aufgaben
//   3. Was laeuft von selbst -- und was still ausgefallen ist
//
// Fassie (22.12.2026): "Dass ich wirklich nur noch die Sachen machen muss, die
// ich selber machen muss. Alles andere hat einen festen Ablauf."
// Verpasste Posts, Freigaben, Rechnungen, Leads: alles Karten aus nurDu.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Check } from 'lucide-react'
import Tagesplan from '../components/Tagesplan'
import { LaeuftVonSelbst, NurDuListe } from '../components/NurDu'
import { ladeNurDu, type NurDu } from '../lib/nurDu'
import { AGENTUR, liegtAn, plus, type Spur } from '../lib/kalender'
import { wochenStart } from '../components/WochenLeiste'
import type { CalEventRow } from '../lib/types'
import '../styles/kalender.css'
import type { LucideIcon } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useGemerkt, istGemerkt } from '../lib/merken'
import { useToast } from '../context/ToastContext'
import { useTeam } from '../context/TeamContext'
import { heute as heuteIso } from '../lib/datum'
import { tagesplanTag, jetztMinuten } from '../lib/tagesplanTag'
import '../styles/start.css'

type Termin = CalEventRow
interface Aufgabe { id: string; title: string; due_date: string; due_time: string | null; kunde: string | null }

const kurz = (t: string | null | undefined): string | null => (t ? t.slice(0, 5) : null)

/** Beispieldaten fuer /vorschau/heute (nur beim Entwickeln) */
export interface HeuteDemo { nurDu: NurDu; termine: CalEventRow[]; personen: string[]; spuren: Spur[] }

export default function Overview({ demo }: { demo?: HeuteDemo } = {}) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { members } = useTeam()
  const personen = useMemo(() => demo?.personen ?? members.map((m) => m.id), [members, demo])
  const spuren: Spur[] = useMemo(() => demo?.spuren ?? [...members.map((m) => ({ key: m.id, name: (m.name ?? '').split(' ')[0], farbe: '#1d1d1f' })), { key: AGENTUR, name: 'Agentur', farbe: '#1d1d1f' }], [members, demo])
  const [nurDu, setNurDu] = useGemerkt<NurDu | null>('start.nurdu', demo?.nurDu ?? null)
  const [fehler, setFehler] = useState<string | null>(null)
  const [termine, setTermine] = useGemerkt<Termin[]>('start.termine', demo?.termine ?? [])
  const [aufgaben, setAufgaben] = useGemerkt<Aufgabe[]>('start.aufgaben', [])
  const [laedt, setLaedt] = useState(() => !demo && !istGemerkt('start.nurdu'))
  const tag = heuteIso()
  // Tagesplan: andere Tage antippen wie im iPhone-Kalender (Fassie, 02.11.2026)
  const [planTag, setPlanTagRoh] = useState(tag)
  // Ab 20 Uhr ohne aktiven Termin direkt morgen zeigen (Fassie, 02.11.2026).
  // Hat jemand selbst einen Tag angetippt, bleibt der stehen.
  const selbstGewaehlt = useRef(false)
  const setPlanTag = useCallback((t: string) => { selbstGewaehlt.current = true; setPlanTagRoh(t) }, [])
  const [wocheTermine, setWocheTermine] = useState<Termin[]>([])
  const wo = wochenStart(planTag)
  const ladenWoche = useCallback(async () => {
    if (demo) { setWocheTermine(demo.termine); return }
    const bis = plus(wo, 6)
    const { data } = await supabase.from('events')
      .select('id, title, kind, kategorie, client_id, clients(name, brand_color), starts_on, ends_on, starts_at, ends_at, member_ids, notes, deleted_at')
      .is('deleted_at', null).lte('starts_on', bis).or(`ends_on.gte.${wo},and(ends_on.is.null,starts_on.gte.${wo})`)
      .order('starts_at', { nullsFirst: true })
    setWocheTermine((data ?? []) as unknown as Termin[])
  }, [wo, demo])
  useEffect(() => { ladenWoche() }, [ladenWoche])

  const laden = useCallback(async () => {
    if (demo) return
    type MitKunde = { clients?: { name?: string } | null }
    await Promise.all([
      ladeNurDu().then((n) => { setNurDu(n); setFehler(null) }).catch((e: Error) => setFehler(e.message ?? 'Keine Verbindung')),
      supabase.from('events')
        .select('id, title, kind, kategorie, client_id, clients(name, brand_color), starts_on, ends_on, starts_at, ends_at, member_ids, notes, deleted_at')
        .is('deleted_at', null).lte('starts_on', tag).or(`ends_on.gte.${tag},and(ends_on.is.null,starts_on.eq.${tag})`)
        .order('starts_at', { nullsFirst: true })
        .then(({ data }) => { if (data) setTermine((data as unknown as CalEventRow[]).filter((x) => liegtAn(x, tag))) }),
      supabase.from('tasks')
        .select('id, title, due_date, due_time, clients(name)')
        .eq('done', false).is('deleted_at', null)
        .not('due_date', 'is', null).lte('due_date', tag).order('due_date')
        .then(({ data }) => { if (data) setAufgaben((data as unknown as (Omit<Aufgabe, 'kunde'> & MitKunde)[]).map((x) => ({ id: x.id, title: x.title, due_date: x.due_date, due_time: x.due_time, kunde: x.clients?.name ?? null }))) }),
    ])
    setLaedt(false)
  }, [tag, demo])

  useEffect(() => { laden() }, [laden])
  useEffect(() => {
    const pruefen = () => { if (!selbstGewaehlt.current) setPlanTagRoh(tagesplanTag(termine, tag, jetztMinuten())) }
    pruefen()
    const id = window.setInterval(pruefen, 60_000)
    return () => window.clearInterval(id)
  }, [termine, tag])
  useEffect(() => {
    const neu = () => { laden(); ladenWoche() }
    window.addEventListener('daten-geaendert', neu)
    return () => window.removeEventListener('daten-geaendert', neu)
  }, [laden, ladenWoche])

  async function erledigt(a: Aufgabe) {
    setAufgaben((l) => l.filter((x) => x.id !== a.id))
    const { error } = await supabase.from('tasks').update({ done: true }).eq('id', a.id)
    if (error) { toast('Konnte nicht speichern: ' + error.message); laden(); return }
    toast('Erledigt')
  }

  if (laedt) return <div className="st"><div className="st-satz leise">Lade …</div></div>

  return (
    <div className="st zwei">
      <div>
        {/* Bei einer Stoerung nie "Alles laeuft" behaupten */}
        {fehler && <div className="error-box" style={{ marginBottom: 12 }}>Konnte nicht neu laden: {fehler}</div>}
        {nurDu && <NurDuListe schritte={nurDu.schritte} onNeu={laden} />}
      </div>

      <div className="st-rechts">
        <section className="st-block da st-tag">
          <Tagesplan
            kompakt tag={planTag} heute={tag} personen={personen} spuren={spuren} sichtbar={[...personen, AGENTUR]}
            termine={planTag === tag && wocheTermine.length === 0 ? termine : wocheTermine.filter((x) => liegtAn(x, planTag))}
            onTag={setPlanTag} hatTermin={(t) => wocheTermine.some((x) => liegtAn(x, t))}
            onTermin={() => navigate(`/kalender?tag=${planTag}`)} onNeu={() => navigate(`/kalender?tag=${planTag}`)}
          />
        </section>

        {aufgaben.length > 0 && (
          <Block icon={CheckCircle2} titel="Aufgaben" leer="Keine">
            {aufgaben.map((a) => (
              <div className="st-zeile" key={a.id}>
                <button className="st-klick" onClick={() => navigate('/aufgaben')}>
                  <span className="st-text">
                    <strong>{a.title}</strong>
                    {a.kunde && <small>{a.kunde}</small>}
                  </span>
                  {a.due_date < tag ? <span className="st-zeit rot">überfällig</span> : kurz(a.due_time) && <span className="st-zeit">{kurz(a.due_time)}</span>}
                </button>
                <button className="st-tun leise" onClick={() => erledigt(a)}><Check strokeWidth={2.6} /> Erledigt</button>
              </div>
            ))}
          </Block>
        )}

      </div>

      {/* Am Handy ganz unten, am Mac links unter der Liste (nurdu.css) */}
      {nurDu && <LaeuftVonSelbst laeuft={nurDu.laeuft} />}
    </div>
  )
}

// quer = seitlich wischbare Reihe (ein Post voll, der naechste angeschnitten),
// damit der Tagesplan darunter immer ganz zu sehen ist (Fassie, 02.11.2026).
function Block({ icon: I, titel, leer, children, quer }: { icon: LucideIcon; titel: string; leer: string; children: React.ReactNode[]; quer?: boolean }) {
  const da = children.length > 0
  return (
    <section className={`st-block ${da ? 'da' : 'leer'}`}>
      <div className="st-kopf">
        <span className="st-ic"><I strokeWidth={2.2} /></span>
        <h2>{titel}</h2>
        {da ? <span className="st-zahl">{children.length}</span> : <span className="st-nichts"><Check strokeWidth={2.6} /> {leer}</span>}
      </div>
      {da && <div className={`st-liste ${quer ? 'quer' : ''} ${quer && children.length === 1 ? 'einzeln' : ''}`}>{children}</div>}
    </section>
  )
}
