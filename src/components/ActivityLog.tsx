import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, Mail, Phone, StickyNote, Trash2, type LucideIcon } from 'lucide-react'
import { useToast } from '../context/ToastContext'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { Activity } from '../lib/types'

const KINDS: { value: string; label: string; icon: LucideIcon }[] = [
  { value: 'note', label: 'Notiz', icon: StickyNote },
  { value: 'call', label: 'Anruf', icon: Phone },
  { value: 'email', label: 'E-Mail', icon: Mail },
  { value: 'meeting', label: 'Termin', icon: CalendarDays },
]

function Symbol({ kind }: { kind: string }) {
  const I = KINDS.find((k) => k.value === kind)?.icon ?? StickyNote
  return <I size={17} strokeWidth={2.1} aria-hidden />
}

interface Props {
  clientId?: string
  leadId?: string
}

export default function ActivityLog({ clientId, leadId }: Props) {
  const { user } = useAuth()
  const { toast } = useToast()
  const [items, setItems] = useState<Activity[]>([])
  const [body, setBody] = useState('')
  const [kind, setKind] = useState('note')
  const [busy, setBusy] = useState(false)
  const [sicher, setSicher] = useState<string | null>(null)

  const load = useCallback(async () => {
    let q = supabase.from('activities').select('*').order('created_at', { ascending: false })
    q = clientId ? q.eq('client_id', clientId) : q.eq('lead_id', leadId!)
    const { data } = await q
    setItems((data ?? []) as Activity[])
  }, [clientId, leadId])

  useEffect(() => {
    load()
  }, [load])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!body.trim()) return
    setBusy(true)
    const { error } = await supabase.from('activities').insert({
      kind,
      body: body.trim(),
      client_id: clientId ?? null,
      lead_id: leadId ?? null,
      created_by: user?.id ?? null,
    })
    setBusy(false)
    if (!error) {
      setBody('')
      setKind('note')
      load()
    }
  }

  // Loeschen ist hier endgueltig (kein Papierkorb) -- deshalb zweimal tippen
  async function remove(id: string) {
    if (sicher !== id) { setSicher(id); return }
    setSicher(null)
    const { error } = await supabase.from('activities').delete().eq('id', id)
    if (error) toast('Konnte nicht löschen: ' + error.message)
    else setItems((prev) => prev.filter((a) => a.id !== id))
  }

  return (
    <div className="activity">
      <form className="activity-add" onSubmit={add}>
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="activity-kind">
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Was ist passiert? (z. B. angerufen, Angebot geschickt …)"
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !body.trim()}>
          Eintragen
        </button>
      </form>

      {items.length === 0 ? (
        <div className="col-empty">Noch keine Einträge.</div>
      ) : (
        <div className="activity-list">
          {items.map((a) => (
            <div className="activity-item" key={a.id}>
              <span className="activity-icon"><Symbol kind={a.kind} /></span>
              <div className="activity-body">
                <div>{a.body}</div>
                <div className="activity-date">
                  {new Date(a.created_at).toLocaleString('de-DE', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>
              <button className={`activity-del ${sicher === a.id ? 'sicher' : ''}`} onClick={() => remove(a.id)} onBlur={() => setSicher(null)} aria-label={sicher === a.id ? 'Endgültig löschen' : 'Eintrag löschen'}>
                {sicher === a.id ? 'Löschen' : <Trash2 size={16} />}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
