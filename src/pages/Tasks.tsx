// Aufgaben: ein Satz rein ("Freitag 14 Uhr Steuerberater anrufen"), darunter heute,
// spaeter und ohne Tag. Was lange liegt, fragt einzeln nach: stimmt das noch?
// Regeln: lib/aufgaben.ts.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import SwipeRow from '../components/SwipeRow'
import TaskItem, { type TaskRow } from '../components/TaskItem'
import TaskModal from '../components/TaskModal'
import { useIdentity } from '../context/IdentityContext'
import { useToast } from '../context/ToastContext'
import { heute } from '../lib/datum'
import { dateRelative } from '../lib/format'
import { aufgabenLage, leseAufgabe, liegtSeit } from '../lib/aufgaben'
import '../styles/aufgaben.css'

interface Option { id: string; name: string }

export default function Tasks({ demo }: { demo?: { tasks: TaskRow[]; clients: Option[] } } = {}) {
  const { user } = useAuth()
  const { memberId } = useIdentity()
  const { toast } = useToast()
  const [tasks, setTasks] = useState<TaskRow[]>(demo?.tasks ?? [])
  const [clients, setClients] = useState<Option[]>(demo?.clients ?? [])
  const [leads, setLeads] = useState<Option[]>([])
  const [loading, setLoading] = useState(!demo)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<TaskRow | null>(null)
  const [creating, setCreating] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [neu, setNeu] = useState('')
  const [nurMeine, setNurMeine] = useState(false)
  const [altUeber, setAltUeber] = useState(0)
  const [searchParams, setSearchParams] = useSearchParams()
  const tag = heute()

  const load = useCallback(async () => {
    if (demo) return
    const { data, error } = await supabase.from('tasks').select('*, clients(name), leads(name)').is('deleted_at', null)
      .order('done').order('updated_at', { ascending: false }).limit(500)
    setError(error ? error.message : null)
    if (!error) setTasks((data ?? []) as TaskRow[])
    setLoading(false)
  }, [demo])

  useEffect(() => {
    if (demo) return
    load()
    supabase.from('clients').select('id, name').is('deleted_at', null).order('name').then(({ data }) => setClients((data ?? []) as Option[]))
    supabase.from('leads').select('id, name').is('deleted_at', null).order('name').then(({ data }) => setLeads((data ?? []) as Option[]))
    const ch = supabase.channel('tasks-changes').on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => load()).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [demo, load])

  // Direktlink: /aufgaben?open=<id> öffnet die Aufgabe sofort
  useEffect(() => {
    const openId = searchParams.get('open')
    if (!openId || loading) return
    const t = tasks.find((x) => x.id === openId)
    if (t) {
      setEditing(t)
      searchParams.delete('open')
      setSearchParams(searchParams, { replace: true })
    }
  }, [tasks, loading, searchParams, setSearchParams])

  /** Aendern mit sofortiger Anzeige; klappt es nicht, gilt wieder der alte Stand. */
  async function aendern(t: TaskRow, patch: Record<string, unknown>, text: string, zurueck?: Record<string, unknown>) {
    setTasks((alt) => ('deleted_at' in patch ? alt.filter((x) => x.id !== t.id) : alt.map((x) => (x.id === t.id ? { ...x, ...patch, updated_at: new Date().toISOString() } : x))))
    if (demo) return
    const { error } = await supabase.from('tasks').update(patch).eq('id', t.id)
    if (error) { toast('Konnte nicht speichern: ' + error.message); load(); return }
    window.dispatchEvent(new Event('daten-geaendert'))
    toast(text, zurueck ? { label: 'Rückgängig', onClick: async () => {
      const r = await supabase.from('tasks').update(zurueck).eq('id', t.id)
      if (r.error) toast('Konnte nicht zurücknehmen: ' + r.error.message)
      load()
    } } : undefined)
  }
  const abhaken = (t: TaskRow) => aendern(t, { done: !t.done }, t.done ? 'Wieder offen' : 'Erledigt', { done: t.done })
  const weg = (t: TaskRow) => aendern(t, { deleted_at: new Date().toISOString() }, 'In den Papierkorb', { deleted_at: null })

  const lesung = useMemo(() => (neu.trim() ? leseAufgabe(neu, tag, clients) : null), [neu, tag, clients])
  async function anlegen(e: React.FormEvent) {
    e.preventDefault()
    if (!lesung?.title) return
    const text = neu
    setNeu('')
    if (demo) return
    const { error } = await supabase.from('tasks').insert({
      title: lesung.title, due_date: lesung.due_date, due_time: lesung.due_time, client_id: lesung.client_id, priority: 0,
      ...(memberId ? { assignee_ids: [memberId] } : {}), created_by: user?.id ?? null,
    })
    if (error) { setNeu(text); toast('Konnte nicht speichern: ' + error.message); return }
    window.dispatchEvent(new Event('daten-geaendert'))
    load()
  }

  const sichtbar = useMemo(() => (nurMeine && memberId ? tasks.filter((t) => !(t.assignee_ids ?? []).length || t.assignee_ids.includes(memberId)) : tasks), [tasks, nurMeine, memberId])
  const lage = useMemo(() => aufgabenLage(sichtbar, tag), [sichtbar, tag])
  const done = sichtbar.filter((t) => t.done)
  const alt = lage.alt.length ? lage.alt[altUeber % lage.alt.length] : null

  const liste = (l: TaskRow[], ohneDatum?: boolean) => (
    <div className="au-liste">
      {l.map((t) => (
        <SwipeRow key={t.id} onDelete={() => weg(t)}>
          <TaskItem t={t} ohneDatum={ohneDatum} onToggle={() => abhaken(t)} onEdit={() => setEditing(t)} />
        </SwipeRow>
      ))}
    </div>
  )

  return (
    <div className="au">
      <h1>{loading ? 'Aufgaben' : error && !tasks.length ? 'Stand unbekannt.' : lage.heute.length === 0 ? 'Heute nichts offen.' : lage.heute.length === 1 ? 'Eine Aufgabe für heute.' : `${lage.heute.length} Aufgaben für heute.`}</h1>

      <form className="au-neu" onSubmit={anlegen}>
        <input value={neu} onChange={(e) => setNeu(e.target.value)} placeholder="Freitag 14 Uhr Steuerberater anrufen" aria-label="Neue Aufgabe" enterKeyHint="done" />
        <button type="submit" disabled={!lesung?.title} aria-label="Aufgabe anlegen"><Plus size={22} /></button>
      </form>
      <p className="au-lesung" aria-live="polite">
        {lesung ? [lesung.due_date ? dateRelative(lesung.due_date).text : 'ohne Tag', lesung.due_time && `${lesung.due_time} Uhr`, lesung.kunde].filter(Boolean).join(', ') : 'Tag, Uhrzeit und Kunde einfach mitschreiben. Ohne Tag heißt heute.'}
      </p>

      {error && <div className="error-box" style={{ marginBottom: 16 }}>{error}</div>}

      {memberId && (
        <div className="n-segment" role="tablist" aria-label="Wessen Aufgaben">
          <button role="tab" aria-selected={!nurMeine} className={nurMeine ? '' : 'on'} onClick={() => setNurMeine(false)}>Alle</button>
          <button role="tab" aria-selected={nurMeine} className={nurMeine ? 'on' : ''} onClick={() => setNurMeine(true)}>Meine</button>
        </div>
      )}

      {lage.heute.length > 0 && <section className="au-gruppe">{liste(lage.heute, true)}</section>}

      {alt && (
        <section className="au-alt" aria-label="Liegen geblieben">
          <small>{lage.alt.length === 1 ? 'Liegen geblieben' : `${lage.alt.length} sind liegen geblieben`}</small>
          <h2>{alt.title}</h2>
          <p>{[liegtSeit(alt, tag), alt.clients?.name].filter(Boolean).join(', ')}. Stimmt das noch?</p>
          <div>
            <button className="stark" onClick={() => abhaken(alt)}>Ist erledigt</button>
            <button onClick={() => aendern(alt, { due_date: tag }, 'Steht jetzt bei heute', { due_date: alt.due_date })}>Mach ich heute</button>
            <button onClick={() => weg(alt)}>Weg damit</button>
            {lage.alt.length > 1 && <button className="still" onClick={() => setAltUeber((x) => x + 1)}>Nächste</button>}
          </div>
        </section>
      )}

      {lage.spaeter.length > 0 && <section className="au-gruppe"><h2>Später <span>{lage.spaeter.length}</span></h2>{liste(lage.spaeter)}</section>}
      {lage.ohneTag.length > 0 && <section className="au-gruppe"><h2>Ohne Tag <span>{lage.ohneTag.length}</span></h2>{liste(lage.ohneTag)}</section>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-sm btn-ghost" onClick={() => setCreating(true)}>Aufgabe mit Wiederholung anlegen</button>
        {done.length > 0 && (
          <button className="btn btn-sm btn-ghost" onClick={() => setShowDone((s) => !s)} aria-expanded={showDone}>
            {showDone ? <ChevronDown size={16} /> : <ChevronRight size={16} />} Erledigt ({done.length})
          </button>
        )}
      </div>
      {showDone && <div style={{ marginTop: 12 }}>{liste(done.slice(0, 50))}</div>}

      {(creating || editing) && (
        <TaskModal
          task={editing}
          userId={user?.id ?? null}
          clients={clients}
          leads={leads}
          onClose={() => { setCreating(false); setEditing(null) }}
          onSaved={() => { setCreating(false); setEditing(null); load(); toast('Gespeichert') }}
        />
      )}
    </div>
  )
}
